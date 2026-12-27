#!/usr/bin/env bash
# Prints app and ansible booleans for CI's app and Ansible jobs.
#
# App jobs are skipped only on a PR whose every file is on the infra/docs list below.
# Ansible checks run when ansible/, its deployment inputs or the CI workflow change.
# If the change list can't be determined on a PR or push, run both sets of checks.
#
# Env: EVENT_NAME, and on a pull_request GITHUB_REPOSITORY, PR_NUMBER and HEAD_SHA (the
# commit being tested). Calls `gh api`, so GH_TOKEN needs pull-requests: read.
# On a push, BEFORE_SHA and GITHUB_SHA are the endpoints of the pushed range.
# Tests: .github/scripts/tests/test_changes.py.

set -uo pipefail

run_all() {
  [[ $# -gt 0 ]] && echo "$1" >&2
  echo "app=true"
  echo "ansible=true"
  exit 0
}

case "${EVENT_NAME:-}" in
  push)
    if files=$(git diff --no-renames --name-only "$BEFORE_SHA" "$GITHUB_SHA" -- \
      ansible/ .github/workflows/ci.yml .github/workflows/cd.yml docker-compose.prod.yml); then
      echo "app=true"
      if [[ -n "$files" ]]; then
        echo "ansible=true"
      else
        echo "ansible=false"
      fi
      exit 0
    fi
    run_all "::warning::Couldn't compare the pushed commits, so all checks run."
    ;;
  pull_request) ;;
  *)
    echo "app=true"
    echo "ansible=false"
    exit 0
    ;;
esac

pr="repos/$GITHUB_REPOSITORY/pulls/$PR_NUMBER"

# pulls/N/files describes the PR's head when it's called, which may not be the commit this
# run tests: the list only counts if the head is HEAD_SHA before and after reading it.
head_is_tested_commit() {
  [[ "$(gh api "$pr" --jq .head.sha 2> /dev/null)" == "$HEAD_SHA" ]]
}

head_is_tested_commit || run_all "The PR's head isn't $HEAD_SHA, so all checks run."

# A renamed file counts by its old path too.
if ! files=$(gh api --paginate "$pr/files?per_page=100" \
  --jq '.[] | .filename, (.previous_filename // empty)'); then
  run_all "::warning::Couldn't list the PR's files, so all checks run."
fi

head_is_tested_commit || run_all "The PR's head moved while its files were listed, so all checks run."

# The API lists at most 3000 files; with more, some went unseen.
if [[ -z "$files" ]] || (($(wc -l <<< "$files") >= 3000)); then
  run_all
fi

app=false
ansible=false
while IFS= read -r file; do
  case "$file" in
    ansible/* | .github/workflows/ci.yml | .github/workflows/cd.yml | docker-compose.prod.yml)
      ansible=true
      ;;
  esac
  [[ "$app" == true ]] && continue
  case "$file" in
    # Code is never docs: Nest builds, and Jest finds, .ts and .js files outside src/ too.
    *.ts | *.js) ;;
    terraform/* | ansible/* | alloy/* | traefik/* | docs/* | *.md | \
      docker-compose.prod.yml | docker-compose.obs.yml)
      continue
      ;;
  esac
  echo "App file changed: $file" >&2
  app=true
done <<< "$files"

echo "app=$app"
echo "ansible=$ansible"
