# Runbooks

What to do when a Grafana alert fires. Each alert's notification links to its section here. The alerts are defined in [`terraform/grafana/alerts.json`](../terraform/grafana/alerts.json). They all go to the Telegram group, critical ones also by email, and warnings without sound ([`terraform/grafana/README.md`](../terraform/grafana/README.md#3-alert-channels-once)).

Start with the stack's **Universiteams overview** dashboard, at `https://friendlysalsa2394.grafana.net`. **Explore** has the logs, such as `{env="prod", service="app"}`. Most fixes happen on the host:

```bash
$ $(terraform -chdir=terraform output -raw ssh_command)   # from the repository's root
$ cd /opt/universiteams
$ dc() { docker compose -p universiteams -f docker-compose.prod.yml "$@"; }
$ dc ps                              # each service, and how long it's been up
$ dc logs --since 30m <service>      # app, postgres, redis, reverse-proxy or alloy
```

When the trouble started with a deploy, roll back first and investigate after ([`ansible/README.md`](../ansible/README.md#roll-back)).

## Production sends no telemetry

**Critical.** Grafana Cloud has had no metrics from production for 10 minutes: the host, Docker or Alloy is down, or Alloy can't reach Grafana Cloud. No other alert can fire until the metrics are back.

1. Open [api.universiteams.com/docs](https://api.universiteams.com/docs). If it doesn't load and SSH doesn't answer either, the host is down: in the OCI console, open the instance, and reboot it if it's running, or start it if it's stopped.
2. If the host answers, check Alloy: `dc ps alloy` and `dc logs --since 30m alloy`. A `401` or `403` means Grafana Cloud refuses its token. Rotate it as [`terraform/grafana/README.md`](../terraform/grafana/README.md#day-2) says.
3. Start it again with `dc up -d alloy`.

## Postgres is down

**Critical.** Alloy's Postgres exporter can't connect to the database.

- If the API fails too, Postgres is down. `dc logs --since 30m postgres` says why. A full data volume is a common cause: see [Data volume almost full](#data-volume-almost-full). Start it with `dc up -d postgres`.
- If the API still works, only the exporter is failing. If Alloy's log has `password authentication failed for user "monitor"`, the `monitor` role's password doesn't match `POSTGRES_MONITOR_PASSWORD`. A deploy sets it again ([`ansible/README.md`](../ansible/README.md#deploy)).

## Redis is down

**Critical.** Alloy's Redis exporter can't connect to Redis. The API queues its emails in Redis, so it can't send them while Redis is down.

`dc logs --since 30m redis` says why. Start it with `dc up -d redis`.

## API answers with server errors

**Critical.** Over 5% of the API's responses in the last 10 minutes were 5xx, and there were at least 3.

- The overview's **Requests by status** shows when it started. **Warnings and errors** shows the API's error logs, with their stack traces.
- A 502 or 504 comes from Traefik: the API is down or doesn't answer in time. Check `dc ps app` and `dc logs --since 30m app`.
- A 500 comes from the API itself. Find the request's error in the logs: `{env="prod", service="app", level="error"}`.

## Data volume almost full

**Critical.** `/srv/data`, the block volume with Postgres's data and the certificates, is over 80% full. Postgres fails once it's full.

1. See what takes the space: `df -h /srv/data` and `sudo du -sh /srv/data/*`. The **Postgres** dashboard shows the database's size over time.
2. To grow the volume, raise `data_volume_gb` in [`terraform/`](../terraform/README.md) and apply. The tenancy's quota allows 200 GB of block storage in all, boot volume included. Then follow OCI's guide to resizing a block volume: rescan the disk on the host and grow its ext4 filesystem with `resize2fs`.

## Boot volume almost full

**Critical.** The host's boot volume is over 85% full. Docker's images and the journal live there. Container logs are rotated at 10 MB, so they rarely fill it.

1. See what takes the space: `df -h /`, `docker system df` and `journalctl --disk-usage`.
2. Remove the images that no container uses with `docker image prune -a`. A rollback pulls its image again. Trim the journal with `sudo journalctl --vacuum-size=500M`.

## No backup in 26 hours

**Critical.** The last backup uploaded to Object Storage is more than 26 hours old, or none is recorded. Backups run every day at 06:00 UTC ([`ansible/README.md`](../ansible/README.md#backups)).

1. See why the last run failed: `journalctl -u universiteams-backup`, or `{unit="universiteams-backup.service"}` in Explore.
2. Once it's fixed, back up now: `sudo systemctl start universiteams-backup`. The alert resolves within a few minutes of the upload.

If none is recorded, the host's backup script predates the metric: run `make host`, then back up now.

## A metrics source is down

**Warning.** Alloy can't scrape one of its sources, the alert's `job`:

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

**Warning.** A service's container stopped and Docker started it again. Deploys recreate containers, so they don't count. When every service restarts at once, the host rebooted: unattended upgrades reboot it at 09:00 UTC when an update needs it.

`dc logs --since 30m <service>` shows why it stopped. A process the kernel killed for memory also fires [A container ran out of memory](#a-container-ran-out-of-memory). If it keeps restarting after a deploy, roll back.

## A container ran out of memory

**Warning.** The kernel killed a process in the service's container because it used too much memory. Docker usually restarts the container.

The overview's **Memory by service** shows how its memory grew. See [Host memory almost full](#host-memory-almost-full).

## API responses are slow

**Warning.** The API's p95 latency over the last 15 minutes is over 1 second. The alert only checks windows with at least 10 requests.

The overview shows whether the API's CPU or Postgres's connections rose with it. The **Postgres** dashboard shows locks and long transactions. If it started with a deploy, roll back.

## Metrics near the free tier's limit

**Warning.** The stack has over 80% of the free tier's 10,000 active series.

See which source grew: `count by (job) ({env="prod"})` in Explore. To send fewer, tighten the keep-list in [`alloy/config.alloy`](../alloy/config.alloy). The change reaches production with the next release.

## Logs near the free tier's limit

**Warning.** At the last day's rate, a month of logs would use over 80% of the free tier's 50 GB.

See which service logs the most: `sum by (service) (bytes_over_time({env="prod"}[1h]))` in Explore, then which line it repeats. Fix it at the source, or drop those lines with a `stage.drop` in `alloy/config.alloy`'s `loki.process`.
