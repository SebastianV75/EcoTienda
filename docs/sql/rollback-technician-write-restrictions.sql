-- Reverts supabase/migrations/20261222090000_restrict_technician_writes.sql.
-- It removes only the policies and functions that migration added and touches no
-- data. After running it, technicians can again change any work that is not archived.

do $$
declare
  v_policy record;
begin
  for v_policy in
    select schemaname, tablename, policyname
    from pg_policies
    where permissive = 'RESTRICTIVE'
      and (
        (schemaname = 'public' and policyname in (
          'only office can insert',
          'only office can update',
          'only office can delete',
          'technicians only insert their visit quotation',
          'technicians only delete their empty visit quotation',
          'technicians only fill their visit quotation'
        ))
        or (schemaname = 'storage' and tablename = 'objects' and policyname in (
          'technicians only upload files of their visits',
          'only office can update visit files',
          'only office can delete visit files'
        ))
      )
  loop
    execute format(
      'drop policy %I on %I.%I',
      v_policy.policyname, v_policy.schemaname, v_policy.tablename
    );
  end loop;
end $$;

drop function if exists app_private.technician_can_upload_visit_file(text);
drop function if exists app_private.technician_can_fill_quotation(uuid);
drop function if exists app_private.technician_can_quote_visit(uuid);
drop function if exists app_private.technician_can_capture_visit(uuid);
