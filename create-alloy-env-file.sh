#!/bin/bash
# Writes alloy.env, Grafana Alloy's environment in production (README "Observability"),
# from environment variables: CD passes the production environment's variables and
# secrets that way, so they never appear on a command line. `make obs` uses
# alloy.env.example instead.
set -euo pipefail

ENV_FILE='alloy.env'

if [[ -f "$ENV_FILE" ]]; then
    echo "$ENV_FILE already exists" >&2
    exit 1
fi

# Built aside and moved into place at the end, so a rejected value leaves no partial file.
TMP_FILE=$(mktemp)
trap 'rm -f "$TMP_FILE"' EXIT

# Quoted as in create-env-file.sh: Compose reads single-quoted values literally. Every
# value is required, so a missing variable or secret fails the deploy before it starts.
add() {
    if [ -z "$2" ]; then
        echo "$1 is empty: set it in the production environment (README \"Observability\")" >&2
        exit 1
    fi
    case "$2" in
        *"'"* | *\\* | *$'\n'*)
            echo "$1 can't contain a single quote, a backslash or a line break" >&2
            exit 1
            ;;
    esac
    printf "%s='%s'\n" "$1" "$2" >> "$TMP_FILE"
}

# Alloy puts the password in a connection URL, where these characters need no escaping.
if ! [[ ${POSTGRES_MONITOR_PASSWORD:-} =~ ^[A-Za-z0-9._~-]{16,}$ ]]; then
    echo "POSTGRES_MONITOR_PASSWORD must be 16 or more letters, digits, or - . _ ~, such as from openssl rand -hex 32" >&2
    exit 1
fi

add TELEMETRY_ENV "${TELEMETRY_ENV:-prod}"
add PROMETHEUS_REMOTE_WRITE_URL "${PROMETHEUS_REMOTE_WRITE_URL:-}"
add PROMETHEUS_USERNAME "${PROMETHEUS_USERNAME:-}"
add LOKI_PUSH_URL "${LOKI_PUSH_URL:-}"
add LOKI_USERNAME "${LOKI_USERNAME:-}"
add GRAFANA_CLOUD_TOKEN "${GRAFANA_CLOUD_TOKEN:-}"
# The database create-env-file.sh gives the app.
add POSTGRES_DB "universiteams"
add POSTGRES_MONITOR_PASSWORD "$POSTGRES_MONITOR_PASSWORD"

mv "$TMP_FILE" "$ENV_FILE"
