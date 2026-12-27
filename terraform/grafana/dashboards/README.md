# Dashboards

Each JSON file here is a dashboard in the Grafana Cloud stack's **Universiteams** folder. Terraform applies them ([`../dashboards.tf`](../dashboards.tf)), and Grafana's UI shows them read-only: change the files instead. `make obs` loads the same files into the local Grafana.

| File | Dashboard | Source |
| :--- | :-------- | :----- |
| `overview.json` | **Universiteams overview**: start here. Requests, errors and latency at Traefik; Postgres and Redis up; backup age; uptime, response time and certificate as the outside checks see them; CPU and memory per service; disk usage; restarts; warnings and errors from the logs | Written for this project |
| `host.json` | Host: CPU, load, memory, disk I/O and space | The node exporter's mixin ([prometheus/node_exporter](https://github.com/prometheus/node_exporter/tree/master/docs/node-mixin)), as rendered by [monitoring-mixins/website](https://github.com/monitoring-mixins/website). Apache-2.0 |
| `containers.json` | Containers: CPU, memory, network and disk I/O per container | Grafana's Docker mixin ([grafana/jsonnet-libs](https://github.com/grafana/jsonnet-libs/tree/master/docker-mixin)). Apache-2.0 |
| `postgres.json` | Postgres: transactions, rows, buffers, cache hits, connections | The exporter's mixin ([prometheus-community/postgres_exporter](https://github.com/prometheus-community/postgres_exporter/tree/master/postgres_mixin)). Apache-2.0 |
| `redis.json` | Redis: clients, commands, memory, keys, hits and misses | The exporter's dashboard ([oliver006/redis_exporter](https://github.com/oliver006/redis_exporter/tree/master/contrib)). MIT |
| `traefik.json` | Traefik: requests, status codes, latency against SLOs, sizes, connections | Traefik Labs' dashboard ([traefik/traefik](https://github.com/traefik/traefik/tree/master/contrib/grafana)). MIT |

Every dashboard has:

- a **Data source** variable, which defaults to the stack's Prometheus (`grafanacloud-prom`), and an **Environment** variable, which defaults to `prod`. Every query filters on `env="$env"`, so production and a future QA environment can share the stack;
- the `universiteams` tag: the **Universiteams** menu at the top of each dashboard lists the others by it, and keeps the time range and variables.

## Vendored dashboards

All but the overview are copies of their projects' dashboards. [`../dashboards.py`](../dashboards.py) downloads each one at a pinned commit and adapts it the same way each time; `licenses/` holds those projects' license and notice files, which these changed copies carry. Don't edit the copies by hand: `make dashboards` rewrites them.

In every one, it:

- points each query at the **Data source** variable, and adds the **Environment** variable, with `env="$env"` in every selector;
- replaces fixed rate windows (`[1m]`, `[5m]`, Traefik's `$interval`) with `$__rate_interval`. Alloy scrapes every 60 seconds, so a 1-minute window holds a single sample and `rate()` returns nothing;
- makes every row span the grid's 24 columns. Grafana 13's dashboard API, which Terraform uses, rejects the Docker mixin's rows: they have no width;
- sets the uid, title, tag and menu above, and a 1-minute refresh.

And in each:

- **Host:** filters on `job="integrations/unix"` instead of `job="node"`, and drops the Kubernetes `cluster` variable. It drops the network panels: the node exporter runs in Alloy's container and sees only that container's network. The overview's **Host network** panel shows the host's network card, from cAdvisor.
- **Containers:** drops **Disk usage**: cAdvisor reports no filesystem usage per container on overlayfs.
- **Postgres:** drops from **Buffers** the three counters that Postgres 17 moved out of `pg_stat_bgwriter`.
- **Redis:** drops the Kubernetes `namespace` variable, and the **Memory Usage** gauge, which divides by `maxmemory`: Redis runs without one.
- **Traefik:** nothing more.

To update one, set a newer commit in `UPSTREAMS` in `dashboards.py`, run `make dashboards`, and look at the result in the local Grafana (`make obs`).

## Changing the overview or adding a dashboard

1. `make obs` and open the dashboard at <http://localhost:3001>, folder **Universiteams**. Edit it there and save.
2. **Export** → **Export as JSON**, in the classic format: `panels` at the top level, not a Kubernetes resource. Leave **Export the dashboard to use in another instance** off: the data sources are already variables. Copy it over the file, keeping its `uid`.
3. A new dashboard needs a uid starting with `universiteams-`, the `universiteams` tag, and the `datasource` and `env` variables: copy them from `overview.json`. Start each Prometheus selector with `env="$env"`.
4. `make dashboards-check`. CI runs it too.
5. After the merge, `terraform apply` in `terraform/grafana` (see [its README](../README.md#5-plan-and-apply)).

`make dashboards-check` checks the points in step 3, that each panel has a size and fits the 24-column grid (Grafana's dashboard API rejects the dashboard otherwise, but only at `terraform apply`), and that [`alloy/config.alloy`](../../../alloy/config.alloy)'s keep-list has every metric the dashboards query, apart from the outside checks' (`SYNTHETIC_METRICS` in `dashboards.py`), which don't go through Alloy. Alloy drops the rest before it leaves the host, so a panel on one stays empty. To chart a new metric, add it to the keep-list: it reaches production with the next release, while `terraform apply` updates the dashboards at once, so the panel stays empty until that release is deployed.

Locally the **Last backup**, **Disk usage** and **From outside** panels stay empty: no backup runs on your machine, Docker Desktop's VM has no `/` or `/srv/data` disk, and the outside checks only call production.
