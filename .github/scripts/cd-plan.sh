#!/usr/bin/env bash
# Prints mode=<publish|promote|build|rollback> for the CD workflow.
# Env: GITHUB_REF, GITHUB_SHA, GITHUB_REPOSITORY, VERSION; GH_TOKEN for the compare API.

set -euo pipefail

: "${GITHUB_REF:?}" "${GITHUB_SHA:?}" "${GITHUB_REPOSITORY:?}"

if [ -n "${VERSION:-}" ]; then
  mode=rollback
elif [ "$GITHUB_REF" = refs/heads/main ]; then
  mode=publish
elif [[ "$GITHUB_REF" == refs/tags/v* ]]; then
  # ahead or identical: main contains the tagged commit.
  if ! status=$(gh api "repos/$GITHUB_REPOSITORY/compare/$GITHUB_SHA...main" --jq .status); then
    echo "::error::Couldn't tell whether $GITHUB_SHA is on main. Re-run this run." >&2
    exit 1
  fi
  case "$status" in
    ahead | identical) mode=promote ;;
    *) mode=build ;;
  esac
  echo "$GITHUB_SHA compared with main: $status." >&2
else
  echo "::error::CD runs on main, a release tag, or with a version on a release tag." >&2
  exit 1
fi

echo "mode=$mode"
echo "This run will $mode." >&2
