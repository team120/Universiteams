# Universiteams

[![Container image](https://img.shields.io/badge/ghcr.io-team120%2Funiversiteams--api-blue?logo=github)](https://github.com/team120/Universiteams/pkgs/container/universiteams-api)

This project was thought in order to facilitate the creation, management and formalization of university research projects. Both students and teachers will be able to organize their projects, which will be visible to other students who may want to join the research team.
It mainly consists of a web application, the main page will contain all the projects in order to make them known for everyone, and they will be accepting requests for those who want to get in.

#### Our main purpose is to facilitate and promote scientific dissemination.

## Enrollment

A user joins a project when a request is approved or an invitation is accepted. Either makes the user's enrollment accepted and the user a project member.

- **Request:** the user asks to join (`POST /projects/:id/enroll-request`), and a project admin or leader approves or rejects it (`PUT /projects/:id/enroll-requests/:userId/approve|reject`).
- **Invitation:** a project admin or leader invites the user (`POST /projects/:id/invitations/:userId`), and can edit or cancel the invitation (`PUT` and `DELETE` on the same route). Admins and leaders list the project's pending and declined invitations with `GET /projects/:id/invitations`. The invited user accepts or declines it (`PUT /projects/:id/invitation/accept|decline`). The API tries to queue an email when it creates the invitation.

Only admins and leaders whose enrollment is accepted can manage requests and invitations. These project actions (managing requests, invitations and members, or updating or deleting the project) require a valid session and a verified email; otherwise they return `401` (`No autorizado`). A verified user who lacks the required project role gets `403` (`Acceso denegado`). See the routes in Swagger at http://api.localhost/docs.

## Posts

Creating or deleting posts and comments requires a valid session and a verified email. Members (users with an accepted enrollment, any role) post plain-text updates in their project with `POST /projects/:id/posts` (`body`: 1 to 5,000 characters after trimming, line breaks kept). Anyone, logged in or not, lists them newest first with `GET /projects/:id/posts` (`offset`, and `limit` from 1 to 50, 10 by default), which returns `{ posts, postCount }`. Each post carries its author and the author's current `projectRole` (`null` once they're no longer a member); a soft-deleted user's posts stay, with their name. The author deletes their own post, and the project's current leader and admins delete any, with `DELETE /projects/:id/posts/:postId`; other verified users get `403`. A soft-deleted project keeps its posts, but its post routes answer `404` like the project itself.

Members comment on a post with `POST /projects/:id/posts/:postId/comments` (`body`: 1 to 2,000 characters after trimming, line breaks kept). Anyone lists all of a post's comments, oldest first and without pagination, with `GET /projects/:id/posts/:postId/comments`, which returns `{ comments }`. Each post in the post list carries its `commentCount`. The author deletes their own comment, and the project's current leader and admins delete any, with `DELETE /projects/:id/posts/:postId/comments/:commentId`; other verified users get `403`. Deleting a post deletes its comments. A post that doesn't exist or belongs to another project answers `404` (`Publicación no encontrada`), and so does a comment on another post (`Comentario no encontrado`).

## Prerequisites

### Make

Only in case you happen to use Windows install [Chocolatey package manager](https://chocolatey.org/install)
Then install Make with the following command:

```bash
$ choco install make
```

### Docker

[https://docs.docker.com/get-docker/](https://docs.docker.com/get-docker/)

### NPM

For npm commands outside Docker, use Node.js 24 (`nvm use`).

> Just if you happen to use VSCode linter and formatter extensions
> Alternatively, using VSCode remote docker container extension might provide the same experience

[https://docs.npmjs.com/downloading-and-installing-node-js-and-npm](https://docs.npmjs.com/downloading-and-installing-node-js-and-npm)

## Local Environment

### Setup

Create `docker.dev.env` once by copying the example and replacing the `change-me` values:

```bash
$ cp docker.dev.env.example docker.dev.env
```

After pulling, check `docker.dev.env.example` for new variables and copy them into your `docker.dev.env`. The API exits at startup, naming every required variable that is missing or empty, so a stale file fails fast instead of crashing later.

Placeholder values are enough to run the app locally; sending emails needs a real `SENDINBLUE_API_KEY` and an `EMAIL_USER` verified as a sender in Brevo.

Alternatively, `./create-env-file.sh ENV=dev KEY=VALUE ...` generates the file from arguments (see the script for the full list). Pass `SUPER_ADMIN_EMAIL` and `SUPER_ADMIN_PASSWORD` too: the script has no defaults for them, and the API refuses to start without them. Arguments end up in your shell history, so prefer copying the example for real secrets.

The login cookies follow `SAME_SITE_POLICY` (`strict`, `lax` or `none`) and `SECURE_COOKIE` (`true` or `false`). The API trims and lowercases these values and refuses to start if either is invalid or if `none` is paired with `false`. In dev the frontend proxies the API through its own server (`http://localhost:3000/api`, active when `BACKEND_PROXY_TARGET` is set in the frontend's `.env.local`, see the [frontend README](https://github.com/team120/Universiteams-front#environment-variables)), so the cookies are first-party and dev uses `lax` + `false`. Safari drops `Secure` cookies on `http://localhost`. If your `docker.dev.env` predates this, set those two values and recreate the API container (`docker compose -p dev -f docker-compose.dev.yml up -d --force-recreate app`).

> Docker Desktop (or another Docker Engine) must be running.

### Running the app

```bash
$ make dev
```

> Migrations are executed by default when the app is bootstrapping

### Access

#### API

[api.localhost](http://api.localhost) (Swagger docs at [api.localhost/docs](http://api.localhost/docs))

Two health routes follow the Kubernetes convention. Neither needs a session, and their requests aren't logged; Terminus logs a failed check.

- **`GET /livez`** is liveness: it answers `200` while the process responds, and checks no dependency. The container healthcheck in `docker-compose.prod.yml` uses it.
- **`GET /readyz`** is readiness: it pings Postgres and Redis, each with a 1-second timeout. It answers `200` when both are up, or `503` naming the dependency that's down and why. External monitoring polls it.

`/readyz` doesn't gate traffic, because there's one replica. Traefik stops routing to an unhealthy container, so a healthcheck on `/readyz` would turn a Redis outage into a full outage. Redis is needed for email jobs and routes that depend on queueing them, such as registration.

At startup the API checks its routes for conflicts (`src/utils/route-conflict.options.ts`). Two handlers on the same method and path stop it from starting. Routes that can match the same request, such as `GET /projects/softDeleted` and `GET /projects/:id`, only log a warning, since the first one registered answers. `test/routes.e2e-spec.ts` lists the expected warnings.

Login and registration start a session and set two `HttpOnly` cookies: `accessToken` (15 minutes) and `refreshToken` (7 days). When the access token has expired or its cookie is gone, `GET /auth/me` and authenticated routes renew the session with a valid refresh token and send fresh cookies. The refresh token carries a session id (`jti`) that renewals and email verification keep.

The public login, registration, forgot-password and reset-password endpoints are rate-limited per client IP: 10 requests per minute, 30 per hour, 5 per 15 minutes and 10 per 15 minutes, respectively. Exceeding a limit returns `429` with `Demasiados intentos. Vuelva a intentarlo más tarde.` Production trusts one proxy hop for the client IP; this assumes Traefik replaces `X-Forwarded-For` with the real client IP.

Logging out clears both cookies with the same `HttpOnly`, `SameSite` and `Secure` attributes. With a valid refresh token that has a session id, logout also records that id in `revoked_session` for the length of a refresh token, without invalidating other sessions or email verification and password reset links. Logging out with a valid legacy refresh token without a session id, or resetting the password, invalidates all the user's refresh tokens and existing links. Neither operation revokes already-issued access tokens. A legacy refresh token stays valid for its remaining days after renewal into a session token. If the user was deleted while their access token is still valid, `GET /auth/profile`, `PUT /auth/profile` and `POST /auth/verify-email` answer `401` (`No autorizado`).

User emails are private. Public endpoints (`GET /projects`, `GET /projects/:id`, `GET /users`, `GET /users/:id`) return users and project members without `email`. The user's own login, registration, logout and `GET /auth/me` responses include it, as do a project leader or admin's lists of enrollment requests and invitations, and the super-admin-only `POST /users/:id/promote`.

`GET /projects` sorts before it paginates, so each page holds the next projects in order, with the project id breaking ties. Without `sortBy`, the newest projects come first (`creationDate` descending). With `sortBy` and no `order`, the order is ascending. `sortBy=facility` and `sortBy=researchDepartment` have no sort column yet and sort by creation date. `sortBy=requestEnrollmentCount` needs a session and puts the projects whose count the user can't see (not a current leader or admin) last.

Each project in `GET /projects` carries a `summary` instead of the full `description`: the description's plain text (tags removed, numeric and common named HTML entities decoded, whitespace collapsed). Text longer than 160 characters is cut at the last word boundary within that limit, or cut at the limit if the first word is too long, and followed by `…`. It's `null` when the description is missing or has no text. `GET /projects/:id` returns the full `description` and no `summary`, and the projects nested in other responses (e.g. `GET /users/:id`) have neither.

`generalSearch` on `GET /projects` and `GET /users` (at least 3 characters) searches the words of the term: letters, with their accents, and digits. Spaces and symbols only separate words (`o'brien` searches `o` and `brien`). A term made only of symbols adds no search filter. The normal search matches all words as prefixes, ignoring stop words. When the normal project search finds nothing before the other filters, it builds `suggestedSearchTerms` from similar known words and retries with only the first suggestion, without prefix matching. If there is no usable suggestion, or the term is only stop words (e.g. `para`), the list is empty and `suggestedSearchTerms` is left out.

#### DB Admin

[db.localhost](http://db.localhost) (pgAdmin; the dev login is set in `docker-compose.dev.yml`)

The dev and test stacks bind published ports to `127.0.0.1` only: the dev Traefik entrypoint/dashboard use 80/8080, and the inspector uses 9229 in dev or 9228 in tests. `.github/scripts/tests/test_compose_ports.py` enforces this.

### Teardown

```bash
$ make down-dv
```

### Seed data

A fresh database is seeded by the `SeedDb` migration with 20 users plus the super admin, 14 projects and 51 generated ones (65 in total, ids 15 to 65; `src/database/seed-projects.ts`), so search, filters and pagination have data to show. They carry enrollments, pending requests, invitations and favorites for `user1` and `user2`. The generated projects load in every environment except tests: the e2e tests (`NODE_ENV=test`) seed only the original 14 projects, because they count on them.

The 20 demo users sign in as `user<n>@example.com` with `Password_<n>` only in dev and in tests (`NODE_ENV` `dev` or `test`). Anywhere else, production included, each gets a random password nobody knows, because this repository is public. The super admin's credentials come from `SUPER_ADMIN_EMAIL` and `SUPER_ADMIN_PASSWORD` everywhere.

The seed runs once, as a migration. A database that already recorded `SeedDb` (a current dev, staging or production database) doesn't get the generated projects. In dev, run `make clean-dv` and `make dev` to re-seed. While production holds only seed data, `make reset-db` seeds it again (see [Reset the database to the seed](ansible/README.md#reset-the-database-to-the-seed)).

### Scraped projects

Besides the projects their members publish here (`origin: native`), the API lists projects read from universities' public lists (`origin: scraped`): UTN Rectorado's table of R&D projects and UTN San Nicolás' (FRSN) project sheets. `GET /projects` returns both, each with its `origin`; `?origin=native` or `?origin=scraped` keeps one kind. A scraped project also has its `externalCode`, `director`, `coDirector`, `startDate` and `sources` (where it was read and when), is found by the search also by its code and its directors' names, is filed under its faculty and research programme (stored as a facility and a research department), has no members and takes no enrollment requests. Like every project, it is finished (`isDown`) once its `endDate` has passed, and the list leaves finished projects out unless `isDown=true` asks for them.

The ingestion runs on demand, not on a schedule. After a build (`npm run build`, already done in the prod image):

```bash
$ npm run ingest:projects
# In the prod stack
$ docker compose -p prod -f docker-compose.prod.yml exec app env NODE_ENV=prod node dist/project-ingestion/cli
```

It takes a few minutes, because FRSN's server refuses requests that come in a burst: its PDFs are read one every 4 seconds, with retries. A run stores nothing unless every source was read and every project is complete. It updates the scraped projects already stored (matched by code), and stops listing the ones that no source lists any more.

Rules the ingestion follows (from [#353](https://github.com/team120/Universiteams/issues/353)): no abstract is read or stored, since the sources state no licence; of the people in FRSN's PDFs only the director and co-director are read, never the team's members; and the status comes from the end date, not from the source.

To take a project down or fix its title, add its code to `src/project-ingestion/domain/overrides.ts` and run the ingestion again.

The code is in `src/project-ingestion`, split in `domain/` (rules, no I/O), `application/` (the use case and its ports) and `infrastructure/` (adapters). To read another university, add a `ProjectSource` adapter under `infrastructure/sources/` and list it in `PROJECT_SOURCES` in `project-ingestion.module.ts`.

### Upgrading from Postgres 12

Every environment runs Postgres 18. A dev database that Postgres 12 created doesn't start on it: the `postgres` container exits with `Error: in 18+, these Docker images are configured to store database data in a format which is compatible with "pg_ctlcluster"`. That database only holds seed data, so delete it, and the app seeds a new one at startup:

```bash
$ make clean-dv
$ make dev
```

`make clean-pd` does the same for the local production stack's `.prod-data`. A dump of a Postgres 12 database doesn't restore cleanly on 18: its `unique_words` view and `to_simple_searchconfig` function keep their old definitions, which fail there.

## Production Environment

### Building images

`docker-bake.hcl` defines the image builds for [`docker buildx bake`](https://docs.docker.com/build/bake/):

| Target | Builds |
| :----- | :----- |
| `prod` (default) | Release image for `linux/amd64` and `linux/arm64` (the production host is arm64) |
| `prod-local` | Release image for this machine's platform, loaded into Docker (CI starts it) |
| `base` | Test image, the Dockerfile's `base` stage (CI tags and runs it) |

The release image holds the built app and the production dependencies only, without optional ones. Both installs, every dependency for `base` and the production ones for `prod`, use a copy of `package.json` and `package-lock.json` whose `version` is set to 0.0.0. A release changes only `version` in those two files, so CI's builds of the release PR and of `main` after it, and local builds, don't run the installs again.

```bash
$ make image                  # prod-local, tagged ghcr.io/team120/universiteams-api:latest
$ make image-push TAG=1.9.0   # prod for both platforms, pushed to GitHub Container Registry
```

Building `prod` for both platforms needs a builder that supports multi-platform images. If `make image-push` says the current driver doesn't support them, create one once:

```bash
$ docker buildx create --name universiteams --driver docker-container --use --bootstrap
```

`make image-push` needs `docker login ghcr.io` with a GitHub token that has the `write:packages` scope.

Releases don't need a local push. The CD workflow builds each image once and deploys by its recorded digest ([ADR-0002](docs/adr/0002-build-once-promote.md)). It authenticates with the workflow's own `GITHUB_TOKEN`.

- **Every push to `main`** builds its head commit for each platform on a native GitHub runner, pushes a short-SHA tag for traceability and records the image digest in that run's `image-digest` artifact. It also keeps the build cache, under `main`, for the next build. The mutable tag is not used to authorize promotion or deployment.
- **A release tag on a commit on `main`** builds nothing. It waits until that commit's `CI passed` check succeeds and main's CD push run has recorded its digest, then adds the version's tags to that image:
  - `v1.9.0`: `1.9.0` and `latest`, then deploys the recorded digest;
  - `v1.9.0-rc.1` (a prerelease): `1.9.0-rc.1` only, records the promoted digest, and doesn't deploy.
- **A release tag on a commit that isn't on `main`** builds that commit and publishes its version tags, reading `main`'s cache without writing its own. It records the digest in the tag run; a stable one then deploys that digest without the promotion check above.
- **A manual run without a version** does what a push of its ref does on `main` or a release tag. Other refs, including branches, are refused and cannot build or publish. With a version, a run on a release tag can roll back using the digest recorded by that version's successful release run (see [Deploying](#deploying)).

**Old images are deleted weekly.** The **Universiteams GHCR cleanup** workflow deletes images tagged only `sha-<commit>` once they're 30 days old, with their platform images, attestations and signatures, and the untagged one-platform indexes each build leaves behind. It keeps every image tagged with a version or `latest`, whatever its age. Until the repository variable `GHCR_CLEANUP_DELETE` is `true`, its weekly run only lists what it would delete: check that list in the run's summary first. A manual run deletes when you untick *dry run*. Deleting also needs this repository to have the **Admin** role in the package's *Manage Actions access* settings.

### Infrastructure

Production runs on an Oracle Cloud (OCI) Always Free Ampere A1 VM in `ca-montreal-1`, with its database and certificates on a separate block volume and a nightly database backup in Object Storage. Two runbooks cover it:

- [`terraform/README.md`](terraform/README.md): provision the VM, its network and volume, and check that it stays free.
- [`ansible/README.md`](ansible/README.md): configure the host, deploy a version, roll back, and back up and restore the database.

### Releasing

[release-please](https://github.com/googleapis/release-please-action) prepares each release from the Conventional Commits merged to `main`, which are the squash-merged PR titles. After each merge, the **Universiteams Release** workflow keeps a release PR open, titled like `chore(main): release 1.10.0`. It holds the next version, its `CHANGELOG.md` entry, and the `version` in `package.json` and `package-lock.json`. CI runs on it like on any PR.

**To release**, merge the release PR. The workflow then tags the merge commit (`v1.10.0`) and publishes a GitHub release, and the tag starts CD. The merge also starts CI and CD's build on `main`. The tag's run waits up to 20 minutes for a passing CI check and main's successful CD run to record its image digest. Then it tags that image `1.10.0` and `latest` and deploys by that digest. The deploy job's summary shows how long it took from the tag to deployed.

- **If the tag's run is still waiting**, its log shows the state of CI and CD under Actions on the merge commit.
- **If it gave up after 20 minutes**, check whether CI passed and the image is still in the registry. If `main`'s build failed, re-run it, then re-run the tag's run.
- **If it says `main` has no CD run for the commit**, CI passed, but no push run on `main` appeared for five minutes, often because several commits were pushed together. Tag the newest commit of that push instead.
- **If the merge commit's CI failed**, the tag's run stops at once, without tagging or deploying, and says so. Re-run CI if the failure was a fluke, then the tag's run. Otherwise fix `main` and release again.

- `feat` bumps the minor version, `fix` the patch, and a breaking change (`feat!:`, or a `BREAKING CHANGE:` footer) the major.
- Only `feat` and `fix` appear in the changelog, under Features and Fixes. If everything merged since the last release is of other types, such as `build`, `chore` or `docs`, no release PR opens: it ships with the next `feat` or `fix`, or you force a version (below).
- Don't edit `CHANGELOG.md` by hand; the release PR adds each entry. To give a release an introduction, like v1.9.0's, edit its GitHub release after it's published.

**To force a version**, put a `Release-As: 2.0.0` footer on its own line at the end of the squash commit message when you merge a PR. The release PR then proposes that version. Use it on a `feat` or `fix` PR: on a `chore` PR it also works, but adds a "chore" section to the changelog.

**To make a prerelease**, tag a commit on `main` by hand:

```bash
$ git tag -a v1.10.0-rc.1 -m v1.10.0-rc.1 <commit>
$ git push origin v1.10.0-rc.1
```

CD tags that commit's image `1.10.0-rc.1` without deploying it (see [Building images](#building-images)). release-please ignores the tag, so the changelog and the release PR don't change.

**On a commit more than 30 days old**, the weekly cleanup may have deleted its short-SHA-only image. Branch runs cannot rebuild or publish it, and the old main run can no longer be re-run; release a newer commit instead. Main's digest artifact is retained for 90 days, but a recorded digest whose image has been deleted can't be promoted.

**To roll back**, run CD on the current release tag with the older stable version. CD finds the successful push run for that release and deploys its recorded digest, not the mutable version tag. The artifact is retained for 90 days; an older release or one made before digest recording can't be rolled back by digest, so release a fix instead.

#### Release automation setup

The workflow authenticates as the team120 release GitHub App, because tags and PRs created with the workflow's own `GITHUB_TOKEN` don't start other workflows. The App has read and write access to Contents, Pull requests and Issues, and each run's token is limited to this repository. Its Client ID is the repository variable `RELEASE_APP_CLIENT_ID`, and its private key is the repository secret `RELEASE_APP_PRIVATE_KEY`.

The `release tags` ruleset lets only admins and the App create, move or delete `v*` tags, because a tag runs its own commit's CD workflow with the production secrets.

### Deploying

A stable release tag deploys, with Ansible, the exact digest recorded by main's successful run (or the off-main tag's build run). The image reference includes both the version and `@sha256:...`; Compose cannot substitute a retagged image. To roll back, CD reads the digest recorded by the successful release run for that version. Rollback artifacts last 90 days; versions released before digest recording or older than that cannot be rolled back by digest. Only the CD workflow deploys (see [`ansible/README.md`](ansible/README.md)).

CD reuses the Ansible collections cached by CI on `main` when the collections requirements match. If the cache is missing, CD installs the pinned collections.

### Observability

Grafana Alloy runs next to the API on the production host and ships logs and metrics to a Grafana Cloud free stack. It scrapes metrics every minute. [ADR-0001](docs/adr/0001-observability.md) explains the choice and the free-tier budget.

| Source | Logs | Metrics |
| :----- | :--- | :------ |
| Containers | Each service's output, labeled `service`; the API's JSON lines also get `level` | CPU, memory, network, restarts and OOM kills, by `service` (cAdvisor) |
| Host | The journal, labeled `unit` and `level`: the backups, SSH, unattended upgrades | CPU, memory, load, disks, filesystems, pressure (node exporter) and network (cAdvisor) |
| Traefik | | Requests and their duration, by entrypoint and service; open connections; certificate expiry |
| Postgres | | Up, connections, transactions, cache hits, locks, database size, signed in as `monitor`, which can only read statistics |
| Redis | | Up, clients, memory, commands, hits and misses, keys, evictions |
| Backups | | `universiteams_backup_last_success_timestamp_seconds` and the dump's size |

Every series and log line Alloy ships has an `env` label: `prod` in production. Session cookies are redacted from the API's logs, and routine health check requests aren't logged. Terminus still logs check failures.

- **Setup:** [`terraform/grafana/README.md`](terraform/grafana/README.md) creates Alloy's token and lists the **production** variables and secrets CD needs (see also [`ansible/README.md`](ansible/README.md#deploy)).
- **Configuration:** [`alloy/config.alloy`](alloy/config.alloy). It sends only the metrics on its keep-list, to stay well within the free tier's 10k series: to chart a new one, add it there. A change reaches production with the next release.
- **Dashboards:** in the stack's **Universiteams** folder. Start with **Universiteams overview**; Host, Containers, Postgres, Redis and Traefik are those projects' own dashboards, adapted to what Alloy sends. They're JSON files in [`terraform/grafana/dashboards/`](terraform/grafana/dashboards/README.md), which Terraform applies; `make dashboards-check` checks them against the keep-list.
- **Alerts:** go to a Telegram group, and critical ones also by email. They cover telemetry going silent, a metrics source failing, the API, Postgres or Redis being down, the API being unreachable from outside, its certificate, the API's 5xx and latency, disk, memory, container restarts and OOM kills, backups, and the free tier's limits. [`docs/runbooks.md`](docs/runbooks.md) says what to do for each one. They're defined in [`terraform/grafana/alerts.json`](terraform/grafana/alerts.json), which `make dashboards-check` also checks and tests with promtool.
- **Outside checks:** Grafana Synthetic Monitoring calls `https://api.universiteams.com/readyz` every 2 minutes from three locations, and `https://www.universiteams.com` every 5 minutes from two. They catch what the host's own metrics can't: an API that runs but doesn't answer, a DNS failure or an expired certificate. They're defined in [`terraform/grafana/synthetic.tf`](terraform/grafana/synthetic.tf). Only the API's check has alerts; the overview shows both.

#### Trying it locally

`make obs` runs the local production stack (`make prod`) with Alloy, shipping to a local Prometheus, Loki and Grafana instead of Grafana Cloud (`docker-compose.obs.yml`). It copies [`alloy.env.example`](alloy.env.example) to `alloy.env` if there's none, and creates the `monitor` role.

```bash
$ make obs        # Grafana: http://localhost:3001, Prometheus: http://localhost:9090, Alloy: http://localhost:12345
$ make down-pd    # keeps .prod-data
```

The local Grafana shows the dashboards of `terraform/grafana/dashboards/` and reloads them when the files change. Its data sources have the Grafana Cloud stack's UIDs (`grafanacloud-prom`, `grafanacloud-logs`) and scrape interval, so a dashboard built there works in the stack. Prometheus's **Status** → **TSDB status** counts the series. On Docker Desktop, the host metrics are its Linux VM's, and there's no journal.

### Setup and Running the app

`make prod` builds the image for this machine and runs the production stack locally, with its data in `.prod-data/` (the server keeps it on the data volume). It needs a `docker.prod.env`, made with `./create-env-file.sh ENV=prod ...`.

```bash
$ make prod
```

### Access

[api.universiteams.com](https://api.universiteams.com)

### Teardown

```bash
$ make down-pd    # keeps .prod-data
$ make clean-pd   # also deletes .prod-data
```

## Test

Tests run in Docker and need `docker.test.env`. Create it once with:

```bash
$ ./create-test-env-file.sh
```

```bash
# unit tests
$ make test

# unit test [interactive debug mode]
$ make test-dg

# unit test coverage
$ make cov

# e2e tests
$ make e2e

# e2e tests [non-interactive debug mode]
$ make e2e-dg name="jest_test_partial_description"

# type-check src/ and test/ (as CI does)
$ make typecheck
```

`make e2e` runs every E2E suite in one process. CI splits them across the parallel jobs of its `e2e` matrix instead, each with its own Postgres and Redis: `.github/scripts/e2e-shard.sh` sorts the suites that `jest --listTests` prints and gives shard *i* of *N* every *N*-th one, so each suite runs in exactly one shard. *N* is the number of entries in the matrix's `shard` list. Each shard's log lists its suites. A test or hook that runs longer than 60 s fails (`testTimeout` in `test/jest-e2e.json`), so a hung test fails fast rather than at the job's timeout.

The assignment ignores how long each suite takes, so a new suite moves the others between shards. If the slowest `e2e` job gets much slower than the others, change *N*. When Jest 30 comes in (issue #276), `jest --shard=i/N` replaces the script.

## Lint

The fix targets for lint and format use the dev container and need `docker.dev.env`. The check-only targets use the test container and need `docker.test.env`.

```bash
# fix
make lint

# check only (as CI does)
make lint-check
```

## Format

```bash
# fix
make format

# check only (as CI does)
make format-check
```

## Continuous integration

The **Universiteams CI** workflow (`.github/workflows/ci.yml`) runs on every PR to `main`, on every push to `main`, and by hand from the Actions tab. Its jobs run in parallel:

- `changes`: decides whether the app jobs, `boot` and `ansible-lint` run, with `.github/scripts/changes.sh`.
- `ci-scripts`: runs the tests in `.github/scripts/tests/`.
- `test-image`: builds the image's `base` stage once, with its layers cached in the GitHub Actions cache, and uploads it as an artifact kept for one day. To re-run a test job after that, re-run all jobs.
- `unit`: loads that image and runs the unit tests, as `make test` does, but on `docker-compose.ci.yml` where `make` uses `docker-compose.test.yml`. The two files run the same Postgres and Redis.
- `e2e`: runs the E2E suites in parallel shards (see Test), each loading the same image.
- `boot`: builds the release image for arm64, as in production, and starts it from `docker-compose.prod.yml` with an empty Postgres and Redis (`.github/scripts/boot-check.sh`). It passes once the migrations have run, `/readyz` answers `200` and the container is healthy. It fails, printing the logs, if the app exits or restarts, or isn't ready within 2 minutes. Then, on the same stack, it checks the read-only role `grafana_read` on the migrated schema (`.github/scripts/grafana-read-role-check.sh`), since a migration can break its grants, and that the Grafana tunnel's agent reaches Postgres and nothing else (`.github/scripts/pdc-agent-check.sh`), against a stand-in for Grafana's side. It doesn't start the amd64 image, Traefik or Alloy, or run the migrations on existing data, and it tests its own build of the commit, not the image CD publishes.
- `lint-and-format`: runs `npm run typecheck`, `npm run lint:check` and `npm run format:check` directly on the runner. The local Make targets run the same scripts in Docker.
- `terraform`: checks both Terraform root modules, `terraform/` and `terraform/grafana/`.
- `alloy`: checks `alloy/config.alloy`, and that the Grafana dashboards and alerts in `terraform/grafana/` query only metrics Alloy sends.
- `ansible-lint`: lints and tests `ansible/` when a PR or push changes that directory, `.github/workflows/ci.yml`, or the deployment inputs covered by the playbook tests (`.github/workflows/cd.yml` and `docker-compose.prod.yml`). It also runs if CI can't determine what changed. It skips on manual dispatch. Collections are installed from their pinned GitHub tags, cached by the requirements file, and installed with retries on cache misses.

`test-image`, `unit`, `e2e` and `lint-and-format` are the app jobs. On a PR, they're skipped when every changed file is one of these, and isn't a `.ts` or `.js` file:

- under `terraform/`, `ansible/`, `alloy/`, `traefik/` or `docs/`;
- a Markdown file;
- `docker-compose.prod.yml` or `docker-compose.obs.yml`.

Any other file runs them, `.github/` included. So does every push to `main` and every manual run, and so does a PR whose files can't be listed or whose head moved while they were. Terraform and Alloy checks always run. To change the list, edit `changes.sh` and its tests in `.github/scripts/tests/`.

`boot` runs with the app jobs, and also whenever `ansible-lint` does, so a PR that changes only `docker-compose.prod.yml` starts it.

**`CI passed` is the only required check on `main`.** It waits for every other job, fails if any of them failed or was cancelled, and counts a skipped job as passed. A new job joins it by being added to its `needs`, so jobs can be added, renamed or split without editing the `main` ruleset.

A new push to a PR cancels the PR's older run. Runs on `main` are never cancelled.

## Dependencies

Dependabot version-update PRs are paused (`open-pull-requests-limit: 0` in `.github/dependabot.yml`) until the planned dependency upgrades, which go one major version per PR. To turn them back on, remove that line. Dependabot alerts are a repository setting and are not affected.

## Technologies used

### Frontend

| Name                              | How it contributes to the project              |
| :-------------------------------- | :--------------------------------------------- |
| :necktie: TypeScript              | Programming language that builds on JavaScript |
| :rocket: Next.js                  | Fullstack framework for React.js               |
| :basket: Mantine                  | Really cool component library                  |
| :bone: HTML5 & CSS3               | The basics for the web!                        |
| :art: Sass CSS                    | Simple stylization                             |
| :framed_picture: Tabler Icons     | Icons Mantine-compatible                       |
| :card_index: React-PDF            | Make customizable PDF reports                  |
| :paintbrush: Prettier             | Nice code formatter                            |
| :triangular_ruler: ESLint         | Complete linter with strict rules              |
| :guide_dog: Husky                 | Git hooks to assure quality commits            |
| :test_tube: Jest                  | Easy unit testing                              |
| :package: TurboPack               | JavaScript very fast bundler                   |
| :page_with_curl: GitHub Actions   | CI/CD automation                               |
| :arrow_up_small: Deploy in Vercel | Deployment is very important!                  |

### Backend

| Name                               | How it contributes to the project                             |
| :--------------------------------- | :------------------------------------------------------------ |
| :necktie: TypeScript               | Programming language that builds on JavaScript                |
| :green_book: Node.js               | JavaScript runtime built on V8 JavaScript engine              |
| :cat: Nest.js                      | Framework for building efficient, scalable Node.js web apps   |
| :world_map: TypeORM                | Object-relational mapping (ORM) tool for Node.js              |
| :card_file_box: PostgreSQL         | Open-source relational database management system (RDBMS)     |
| :floppy_disk: JSON Web Token (JWT) | Compact and self-contained way for securely transmitting info |
| :paintbrush: Prettier              | Nice code formatter                                           |
| :triangular_ruler: ESLint          | Complete linter with strict rules                             |
| :test_tube: Jest                   | Easy unit testing                                             |
| :alembic: Supertest                | High-level HTTP abstraction for E2E integration testing       |
| :open_book: Swagger                | Interactive, machine and human-readable API documentation     |
| :gear: Traefik                     | HTTP reverse proxy and load balancer                          |
| :whale: Docker                     | Separates the app from the infrastructure with containers     |
| :cloud: Terraform                  | Infrastructure as code tool to manage the infra in any cloud  |
| :wrench: Ansible                   | Configures the production host and deploys each release       |
| :label: release-please             | Versions, changelogs and tags each release from the commits   |
| :earth_americas: Oracle Cloud      | OCI Always Free Ampere A1 (arm64) VM that hosts production    |

## Authors

| Name                        | GitHub Account                          |
| :-------------------------- | :-------------------------------------- |
| :octocat: Alejandro Recalde | :link: https://github.com/alereca       |
| :octocat: Nicolás Antonelli | :link: https://github.com/NicoAntonelli |
| :octocat: Joshua Acciarri   | :link: https://github.com/JAcciarri     |
