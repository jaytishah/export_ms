-- One-time local setup for Jahaaz on a native PostgreSQL (15+). Safe to run more than once.
-- Run as your Postgres admin user, for example:
--   & 'C:\Program Files\PostgreSQL\18\bin\psql.exe' -U postgres -d postgres -v ON_ERROR_STOP=1 -f infra/local/setup.sql
--
-- Creates two LOCAL DEVELOPMENT roles. The passwords below are dev-only values used by the app's defaults;
-- change them (and DATABASE_URL / SYS_DATABASE_URL) for any shared machine.
--   jahaaz      owns the databases, runs migrations, identity and the job/outbox relay. BYPASSRLS, not superuser.
--   jahaaz_app  what the API uses for tenant work. NO BYPASSRLS, so row-level security always applies.

SELECT 'CREATE ROLE jahaaz LOGIN PASSWORD ''jahaaz'' CREATEDB BYPASSRLS NOSUPERUSER'
WHERE NOT EXISTS (SELECT FROM pg_roles WHERE rolname = 'jahaaz')\gexec

SELECT 'CREATE ROLE jahaaz_app LOGIN PASSWORD ''jahaaz_app'' NOSUPERUSER NOBYPASSRLS NOCREATEDB NOCREATEROLE'
WHERE NOT EXISTS (SELECT FROM pg_roles WHERE rolname = 'jahaaz_app')\gexec

SELECT 'CREATE DATABASE jahaaz OWNER jahaaz'
WHERE NOT EXISTS (SELECT FROM pg_database WHERE datname = 'jahaaz')\gexec

SELECT 'CREATE DATABASE jahaaz_test OWNER jahaaz'
WHERE NOT EXISTS (SELECT FROM pg_database WHERE datname = 'jahaaz_test')\gexec

GRANT CONNECT ON DATABASE jahaaz, jahaaz_test TO jahaaz_app;
