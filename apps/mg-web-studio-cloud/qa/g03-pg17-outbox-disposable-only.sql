-- G03 synthetic lab only. Applied ONLY to disposable PG17 by CI.
-- No production/Supabase/auth.* tables or real recipient data.
BEGIN;
CREATE SCHEMA mg_g03_qa;
REVOKE ALL ON SCHEMA mg_g03_qa FROM PUBLIC;
CREATE TABLE mg_g03_qa.incident(
 window_index integer NOT NULL CHECK (window_index BETWEEN 0 AND 100000000),
 signal text NOT NULL CHECK (signal IN ('A1','A2')),
 severity text NOT NULL CHECK ((signal='A1' AND severity='HIGH') OR (signal='A2' AND severity='MEDIUM')),
 created_at timestamptz NOT NULL DEFAULT clock_timestamp(),
 PRIMARY KEY(window_index,signal)
);
CREATE TABLE mg_g03_qa.outbox(
 window_index integer NOT NULL,
 signal text NOT NULL,
 channel text NOT NULL CHECK (channel IN ('WHATSAPP_BUSINESS_PLATFORM','TRANSACTIONAL_EMAIL')),
 state text NOT NULL DEFAULT 'QUEUED_SIMULATED'
  CHECK (state IN ('QUEUED_SIMULATED','LEASED_SIMULATED','ACCEPTED_SIMULATED','TERMINAL_SIMULATED')),
 attempt_count integer NOT NULL DEFAULT 0 CHECK (attempt_count BETWEEN 0 AND 3),
 claim_token uuid,
 lease_until timestamptz,
 created_at timestamptz NOT NULL DEFAULT clock_timestamp(),
 PRIMARY KEY(window_index,signal,channel),
 FOREIGN KEY(window_index,signal) REFERENCES mg_g03_qa.incident(window_index,signal),
 CONSTRAINT g03_lease_consistency CHECK (
  (state='LEASED_SIMULATED' AND claim_token IS NOT NULL AND lease_until IS NOT NULL)
  OR (state<>'LEASED_SIMULATED' AND claim_token IS NULL AND lease_until IS NULL))
);
CREATE ROLE mg_g03_qa_operator LOGIN NOINHERIT NOSUPERUSER NOCREATEDB NOCREATEROLE NOREPLICATION NOBYPASSRLS
 PASSWORD 'g03-disposable-operator-not-secret';
GRANT USAGE ON SCHEMA mg_g03_qa TO mg_g03_qa_operator;
GRANT SELECT, INSERT ON mg_g03_qa.incident TO mg_g03_qa_operator;
GRANT SELECT, INSERT, UPDATE ON mg_g03_qa.outbox TO mg_g03_qa_operator;
COMMIT;
