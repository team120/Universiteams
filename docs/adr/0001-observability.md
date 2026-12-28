# ADR-0001: Observability on the Grafana Cloud free tier, with Alloy, as code

**Status:** Accepted
**Date:** 2026-12-08
**Issues:** epic [#286](https://github.com/team120/Universiteams/issues/286); this ADR lands with [#318](https://github.com/team120/Universiteams/issues/318)

## Context

Production is one OCI Always Free A1 VM running the API, Postgres, Redis and Traefik with Docker Compose ([`terraform/README.md`](../../terraform/README.md), [`ansible/README.md`](../../ansible/README.md)). After New Relic was removed (#281), the only signals were `docker compose logs` on the host, OCI's instance metrics and an external check on `/docs`. Nothing alerted when the API, the database or the nightly backup failed.

What we need:

- Logs and metrics from every service, the host and the backups, kept off the host so they survive it.
- Alerts that reach the team on their phones (Telegram), and fire even when the host itself is down.
- Everything reviewable in PRs and reproducible: no hand-built dashboards or alert rules.
- No cost, and little maintenance for a small team that already knows Prometheus and Grafana.

## Decision

- **Backend:** a Grafana Cloud free stack (Prometheus, Loki, alerting, Synthetic Monitoring) in the **Brazil** region.
- **Collection:** one pinned Grafana Alloy container in `docker-compose.prod.yml` ([`alloy/config.alloy`](../../alloy/config.alloy)). It ships:
  - every container's logs, with the API's JSON `level` as a label, and the host's journal;
  - host metrics (node exporter), each container's metrics (cAdvisor), Traefik's, Postgres's (as a `monitor` role with `pg_monitor`) and Redis's, every minute, through a keep-list;
  - the nightly backup's last success time, from a textfile the backup script writes.
- **Grafana-side resources as code:** a separate Terraform root module, [`terraform/grafana/`](../../terraform/grafana/README.md), with its state in the existing OCI bucket under its own key. The first step was Alloy's write-only token (#318). Dashboards, alert rules, Telegram and email routing, and the synthetic checks are now managed there.
- **Credentials:** Alloy's token and the `monitor` password are `production` environment secrets that CD writes to `alloy.env` on the host, apart from the app's `docker.prod.env`. Terraform's own token stays in a local, gitignored `terraform.tfvars`, like OCI's credentials.
- **Queries on production's database** go through a tunnel that an agent on the host opens to Grafana Cloud (private data source connect), so no port opens. It reaches only Postgres, as a role that can read some columns ([`ansible/README.md`](../../ansible/README.md#the-grafana-tunnel)). Added on 2026-12-28.
- **An `env` label on every series and log line** (`prod`; `local` for `make obs`), so a QA environment (#302) can share the stack.

## Options considered

| Option | Complexity | Cost | Fit | Verdict |
| :----- | :--------- | :--- | :-- | :------ |
| A. Grafana Cloud free + Alloy, as code | Medium | Free within the limits | Follows the existing Terraform, Ansible and CD patterns; the team knows Prometheus | **Chosen** |
| B. Self-hosted Prometheus, Loki and Grafana on the A1 VM | High | Free, but takes RAM and disk from the 12 GB host | Dies with the host, so it can't alert that the host is down | Rejected for now; Alloy makes a later move easy |
| C. OpenTelemetry first (SDK in the app, OTLP to Alloy) | Medium-High | Free | Brings traces, but auto-instrumentation is sensitive to the pending Node and NestJS upgrades (#276, #277) | Deferred: traces after those upgrades |
| D. Alloy as a native systemd service, installed by `host.yml` | Medium | Free | Survives a Docker failure, needs no privileged container and reads the journal natively, but adds a second deploy path for configuration and secrets | Alternative to the container; revisit if Docker failures go unseen |

### Why Brazil

A stack's region can't change; moving means a new stack. Brazil (São Paulo) is:

- **closest to the team** that reads the dashboards and gets the alerts (Argentina): about 30-40 ms, against about 150 ms to North America;
- **a different failure domain from the host**: another provider and region than OCI `ca-montreal-1`, so the rules that alert on a silent host keep running through a Montreal outage. A Canada stack would share the metro with the host.

Ingestion latency doesn't matter: Alloy batches and buffers in a write-ahead log. Synthetic Monitoring probes are chosen per check, independently of the stack's region.

### Free-tier budget

The free tier (checked 2026-12-08) allows 10k active series, 50 GB of logs a month, 14 days of retention, 100k Synthetic Monitoring API executions a month and 3 users.

- **Series:** `make obs` measured about 660 for the host, containers, Traefik, Postgres and Redis together, on a 10-CPU Docker Desktop VM with 8 containers; production has 2 CPUs and 5 containers. With the app's own metrics (#320), the estimate is about 3.2k, a third of the limit. The keep-list in `alloy/config.alloy` is what holds it there.
- **Logs:** well under 1 GB a month at today's traffic. The API's request lines are the bulk; the health checks don't log them.
- **Synthetic Monitoring:** the API every 2 minutes from 3 probes and the frontend every 5 minutes from 2, about 82k executions in a 30-day month, 85k in a 31-day one. `terraform test` fails if a change takes them over the limit. Each location a check runs from adds about 40 series, 200 in all.

## Consequences

**Easier**

- Alerts reach the team when the host, Docker or Alloy is down: Grafana Cloud evaluates the rules outside the host.
- Dashboards and alert rules are reviewed in PRs, and `make obs` tries pipeline changes locally first.
- A QA environment can ship to the same stack under another `env`.

**Harder**

- Two Terraform root modules, both checked in CI.
- Alloy runs privileged, with the Docker socket and the host's root mounted read-only. Traefik already had the socket; privileged is new. It's needed for cAdvisor.
- A change to `alloy/config.alloy` reaches production only with a release, like any deploy.
- Telemetry lives in Brazil while the database stays in Canada. Logs carry little personal data: session cookies are redacted (#316), but request lines include the client's IP, and a Postgres error can include a value, such as an email in a unique-constraint error. Grafana Cloud keeps them 14 days.

**Found while building it** (#318)

- The node exporter's network collector is off: Alloy has its own network namespace, to reach the other services by name, so it would count only Alloy's traffic. cAdvisor's root cgroup reports the host's network card instead.
- cAdvisor needs containerd's socket as well as Docker's to see each container.
- The `monitor` password reaches psql on its input, never on a command line, and the role script stops Postgres from logging the statement that holds it, since Postgres's logs are shipped too.

**To revisit**

- Terraform apply from CD (#296) would need Terraform's Grafana token as a secret.
- Series and log usage after the first month.
- Traces (option C) after #276 and #277; real-user monitoring with Grafana Faro in the frontend; Database Observability, which needs `pg_stat_statements`.
