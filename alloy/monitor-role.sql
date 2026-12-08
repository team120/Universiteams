-- Creates or updates `monitor`, the role Alloy's Postgres exporter signs in as.
-- pg_monitor lets it read the server's statistics and settings, and no table.
-- deploy.yml runs it after each deploy, and `make obs` locally, through psql as the
-- superuser. Both send `\set monitor_password '<password>'` on psql's input first, so the
-- password is in no command line and not in this file. Safe to rerun.

-- A failed statement is logged with its text, which here holds the password, and the
-- logs are shipped. These keep it out of the server log, for this session only.
SET log_min_error_statement = panic;
SET log_statement = none;
-- On a rerun, GRANT notes that monitor is already a member.
SET client_min_messages = warning;

SELECT 'CREATE ROLE monitor'
WHERE NOT EXISTS (SELECT FROM pg_roles WHERE rolname = 'monitor')\gexec

ALTER ROLE monitor WITH LOGIN PASSWORD :'monitor_password';
GRANT pg_monitor TO monitor;
