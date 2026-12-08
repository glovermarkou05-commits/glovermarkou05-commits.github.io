-- G20 CI BOOTSTRAP. Only in GitHub Actions PostgreSQL service with throwaway database.
-- These simulate Supabase SQL role names; do NOT import to Supabase hosted.
CREATE ROLE anon NOLOGIN NOSUPERUSER NOBYPASSRLS;
CREATE ROLE authenticated NOLOGIN NOSUPERUSER NOBYPASSRLS;
CREATE ROLE service_role NOLOGIN NOSUPERUSER BYPASSRLS;
