#!/usr/bin/env bash
# Prints the E2E suites that shard INDEX of TOTAL runs, one path per line.
#
# Reads the suites on stdin, one path per line, as `jest --listTests` prints them. Sorts them,
# drops duplicates, and gives shard INDEX every TOTAL-th suite from the INDEX-th, so each suite lands in exactly
# one shard. Jest 27 has no --shard; once #276 brings Jest 30, `--shard=INDEX/TOTAL` replaces
# this script.
#
# Fails, printing nothing, when INDEX and TOTAL aren't numbers with 1 <= INDEX <= TOTAL, the
# input can't be read or holds no suite, a line isn't an E2E suite, or the shard gets no suite:
# `jest --runTestsByPath` with no path would run every suite.
# Tests: .github/scripts/tests/test_e2e_shard.py.

set -euo pipefail

usage() {
  echo "Usage: $0 INDEX TOTAL < suites" >&2
  exit 2
}

[[ $# -eq 2 ]] || usage
index=$1
total=$2
[[ "$index" =~ ^[1-9][0-9]*$ && "$total" =~ ^[1-9][0-9]*$ ]] || usage
((index <= total)) || usage

# Blank lines and Windows line endings are dropped; the order of the input doesn't matter.
# A plain pipeline into a variable, so that pipefail catches a failure in it.
list=$(tr -d '\r' | sed '/^[[:space:]]*$/d' | LC_ALL=C sort -u)
suites=()
[[ -n "$list" ]] && mapfile -t suites <<< "$list"

if [[ ${#suites[@]} -eq 0 ]]; then
  echo "::error::No suites on stdin: did jest --listTests print any?" >&2
  exit 1
fi

for suite in "${suites[@]}"; do
  if [[ "$suite" != *.e2e-spec.ts ]]; then
    echo "::error::Not an E2E suite: $suite" >&2
    exit 1
  fi
done

shard=()
for ((i = index - 1; i < ${#suites[@]}; i += total)); do
  shard+=("${suites[i]}")
done

if [[ ${#shard[@]} -eq 0 ]]; then
  echo "::error::Shard $index of $total gets none of the ${#suites[@]} suites; use fewer shards." >&2
  exit 1
fi

printf '%s\n' "${shard[@]}"
