#!/usr/bin/env bash
# Waits until a commit on main is ready to promote, then prints digest=<the image's digest>.
#
# Ready means both:
# - the commit's latest `CI passed` check run succeeded;
# - CD's push run on main published IMAGE:sha-<short commit> for linux/amd64 and linux/arm64.
#
# A release tag usually arrives before main's CI and publish finish, so it polls. It fails at
# once if `CI passed` or main's CD run ends any other way, and after TIMEOUT_SECONDS otherwise,
# saying what it was still waiting for. When CI passed but main has no CD run for the commit at
# all, as for a commit pushed together with others, no image is coming: it fails after
# NO_RUN_SECONDS, with what to do.
#
# Env: GITHUB_REPOSITORY, SHA (the full commit), IMAGE; optional TIMEOUT_SECONDS (1200),
# NO_RUN_SECONDS (300) and POLL_SECONDS (30). Calls `gh api`, so GH_TOKEN needs checks: read and actions: read; and
# `docker buildx imagetools inspect`, so a private image needs `docker login` first.
# Tests: .github/scripts/tests/test_wait_for_main_image.py.

set -uo pipefail

: "${GITHUB_REPOSITORY:?}" "${SHA:?}" "${IMAGE:?}"
timeout=${TIMEOUT_SECONDS:-1200}
poll=${POLL_SECONDS:-30}
no_run=${NO_RUN_SECONDS:-300}
no_run_since=""
ref="$IMAGE:sha-${SHA:0:7}"
deadline=$((SECONDS + timeout))

fail() {
  echo "::error::$1" >&2
  exit 1
}

# Prints "<status> <conclusion>" of the newest `CI passed` check run, "none" if there's
# none yet, or nothing if the API call failed.
ci_state() {
  gh api "repos/$GITHUB_REPOSITORY/commits/$SHA/check-runs?check_name=CI%20passed&filter=latest&per_page=100" 2> /dev/null |
    jq -r '[.check_runs[] | select(.app.slug == "github-actions")] | sort_by(.started_at)
           | if length == 0 then "none" else (last | "\(.status) \(.conclusion)") end' 2> /dev/null
}

# The same for CD's newest push run on main for the commit.
publish_state() {
  gh api "repos/$GITHUB_REPOSITORY/actions/runs?head_sha=$SHA&event=push&branch=main&per_page=100" 2> /dev/null |
    jq -r '[.workflow_runs[] | select(.path == ".github/workflows/cd.yml")] | sort_by(.created_at)
           | if length == 0 then "none" else (last | "\(.status) \(.conclusion)") end' 2> /dev/null
}

while true; do
  ci=$(ci_state)
  case "$ci" in
    "completed success") ;;
    completed\ *) fail "CI passed ended ${ci#completed } on $SHA, so it isn't promoted. Re-run CI on it and then this run, or fix main and release again." ;;
  esac

  publish=$(publish_state)
  case "$publish" in
    completed\ success | none | "" | [a-z_]*\ null) ;;
    completed\ *) fail "CD's run on main for $SHA ended ${publish#completed }, so there's no image to promote. Re-run it, then re-run this one." ;;
  esac

  digest=""
  if [[ "$ci" == "completed success" ]]; then
    digest=$(docker buildx imagetools inspect "$ref" --format '{{.Manifest.Digest}}' 2> /dev/null)
  fi

  if [[ -n "$digest" ]]; then
    platforms=$(docker buildx imagetools inspect --raw "$IMAGE@$digest" \
      | jq -r '.manifests[]?.platform | select(. != null) | "\(.os)/\(.architecture)"') ||
      fail "Couldn't read $ref's manifest."
    for platform in linux/amd64 linux/arm64; do
      grep -qx "$platform" <<< "$platforms" || fail "$ref has no $platform image, so it isn't promoted."
    done
    echo "$ref is $digest, and CI passed." >&2
    echo "digest=$digest"
    exit 0
  fi

  if [[ "$ci" == "completed success" && "$publish" == none ]]; then
    no_run_since=${no_run_since:-$SECONDS}
    if ((SECONDS - no_run_since >= no_run)); then
      fail "CI passed on $SHA, but main has no CD run for it, so no image is coming. That happens to a commit pushed together with others. Run Universiteams CD by hand on a branch at that commit, which pushes $ref, then re-run this run."
    fi
  else
    no_run_since=""
  fi

  if ((SECONDS >= deadline)); then
    waiting="$ref (main's CD run: ${publish:-unreadable})"
    [[ "$ci" == "completed success" ]] || waiting="CI passed (${ci:-unreadable}) and $waiting"
    fail "Gave up after ${timeout}s waiting for $waiting. Once they're done, re-run this run."
  fi
  echo "Waiting: CI passed is ${ci:-unreadable}, main's CD run is ${publish:-unreadable}." >&2
  sleep "$poll"
done
