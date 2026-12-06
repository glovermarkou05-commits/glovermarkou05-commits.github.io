-- QA ONLY, disposable PG17 after g03-pg17-outbox-disposable-only.sql.
-- Never install into Supabase or production. No real identities or recipients.
BEGIN;
CREATE TABLE mg_g03_qa.owner_workflow (
 window_index integer NOT NULL,
 signal text NOT NULL,
 status text NOT NULL DEFAULT 'PENDIENTE_QA'
   CHECK (status IN ('PENDIENTE_QA','EN_REVISION_QA','RESUELTO_QA')),
 version integer NOT NULL DEFAULT 1 CHECK (version>=1),
 resolution_code text CHECK (resolution_code IN
   ('MITIGATED','FALSE_POSITIVE','CAPACITY_REVIEW','MANUAL_HANDOFF')),
 updated_at timestamptz NOT NULL DEFAULT clock_timestamp(),
 PRIMARY KEY(window_index,signal),
 FOREIGN KEY(window_index,signal) REFERENCES mg_g03_qa.incident(window_index,signal),
 CONSTRAINT g03_resolution_consistency CHECK (
   (status='RESUELTO_QA' AND resolution_code IS NOT NULL) OR
   (status<>'RESUELTO_QA' AND resolution_code IS NULL))
);
CREATE TABLE mg_g03_qa.owner_audit (
 seq bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
 window_index integer NOT NULL,
 signal text NOT NULL,
 action text NOT NULL CHECK (action IN ('REVISAR','RESOLVER','REABRIR')),
 version_after integer NOT NULL CHECK (version_after>=2),
 result_state text NOT NULL CHECK (result_state IN ('EN_REVISION_QA','RESUELTO_QA','PENDIENTE_QA')),
 resolution_code text CHECK (resolution_code IN
   ('MITIGATED','FALSE_POSITIVE','CAPACITY_REVIEW','MANUAL_HANDOFF')),
 at timestamptz NOT NULL DEFAULT clock_timestamp(),
 FOREIGN KEY(window_index,signal) REFERENCES mg_g03_qa.owner_workflow(window_index,signal)
);
CREATE ROLE mg_g03_qa_panel_owner LOGIN NOINHERIT NOSUPERUSER
 NOCREATEDB NOCREATEROLE NOREPLICATION NOBYPASSRLS
 PASSWORD 'g03-panel-fake-only-password';
GRANT USAGE ON SCHEMA mg_g03_qa TO mg_g03_qa_panel_owner;
GRANT SELECT ON mg_g03_qa.incident,mg_g03_qa.outbox,
 mg_g03_qa.owner_workflow,mg_g03_qa.owner_audit TO mg_g03_qa_panel_owner;
GRANT UPDATE(status,version,resolution_code,updated_at)
 ON mg_g03_qa.owner_workflow TO mg_g03_qa_panel_owner;
GRANT INSERT(window_index,signal,action,version_after,result_state,resolution_code)
 ON mg_g03_qa.owner_audit TO mg_g03_qa_panel_owner;
GRANT USAGE ON SEQUENCE mg_g03_qa.owner_audit_seq_seq TO mg_g03_qa_panel_owner;
COMMIT;
