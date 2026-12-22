-- Technicians may change only the works assigned to them, and only what the visit
-- flow needs. A work belongs to the technician in
-- trabajo_agenda_stage.assignee_worker_id, the same rule the app and
-- complete_technical_visit already apply. Rows that only carry the legacy
-- assignee_name are not assigned to anyone.
--
-- These policies are RESTRICTIVE: they are combined with AND to every permissive
-- policy, whatever its name, and never grant access by themselves. Reads do not
-- change, and neither does anything admin or administrative can do today.
--
-- The visit itself keeps being saved by complete_technical_visit, which is
-- SECURITY DEFINER and checks the assignment on its own.

-- The visit can still be captured: photos and videos are uploaded before saving.
create or replace function app_private.technician_can_capture_visit(p_trabajo_id uuid)
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select coalesce((select app_private.current_worker_role()) = 'technician', false)
    and exists (
      select 1
      from public.trabajos as trabajo
      join public.trabajo_agenda_stage as agenda on agenda.trabajo_id = trabajo.id
      join public.workers as worker on worker.id = agenda.assignee_worker_id
      where trabajo.id = p_trabajo_id
        and trabajo.status <> 'archived'
        and trabajo.current_stage in ('agenda', 'visita')
        and worker.auth_user_id = (select auth.uid())
        and worker.active = true
        and worker.role = 'technician'
    );
$$;

-- The visit is saved and its automatic quotation is still pending.
create or replace function app_private.technician_can_quote_visit(p_trabajo_id uuid)
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select coalesce((select app_private.current_worker_role()) = 'technician', false)
    and exists (
      select 1
      from public.trabajos as trabajo
      join public.trabajo_agenda_stage as agenda on agenda.trabajo_id = trabajo.id
      join public.workers as worker on worker.id = agenda.assignee_worker_id
      where trabajo.id = p_trabajo_id
        and trabajo.status <> 'archived'
        and trabajo.current_stage = 'cotizacion'
        and trabajo.visita_completed_at is not null
        and worker.auth_user_id = (select auth.uid())
        and worker.active = true
        and worker.role = 'technician'
    );
$$;

-- An automatic quotation the technician just created: still empty and not yet
-- saved by the office, which always sets a supplier.
create or replace function app_private.technician_can_fill_quotation(p_quotation_id uuid)
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select exists (
    select 1
    from public.quotations as quotation
    where quotation.id = p_quotation_id
      and quotation.status = 'draft'
      and btrim(coalesce(quotation.supplier_name, '')) = ''
      and app_private.technician_can_quote_visit(quotation.trabajo_id)
      and not exists (
        select 1
        from public.quotation_items as item
        where item.quotation_id = quotation.id
      )
  );
$$;

-- Visit files live in `<trabajo_id>/<file>`. Any other path is rejected instead of
-- failing the cast to uuid.
create or replace function app_private.technician_can_upload_visit_file(p_name text)
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select case
    when split_part(p_name, '/', 1)
      ~* '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$'
    then app_private.technician_can_capture_visit(split_part(p_name, '/', 1)::uuid)
    else false
  end;
$$;

revoke all on function app_private.technician_can_capture_visit(uuid) from public, anon, authenticated;
revoke all on function app_private.technician_can_quote_visit(uuid) from public, anon, authenticated;
revoke all on function app_private.technician_can_fill_quotation(uuid) from public, anon, authenticated;
revoke all on function app_private.technician_can_upload_visit_file(text) from public, anon, authenticated;
grant execute on function app_private.technician_can_capture_visit(uuid) to authenticated;
grant execute on function app_private.technician_can_quote_visit(uuid) to authenticated;
grant execute on function app_private.technician_can_fill_quotation(uuid) to authenticated;
grant execute on function app_private.technician_can_upload_visit_file(text) to authenticated;

-- Work tables: no direct writes for technicians. trabajo_agenda_stage holds the
-- assignment, so writing it would let a technician take over any work.
do $$
declare
  v_table text;
