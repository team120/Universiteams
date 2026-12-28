#!/usr/bin/env bash
# Checks the agent of the Grafana tunnel (pdc-agent in docker-compose.prod.yml) on the stack
# that boot-check.sh and grafana-read-role-check.sh leave running, against a stand-in for
# Grafana's side of the tunnel (fake-pdc/), since the real one needs the production token.
#
# Through the tunnel, grafana_read can query Postgres, and nothing else answers. Without a
# tunnel, because of a wrong token or an SSH server that doesn't answer, the agent isn't
# healthy, which fails the deploy's last step, and the API is ready.
#
# Env: API_TAG and DATA_DIR, as for boot-check.sh.

set -euo pipefail

: "${API_TAG:?}" "${DATA_DIR:?}"
FAKE_PDC_TLS=$(mktemp -d)
export FAKE_PDC_TLS
prod=(docker compose -p boot -f docker-compose.prod.yml --profile tunnel)
no_profile=(docker compose -p boot -f docker-compose.prod.yml -f .github/scripts/fake-pdc/compose.yml)
compose=("${no_profile[@]}" --profile tunnel)
# As grafana-read-role-check.sh leaves it.
role_password=grafana_read_check_password_0123456789

cleanup() { rm -rf "$FAKE_PDC_TLS" pdc-agent.env; }
trap cleanup EXIT

fail() {
  "${compose[@]}" ps --all
  "${compose[@]}" logs --no-color --tail 60 pdc-agent fake-pdc
  echo "::error::$1"
  exit 1
}

# Writes the token and the cluster as deploy.yml does.
configure() {
  printf '%s\n' "GCLOUD_PDC_CLUSTER=$2" GCLOUD_HOSTED_GRAFANA_ID=123456 "GCLOUD_PDC_SIGNING_TOKEN=$1" > pdc-agent.env
}

# As deploy.yml starts it, waiting for its healthcheck.
start_agent() { "${compose[@]}" "$@" up --detach --wait --wait-timeout "${WAIT:-60}" pdc-agent; }

api_is_ready() { "${compose[@]}" exec -T app wget -q -T 5 -O /dev/null http://127.0.0.1:3000/readyz; }

through_tunnel() { "${compose[@]}" exec -T fake-pdc python /fake-pdc/fake_pdc.py "$@"; }

expect() {
  local answer
  answer=$(through_tunnel ask "$2" "$3") || fail "Couldn't ask $2:$3 through the tunnel."
  [[ "$answer" == "$1" ]] || fail "Through the tunnel, $2:$3 $answer. Expected: $1."
  echo "$2:$3 $answer"
}

openssl req -x509 -newkey ec -pkeyopt ec_paramgen_curve:prime256v1 -nodes -days 1 -subj /CN=fake-pdc \
  -addext 'subjectAltName=DNS:private-datasource-connect-api-ci.grafana.net,DNS:private-datasource-connect-api-stalled.grafana.net' \
  -keyout "$FAKE_PDC_TLS/key.pem" -out "$FAKE_PDC_TLS/cert.pem" 2> /dev/null
# The agent doesn't run as this user.
chmod -R a+rX "$FAKE_PDC_TLS"

configure glc_wrong-token ci
"${compose[@]}" up --detach --build --wait fake-pdc stalled-pdc

echo "== With a wrong token, the agent is never healthy, and the API is ready"
if start_agent; then fail "The agent is healthy with a wrong token."; fi
api_is_ready || fail "The API isn't ready while the agent fails."

echo "== Nor when the SSH server accepts the connection and then says nothing"
configure glc_right-token stalled
if WAIT=20 start_agent; then fail "The agent is healthy without a tunnel."; fi
"${compose[@]}" exec -T pdc-agent wget -q -O /dev/null http://127.0.0.1:8090/metrics ||
  fail "The agent didn't get as far as the SSH server."

echo "== With the right token and server, it connects"
configure glc_right-token ci
start_agent || fail "The agent didn't connect."

echo "== It's only on Postgres's side network"
agent=$("${compose[@]}" ps --quiet pdc-agent)
networks=$(docker inspect --format '{{range $name, $_ := .NetworkSettings.Networks}}{{$name}} {{end}}' "$agent")
[[ "$networks" == "boot_tunnel " ]] || fail "The agent is on these networks: $networks"
members=$("${prod[@]}" config --format json | jq -r '[.services | to_entries[] | select(.value.networks | has("tunnel")) | .key] | join(" ")')
[[ "$members" == "pdc-agent postgres" ]] || fail "These services are on the tunnel's network: $members"
for service in app redis; do
  if "${compose[@]}" exec -T pdc-agent nslookup "$service" > /dev/null 2>&1; then
    fail "The agent can find $service."
  fi
done
[[ -z "$(docker port "$agent")" ]] || fail "The agent publishes a port."

echo "== Through the tunnel, only Postgres answers"
postgres_ip=$(docker inspect --format '{{(index .NetworkSettings.Networks "boot_tunnel").IPAddress}}' "$("${compose[@]}" ps --quiet postgres)")
others=("fake-pdc 7000" "127.0.0.1 8090" "$postgres_ip 5432")
expect answered postgres 5432
for other in "${others[@]}"; do
  # shellcheck disable=SC2086 # a host and a port
  expect refused $other
done

echo "== grafana_read can query it"
"${compose[@]}" exec --detach fake-pdc python /fake-pdc/fake_pdc.py relay postgres 5432
query() {
  "${compose[@]}" exec -T -e PGPASSWORD="$role_password" -e PGCONNECT_TIMEOUT=15 postgres \
    psql -X -At -v ON_ERROR_STOP=1 -h fake-pdc -p 6543 -U grafana_read -d universiteams -c "$1"
}
# Until the relay listens.
timeout 30 bash -c "until ${compose[*]@Q} exec -T postgres nc -z fake-pdc 6543; do sleep 1; done"
projects=$(query 'SELECT count(*) FROM project') || fail "grafana_read can't query Postgres through the tunnel."
((projects > 0)) || fail "The tunnel found no projects."
echo "$projects projects"
if query 'SELECT email FROM "user"'; then fail "grafana_read could read emails through the tunnel."; fi

echo "== A deploy that skips the agent leaves it running"
# deploy.yml's main step removes orphans, and doesn't turn on the agent's profile.
"${no_profile[@]}" up --detach --remove-orphans app
[[ "$("${compose[@]}" ps --quiet --status running pdc-agent)" == "$agent" ]] || fail "The agent was replaced or removed."

echo "== Without the limit in docker-compose.prod.yml, the others answer"
# So a refusal above is the limit at work, not something that's down.
printf '%s\n' 'services:' '  pdc-agent:' '    command: !override' '      - -metrics-addr=127.0.0.1:8090' > "$FAKE_PDC_TLS/no-limit.yml"
start_agent -f "$FAKE_PDC_TLS/no-limit.yml" || fail "The agent without the limit didn't connect."
for other in "${others[@]}"; do
  # shellcheck disable=SC2086 # a host and a port
  expect answered $other
done
"${compose[@]}" rm --stop --force pdc-agent fake-pdc stalled-pdc
echo "The tunnel reaches Postgres and nothing else."
