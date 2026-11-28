-- Runs once when the Postgres volume is created.
-- `jahaaz` (POSTGRES_USER) owns schemas and runs migrations; it is a superuser in local dev.
-- `jahaaz_app` is what the API/worker use for tenant work: NO BYPASSRLS, so RLS always applies.
CREATE ROLE jahaaz_app LOGIN PASSWORD 'jahaaz_app' NOSUPERUSER NOBYPASSRLS NOCREATEDB NOCREATEROLE;
CREATE DATABASE jahaaz_test OWNER jahaaz;
GRANT CONNECT ON DATABASE jahaaz, jahaaz_test TO jahaaz_app;
