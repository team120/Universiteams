#!/usr/bin/env bash
# Waits until a commit on main is ready to promote, then prints digest=<the recorded image digest>.
#
# Ready means both:
# - the commit's latest `CI passed` check run succeeded;
# - main's CD push run recorded an image digest with linux/amd64 and linux/arm64.
#
# A release tag usually arrives before main's CI and publish finish, so it polls. It fails at
# once if `CI passed` or main's CD run ends any other way, and after TIMEOUT_SECONDS otherwise,
# saying what it was still waiting for. When CI passed but main has no CD run for the commit at
# all, as for a commit pushed together with others, no image is coming: it fails after
# NO_RUN_SECONDS, with what to do.
#
# Env: GITHUB_REPOSITORY, SHA (the full commit), IMAGE; optional TIMEOUT_SECONDS (1200),
# NO_RUN_SECONDS (300) and POLL_SECONDS (30). Calls `gh api` and `gh run download`, so GH_TOKEN
# needs checks: read and actions: read; and `docker buildx imagetools inspect`, so a private image
# needs `docker login` first.
# Tests: .github/scripts/tests/test_wait_for_main_image.py.

set -uo pipefail

: "${GITHUB_REPOSITORY:?}" "${SHA:?}" "${IMAGE:?}"
timeout=${TIMEOUT_SECONDS:-1200}
poll=${POLL_SECONDS:-30}
no_run=${NO_RUN_SECONDS:-300}
no_run_since=""
digest=""
artifact_dir=$(mktemp -d)
trap 'rm -rf "$artifact_dir"' EXIT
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

# The same for CD's newest push run on main for the commit, including its run id.
publish_state() {
  gh api "repos/$GITHUB_REPOSITORY/actions/runs?head_sha=$SHA&event=push&branch=main&per_page=100" 2> /dev/null |
    jq -r --arg sha "$SHA" '[.workflow_runs[] | select(
             .path == ".github/workflows/cd.yml" and .event == "push"
             and .head_branch == "main" and .head_sha == $sha
           )] | sort_by(.created_at)
           | if length == 0 then "none" else (last | "\(.status) \(.conclusion) \(.id)") end' 2> /dev/null
}

while true; do
  ci=$(ci_state)
  case "$ci" in
    "completed success") ;;
    completed\ *) fail "CI passed ended ${ci#completed } on $SHA, so it isn't promoted. Re-run CI on it and then this run, or fix main and release again." ;;
  esac

  publish=$(publish_state)
  publish_status=""
  publish_conclusion=""
  publish_id=""
  if [[ "$publish" != none && -n "$publish" ]]; then
    read -r publish_status publish_conclusion publish_id <<< "$publish"
    if [[ "$publish_status" == completed && "$publish_conclusion" != success ]]; then
      fail "CD's run on main for $SHA ended $publish_conclusion, so there's no image to promote. Re-run it, then re-run this one."
    fi
  fi

  if [[ "$ci" == "completed success" && "$publish_status" == completed && "$publish_conclusion" == success && -z "$digest" ]]; then
    rm -f "$artifact_dir/image-digest.json"
    if ! gh run download "$publish_id" -R "$GITHUB_REPOSITORY" -n image-digest -D "$artifact_dir" > /dev/null 2>&1 ||
      [[ ! -f "$artifact_dir/image-digest.json" ]]; then
      fail "Main's CD run $publish_id succeeded but has no image-digest artifact. Re-run main's CD run for the commit (GitHub allows re-runs within 30 days), then re-run this run; otherwise release a newer commit."
    fi
    artifact_sha=$(jq -er '.sha | strings' "$artifact_dir/image-digest.json" 2> /dev/null) ||
      fail "Main's CD run $publish_id recorded an invalid image-digest artifact."
    digest=$(jq -er '.digest | strings' "$artifact_dir/image-digest.json" 2> /dev/null) ||
      fail "Main's CD run $publish_id recorded an invalid image-digest artifact."
    [[ "$artifact_sha" == "$SHA" ]] ||
      fail "Main's CD artifact is for $artifact_sha, not the requested commit $SHA."
    [[ "$digest" =~ ^sha256:[0-9a-f]{64}$ ]] ||
      fail "Main's CD run $publish_id recorded an invalid image digest."
  fi

  if [[ "$ci" == "completed success" && "$publish_status" == completed && "$publish_conclusion" == success && -n "$digest" ]]; then
    if manifest=$(docker buildx imagetools inspect --raw "$IMAGE@$digest" 2> /dev/null); then
      platforms=$(jq -r '.manifests[]?.platform | select(. != null) | "\(.os)/\(.architecture)"' <<< "$manifest") ||
        fail "Couldn't read $IMAGE@$digest's manifest."
      for platform in linux/amd64 linux/arm64; do
        grep -qx "$platform" <<< "$platforms" || fail "$IMAGE@$digest has no $platform image, so it isn't promoted."
      done
      echo "$IMAGE@$digest is recorded by main's run, and CI passed." >&2
      echo "digest=$digest"
      exit 0
    fi
  fi

  if [[ "$ci" == "completed success" && "$publish" == none ]]; then
    no_run_since=${no_run_since:-$SECONDS}
    if ((SECONDS - no_run_since >= no_run)); then
      fail "CI passed on $SHA, but main had no CD run for that commit (it was pushed together with others), so no image is coming. Tag the newest commit of that push instead."
    fi
  else
    no_run_since=""
  fi

  if ((SECONDS >= deadline)); then
    waiting="$IMAGE's recorded digest (main's CD run: ${publish:-unreadable})"
    [[ "$ci" == "completed success" ]] || waiting="CI passed (${ci:-unreadable}) and $waiting"
    fail "Gave up after ${timeout}s waiting for $waiting. Once they're done, re-run this run."
  fi
  echo "Waiting: CI passed is ${ci:-unreadable}, main's CD run is ${publish:-unreadable}." >&2
  sleep "$poll"
done
