-- Creates or updates `grafana_read`, the role for reading production data from Grafana. It
-- reads only the columns granted below, and writes nothing.
-- deploy.yml runs it after each deploy (tasks/grafana-read-role.yml), through psql as the
-- superuser, and sends `\set grafana_read_password '<password>'` first, so the password is
-- in no command line and not in this file. CI runs it on the migrated schema
-- (.github/scripts/grafana-read-role-check.sh). Safe to rerun.
--
-- The grants protect the data, not the settings: a session can turn most of those off.
-- A new table or column stays unreadable until it's added here. Renaming or dropping a
-- column listed here needs a change here too. If any statement fails, nothing changes.

-- A failed statement is logged with its text, which here holds the password, and the
-- logs are shipped. These keep it out of the server log, for this session only.
SET log_min_error_statement = panic;
SET log_statement = none;
SET client_min_messages = warning;

BEGIN;
-- Fail instead of holding up the deploy behind another session's lock.
SET LOCAL lock_timeout = '10s';

SELECT 'CREATE ROLE grafana_read'
WHERE NOT EXISTS (SELECT FROM pg_roles WHERE rolname = 'grafana_read')\gexec

ALTER ROLE grafana_read WITH
    LOGIN NOSUPERUSER NOCREATEDB NOCREATEROLE NOREPLICATION NOBYPASSRLS
    CONNECTION LIMIT 3 PASSWORD :'grafana_read_password';

ALTER ROLE grafana_read RESET ALL;
-- Against accidents: a session can change these four.
ALTER ROLE grafana_read SET default_transaction_read_only = on;
ALTER ROLE grafana_read SET statement_timeout = '10s';
ALTER ROLE grafana_read SET lock_timeout = '1s';
ALTER ROLE grafana_read SET idle_in_transaction_session_timeout = '15s';
-- Only a superuser can change these two. The second logs every query the role runs.
ALTER ROLE grafana_read SET temp_file_limit = '256MB';
ALTER ROLE grafana_read SET log_statement = 'all';

-- Every role can create temporary tables and large objects by default, and so fill the
-- disk without any grant. The API signs in as the superuser, which these don't limit.
REVOKE TEMPORARY ON DATABASE :"DBNAME" FROM PUBLIC;
REVOKE EXECUTE ON FUNCTION lo_creat(integer), lo_create(oid), lo_from_bytea(oid, bytea) FROM PUBLIC;

-- The two revokes above hold only in this database, so keep the role out of the others. The
-- superuser still connects to them, and the monitor role uses only this one.
SELECT format('REVOKE CONNECT ON DATABASE %I FROM PUBLIC', datname)
FROM pg_database WHERE datname <> current_database() ORDER BY datname\gexec

-- Start from nothing, so a grant removed from this file, or added by hand, goes away.
REVOKE ALL ON ALL TABLES IN SCHEMA public FROM grafana_read;
REVOKE ALL ON SCHEMA public FROM grafana_read;
GRANT USAGE ON SCHEMA public TO grafana_read;

-- No emails, names, password hashes, session secrets or text written by users, except
-- project names, which are public.
GRANT SELECT (
    id, name, type, language, "creationDate", "endDate", "logicalDeleteDate",
    "userCount", "requestEnrollmentCount", "favoriteCount"
) ON project TO grafana_read;
GRANT SELECT (
    id, "userId", "projectId", "senderId", role, "requestState", "creationDate"
) ON enrollment TO grafana_read;
GRANT SELECT (
    id, "creationDate", "logicalDeleteDate", "isEmailVerified"
) ON "user" TO grafana_read;
GRANT SELECT (id, "timestamp", name) ON migrations TO grafana_read;
COMMIT;
