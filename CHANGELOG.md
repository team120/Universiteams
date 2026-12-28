# Changelog

All notable changes to this project will be documented in this file.

## [1.20.0](https://github.com/team120/Universiteams/compare/v1.19.0...v1.20.0) (2026-12-28)


### Features

* **infra:** add the Grafana tunnel's network and token ([#405](https://github.com/team120/Universiteams/issues/405)) ([690d76c](https://github.com/team120/Universiteams/commit/690d76cf5c5e1eab7330341994576446ac4a73ce))
* **infra:** run the Grafana tunnel's agent on the API host ([#407](https://github.com/team120/Universiteams/issues/407)) ([a83d142](https://github.com/team120/Universiteams/commit/a83d142a61b6a9530aad2657e4b790a6ecc7e65c))

## [1.19.0](https://github.com/team120/Universiteams/compare/v1.18.2...v1.19.0) (2026-12-28)


### Features

* **infra:** add a read-only Postgres role for Grafana ([#393](https://github.com/team120/Universiteams/issues/393)) ([d7a79c4](https://github.com/team120/Universiteams/commit/d7a79c418b351b99ab09db10b2b4ea3a5525cb20))

## [1.18.2](https://github.com/team120/Universiteams/compare/v1.18.1...v1.18.2) (2026-12-28)


### Fixes

* replace @sendinblue/client with native fetch Brevo sender ([#401](https://github.com/team120/Universiteams/issues/401)) ([3fa79b9](https://github.com/team120/Universiteams/commit/3fa79b94b37674bd787cdabac9542db0dca0049f))
* replace the legacy Sendinblue email client ([3fa79b9](https://github.com/team120/Universiteams/commit/3fa79b94b37674bd787cdabac9542db0dca0049f))

## [1.18.1](https://github.com/team120/Universiteams/compare/v1.18.0...v1.18.1) (2026-12-28)


### Fixes

* rate-limit auth endpoints and stop revealing registered emails ([#375](https://github.com/team120/Universiteams/issues/375)) ([f2c9086](https://github.com/team120/Universiteams/commit/f2c90865a6d6791e66510bf4792551843e4675f4))

## [1.18.0](https://github.com/team120/Universiteams/compare/v1.17.4...v1.18.0) (2026-12-27)


### Features

* **infra:** alert when the API can't be reached from outside or its certificate is about to expire ([#392](https://github.com/team120/Universiteams/issues/392)) ([f58ecf7](https://github.com/team120/Universiteams/commit/f58ecf752b47ec6c0dd5a1bab212dca714b23f9a))
* **infra:** alert when the API isn't running ([#389](https://github.com/team120/Universiteams/issues/389)) ([f0c94c3](https://github.com/team120/Universiteams/commit/f0c94c3d38ad41919c1874452a7d10c7dbb11d44))


### Fixes

* publish local Docker ports only on localhost ([#374](https://github.com/team120/Universiteams/issues/374)) ([d2e3216](https://github.com/team120/Universiteams/commit/d2e32164ccfb77c560e1d289da593426d5b5fa7b))
* stop project admins from taking over the leader role ([#376](https://github.com/team120/Universiteams/issues/376)) ([0d757c0](https://github.com/team120/Universiteams/commit/0d757c01452df74977ba50503bab9c697ce350f0))

## [1.17.4](https://github.com/team120/Universiteams/compare/v1.17.3...v1.17.4) (2026-12-27)


### Fixes

* start the API on Node 24 ([#384](https://github.com/team120/Universiteams/issues/384)) ([e4ae222](https://github.com/team120/Universiteams/commit/e4ae2225083f7edc1077740a7383114acc0846b3))

## [1.17.3](https://github.com/team120/Universiteams/compare/v1.17.2...v1.17.3) (2026-12-27)


### Fixes

* validate and whitelist write request bodies ([#377](https://github.com/team120/Universiteams/issues/377)) ([cea3978](https://github.com/team120/Universiteams/commit/cea39786471d007614b278170c6b00af20d14571))

## [1.17.2](https://github.com/team120/Universiteams/compare/v1.17.1...v1.17.2) (2026-12-10)


### Fixes

* **seed:** give the seed's demo accounts random passwords outside dev and tests ([#358](https://github.com/team120/Universiteams/issues/358)) ([5a68aaa](https://github.com/team120/Universiteams/commit/5a68aaa27fde97e872a0d58e578a07deb6d68908))

## [1.17.1](https://github.com/team120/Universiteams/compare/v1.17.0...v1.17.1) (2026-12-10)


### Fixes

* **infra:** install the nightly backup with each deploy, so changes to it reach the host ([#349](https://github.com/team120/Universiteams/issues/349)) ([52a88b0](https://github.com/team120/Universiteams/commit/52a88b0dc02939706ab8b29c9d63b2c6f0e389d2))

## [1.17.0](https://github.com/team120/Universiteams/compare/v1.16.0...v1.17.0) (2026-12-10)


### Features

* **infra:** alert on telemetry, Postgres, Redis, API errors, disks, backups and usage ([#339](https://github.com/team120/Universiteams/issues/339)) ([7b7fa26](https://github.com/team120/Universiteams/commit/7b7fa264925e34d2d506d00d72e97a1e749dfb61))


### Fixes

* **infra:** spell the alert rules' no-data state as Grafana's API accepts ([#341](https://github.com/team120/Universiteams/issues/341)) ([7bc9c99](https://github.com/team120/Universiteams/commit/7bc9c992e52bc2b68f87012d65470e156ab20aad))

## [1.16.0](https://github.com/team120/Universiteams/compare/v1.15.1...v1.16.0) (2026-12-10)


### Features

* **infra:** route Grafana alerts to Telegram and email by severity ([#336](https://github.com/team120/Universiteams/issues/336)) ([d3c54b9](https://github.com/team120/Universiteams/commit/d3c54b9e6f4619992c11bdeeacb1a0a4ab6c2ff6))

## [1.15.1](https://github.com/team120/Universiteams/compare/v1.15.0...v1.15.1) (2026-12-09)


### Fixes

* **infra:** make the Containers dashboard valid for Grafana's dashboard API ([#332](https://github.com/team120/Universiteams/issues/332)) ([2610cb1](https://github.com/team120/Universiteams/commit/2610cb170f3e363dba46b7ffb0ac01d34161b246))

## [1.15.0](https://github.com/team120/Universiteams/compare/v1.14.1...v1.15.0) (2026-12-09)


### Features

* **infra:** add Grafana dashboards for the API and its services, managed with Terraform ([#330](https://github.com/team120/Universiteams/issues/330)) ([987da60](https://github.com/team120/Universiteams/commit/987da60ed7a434c82b729f94491e930151bc9bc6))

## [1.14.1](https://github.com/team120/Universiteams/compare/v1.14.0...v1.14.1) (2026-12-09)


### Fixes

* **infra:** keep Traefik's service label on request metrics ([#328](https://github.com/team120/Universiteams/issues/328)) ([0227ecd](https://github.com/team120/Universiteams/commit/0227ecd6509ecf4e47cc1e27f2450e42aa617d1f))

## [1.14.0](https://github.com/team120/Universiteams/compare/v1.13.0...v1.14.0) (2026-12-08)


### Features

* **infra:** ship logs and metrics to Grafana Cloud with Alloy ([#325](https://github.com/team120/Universiteams/issues/325)) ([91e7cfe](https://github.com/team120/Universiteams/commit/91e7cfeae17eac258ce23d820c6fededa2eeb74e))

## [1.13.0](https://github.com/team120/Universiteams/compare/v1.12.1...v1.13.0) (2026-12-08)


### Features

* **health:** add /livez and /readyz health checks ([#323](https://github.com/team120/Universiteams/issues/323)) ([d82c068](https://github.com/team120/Universiteams/commit/d82c068c87bd2376a5dda40a5a99419f11d94954))

## [1.12.1](https://github.com/team120/Universiteams/compare/v1.12.0...v1.12.1) (2026-12-08)


### Fixes

* **logging:** stop writing session cookies to the request logs ([#321](https://github.com/team120/Universiteams/issues/321)) ([7e3bb82](https://github.com/team120/Universiteams/commit/7e3bb82b1da6d7e141e2078eb51a2f96039a92a8))

## [1.12.0](https://github.com/team120/Universiteams/compare/v1.11.0...v1.12.0) (2026-12-08)


### Features

* **infra:** reset the production database to the seed while it holds only demo data ([#314](https://github.com/team120/Universiteams/issues/314)) ([76b29d3](https://github.com/team120/Universiteams/commit/76b29d346516e7205793b73513a858b57b277608)), closes [#313](https://github.com/team120/Universiteams/issues/313)

## [1.11.0](https://github.com/team120/Universiteams/compare/v1.10.0...v1.11.0) (2026-12-08)


### Features

* **projects:** add a plain-text summary to each project in the list ([#309](https://github.com/team120/Universiteams/issues/309)) ([b2ea11c](https://github.com/team120/Universiteams/commit/b2ea11ce4a5ac24cb70b1661bafc6d78c936725d))
* **seed:** add about 50 generated projects to the dev seed ([#312](https://github.com/team120/Universiteams/issues/312)) ([76344d0](https://github.com/team120/Universiteams/commit/76344d05d901464ae5c878beae1aa12dec2d63d0))

## [1.10.0](https://github.com/team120/Universiteams/compare/v1.9.0...v1.10.0) (2026-12-08)


### Features

* **infra:** back up the database nightly to OCI Object Storage ([#299](https://github.com/team120/Universiteams/issues/299)) ([181db2b](https://github.com/team120/Universiteams/commit/181db2b062626c4f9434b25f8b1bd301777a4322))

## [v1.9.0] - 2026-12-07

Relaunches production on Oracle Cloud (OCI) Always Free.

### Features

- Members comment on posts, anyone reads them (#271)
- Members post in their project, anyone reads them (#269)
- Add enrollment invitations (#216)
- Fail fast at startup when a required env variable is missing (#274)

### Fixes

- Take the email sender address from EMAIL_USER instead of hardcoding it (#293)
- Return 400 when renaming a project to a deleted project's name (#275)
- Return 400 for a taken project name on create (#264)
- Answer 403 when a logged-in user lacks the project role (#262)
- Remove project and user links when deleting an interest (#260)
- Sanitize join-request and invitation messages (#261)
- Logout ends only the current session (#259)
- Delete the token cookies on logout instead of emptying them (#258)
- Answer 401 on verify-email for a deleted user (#257)
- Answer 200 OK on logout (#256)
- Build full-text queries from the search words, and bind the fuzzy term (#245)
- Sort project pages before paginating, newest first by default (#243)
- Stop exposing user emails on public project and user endpoints (#242)
- Renew an expired access token on GET /auth/me (#226)
- Parse cookie settings instead of passing env strings (#225)
- Count only accepted enrollments and list sent invitations (#222)

### Infrastructure

- Upgrade Postgres from 12.8 to 18.7 (#297)
- Configure the OCI host and deploy with Ansible (#291)
- Provision OCI Always Free with Terraform (#290)
- Remove New Relic (#289)
- Build multi-arch images with docker-bake.hcl and publish them to GitHub Container Registry (#288)
- Default dev cookies to lax and not Secure for the frontend's API proxy (#228)
- Bump dev Traefik to v2.11 for Docker Engine 29 (#196)
- Route Traefik to pgAdmin port 80 in dev (#204)
- Remove the obsolete compose version key (#206)
- Use uppercase AS in the Dockerfile dev stage (#208)

### Maintenance

- Pause Dependabot version-update PRs until the Phase 4 upgrades (#250)
- Remove the deprecated baseUrl from tsconfig (#230)
- Make lint and format checks read-only in CI, and stop echoing env secrets (#212)
- Update retired GitHub Actions and use the gha build cache
- Limit the Spanish-messages rule to the exceptions we throw (#273)
- Ask Codex for exhaustive single-pass reviews (#219)
- Add AGENTS.md with review guidelines and check-only Make targets (#214)
- Document local env setup and add a dev env example (#210)

## [v1.8.1] - 2024-09-18

- Fix project service update project method wrong relations management
- Refactor user query creator to enhance full text search functionality and add new user properties

## [v1.8.0] - 2024-09-18

- Merge pull request #193 from team120/152-support-full-and-fuzzy-text-search-for-users-route

## [v1.7.1] - 2024-08-29

- Revert merge of pull request #189 from team120/188-only-allow-leaders-to-kick-or-promote-users

## [v1.7.0] - 2024-08-29

- Merge pull request #190 from team120/999-check-and-modify-for-all-returning-api-messages-from-english-to-spanish
- Merge pull request #189 from team120/188-only-allow-leaders-to-kick-or-promote-users

## [v1.6.0] - 2024-08-29

- Merge pull request #186 from team120/172-check-for-all-unique-fields-in-application-and-update-database
- Merge pull request #185 from team120/feat/174-send-email-when-a-user-request-enrollment-to-a-project

## [v1.5.0] - 2024-08-28

- Merge pull request #187 from team120/178-implement-a-specific-error-type-for-foreign-key-violations
- Merge pull request #171 from team120/138-admin-promotion-endpoint-superadmin-only
- Merge pull request #170 from team120/157-remove-projectrefcounter-and-userrefcounter-from-interest-entity

## [v1.4.4] - 2024-08-20

- Fix bug when registering a department in profile route

## [v1.4.3] - 2024-08-19

- Add missing 'newrelic' import for cloud logging configuration

## [v1.4.2] - 2024-08-17

- Remove 'newrelic' import from main.ts

## [v1.4.1] - 2024-08-17

- Refactor deployment workflow and add New Relic integration

## [v1.4.0] - 2024-08-14

- Fix verification email link
- Merge pull request #162 from team120/161-delete-project-endpoint--update-project-add-leader-validation
- Merge pull request #163 from team120/147-use-transactions-when-a-route-involves-multiple-steps-that-need-to-either-all-succeed-or-all-fail
- Merge pull request #164 from team120/fix/not-displaying-new-projects-get-all

## [v1.3.2] - 2024-08-13

- Dummy release to fix deploy pipeline

## [v1.3.1] - 2024-08-13

- Dummy release to fix deploy pipeline

## [v1.3.0] - 2024-08-13

- Fix Refresh Token handling
- Logout endpoint implemented
- Crud for institutions facility departments (admin only)
- Remove referenceOnly property from ResearchDepartment entity
- Remove referenceOnly property from Project entity

## [v1.2.5] - 2024-08-10

- Fix page not found when trying to visit verify email link
- Refactor verifyEmail method in AuthController to generate and append new token cookies, so previous ones with old data are invalidated

## [v1.2.4] - 2024-08-09

- Fix production deployment ssl config

## [v1.2.3] - 2024-08-09

- Update production SAME_SITE_POLICY to none in create-env-file.sh

## [v1.2.2] - 2024-08-09

- Update production FRONTEND_HOST in create-env-file.sh
- Fix project query creator findOne current user data by adding missing subquery
- Refactor UserAffiliationShowDto to remove unused id property

## [v1.2.1] - 2024-08-08

- Remove passphrase from SSH configuration in cd.yml
- Remove USER_PASSWORD env var use in cd.yml

## [v1.2.0] - 2024-08-08

- Terraform manifests
- Profile routes
- Users put/push routes
- Enrollments routes
