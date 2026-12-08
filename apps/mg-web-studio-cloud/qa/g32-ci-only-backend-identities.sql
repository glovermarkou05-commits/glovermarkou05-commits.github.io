-- G32 disposable PostgreSQL 17 ONLY. Never run on hosted Supabase or production.
-- Static synthetic passwords are used only inside the GitHub Actions throwaway container.
-- These fictional roles DO NOT represent an actual Supabase Auth user/session.
BEGIN;
CREATE ROLE mg_g32_backend_ci LOGIN NOSUPERUSER NOCREATEDB NOCREATEROLE
  NOINHERIT NOBYPASSRLS NOREPLICATION PASSWORD 'g32-ci-backend-only';
CREATE ROLE mg_g32_untrusted_ci LOGIN NOSUPERUSER NOCREATEDB NOCREATEROLE
  NOINHERIT NOBYPASSRLS NOREPLICATION PASSWORD 'g32-ci-untrusted-only';
GRANT CONNECT ON DATABASE postgres TO mg_g32_backend_ci, mg_g32_untrusted_ci;
GRANT mg_qa_owner_maintainer TO mg_g32_backend_ci WITH INHERIT FALSE, SET TRUE;
-- Intentionally do NOT GRANT audit-writer, owner-reader or maintainer to untrusted CI role.
COMMIT;
