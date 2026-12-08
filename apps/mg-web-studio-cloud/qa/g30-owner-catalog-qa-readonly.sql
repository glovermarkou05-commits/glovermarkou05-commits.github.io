-- G30: SELECT-ONLY catalog inventory for AUTH QA; NO DDL OR DATA WRITES.
-- Zero auth.users/identities/metadata row data; no keys, hashes, email or TOTP values.
-- Execute only after verifying project reference and requesting read-only inventory.
SELECT
  current_database()::text AS db,
  pg_is_in_recovery() AS replica,
  EXISTS (SELECT 1 FROM pg_namespace WHERE nspname='mg_qa_owner_permissions') AS owner_schema_installed,
  EXISTS (SELECT 1 FROM pg_roles WHERE rolname='mg_qa_owner_reader') AS owner_reader_installed,
  EXISTS (SELECT 1 FROM pg_roles WHERE rolname='mg_qa_owner_maintainer') AS owner_maintainer_installed,
  (SELECT count(*)::int FROM pg_class c JOIN pg_namespace n ON n.oid=c.relnamespace
   WHERE n.nspname='mg_qa_owner_permissions' AND c.relname IN ('site_owner_bindings','owner_change_audit') AND c.relkind='r') AS owner_tables_present,
  (SELECT count(*)::int FROM pg_class c JOIN pg_namespace n ON n.oid=c.relnamespace
   WHERE n.nspname='mg_qa_owner_permissions' AND c.relname IN ('site_owner_bindings','owner_change_audit') AND c.relrowsecurity AND c.relforcerowsecurity) AS owner_tables_forced_rls,
  (SELECT count(*)::int FROM pg_proc p JOIN pg_namespace n ON n.oid=p.pronamespace
   WHERE n.nspname='mg_qa_owner_permissions' AND p.prosecdef) AS owner_security_definer_functions,
  (SELECT count(*)::int FROM information_schema.columns
   WHERE table_schema='mg_qa_owner_permissions' AND table_name='owner_change_audit'
   AND column_name IN ('old_allowed_actions','new_allowed_actions','old_not_before','new_not_before','old_not_after','new_not_after','old_subject','old_organization_id','old_site_id')) AS audit_delta_fields_present;
