-- Only admin may change the company data and the suppliers. The settings screen and
-- updateCompanySettingsAction already require that role, but the policies in
-- docs/quotations-schema.sql let any signed-in user write both tables through the API.
--
-- These policies are RESTRICTIVE: they are combined with AND to every permissive
-- policy, whatever its name, and never grant access by themselves. Reads do not
-- change: quotations and their PDF need them for every role.

do $$
declare
  v_table text;
begin
  foreach v_table in array array['company_settings', 'suppliers'] loop
    execute format('drop policy if exists "only admin can insert" on public.%I', v_table);
    execute format(
      'create policy "only admin can insert" on public.%I as restrictive for insert to authenticated
       with check ((select app_private.current_worker_role()) = ''admin'')',
      v_table
    );
    execute format('drop policy if exists "only admin can update" on public.%I', v_table);
    execute format(
      'create policy "only admin can update" on public.%I as restrictive for update to authenticated
       using ((select app_private.current_worker_role()) = ''admin'')
       with check ((select app_private.current_worker_role()) = ''admin'')',
      v_table
    );
    execute format('drop policy if exists "only admin can delete" on public.%I', v_table);
    execute format(
      'create policy "only admin can delete" on public.%I as restrictive for delete to authenticated
       using ((select app_private.current_worker_role()) = ''admin'')',
      v_table
    );
  end loop;
end $$;
