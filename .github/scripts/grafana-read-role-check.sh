#!/usr/bin/env bash
# Checks grafana_read, the role Grafana reads production's database with, on the stack that
# boot-check.sh leaves running: the production Postgres image and the schema the app's
# migrations just created. So a migration that renames or drops a granted column fails CI,
# not the deploy.
#
# It covers ansible/files/grafana-read-role.sql: what the role reads and can't, a rerun, a
# failed run, and that the revokes from PUBLIC don't break the monitor role, the backup, a
# restore (the commands of ansible/README.md) or the API. How deploy.yml runs the file is
# tested in ansible/tests/test_playbooks.py.
#
# Env: API_TAG and DATA_DIR, as for boot-check.sh.

set -euo pipefail

: "${API_TAG:?}" "${DATA_DIR:?}"
compose=(docker compose -p boot -f docker-compose.prod.yml)
role_sql=ansible/files/grafana-read-role.sql
password=grafana_read_check_password_0123456789
monitor_password=monitor_check_password_0123456789
scratch=grafana-read-role-check-restore
tmp=$(mktemp -d)

# A real question for production: which projects don't have exactly one leader.
leader_query=$(cat << 'SQL'
SELECT p.id, p.name,
       count(e.id) FILTER (WHERE e.role = 'Leader') AS active_leaders,
       count(e.id) FILTER (WHERE e.role = 'Admin')  AS active_admins
FROM project p
LEFT JOIN (
  enrollment e
  JOIN "user" u ON u.id = e."userId" AND u."logicalDeleteDate" IS NULL
) ON e."projectId" = p.id AND e."requestState" = 'Accepted'
WHERE p."logicalDeleteDate" IS NULL
GROUP BY p.id, p.name
HAVING count(e.id) FILTER (WHERE e.role = 'Leader') <> 1
ORDER BY active_leaders, p.id
SQL
)

cleanup() {
  docker rm --force --volumes "$scratch" > /dev/null 2>&1 || true
  rm -rf "$tmp"
}
trap cleanup EXIT

fail() {
  echo "::error::$1"
  exit 1
}

# Runs a command in the Postgres container, where $POSTGRES_USER is the superuser.
in_postgres() { "${compose[@]}" exec -T postgres sh -c "$1"; }

# Runs the SQL on stdin as the superuser.
admin() { in_postgres 'psql -X -q -At -v ON_ERROR_STOP=1 -U "$POSTGRES_USER" -d "$POSTGRES_DB"'; }

# Runs the SQL on stdin as a role. Through the service's name, because the image trusts
# connections from localhost without checking the password. $3 is the database, if another.
as_role() {
  "${compose[@]}" exec -T -e PGPASSWORD="$2" postgres \
    psql -X -q -At -v ON_ERROR_STOP=1 -h postgres -U "$1" -d "${3:-universiteams}"
}

# As deploy.yml sends it.
apply() { { printf "\\set grafana_read_password '%s'\n" "$password"; cat "$role_sql"; } | admin; }

# Every privilege and setting the file is about, to compare runs.
state() {
  admin << 'SQL'
SELECT rolcanlogin, rolsuper, rolcreatedb, rolcreaterole, rolreplication, rolbypassrls, rolconnlimit, rolconfig
  FROM pg_roles WHERE rolname = 'grafana_read';
SELECT 'database', datname, datacl FROM pg_database ORDER BY datname;
SELECT 'schema', nspacl FROM pg_namespace WHERE nspname = 'public';
SELECT 'function', oid::regprocedure, proacl FROM pg_proc
  WHERE oid IN ('lo_creat(integer)'::regprocedure, 'lo_create(oid)'::regprocedure, 'lo_from_bytea(oid, bytea)'::regprocedure)
  ORDER BY oid;
SELECT 'table', relname, relacl FROM pg_class
  WHERE relnamespace = 'public'::regnamespace AND relacl::text LIKE '%grafana_read%' ORDER BY relname;
SELECT 'column', attrelid::regclass, attname, attacl FROM pg_attribute
  WHERE attacl::text LIKE '%grafana_read%' AND NOT attisdropped ORDER BY attrelid::regclass::text, attname;
SQL
}

