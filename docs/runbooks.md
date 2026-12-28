# Runbooks

What to do when a Grafana alert fires. Each alert's notification links to its section here. The alerts are defined in [`terraform/grafana/alerts.json`](../terraform/grafana/alerts.json). They all go to the Telegram group, critical ones also by email, and warnings without sound ([`terraform/grafana/README.md`](../terraform/grafana/README.md#3-alert-channels-once)).

Start with the stack's **Universiteams overview** dashboard, at `https://friendlysalsa2394.grafana.net`. **Explore** has the logs, such as `{env="prod", service="app"}`. Most fixes happen on the host:

```bash
$ $(terraform -chdir=terraform output -raw ssh_command)   # from the repository's root
$ cd /opt/universiteams
$ dc() { docker compose -p universiteams -f docker-compose.prod.yml --profile observability "$@"; }
$ dc ps                              # each service, and how long it's been up
$ dc logs --since 30m <service>      # app, postgres, redis, reverse-proxy, alloy or pdc-agent
```

When the trouble started with a deploy, roll back first and investigate after ([`ansible/README.md`](../ansible/README.md#roll-back)).

## Production sends no telemetry

**Critical.** Grafana Cloud has had no metrics from production for 10 minutes: the host, Docker or Alloy may be down, or Alloy may not be able to reach Grafana Cloud. Alerts that depend on those metrics are blind until they return; Grafana Cloud usage alerts can still fire.

1. Open [api.universiteams.com/docs](https://api.universiteams.com/docs). If it doesn't load and SSH doesn't answer either, check the instance in the OCI console. Start it if it's stopped. If it's running but unreachable, check for a network problem before rebooting it.
2. If the host answers, check Alloy: `dc ps alloy` and `dc logs --since 30m alloy`. A `401` or `403` means Grafana Cloud refuses its token. Rotate it as [`terraform/grafana/README.md`](../terraform/grafana/README.md#day-2) says.
3. Start it again with `dc up -d alloy`.

## API is down

**Critical.** In the last 5 minutes, the API's container was running in less than half of the metrics scrapes, and it stayed that way for 2 minutes. It's stopped, missing, or crashing on every start. Traefik has no route to a stopped container and answers 404, so [API answers with server errors](#api-answers-with-server-errors) stays quiet.

1. `dc ps -a app` shows its state: `Restarting` is a crash loop, `Exited` a container that stopped for good.
2. `dc logs --since 30m app` shows why it stopped. In Explore, that's `{env="prod", service="app"}`.
3. If it started with a deploy, roll back ([`ansible/README.md`](../ansible/README.md#roll-back)). Otherwise fix the cause and start it with `dc up -d app`.

A deploy leaves the API down for less than a minute, which doesn't fire this alert. The alert sees only whether the container runs. [API is unreachable from outside](#api-is-unreachable-from-outside) fires with it, and also when the API runs but its users can't reach it.

## API is unreachable from outside

**Critical.** For 3 minutes, at least two of the three outside locations haven't got a `200` from [api.universiteams.com/readyz](https://api.universiteams.com/readyz). Each one calls it every 2 minutes, as a user would: over DNS, TLS and Traefik.

The alerts that came with it say where to look:

| Also firing | Cause |
| :---------- | :---- |
| [API is down](#api-is-down) | The container isn't running |
| [Postgres is down](#postgres-is-down) or [Redis is down](#redis-is-down) | `/readyz` answers `503` while either one is down. [API answers with server errors](#api-answers-with-server-errors) counts those answers and can fire too |
| [Production sends no telemetry](#production-sends-no-telemetry) | The host, or its network |
| None | The API runs but doesn't answer, or its users can't get to it: go on below |

1. In Explore, the checks' own logs say what failed, from each location: `{env="prod", job="universiteams-api"}`.
2. **DNS** (`no such host`, or an address that isn't the host's): compare `dig +short api.universiteams.com` with `terraform -chdir=terraform output dns_records`, and fix the record.
3. **Certificate** (`x509`): see [API certificate expires soon](#api-certificate-expires-soon).
4. **Timeout or refused connection:** on the host, `dc ps reverse-proxy` and `curl -sk --resolve api.universiteams.com:443:127.0.0.1 https://api.universiteams.com/readyz`. If that answers, something blocks port 443 before Traefik: check the security list in [`terraform/network.tf`](../terraform/network.tf).
5. **`404`:** Traefik has no route to the API, because its container is stopped or unhealthy: `dc ps app`.
6. **It runs but hangs:** `dc logs --since 30m app`, then `dc restart app`.

A deploy doesn't fire it: each location misses the API once at most.

## API certificate expires soon

**Critical.** `api.universiteams.com`'s certificate has less than 14 days left. Traefik renews it 30 days before it expires, so renewals have been failing for about two weeks. Once it expires, browsers refuse the API, and this alert gives way to [API is unreachable from outside](#api-is-unreachable-from-outside).

1. Traefik logs why each renewal failed: `dc logs reverse-proxy | grep -i acme`, or `{env="prod", service="reverse-proxy"} |= "acme"` in Explore.
2. Let's Encrypt validates over port 443 (the TLS challenge), so it must reach the host there, at the address in `api.universiteams.com`'s DNS record. Every name in the certificate must resolve to the host.
3. Fix the cause, then make Traefik try again: `dc restart reverse-proxy`. Let's Encrypt limits failed validations per hour, so don't restart it in a loop.

## Postgres is down

**Critical.** Alloy's Postgres exporter can't connect to the database.

- If the API's readiness check also reports Postgres down, check `dc logs --since 30m postgres`. A full data volume is one possible cause: see [Data volume almost full](#data-volume-almost-full). Start it with `dc up -d postgres`.
- If the API can still reach Postgres, check the exporter. If Alloy's log has `password authentication failed for user "monitor"`, the `monitor` role's password doesn't match `POSTGRES_MONITOR_PASSWORD`. A deploy sets it again ([`ansible/README.md`](../ansible/README.md#deploy)).

## Redis is down

**Critical.** Alloy's Redis exporter can't connect to Redis. The API queues its emails in Redis, so it can't send them while Redis is down.

`dc logs --since 30m redis` says why. Start it with `dc up -d redis`.

## API answers with server errors

**Critical.** For 5 minutes, the rolling 10-minute window has had at least three 5xx responses, making up over 5% of the API's responses.

- The overview's **Requests by status** shows when it started. **Warnings and errors** shows the API's error logs, with their stack traces.
- A 502 or 504 comes from Traefik: the API is down or doesn't answer in time. Check `dc ps app` and `dc logs --since 30m app`.
- A 500 comes from the API itself. Find the request's error in the logs: `{env="prod", service="app", level="error"}`.

## Data volume almost full

**Critical.** `/srv/data`, the block volume with Postgres's data and the certificates, has been over 80% full for 15 minutes. Postgres cannot write once it's full.

1. See what takes the space: `df -h /srv/data` and `sudo du -sh /srv/data/*`. The **Postgres** dashboard shows the database's size over time.
2. To grow the volume, raise `data_volume_gb` in [`terraform/`](../terraform/README.md) and apply. The tenancy's quota allows 200 GB of block storage in all, boot volume included. Then follow OCI's guide to resizing a block volume: rescan the disk on the host and grow its ext4 filesystem with `resize2fs`.

## Boot volume almost full

**Critical.** The host's boot volume has been over 85% full for 15 minutes. Docker's images and the journal live there. Container logs rotate at 10 MB, with three files per container.

1. See what takes the space: `df -h /`, `docker system df` and `journalctl --disk-usage`.
2. Remove the images that no container uses with `docker image prune -a`. A rollback pulls its image again. Trim the journal with `sudo journalctl --vacuum-size=500M`.

## No backup in 26 hours

**Critical.** For 15 minutes, the reported last successful upload has been more than 26 hours old, or the host has reported metrics without a backup success timestamp. Backups run every day at 06:00 UTC ([`ansible/README.md`](../ansible/README.md#backups)).

1. See why the last run failed: `journalctl -u universiteams-backup`, or `{unit="universiteams-backup.service"}` in Explore.
2. Once it's fixed, back up now: `sudo systemctl start universiteams-backup`. The alert resolves after Grafana receives and evaluates a fresh success timestamp.

If none is recorded, check the journal and `/srv/data/node-textfile/backup.prom`. The script writes the timestamp after the upload, so a missing metric alone doesn't prove there are no backups in Object Storage.

## A metrics source is down

**Warning.** Alloy hasn't been able to scrape one of its sources for 5 minutes. Find it by the alert's `job`:

| `job` | Source |
| :---- | :----- |
| `integrations/unix` | The host |
| `integrations/cadvisor` | The containers |
| `integrations/postgres` | Postgres's exporter |
| `integrations/redis` | Redis's exporter |
| `traefik` | Traefik |

The alerts on that source's metrics can't fire until it's back. Alloy's log names the error: `dc logs --since 30m alloy`. For `traefik`, also check `dc ps reverse-proxy`.

## Host memory almost full

**Warning.** The host has used over 90% of its memory for 10 minutes. The containers have no memory limits. When memory runs out, the kernel kills a process: see [A container ran out of memory](#a-container-ran-out-of-memory).

The overview's **Memory by service** shows which service is growing, as does `docker stats --no-stream`. Restarting it frees the memory for now: `dc restart <service>`.

## A container restarted

**Warning.** A service's container stopped and Docker started it again. A replacement container from a deploy doesn't count as a restart. When every service restarts at once, check whether the host rebooted: unattended upgrades reboot it at 09:00 UTC when an update needs it.

`dc logs --since 30m <service>` shows why it stopped. A process the kernel killed for memory also fires [A container ran out of memory](#a-container-ran-out-of-memory). If it keeps restarting after a deploy, roll back.

A container that dies within seconds of each start is rarely running when Alloy scrapes, once a minute, so this alert can miss the crash loop. The alerts for that are [API is down](#api-is-down), [Postgres is down](#postgres-is-down), [Redis is down](#redis-is-down), [A metrics source is down](#a-metrics-source-is-down) for Traefik, and [Production sends no telemetry](#production-sends-no-telemetry) for Alloy. `pdc-agent`, the [Grafana tunnel](../ansible/README.md#the-grafana-tunnel)'s agent, has none: without it Grafana can't query Postgres, but the API is fine.

## A container ran out of memory

**Warning.** The kernel killed a process in the service's container because it used too much memory. Docker usually restarts the container.

The overview's **Memory by service** shows how its memory grew. See [Host memory almost full](#host-memory-almost-full).

## API responses are slow

**Warning.** For 15 minutes, the API's p95 latency over the rolling 15-minute window has been over 1 second, with at least 10 requests in that window.

The overview shows whether the API's CPU or Postgres's connections rose with it. The **Postgres** dashboard shows locks and long transactions. If it started with a deploy, roll back.

## Metrics near the free tier's limit

**Warning.** The stack has been above 80% of its active series allowance for an hour (10,000 series on the free tier).

See which source grew: `count by (job) ({env="prod"})` in Explore. To send fewer, tighten the keep-list in [`alloy/config.alloy`](../alloy/config.alloy). The change reaches production with the next release. The `universiteams-*` jobs are the outside checks, about 40 series for each location a check runs from ([`terraform/grafana/synthetic.tf`](../terraform/grafana/synthetic.tf)).

## Logs near the free tier's limit

**Warning.** For an hour, the last day's log rate has projected more than 80% of the stack's included monthly usage (50 GB on the free tier).

See which service logs the most: `sum by (service) (bytes_over_time({env="prod"}[1h]))` in Explore, then which line it repeats. Fix it at the source, or drop those lines with a `stage.drop` in `alloy/config.alloy`'s `loki.process`.
