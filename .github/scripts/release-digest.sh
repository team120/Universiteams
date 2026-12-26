#!/usr/bin/env bash
# Prints digest=<the digest recorded by the successful run for this release tag's commit>.
# Env: GITHUB_REPOSITORY, VERSION; GH_TOKEN needs contents: read and actions: read.

set -euo pipefail

: "${GITHUB_REPOSITORY:?}" "${VERSION:?}"
ref="v$VERSION"
tag_object=$(gh api "repos/$GITHUB_REPOSITORY/git/ref/tags/$ref" 2> /dev/null) ||
  { echo "::error::Release tag $ref could not be resolved to a commit." >&2; exit 1; }
tag_sha=""
for _ in 1 2 3 4 5; do
  tag_type=$(jq -er '.object.type | strings' <<< "$tag_object" 2> /dev/null) ||
    { echo "::error::Release tag $ref could not be resolved to a commit." >&2; exit 1; }
  object_sha=$(jq -er '.object.sha | strings' <<< "$tag_object" 2> /dev/null) ||
    { echo "::error::Release tag $ref could not be resolved to a commit." >&2; exit 1; }
  if ! [[ "$object_sha" =~ ^[0-9a-f]{40}$ ]]; then
    echo "::error::Release tag $ref could not be resolved to a commit." >&2
    exit 1
  fi
  case "$tag_type" in
    commit)
      tag_sha=$object_sha
      break
      ;;
    tag)
      tag_object=$(gh api "repos/$GITHUB_REPOSITORY/git/tags/$object_sha" 2> /dev/null) ||
        { echo "::error::Release tag $ref could not be resolved to a commit." >&2; exit 1; }
      ;;
    *)
      echo "::error::Release tag $ref could not be resolved to a commit." >&2
      exit 1
      ;;
  esac
done
if [[ -z "$tag_sha" ]]; then
  echo "::error::Release tag $ref could not be resolved to a commit." >&2
  exit 1
fi

run=$(gh api "repos/$GITHUB_REPOSITORY/actions/runs?event=push&branch=$ref&status=success&per_page=100" |
  jq -r --arg ref "$ref" --arg tag_sha "$tag_sha" '[.workflow_runs[] | select(
           .path == ".github/workflows/cd.yml" and .event == "push"
           and .head_branch == $ref and .head_sha == $tag_sha
           and .status == "completed" and .conclusion == "success"
         )] | sort_by(.created_at) | if length == 0 then empty else last | "\(.id) \(.head_sha)" end')

if [[ -z "$run" ]]; then
  echo "::error::No successful release run for $ref's tag commit $tag_sha was found." >&2
  exit 1
fi
read -r run_id run_sha <<< "$run"
if [[ "$run_sha" != "$tag_sha" ]]; then
  echo "::error::Release $ref's successful run is not for its tag commit $tag_sha." >&2
  exit 1
fi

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
if [[ "$artifact_sha" != "$tag_sha" ]]; then
  echo "::error::Release $ref's image-digest artifact is for $artifact_sha, not its tag commit $tag_sha." >&2
  exit 1
fi
if ! [[ "$digest" =~ ^sha256:[0-9a-f]{64}$ ]]; then
  echo "::error::Release $ref's image-digest artifact has an invalid digest." >&2
  exit 1
fi

echo "digest=$digest"
