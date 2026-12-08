-- G21 DISPOSABLE-ONLY REVIEW PROPOSAL.
-- Must never be run against hosted Supabase QA/production or real users.
-- Requires G20 disposable PostgreSQL17 schema and synthetic fixture setup.
BEGIN;
CREATE ROLE mg_qa_owner_maintainer
  LOGIN NOSUPERUSER NOCREATEDB NOCREATEROLE NOINHERIT
  NOBYPASSRLS NOREPLICATION PASSWORD NULL;

CREATE TABLE mg_qa_owner_permissions.owner_change_audit (
  change_id bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  subject uuid NOT NULL,
  organization_id uuid NOT NULL,
  site_id uuid NOT NULL,
  database_actor text NOT NULL,
  operation text NOT NULL
    CHECK(operation IN ('INSERT','UPDATE')),
  old_active boolean,
  new_active boolean NOT NULL,
  old_revoked_at timestamptz,
  new_revoked_at timestamptz,
  recorded_at timestamptz NOT NULL DEFAULT clock_timestamp()
);

ALTER TABLE mg_qa_owner_permissions.owner_change_audit
  ENABLE ROW LEVEL SECURITY;
ALTER TABLE mg_qa_owner_permissions.owner_change_audit
  FORCE ROW LEVEL SECURITY;

REVOKE ALL ON mg_qa_owner_permissions.owner_change_audit FROM PUBLIC;
REVOKE ALL ON mg_qa_owner_permissions.owner_change_audit
  FROM anon, authenticated, service_role, mg_qa_owner_reader;

GRANT USAGE ON SCHEMA mg_qa_owner_permissions TO mg_qa_owner_maintainer;
GRANT SELECT, INSERT, UPDATE
  ON mg_qa_owner_permissions.site_owner_bindings
  TO mg_qa_owner_maintainer;
-- Explicitly do NOT grant DELETE, TRUNCATE, schema CREATE or role membership.
GRANT INSERT ON mg_qa_owner_permissions.owner_change_audit
  TO mg_qa_owner_maintainer;

CREATE POLICY owner_maintainer_read
  ON mg_qa_owner_permissions.site_owner_bindings
  FOR SELECT TO mg_qa_owner_maintainer USING (true);

CREATE POLICY owner_maintainer_insert
  ON mg_qa_owner_permissions.site_owner_bindings
  FOR INSERT TO mg_qa_owner_maintainer WITH CHECK (
    "role"='OWNER' AND revoked_at IS NULL
  );

CREATE POLICY owner_maintainer_update
  ON mg_qa_owner_permissions.site_owner_bindings
  FOR UPDATE TO mg_qa_owner_maintainer
  USING (true)
  WITH CHECK ("role"='OWNER');

CREATE POLICY owner_maintainer_audit_insert
  ON mg_qa_owner_permissions.owner_change_audit
  FOR INSERT TO mg_qa_owner_maintainer
  WITH CHECK (database_actor=current_user::text);

-- SECURITY INVOKER, never SECURITY DEFINER.
-- Works only because the private maintenance role has INSERT audit access.
-- This also means a compromised maintainer can forge extra audit rows;
-- the audit is NOT tamper-proof, not a trusted independent attestation.
CREATE FUNCTION mg_qa_owner_permissions.record_owner_change()
RETURNS trigger
LANGUAGE plpgsql SECURITY INVOKER
SET search_path=pg_catalog,mg_qa_owner_permissions
AS $G21$
BEGIN
  IF TG_OP='UPDATE' AND OLD.revoked_at IS NOT NULL
     AND (NEW.revoked_at IS NULL OR NEW.active IS TRUE)
  THEN
    RAISE EXCEPTION 'G21_REVOKED_OWNER_CANNOT_BE_REACTIVATED';
  END IF;

  IF TG_OP='INSERT' THEN
    INSERT INTO mg_qa_owner_permissions.owner_change_audit
      (subject,organization_id,site_id,database_actor,operation,
       old_active,new_active,old_revoked_at,new_revoked_at)
    VALUES
      (NEW.subject,NEW.organization_id,NEW.site_id,current_user::text,
       'INSERT',NULL,NEW.active,NULL,NEW.revoked_at);
  ELSE
    INSERT INTO mg_qa_owner_permissions.owner_change_audit
      (subject,organization_id,site_id,database_actor,operation,
       old_active,new_active,old_revoked_at,new_revoked_at)
    VALUES
      (NEW.subject,NEW.organization_id,NEW.site_id,current_user::text,
       'UPDATE',OLD.active,NEW.active,OLD.revoked_at,NEW.revoked_at);
  END IF;
  RETURN NEW;
END;
$G21$;

REVOKE ALL ON FUNCTION mg_qa_owner_permissions.record_owner_change()
  FROM PUBLIC, anon, authenticated, service_role, mg_qa_owner_reader;
GRANT EXECUTE ON FUNCTION mg_qa_owner_permissions.record_owner_change()
  TO mg_qa_owner_maintainer;

CREATE TRIGGER g21_owner_change
  BEFORE INSERT OR UPDATE ON mg_qa_owner_permissions.site_owner_bindings
  FOR EACH ROW
  EXECUTE FUNCTION mg_qa_owner_permissions.record_owner_change();

COMMENT ON TABLE mg_qa_owner_permissions.owner_change_audit IS
  'G21 disposable lab: local append-only ACL audit, NOT immutable independent audit evidence.';
COMMIT;
