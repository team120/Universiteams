#!/usr/bin/env bash
# Prints app=true or app=false: whether CI's app jobs (test-image, unit, e2e, lint-and-format) run.
#
# They're skipped only on a PR whose every changed file is on the infra/docs list below.
# Everything else fails safe to app=true: a push or a manual run, a file list that can't be
# read, is empty or hits the API's cap, and a PR whose head moved while the list was read.
#
# Env: EVENT_NAME, and on a pull_request GITHUB_REPOSITORY, PR_NUMBER and HEAD_SHA (the
# commit being tested). Calls `gh api`, so GH_TOKEN needs pull-requests: read.
# Tests: .github/scripts/tests/test_changes.py.

set -uo pipefail

run_all() {
  [[ $# -gt 0 ]] && echo "$1" >&2
  echo "app=true"
  exit 0
}

[[ "${EVENT_NAME:-}" == pull_request ]] || run_all

pr="repos/$GITHUB_REPOSITORY/pulls/$PR_NUMBER"

# pulls/N/files describes the PR's head when it's called, which may not be the commit this
# run tests: the list only counts if the head is HEAD_SHA before and after reading it.
head_is_tested_commit() {
  [[ "$(gh api "$pr" --jq .head.sha 2> /dev/null)" == "$HEAD_SHA" ]]
}

head_is_tested_commit || run_all "The PR's head isn't $HEAD_SHA, so the app jobs run."

# A renamed file counts by its old path too: moving a file out of src/ changes the app.
if ! files=$(gh api --paginate "$pr/files?per_page=100" \
  --jq '.[] | .filename, (.previous_filename // empty)'); then
  run_all "::warning::Couldn't list the PR's files, so the app jobs run."
fi

head_is_tested_commit || run_all "The PR's head moved while its files were listed, so the app jobs run."

# The API lists at most 3000 files; with more, some went unseen.
if [[ -z "$files" ]] || (($(wc -l <<< "$files") >= 3000)); then
  run_all
fi

while IFS= read -r file; do
  case "$file" in
    # Code is never docs: Nest builds, and Jest finds, .ts and .js files outside src/ too.
    *.ts | *.js) ;;
    terraform/* | ansible/* | alloy/* | traefik/* | docs/* | *.md | \
      docker-compose.prod.yml | docker-compose.obs.yml)
      continue
      ;;
  esac
  run_all "App file changed: $file"
done <<< "$files"

echo "app=false"
