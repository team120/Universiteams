#!/usr/bin/env bash
# Prints digest=<the image digest recorded by this version's successful release run>.
# Env: GITHUB_REPOSITORY, VERSION; GH_TOKEN needs actions: read.

set -euo pipefail

: "${GITHUB_REPOSITORY:?}" "${VERSION:?}"
ref="v$VERSION"
run=$(gh api "repos/$GITHUB_REPOSITORY/actions/runs?event=push&branch=$ref&status=success&per_page=100" |
  jq -r --arg ref "$ref" '[.workflow_runs[] | select(
           .path == ".github/workflows/cd.yml" and .event == "push"
           and .head_branch == $ref and .status == "completed" and .conclusion == "success"
         )] | sort_by(.created_at) | if length == 0 then empty else last | "\(.id) \(.head_sha)" end')

if [[ -z "$run" ]]; then
  echo "::error::No successful release run for $ref was found." >&2
  exit 1
fi
read -r run_id run_sha <<< "$run"

artifact_dir=$(mktemp -d)
trap 'rm -rf "$artifact_dir"' EXIT
if ! gh run download "$run_id" -R "$GITHUB_REPOSITORY" -n image-digest -D "$artifact_dir" > /dev/null 2>&1 ||
  [[ ! -f "$artifact_dir/image-digest.json" ]]; then
  echo "::error::Release $ref has no recorded digest (it was released before this change or the artifact is older than 90 days); it can't be rolled back to by digest. Release a fix instead." >&2
  exit 1
fi

artifact_sha=$(jq -er '.sha | strings' "$artifact_dir/image-digest.json" 2> /dev/null) ||
  { echo "::error::Release $ref has an invalid image-digest artifact." >&2; exit 1; }
digest=$(jq -er '.digest | strings' "$artifact_dir/image-digest.json" 2> /dev/null) ||
  { echo "::error::Release $ref has an invalid image-digest artifact." >&2; exit 1; }
if [[ "$artifact_sha" != "$run_sha" ]]; then
  echo "::error::Release $ref's image-digest artifact is for $artifact_sha, not its run's commit $run_sha." >&2
  exit 1
fi
if ! [[ "$digest" =~ ^sha256:[0-9a-f]{64}$ ]]; then
  echo "::error::Release $ref's image-digest artifact has an invalid digest." >&2
  exit 1
fi

echo "digest=$digest"
