-- Idempotent database bootstrap for CodeVista Gateway PostgreSQL instance.
-- Executed automatically by postgres:16-alpine entrypoint on first start,
-- and safe to re-run manually via `psql -v ON_ERROR_STOP=1`.

SELECT 'CREATE DATABASE litellm'
WHERE NOT EXISTS (SELECT FROM pg_database WHERE datname = 'litellm')\gexec

SELECT 'CREATE DATABASE codevista_broker'
WHERE NOT EXISTS (SELECT FROM pg_database WHERE datname = 'codevista_broker')\gexec

SELECT 'CREATE DATABASE langfuse'
WHERE NOT EXISTS (SELECT FROM pg_database WHERE datname = 'langfuse')\gexec
