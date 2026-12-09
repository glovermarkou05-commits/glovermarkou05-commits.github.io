\set ON_ERROR_STOP on

DO $guard$
BEGIN
  IF current_database() <> 'g33_disposable' OR
     session_user <> 'g33_fixture' OR
     inet_server_addr() IS NOT NULL OR
     current_setting('server_version_num')::int / 10000 <> 17 THEN
    RAISE EXCEPTION 'G33 requires the disposable PostgreSQL 17 fixture over a local socket';
  END IF;
END
$guard$;

-- Shared only by the sessions of this disposable CI database.
CREATE SCHEMA g33_owner_lab;
SET search_path = g33_owner_lab, pg_catalog;

CREATE TABLE fixture_owner (
  subject text PRIMARY KEY,
  version integer NOT NULL,
  active boolean NOT NULL
);
CREATE TABLE fixture_receipts (
  event_id text PRIMARY KEY,
  request_id text NOT NULL UNIQUE
);
CREATE TABLE fixture_audit (
  request_id text PRIMARY KEY REFERENCES fixture_receipts (request_id),
  subject text NOT NULL REFERENCES fixture_owner (subject),
  old_version integer NOT NULL,
  new_version integer NOT NULL,
  old_active boolean NOT NULL,
  new_active boolean NOT NULL,
  detail text NOT NULL
);
INSERT INTO fixture_owner VALUES ('synthetic-subject', 0, false);

-- Synthetic transaction fixture. Signature, session and MFA are exercised in
-- the separate offline simulator. This function has no application callers.
CREATE FUNCTION g33_owner_lab.apply_fixture_change(
  event_key text, request_key text, expected_version integer,
  new_active boolean, audit_detail text
) RETURNS boolean
LANGUAGE plpgsql
SET search_path = pg_catalog, g33_owner_lab
AS $function$
DECLARE
  previous g33_owner_lab.fixture_owner%ROWTYPE;
BEGIN
  SELECT * INTO STRICT previous
  FROM g33_owner_lab.fixture_owner
  WHERE subject = 'synthetic-subject'
  FOR UPDATE;

  IF previous.version IS DISTINCT FROM expected_version THEN
    RETURN false;
  END IF;

  INSERT INTO g33_owner_lab.fixture_receipts (event_id, request_id)
  VALUES (event_key, request_key)
  ON CONFLICT DO NOTHING;
  IF NOT FOUND THEN
    RETURN false;
  END IF;

  UPDATE g33_owner_lab.fixture_owner AS binding
  SET version = previous.version + 1, active = new_active
  WHERE binding.subject = previous.subject;

  INSERT INTO g33_owner_lab.fixture_audit (
    request_id, subject, old_version, new_version, old_active, new_active, detail
  ) VALUES (
    request_key, previous.subject, previous.version, previous.version + 1,
    previous.active, new_active, audit_detail
  );
  RETURN true;
END
$function$;

CREATE FUNCTION g33_owner_lab.require_fixture(result boolean, check_name text)
RETURNS void LANGUAGE plpgsql AS $assertion$
BEGIN
  IF result IS DISTINCT FROM true THEN
    RAISE EXCEPTION 'G33 fixture assertion failed: %', check_name;
  END IF;
END
$assertion$;

BEGIN;
SELECT g33_owner_lab.require_fixture(
  g33_owner_lab.apply_fixture_change('event-1', 'request-1', 0, true, 'grant'),
  'first change accepted'
);
COMMIT;

DO $commit_check$
BEGIN
  PERFORM g33_owner_lab.require_fixture(
    (SELECT version = 1 AND active FROM fixture_owner) AND
    (SELECT count(*) = 1 FROM fixture_receipts WHERE event_id = 'event-1' AND request_id = 'request-1') AND
    (SELECT count(*) = 1 FROM fixture_audit
     WHERE request_id = 'request-1' AND old_version = 0 AND new_version = 1
       AND NOT old_active AND new_active),
    'confirmed change, receipt and audit values'
  );
  RAISE NOTICE 'G33 PG17 PASS 1/6 confirmed change, receipt and audit';
