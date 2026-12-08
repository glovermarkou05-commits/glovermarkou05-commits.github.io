-- G31 DISPOSABLE PG17 LAB ONLY. NOT A HOSTED SUPABASE MIGRATION.
-- Builds on G20 + G21 + G23 throwaway fixtures; no real Auth, no real users.
-- Removes direct maintainer INSERT on audit and routes only table-trigger
-- writes through a narrowly privileged NOLOGIN NOBYPASSRLS function owner.
-- WARNING: uses SECURITY DEFINER in a PRIVATE schema with a narrow writer.
-- Independent DBA/Security review is REQUIRED before ANY hosted migration.
-- This prevents DIRECT SQL audit INSERT by the maintainer in this lab;
-- it does NOT establish source provenance, admin-independent WORM, MFA or GO.
BEGIN;

CREATE ROLE mg_qa_owner_audit_writer NOLOGIN NOSUPERUSER NOCREATEDB
  NOCREATEROLE NOINHERIT NOBYPASSRLS NOREPLICATION;

GRANT USAGE ON SCHEMA mg_qa_owner_permissions TO mg_qa_owner_audit_writer;
REVOKE INSERT ON mg_qa_owner_permissions.owner_change_audit
  FROM mg_qa_owner_maintainer;
DROP POLICY owner_maintainer_audit_insert
  ON mg_qa_owner_permissions.owner_change_audit;
GRANT INSERT ON mg_qa_owner_permissions.owner_change_audit
  TO mg_qa_owner_audit_writer;

-- Narrow audit INSERT policy for security-definer owner, enforced by FORCE RLS.
-- session_user reflects the database LOGIN identity. In CI the "postgres"
-- administrator uses SET ROLE for a fictional maintainer, so this is NOT
-- a verified business-actor identity. Real login identity binding is pending.
CREATE POLICY owner_private_writer_audit_insert
  ON mg_qa_owner_permissions.owner_change_audit
  FOR INSERT TO mg_qa_owner_audit_writer
  WITH CHECK (database_actor = session_user::text);

CREATE OR REPLACE FUNCTION mg_qa_owner_permissions.record_owner_change()
RETURNS trigger
LANGUAGE plpgsql SECURITY DEFINER
SET search_path=pg_catalog,mg_qa_owner_permissions
AS $G31$
BEGIN
  IF TG_TABLE_SCHEMA <> 'mg_qa_owner_permissions'
     OR TG_TABLE_NAME <> 'site_owner_bindings'
     OR TG_OP NOT IN ('INSERT','UPDATE')
     OR pg_trigger_depth() < 1
  THEN
    RAISE EXCEPTION 'G31_OWNER_TRIGGER_INVALID_ORIGIN';
  END IF;

  IF TG_OP='UPDATE' THEN
    IF NEW.subject IS DISTINCT FROM OLD.subject
       OR NEW.organization_id IS DISTINCT FROM OLD.organization_id
       OR NEW.site_id IS DISTINCT FROM OLD.site_id
       OR NEW.created_at IS DISTINCT FROM OLD.created_at
       OR NEW."role" IS DISTINCT FROM OLD."role"
    THEN
      RAISE EXCEPTION 'G23_OWNER_IDENTITY_OR_CREATION_IMMUTABLE';
    END IF;
    IF OLD.revoked_at IS NOT NULL AND (
         NEW.revoked_at IS DISTINCT FROM OLD.revoked_at
         OR NEW.active IS DISTINCT FROM OLD.active
         OR NEW.allowed_actions IS DISTINCT FROM OLD.allowed_actions
         OR NEW.not_before IS DISTINCT FROM OLD.not_before
         OR NEW.not_after IS DISTINCT FROM OLD.not_after
       )
    THEN
      RAISE EXCEPTION 'G23_REVOKED_OWNER_IMMUTABLE';
    END IF;
    IF OLD.revoked_at IS NOT NULL
       AND (NEW.revoked_at IS NULL OR NEW.active IS TRUE)
    THEN
      RAISE EXCEPTION 'G23_REVOKED_OWNER_CANNOT_REACTIVATE';
    END IF;
  END IF;

  -- Caller cannot supply any audit row directly. The privileged writer
  -- may ONLY insert this exact old/new delta from trigger context.
  IF TG_OP='INSERT' THEN
    INSERT INTO mg_qa_owner_permissions.owner_change_audit
      (subject,organization_id,site_id,database_actor,operation,
       old_active,new_active,old_revoked_at,new_revoked_at,
       old_allowed_actions,new_allowed_actions,
       old_not_before,new_not_before,old_not_after,new_not_after,
       old_subject,old_organization_id,old_site_id)
    VALUES
      (NEW.subject,NEW.organization_id,NEW.site_id,session_user::text,
       'INSERT',NULL,NEW.active,NULL,NEW.revoked_at,
       NULL,NEW.allowed_actions,
       NULL,NEW.not_before,NULL,NEW.not_after,
       NULL,NULL,NULL);
  ELSE
    INSERT INTO mg_qa_owner_permissions.owner_change_audit
      (subject,organization_id,site_id,database_actor,operation,
       old_active,new_active,old_revoked_at,new_revoked_at,
       old_allowed_actions,new_allowed_actions,
       old_not_before,new_not_before,old_not_after,new_not_after,
       old_subject,old_organization_id,old_site_id)
    VALUES
      (NEW.subject,NEW.organization_id,NEW.site_id,session_user::text,
       'UPDATE',OLD.active,NEW.active,OLD.revoked_at,NEW.revoked_at,
       OLD.allowed_actions,NEW.allowed_actions,
       OLD.not_before,NEW.not_before,OLD.not_after,NEW.not_after,
       OLD.subject,OLD.organization_id,OLD.site_id);
  END IF;
  RETURN NEW;
END;
$G31$;

-- SECURITY DEFINER is not permitted to be publicly invokable.
REVOKE ALL ON FUNCTION mg_qa_owner_permissions.record_owner_change()
  FROM PUBLIC, anon, authenticated, service_role,
       mg_qa_owner_reader, mg_qa_owner_maintainer;

-- Keep this role as the ONLY function owner and audit writer, with no
-- privileges on site_owner_bindings and no ability to login.
ALTER FUNCTION mg_qa_owner_permissions.record_owner_change()
  OWNER TO mg_qa_owner_audit_writer;

COMMENT ON FUNCTION mg_qa_owner_permissions.record_owner_change() IS
 'G31 PG17 disposable-only private narrowly scoped SECURITY DEFINER trigger; DBA review required, no hosted deployment.';
COMMIT;