# The role must be refused, even after turning off its read-only default.
denied() {
  local out
  if out=$(printf 'SET default_transaction_read_only = off;\n%s;\n' "$1" | as_role grafana_read "$password" 2>&1); then
    fail "grafana_read could run: $1"
  fi
  [[ "$out" == *"permission denied"* ]] || fail "Expected \"permission denied\" for: $1. Got: $out"
  echo "Denied: $1"
}

{ printf "\\set monitor_password '%s'\n" "$monitor_password"; cat alloy/monitor-role.sql; } | admin

apply
state > "$tmp/first"
grep -q '^column|project|' "$tmp/first" || fail "The role has no grants."

echo "== A rerun, over a grant and a setting changed by hand, gives the same result"
admin <<< 'GRANT SELECT ON "user" TO grafana_read; ALTER ROLE grafana_read CONNECTION LIMIT 50; ALTER ROLE grafana_read SET work_mem = 65536;'
apply
state > "$tmp/second"
diff "$tmp/first" "$tmp/second" || fail "A second run left something different."

echo "== It signs in with its password only, and runs the leader query"
if as_role grafana_read wrong_password <<< 'SELECT 1' > /dev/null 2>&1; then
  fail "grafana_read signed in with a wrong password."
fi
as_role grafana_read "$password" <<< "$leader_query"
# Every seeded project has one leader, so compare the answer for all of them.
all_projects=${leader_query/<> 1/>= 0}
as_role grafana_read "$password" <<< "$all_projects" > "$tmp/as_role"
admin <<< "$all_projects" > "$tmp/as_admin"
[[ -s "$tmp/as_admin" ]] || fail "There are no projects to compare."
diff "$tmp/as_admin" "$tmp/as_role" || fail "The leader query answers something else to grafana_read."
echo "Same $(wc -l < "$tmp/as_role") projects as the superuser."

echo "== It reads nothing else, and writes nothing"
for column in email password '"firstName"' '"lastName"' '"refreshUserSecret"' '"systemRole"'; do
  denied "SELECT $column FROM \"user\""
done
denied 'SELECT * FROM "user"'
denied 'SELECT description FROM project'
denied 'SELECT "requesterMessage", "adminMessage" FROM enrollment'
admin <<< 'CREATE TABLE grafana_read_check (id integer)'
denied 'SELECT id FROM grafana_read_check'
admin <<< 'DROP TABLE grafana_read_check'
denied "UPDATE project SET name = name"
denied "DELETE FROM enrollment"
denied "INSERT INTO migrations (\"timestamp\", name) VALUES (1, 'x')"
denied 'CREATE TABLE t (id integer)'
denied 'CREATE TEMP TABLE t (id integer)'
denied "SELECT lo_from_bytea(0, 'x')"
denied 'SELECT lo_create(0)'
denied "SET log_statement = 'none'"
denied "SET temp_file_limit = -1"
# The revokes from PUBLIC hold in one database, so it can't connect to the others.
for database in postgres template1; do
  if out=$(as_role grafana_read "$password" "$database" <<< 'SELECT 1' 2>&1); then
    fail "grafana_read connected to $database."
  fi
  [[ "$out" == *"permission denied for database"* ]] || fail "Expected no access to $database. Got: $out"
  echo "Denied: connecting to $database"
done
# No other table or view, by table: a new grant has to be added here on purpose.
tables=$(admin << 'SQL'
SELECT string_agg(relname, ' ' ORDER BY relname) FROM pg_class
WHERE relnamespace = 'public'::regnamespace AND relkind IN ('r', 'p', 'v', 'm', 'f')
  AND has_any_column_privilege('grafana_read', oid, 'SELECT');
SQL
)
[[ "$tables" == "enrollment migrations project user" ]] || fail "grafana_read can read these tables: $tables"

