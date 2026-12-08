-- G20 — NON-DEPLOYABLE PROPOSAL. NEVER execute on hosted Supabase QA or PROD.
-- Intended ONLY for disposable PostgreSQL 17 in isolated GitHub Actions CI.
-- Future hosted Supabase migration requires separate CLI generation, DBA review,
-- owner-lifecycle audit, explicit authorization and no destructive installation.
-- The G19 reader role/contract currently have NO real hosted implementation.
BEGIN;
CREATE ROLE mg_qa_owner_reader
  LOGIN NOSUPERUSER NOCREATEDB NOCREATEROLE NOINHERIT
  NOBYPASSRLS NOREPLICATION PASSWORD NULL;

CREATE SCHEMA mg_qa_owner_permissions;
REVOKE ALL ON SCHEMA mg_qa_owner_permissions FROM PUBLIC;
REVOKE ALL ON SCHEMA mg_qa_owner_permissions
  FROM anon, authenticated, service_role;

CREATE TABLE mg_qa_owner_permissions.site_owner_bindings (
  subject uuid NOT NULL,
  organization_id uuid NOT NULL,
  site_id uuid NOT NULL,
  "role" text NOT NULL DEFAULT 'OWNER',
  allowed_actions text[] NOT NULL,
  active boolean NOT NULL DEFAULT false,
  not_before timestamptz NOT NULL DEFAULT statement_timestamp(),
  not_after timestamptz,
  revoked_at timestamptz,
  created_at timestamptz NOT NULL DEFAULT statement_timestamp(),
  CONSTRAINT owner_binding_unique PRIMARY KEY
    (subject,organization_id,site_id),
  CONSTRAINT role_is_owner_only CHECK ("role"='OWNER'),
  CONSTRAINT allowed_actions_whitelist CHECK (
    cardinality(allowed_actions) BETWEEN 1 AND 3
    AND allowed_actions <@ ARRAY['publish','members','billing']::text[]
    AND array_position(allowed_actions,NULL::text) IS NULL
    AND cardinality(array_positions(allowed_actions,'publish')) <= 1
    AND cardinality(array_positions(allowed_actions,'members')) <= 1
    AND cardinality(array_positions(allowed_actions,'billing')) <= 1
  ),
  CONSTRAINT valid_owner_window CHECK
    (not_after IS NULL OR not_after > not_before),
  CONSTRAINT revoked_owner_not_active CHECK
    (revoked_at IS NULL OR active IS FALSE)
);

-- Force RLS even for a non-bypass table owner.
ALTER TABLE mg_qa_owner_permissions.site_owner_bindings
  ENABLE ROW LEVEL SECURITY;
ALTER TABLE mg_qa_owner_permissions.site_owner_bindings
  FORCE ROW LEVEL SECURITY;

-- Reader may only see live, unrevoked memberships. The backend must also
-- parameterize subject + organization_id + site_id + action; RLS alone is
-- not proof of a live MFA session nor transactionally coordinated revocation.
CREATE POLICY owner_reader_live_bindings
  ON mg_qa_owner_permissions.site_owner_bindings
  FOR SELECT TO mg_qa_owner_reader
  USING (
    "role"='OWNER' AND active IS TRUE
    AND revoked_at IS NULL
    AND not_before <= statement_timestamp()
    AND (not_after IS NULL OR not_after > statement_timestamp())
  );

REVOKE ALL ON mg_qa_owner_permissions.site_owner_bindings FROM PUBLIC;
REVOKE ALL ON mg_qa_owner_permissions.site_owner_bindings
  FROM anon, authenticated, service_role;

-- The reader receives only the columns needed by the existing G19 SELECT.
GRANT USAGE ON SCHEMA mg_qa_owner_permissions TO mg_qa_owner_reader;
GRANT SELECT (subject,organization_id,site_id,"role",allowed_actions,
  active,revoked_at,not_before,not_after)
  ON mg_qa_owner_permissions.site_owner_bindings TO mg_qa_owner_reader;

COMMENT ON TABLE mg_qa_owner_permissions.site_owner_bindings IS
  'G20 disposable PG17 fixture only. No real OWNER membership is provisioned.';
COMMIT;
