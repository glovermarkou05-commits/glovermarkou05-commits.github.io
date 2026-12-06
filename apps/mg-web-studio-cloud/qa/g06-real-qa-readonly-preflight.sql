-- G06 / MG WEB STUDIO AUTH QA only
-- Date: 2026-12-06, project ref: tbfhiqkivsoeuudlpkgi
-- READ ONLY. Run only in the intended private QA project with an authorized
-- read-only session/SQL editor. Never execute against production.
-- No secret values, user identities, emails, access tokens or row contents.
SELECT current_database() AS database_name,
       current_setting('server_version') AS pg_version,
       pg_is_in_recovery() AS in_recovery;

SELECT
  (SELECT count(*) FROM auth.users) AS auth_user_count,
  (SELECT count(*) FROM auth.sessions) AS auth_session_count,
  (SELECT count(*) FROM auth.mfa_factors) AS mfa_factor_count,
  (SELECT count(*) FROM auth.mfa_challenges) AS mfa_challenge_count;

SELECT n.nspname AS schema_name,
       c.relname AS table_name,
       c.relrowsecurity AS rls_enabled,
       c.relforcerowsecurity AS force_rls,
       (SELECT count(*) FROM pg_policy AS p WHERE p.polrelid=c.oid) AS policy_count
FROM pg_class AS c
JOIN pg_namespace AS n ON n.oid=c.relnamespace
WHERE n.nspname IN ('mg_qa_mfa_receipts','mg_qa_mfa_challenges')
  AND c.relkind IN ('r','p')
ORDER BY n.nspname,c.relname;

SELECT rolname,rolcanlogin,rolsuper,rolbypassrls
FROM pg_roles
WHERE rolname IN ('mg_qa_mfa_challenge_journal',
                  'mg_qa_mfa_receipt_issuer',
                  'mg_qa_mfa_receipt_reader')
ORDER BY rolname;

SELECT grantee,table_schema,table_name,privilege_type,
       count(*) AS granted_column_count
FROM information_schema.column_privileges
WHERE table_schema IN ('mg_qa_mfa_receipts','mg_qa_mfa_challenges')
  AND grantee IN ('mg_qa_mfa_challenge_journal',
                  'mg_qa_mfa_receipt_issuer',
                  'mg_qa_mfa_receipt_reader')
GROUP BY grantee,table_schema,table_name,privilege_type
ORDER BY grantee,table_schema,table_name,privilege_type;

SELECT c.relname AS auth_table,c.relrowsecurity AS rls_enabled,
       (SELECT count(*) FROM pg_policy p WHERE p.polrelid=c.oid) AS policy_count
FROM pg_class c
JOIN pg_namespace n ON n.oid=c.relnamespace
WHERE n.nspname='auth'
  AND c.relname IN ('users','sessions','mfa_factors','mfa_challenges')
ORDER BY c.relname;

SELECT (SELECT count(*) FROM mg_qa_mfa_receipts.verified_mfa_events) AS historical_receipts,
       (SELECT count(*) FROM mg_qa_mfa_challenges.challenge_journal) AS historical_challenges;