END
$commit_check$;

DO $denial_check$
BEGIN
  PERFORM g33_owner_lab.require_fixture(
    NOT g33_owner_lab.apply_fixture_change('event-1', 'request-2', 1, false, 'revoke') AND
    NOT g33_owner_lab.apply_fixture_change('event-2', 'request-1', 1, false, 'revoke') AND
    (SELECT count(*) = 1 FROM fixture_receipts),
    'both unique identifiers reject repetitions'
  );
  RAISE NOTICE 'G33 PG17 PASS 2/6 duplicate event and duplicate request';
  PERFORM g33_owner_lab.require_fixture(
    NOT g33_owner_lab.apply_fixture_change('event-2', 'request-2', 0, false, 'revoke') AND
    (SELECT version = 1 AND active FROM fixture_owner) AND
    (SELECT count(*) = 1 FROM fixture_audit),
    'stale version has no effect'
  );
  RAISE NOTICE 'G33 PG17 PASS 3/6 stale version denied';
END
$denial_check$;

DO $audit_failure$
DECLARE
  failed_table text;
  failed_column text;
BEGIN
  BEGIN
    PERFORM g33_owner_lab.apply_fixture_change('event-2', 'request-2', 1, false, NULL);
    RAISE EXCEPTION 'expected audit constraint failure';
  EXCEPTION WHEN not_null_violation THEN
    GET STACKED DIAGNOSTICS failed_table = TABLE_NAME, failed_column = COLUMN_NAME;
    PERFORM g33_owner_lab.require_fixture(
      failed_table = 'fixture_audit' AND failed_column = 'detail',
      'expected audit constraint failed'
    );
  END;
  PERFORM g33_owner_lab.require_fixture(
    (SELECT version = 1 AND active FROM fixture_owner) AND
    (SELECT count(*) = 1 FROM fixture_receipts) AND
    (SELECT count(*) = 1 FROM fixture_audit),
    'audit failure leaves no partial write'
  );
  RAISE NOTICE 'G33 PG17 PASS 4/6 audit failure reverses receipt and change';
END
$audit_failure$;

BEGIN;
SELECT g33_owner_lab.require_fixture(
  g33_owner_lab.apply_fixture_change('event-2', 'request-2', 1, false, 'revoke'),
  'change accepted inside transaction'
);
ROLLBACK;

DO $rollback_check$
BEGIN
  PERFORM g33_owner_lab.require_fixture(
    (SELECT version = 1 AND active FROM fixture_owner) AND
    (SELECT count(*) = 1 FROM fixture_receipts) AND
    (SELECT count(*) = 1 FROM fixture_audit),
    'explicit rollback leaves all three records at prior state'
  );
  RAISE NOTICE 'G33 PG17 PASS 5/6 explicit rollback reverses all writes';
END
$rollback_check$;

BEGIN;
SELECT g33_owner_lab.require_fixture(
  g33_owner_lab.apply_fixture_change('event-2', 'request-2', 1, false, 'revoke'),
  'same request accepted after rollback'
);
COMMIT;

DO $retry_check$
BEGIN
  PERFORM g33_owner_lab.require_fixture(
    (SELECT version = 2 AND NOT active FROM fixture_owner) AND
    (SELECT count(*) = 2 FROM fixture_receipts) AND
    (SELECT count(*) = 2 FROM fixture_audit) AND
    (SELECT count(*) = 1 FROM fixture_audit
     WHERE request_id = 'request-2' AND old_version = 1 AND new_version = 2
       AND old_active AND NOT new_active),
    'one committed retry and preserved history'
  );
  RAISE NOTICE 'G33 PG17 PASS 6/6 retry commits and preserves history';
END
$retry_check$;
