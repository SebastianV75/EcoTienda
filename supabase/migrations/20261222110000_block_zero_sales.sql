-- A sale can only be closed with an agreed amount and a quotation total of at least
-- one cent. saveTrabajoVentaAction already checks it, but the office roles can also
-- write trabajo_sale_stage and trabajos directly through the API.
--
-- The rule runs only when a sale goes from open to closed, so the rows that already
-- exist are never checked: sales closed at $0 can still be read and edited, and this
-- migration does not fail because of them. Drafts at $0 are not affected either.
--
-- The triggers are AFTER because an upsert that ends up updating a row also fires the
-- BEFORE INSERT triggers. They only accept or reject: they never change a row, and RLS
-- still decides who can write.
--
-- ZS001: the agreed amount is $0. ZS002: the quotation total is $0. The app turns both
-- codes into its own messages.

-- Rounded to cents, like hasPositiveTotal in quotation-confirmation.ts.
create or replace function app_private.is_positive_amount(p_amount numeric)
returns boolean
language sql
immutable
set search_path = ''
as $$
  select coalesce(p_amount <> 'NaN'::numeric and round(p_amount, 2) > 0, false);
$$;

-- The total the app shows: the sum of the items or, without items, the subtotal.
-- It locks the quotation and then its items, in the same order as save_quotation_draft,
-- so that a change to either waits until the close has finished. The items go in physical
-- order, like a plain delete takes them, to avoid deadlocks with one.
create or replace function app_private.require_positive_sale_quotation(p_trabajo_id uuid)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_quotation_id uuid;
  v_subtotal numeric;
  v_total numeric;
begin
  select q.id, q.subtotal into v_quotation_id, v_subtotal
  from public.quotations q
  where q.trabajo_id = p_trabajo_id
  for update;

  perform 1
  from public.quotation_items i
  where i.quotation_id = v_quotation_id
  order by i.ctid
  for update;

  select coalesce(sum(i.amount), v_subtotal) into v_total
  from public.quotation_items i
  where i.quotation_id = v_quotation_id;

  if not app_private.is_positive_amount(v_total) then
    raise exception 'No se puede cerrar la venta: su cotización tiene un total de $0.'
      using errcode = 'ZS002';
  end if;
end;
$$;

create or replace function app_private.check_closed_sale_stage()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_trabajo_closed boolean;
  v_was_closed boolean := false;
begin
  select t.venta_completed_at is not null or t.current_stage = 'descargables'
    into v_trabajo_closed
  from public.trabajos t
  where t.id = new.trabajo_id;

  if new.completed_at is null and not coalesce(v_trabajo_closed, false) then
    return null;
  end if;

  if tg_op = 'UPDATE' and new.trabajo_id = old.trabajo_id then
    v_was_closed := old.completed_at is not null or coalesce(v_trabajo_closed, false);
  end if;

  -- A closed sale keeps the $0 it already had, but cannot be lowered to $0.
  if v_was_closed and new.agreed_amount is not distinct from old.agreed_amount then
    return null;
  end if;

  if not app_private.is_positive_amount(new.agreed_amount) then
    raise exception 'No se puede cerrar una venta de $0.' using errcode = 'ZS001';
  end if;

  if not v_was_closed then
    perform app_private.require_positive_sale_quotation(new.trabajo_id);
  end if;

  return null;
end;
$$;

create or replace function app_private.check_closed_trabajo_sale()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_agreed_amount numeric;
begin
  if new.venta_completed_at is null and new.current_stage <> 'descargables' then
    return null;
  end if;

  if tg_op = 'UPDATE'
     and (old.venta_completed_at is not null or old.current_stage = 'descargables') then
    return null;
  end if;

  -- The lock makes a simultaneous change of the amount wait and then be checked as a
  -- change to a closed sale.
  select s.agreed_amount into v_agreed_amount
  from public.trabajo_sale_stage s
  where s.trabajo_id = new.id
  for update;

  if not app_private.is_positive_amount(v_agreed_amount) then
    raise exception 'No se puede cerrar una venta de $0 o sin monto acordado.'
      using errcode = 'ZS001';
  end if;

  perform app_private.require_positive_sale_quotation(new.id);

  return null;
end;
$$;

revoke all on function app_private.is_positive_amount(numeric) from public, anon, authenticated;
revoke all on function app_private.require_positive_sale_quotation(uuid) from public, anon, authenticated;
revoke all on function app_private.check_closed_sale_stage() from public, anon, authenticated;
revoke all on function app_private.check_closed_trabajo_sale() from public, anon, authenticated;

drop trigger if exists trg_trabajo_sale_stage_block_zero on public.trabajo_sale_stage;
create trigger trg_trabajo_sale_stage_block_zero
after insert or update on public.trabajo_sale_stage
for each row
execute function app_private.check_closed_sale_stage();

drop trigger if exists trg_trabajos_block_zero_sale on public.trabajos;
create trigger trg_trabajos_block_zero_sale
after insert or update on public.trabajos
for each row
execute function app_private.check_closed_trabajo_sale();
