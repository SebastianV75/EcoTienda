-- Reverts supabase/migrations/20261222110000_block_zero_sales.sql.
-- It removes only the triggers and functions that migration added and touches no data.
-- The app keeps blocking $0 sales; a direct API call can close them again.

drop trigger if exists trg_trabajo_sale_stage_block_zero on public.trabajo_sale_stage;
drop trigger if exists trg_trabajos_block_zero_sale on public.trabajos;
drop function if exists app_private.check_closed_sale_stage();
drop function if exists app_private.check_closed_trabajo_sale();
drop function if exists app_private.require_positive_sale_quotation(uuid);
drop function if exists app_private.is_positive_amount(numeric);
