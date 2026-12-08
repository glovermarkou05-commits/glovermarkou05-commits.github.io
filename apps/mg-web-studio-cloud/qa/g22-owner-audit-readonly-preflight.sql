-- G22 read-only inventory for MG WEB STUDIO AUTH QA. NO INSTALL OR WRITES.
-- May also be run on disposable CI PostgreSQL 17 to evidence G21 gaps.
-- Counts catalog metadata only. No auth.users, tokens, emails or MFA secrets.
SELECT
  current_database() AS database_name,
  pg_is_in_recovery() AS replica,
  EXISTS(SELECT 1 FROM pg_namespace
         WHERE nspname='mg_qa_owner_permissions') AS owner_schema_present,
  EXISTS(SELECT 1 FROM pg_roles
         WHERE rolname='mg_qa_owner_reader') AS reader_role_present,
  EXISTS(SELECT 1 FROM pg_roles
         WHERE rolname='mg_qa_owner_maintainer') AS maintainer_role_present,
  EXISTS(SELECT 1
         FROM pg_class c JOIN pg_namespace n ON n.oid=c.relnamespace
         WHERE n.nspname='mg_qa_owner_permissions'
           AND c.relname='site_owner_bindings' AND c.relkind IN ('r','p')
           AND c.relrowsecurity AND c.relforcerowsecurity)
    AS private_bindings_rls_forced,
  EXISTS(SELECT 1
         FROM pg_class c JOIN pg_namespace n ON n.oid=c.relnamespace
         WHERE n.nspname='mg_qa_owner_permissions'
           AND c.relname='owner_change_audit' AND c.relkind IN ('r','p')
           AND c.relrowsecurity AND c.relforcerowsecurity)
    AS private_audit_rls_forced,
  (SELECT COUNT(*)::int FROM information_schema.columns
     WHERE table_schema='mg_qa_owner_permissions'
       AND table_name='owner_change_audit'
       AND column_name IN (
        'old_allowed_actions','new_allowed_actions',
        'old_not_before','new_not_before',
        'old_not_after','new_not_after',
        'old_subject','old_organization_id','old_site_id'
       )) AS audit_privilege_delta_fields_present,
  (SELECT COUNT(*)::int FROM pg_proc p
     JOIN pg_namespace n ON n.oid=p.pronamespace
     WHERE n.nspname='mg_qa_owner_permissions'
       AND p.prosecdef=true) AS owner_schema_security_definer_functions;
