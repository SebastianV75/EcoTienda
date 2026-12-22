-- Reverts supabase/migrations/20261222100000_restrict_company_data_writes.sql.
-- It removes only the policies that migration added and touches no data. After running
-- it, any signed-in user can again change the company data and the suppliers.

drop policy if exists "only admin can insert" on public.company_settings;
drop policy if exists "only admin can update" on public.company_settings;
drop policy if exists "only admin can delete" on public.company_settings;
drop policy if exists "only admin can insert" on public.suppliers;
drop policy if exists "only admin can update" on public.suppliers;
drop policy if exists "only admin can delete" on public.suppliers;
