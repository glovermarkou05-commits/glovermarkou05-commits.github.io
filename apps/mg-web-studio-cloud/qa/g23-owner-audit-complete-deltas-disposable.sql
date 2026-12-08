-- G23 NON-DEPLOYABLE / DISPOSABLE POSTGRES 17 ONLY.
-- Never use against hosted Supabase QA or production.
-- Requires G20+G21 already installed in isolated throwaway lab.
-- Does not make G21 internal audit independently trustworthy.
BEGIN;

ALTER TABLE mg_qa_owner_permissions.owner_change_audit
  ADD COLUMN old_allowed_actions text[],
  ADD COLUMN new_allowed_actions text[],
  ADD COLUMN old_not_before timestamptz,
  ADD COLUMN new_not_before timestamptz,
  ADD COLUMN old_not_after timestamptz,
  ADD COLUMN new_not_after timestamptz,
  ADD COLUMN old_subject uuid,
  ADD COLUMN old_organization_id uuid,
  ADD COLUMN old_site_id uuid;

-- Security remains INVOKER (not DEFINER), and no new GRANTs are added.
-- The same lab maintainer may INSERT into audit due to G21's trigger model:
-- this proposal fixes delta coverage, not the independent provenance gap.
CREATE OR REPLACE FUNCTION mg_qa_owner_permissions.record_owner_change()
RETURNS trigger
LANGUAGE plpgsql SECURITY INVOKER
SET search_path=pg_catalog,mg_qa_owner_permissions
AS $G23$
BEGIN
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

  IF TG_OP='INSERT' THEN
    INSERT INTO mg_qa_owner_permissions.owner_change_audit
      (subject,organization_id,site_id,database_actor,operation,
       old_active,new_active,old_revoked_at,new_revoked_at,
       old_allowed_actions,new_allowed_actions,
       old_not_before,new_not_before,old_not_after,new_not_after,
       old_subject,old_organization_id,old_site_id)
    VALUES
      (NEW.subject,NEW.organization_id,NEW.site_id,current_user::text,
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
      (NEW.subject,NEW.organization_id,NEW.site_id,current_user::text,
       'UPDATE',OLD.active,NEW.active,OLD.revoked_at,NEW.revoked_at,
       OLD.allowed_actions,NEW.allowed_actions,
       OLD.not_before,NEW.not_before,OLD.not_after,NEW.not_after,
       OLD.subject,OLD.organization_id,OLD.site_id);
  END IF;
  RETURN NEW;
END;
$G23$;

COMMENT ON TABLE mg_qa_owner_permissions.owner_change_audit IS
 'G23 disposable lab: complete action/validity deltas and identity snapshots, but NOT tamper proof or externally witnessed.';

COMMIT;