begin
  foreach v_table in array array[
    'trabajos',
    'trabajo_agenda_stage',
    'trabajo_visita_stage',
    'trabajo_quotation_stage',
    'trabajo_sale_stage',
    'trabajo_media_assets',
    'trabajo_document_overrides',
    'agenda_items'
  ] loop
    execute format('drop policy if exists "only office can insert" on public.%I', v_table);
    execute format(
      'create policy "only office can insert" on public.%I as restrictive for insert to authenticated
       with check ((select app_private.current_worker_role()) in (''admin'', ''administrative''))',
      v_table
    );
    execute format('drop policy if exists "only office can update" on public.%I', v_table);
    execute format(
      'create policy "only office can update" on public.%I as restrictive for update to authenticated
       using ((select app_private.current_worker_role()) in (''admin'', ''administrative''))
       with check ((select app_private.current_worker_role()) in (''admin'', ''administrative''))',
      v_table
    );
    execute format('drop policy if exists "only office can delete" on public.%I', v_table);
    execute format(
      'create policy "only office can delete" on public.%I as restrictive for delete to authenticated
       using ((select app_private.current_worker_role()) in (''admin'', ''administrative''))',
      v_table
    );
  end loop;
end $$;

-- Quotations: a technician only creates the draft of their own finished visit, and
-- can withdraw it while it is still empty if saving its products failed.
drop policy if exists "technicians only insert their visit quotation" on public.quotations;
create policy "technicians only insert their visit quotation"
on public.quotations
as restrictive
for insert
to authenticated
with check (
  (select app_private.current_worker_role()) in ('admin', 'administrative')
  or (
    status = 'draft'
    and btrim(coalesce(supplier_name, '')) = ''
    and client_id is null
    and pdf_url is null
    and app_private.technician_can_quote_visit(trabajo_id)
  )
);

drop policy if exists "only office can update" on public.quotations;
create policy "only office can update"
on public.quotations
as restrictive
for update
to authenticated
using ((select app_private.current_worker_role()) in ('admin', 'administrative'))
with check ((select app_private.current_worker_role()) in ('admin', 'administrative'));

drop policy if exists "technicians only delete their empty visit quotation" on public.quotations;
create policy "technicians only delete their empty visit quotation"
on public.quotations
as restrictive
for delete
to authenticated
using (
  (select app_private.current_worker_role()) in ('admin', 'administrative')
  or (
    -- The function reads the state from when the delete started. These columns are
    -- checked again if it had to wait for the office to save the quotation.
    status = 'draft'
    and btrim(coalesce(supplier_name, '')) = ''
    and app_private.technician_can_fill_quotation(id)
  )
);

drop policy if exists "technicians only fill their visit quotation" on public.quotation_items;
create policy "technicians only fill their visit quotation"
on public.quotation_items
as restrictive
for insert
to authenticated
with check (
  (select app_private.current_worker_role()) in ('admin', 'administrative')
  or app_private.technician_can_fill_quotation(quotation_id)
);

drop policy if exists "only office can update" on public.quotation_items;
create policy "only office can update"
on public.quotation_items
as restrictive
for update
to authenticated
using ((select app_private.current_worker_role()) in ('admin', 'administrative'))
with check ((select app_private.current_worker_role()) in ('admin', 'administrative'));

drop policy if exists "only office can delete" on public.quotation_items;
create policy "only office can delete"
on public.quotation_items
as restrictive
for delete
to authenticated
using ((select app_private.current_worker_role()) in ('admin', 'administrative'));

-- Visit photos and videos. The bucket check keeps every other bucket as it is.
drop policy if exists "technicians only upload files of their visits" on storage.objects;
create policy "technicians only upload files of their visits"
on storage.objects
as restrictive
for insert
to authenticated
with check (
  bucket_id is distinct from 'visita-images'
  or (select app_private.current_worker_role()) in ('admin', 'administrative')
  or app_private.technician_can_upload_visit_file(name)
);

-- The using clause also stops a file from being moved out of the bucket.
drop policy if exists "only office can update visit files" on storage.objects;
create policy "only office can update visit files"
on storage.objects
as restrictive
for update
to authenticated
using (
  bucket_id is distinct from 'visita-images'
  or (select app_private.current_worker_role()) in ('admin', 'administrative')
)
with check (
  bucket_id is distinct from 'visita-images'
  or (select app_private.current_worker_role()) in ('admin', 'administrative')
);

drop policy if exists "only office can delete visit files" on storage.objects;
create policy "only office can delete visit files"
on storage.objects
as restrictive
for delete
to authenticated
using (
  bucket_id is distinct from 'visita-images'
  or (select app_private.current_worker_role()) in ('admin', 'administrative')
);
