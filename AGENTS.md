# AGENTS.md

Universiteams API: a platform for university research projects. Students and teachers publish projects; others browse them and request to join. NestJS 10, TypeORM, Postgres, Redis (Bull queues), Docker. The frontend lives in [team120/Universiteams-front](https://github.com/team120/Universiteams-front).

## Running checks

Local app checks run inside Docker; no host `node_modules` is needed. Test and check-only targets need `docker.test.env` (no secrets); create it once with `./create-test-env-file.sh`.

- Unit tests: `make test` (coverage: `make cov`)
- E2E tests: `make e2e`, every suite in one process (CI splits them into shards; see the README's "Test")
- Type-check `src/` and `test/`: `make typecheck` (ts-jest checks only the files a test imports)
- Lint and format: `make lint-check` and `make format-check` run the same npm checks as CI, in Docker; `make lint` and `make format` apply fixes in the dev container and need `docker.dev.env`

## Conventions

- Commits and PR titles follow Conventional Commits. PRs are squash-merged.
- Each `feat` and `fix` PR title becomes a `CHANGELOG.md` entry, so write it for someone reading the changelog. release-please writes `CHANGELOG.md` in its release PR; don't edit it by hand. See the README's Releasing section.
- Code, comments, commits, and docs are in English. Business error messages (exceptions we throw) are in Spanish. Request validation details stay as class-validator writes them (English).
- App settings are documented in `docker.dev.env.example`; Alloy has its own `alloy.env.example`. Don't commit working env files.

## Review guidelines

### How to review

- Review the entire PR diff in one pass and report every finding at once, P0 through P3. Don't stop after the most severe ones; a later round should not find something that was already in the diff.
- On re-reviews, review the whole PR again, not only the new commits, and report everything still applicable in that single review.
- When you find a defect, check every other place in the diff where the same kind of defect can occur, and report each one.
- Also check these easy-to-miss areas:
  - Concurrent requests: two calls racing on the same rows or counters.
  - Interactions between flows that share the same rows (e.g. a request and an invitation on one enrollment).
  - Cleanup when a parent record is deleted, and data left behind by a failed or partial operation.
  - Authorization of every new or changed route, including users whose membership ended.

### What to flag

Flag these as issues:

- A bug fix without a regression test that would fail without the fix.
- New logic without unit tests, or an endpoint change without an e2e test in `test/`.
- New `any` types, or type assertions that hide a real type mismatch.
- Business error messages (exceptions we throw) not in Spanish. Request validation details stay as class-validator writes them (English); don't flag them.
- Secrets, tokens, or credentials in code, logs, fixtures, or committed env files.
- Entity changes without a TypeORM migration, or migrations that drop or alter data without saying so in the PR.
- Endpoints missing authentication or authorization checks that similar endpoints have.
- Queries built by string concatenation instead of parameters.
- Behavior or setup changes without updates to `README.md` or `docker.dev.env.example`.
- New dependencies without a reason in the PR description.
- Changes that go beyond the PR's stated scope.

Don't flag formatting or lint style; CI enforces those.
