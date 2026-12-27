#!/usr/bin/env bash
# Starts the API as production does, from docker-compose.prod.yml with its Postgres and Redis,
# and succeeds once /readyz answers 200 and the container is healthy.
#
# It fails at once if the app exits or restarts, since production's restart policy would turn a
# crash on start into a loop, and after TIMEOUT_SECONDS otherwise. A failure prints every
# service's state and logs.
#
# Env: API_TAG, the tag of an image already in Docker; DATA_DIR, a directory with an empty
# postgres/ in it; optional TIMEOUT_SECONDS (120) and POLL_SECONDS (2). It needs docker.prod.env
# in the repo root, and leaves the stack running.
# Tests: .github/scripts/tests/test_boot_check.py.

set -uo pipefail

: "${API_TAG:?}" "${DATA_DIR:?}"
timeout=${TIMEOUT_SECONDS:-120}
poll=${POLL_SECONDS:-2}
compose=(docker compose -p boot -f docker-compose.prod.yml)

fail() {
  "${compose[@]}" ps --all
  "${compose[@]}" logs --no-color
  # Last, so it isn't lost above the logs.
  echo "::error::$1"
  exit 1
}

# Only the app and what it depends on: not Traefik, which would request certificates.
"${compose[@]}" up --detach app || fail "The stack didn't start."
app=$("${compose[@]}" ps --all --quiet app)
SECONDS=0
echo "Started $(docker inspect --format '{{.Config.Image}}' "$app")."

while true; do
  # From inside the container, like its healthcheck: the port isn't published.
  ready=false
  answer=$("${compose[@]}" exec -T app wget -q -T 5 -O - http://127.0.0.1:3000/readyz 2>&1) && ready=true

  # Read after the request, so an answer from a container that had restarted doesn't count.
  state=$(docker inspect --format '{{.State.Status}} {{.RestartCount}} {{.State.Health.Status}}' "$app")
  read -r status restarts health <<< "$state"
  if [[ "$status" != running || "$restarts" != 0 ]]; then
    fail "The API stopped while starting (state: ${status:-unknown}, restarts: ${restarts:-unknown}). Its logs are above."
  fi

  if [[ "$ready" == true && "$health" == healthy ]]; then
    echo "The API is ready after ${SECONDS}s: $answer"
    exit 0
  fi

  if ((SECONDS >= timeout)); then
    fail "The API wasn't ready after ${timeout}s. /readyz: ${answer:-no answer}. Healthcheck: ${health:-unknown}."
  fi
  sleep "$poll"
done