echo "== A failed run changes nothing"
admin <<< 'ALTER TABLE project RENAME COLUMN type TO renamed_type'
# The grant follows the column to its new name, so compare with that.
state > "$tmp/before_failure"
if apply 2> "$tmp/error"; then
  fail "The script passed with a granted column missing."
fi
cat "$tmp/error"
grep -q 'column "type"' "$tmp/error" || fail "The script failed for another reason."
if grep -q "$password" "$tmp/error"; then fail "The error shows the password."; fi
state > "$tmp/after_failure"
diff "$tmp/before_failure" "$tmp/after_failure" || fail "A failed run changed the role."
admin <<< 'ALTER TABLE project RENAME COLUMN renamed_type TO type'
apply

echo "== The monitor role still reads the statistics"
visible=$(as_role monitor "$monitor_password" <<< 'SELECT count(*) > 0 FROM pg_stat_activity WHERE query IS NOT NULL')
[[ "$visible" == t ]] || fail "monitor can't read pg_stat_activity."

echo "== The backup works, and restores on this server and on one without the role"
in_postgres 'pg_dump --format=custom --username="$POSTGRES_USER" --dbname="$POSTGRES_DB"' > "$tmp/latest.dump"
in_postgres 'createdb -U "$POSTGRES_USER" restored &&
  psql -q -U "$POSTGRES_USER" -d restored -c "REVOKE TEMPORARY ON DATABASE restored FROM PUBLIC" &&
  pg_restore --exit-on-error --single-transaction --no-owner -U "$POSTGRES_USER" -d restored' < "$tmp/latest.dump"
# Once it replaces the current database, the role must be as limited there.
for sql in "SELECT lo_create(0)" "CREATE TEMP TABLE t (id integer)" "SELECT email FROM \"user\""; do
  if out=$(printf 'SET default_transaction_read_only = off;\n%s;\n' "$sql" | as_role grafana_read "$password" restored 2>&1); then
    fail "In a restored database, grafana_read could run: $sql"
  fi
  [[ "$out" == *"permission denied"* ]] || fail "Expected \"permission denied\" for: $sql. Got: $out"
done
in_postgres 'dropdb -U "$POSTGRES_USER" restored'

image=$(docker inspect --format '{{.Config.Image}}' "$("${compose[@]}" ps --quiet postgres)")
docker run --detach --name "$scratch" -e POSTGRES_USER=scratch -e POSTGRES_PASSWORD=scratch \
  -e POSTGRES_DB=universiteams "$image" > /dev/null
timeout 60 docker exec "$scratch" sh -c 'until pg_isready -q -h 127.0.0.1; do sleep 1; done'
docker exec -i "$scratch" sh -c \
  'pg_restore --exit-on-error --single-transaction --no-owner --no-acl -U "$POSTGRES_USER" -d "$POSTGRES_DB"' \
  < "$tmp/latest.dump"

echo "== The API is still ready, and its role can still refresh the search index"
# It builds a temporary table.
admin <<< 'REFRESH MATERIALIZED VIEW CONCURRENTLY project_search_index'
"${compose[@]}" exec -T app wget -q -T 5 -O - http://127.0.0.1:3000/readyz

echo
echo "== Postgres logs the role's queries, and not its password"
# To a file first: grep -q stops at the first match, and with pipefail the cut-off `logs`
# would turn a match into a failure.
"${compose[@]}" logs --no-color postgres > "$tmp/postgres.log"
if grep -q "$password" "$tmp/postgres.log"; then fail "Postgres logged the role's password."; fi
grep -q 'statement: SELECT p.id, p.name' "$tmp/postgres.log" || fail "Postgres didn't log the role's queries."
echo "grafana_read works on this schema."
