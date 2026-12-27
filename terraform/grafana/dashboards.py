#!/usr/bin/env python3
"""Vendors and checks the Grafana dashboards in dashboards/, and checks the alerts in
alerts.json: Terraform applies both.

    python3 terraform/grafana/dashboards.py vendor   # rewrite the vendored dashboards
    python3 terraform/grafana/dashboards.py check    # what CI runs
    python3 terraform/grafana/dashboards.py test-alerts   # promtool's tests, in Docker

`vendor` downloads each upstream dashboard in UPSTREAMS at its pinned commit and adapts it
to this stack. To change a vendored dashboard, change its entry here and run `vendor`:
edits made by hand to its JSON are lost on the next run.

`check` fails when a dashboard in dashboards/:
- lacks the universiteams- uid prefix or tag, or the datasource and env variables;
- has a panel whose gridPos Grafana 13's dashboard API rejects: off the 24-column grid,
  or without a width or height;
- has a Prometheus selector that doesn't start with env="$env", or a Loki query without it;
- queries a metric that neither alloy/config.alloy keeps nor the outside checks publish
  (SYNTHETIC_METRICS), which never reaches Grafana Cloud.

It also fails when an alert in alerts.json:
- has an id that doesn't make a Grafana uid, a field it doesn't know or lacks one, a
  severity the notification policy doesn't route, or a title another alert has;
- has an expression that breaks the dashboards' rules above: it would return nothing, which
  is OK, so the alert would never fire;
- links to a section that docs/runbooks.md doesn't have.

`test-alerts` runs promtool's tests in tests/alerts.promtest.yml, whether each alert fires
when it should, with the Prometheus image that docker-compose.obs.yml pins. It writes
alerts.json as a Prometheus rule file, with $env set as alerting.tf sets it, next to a copy
of the tests in a temporary directory, which it removes after. The expressions are the
ones Grafana runs: alerting.tf applies them as Prometheus rules.

Standard library only, so CI runs it with the runner's Python. Its unit tests are in
tests/test_dashboards.py; `make dashboards-check` runs them, `check` and `test-alerts`.
"""

from __future__ import annotations

import json
import os
import re
import shutil
import subprocess
import sys
import tempfile
import urllib.request
from dataclasses import dataclass
from pathlib import Path

HERE = Path(__file__).resolve().parent
DASHBOARDS = HERE / "dashboards"
LICENSES = DASHBOARDS / "licenses"
ALLOY_CONFIG = HERE.parent.parent / "alloy" / "config.alloy"
ALERTS = HERE / "alerts.json"
PROMTOOL_TESTS = HERE / "tests" / "alerts.promtest.yml"  # its rule_files: alerts.rules.json
OBSERVABILITY_COMPOSE = HERE.parent.parent / "docker-compose.obs.yml"
ENV = "prod"  # alerting.tf's local.env
# What Synthetic Monitoring's probes publish for the checks in synthetic.tf, straight to
# Grafana Cloud. Not all of it: the ones the alerts and dashboards may use.
SYNTHETIC_METRICS = (
    "probe_duration_seconds",
    "probe_ssl_earliest_cert_expiry",
    "probe_success",
)
RUNBOOKS = HERE.parent.parent / "docs" / "runbooks.md"

# Panels reach their data sources through the dashboard's variables, which default to a
# Grafana Cloud stack's own UIDs; the local Grafana uses the same ones
# (alloy/local/grafana-datasources.yaml).
PROMETHEUS = {"type": "prometheus", "uid": "${datasource}"}
LOKI_UID = "${logs}"


@dataclass(frozen=True)
class Upstream:
    file: str
    title: str
    repo: str
    commit: str
    path: str
    license: str
    # (repo, commit, file) of each license or notice its copies must carry.
    notices: tuple[tuple[str, str, str], ...]
    # Text replacements in every query, variable query and panel title, in order.
    replace: tuple[tuple[str, str], ...] = ()
    drop_variables: tuple[str, ...] = ()
    # Panel titles, rows included: a row's panels are listed too.
    drop_panels: tuple[str, ...] = ()
    # Metrics whose queries are removed from their panels.
    drop_metrics: tuple[str, ...] = ()


UPSTREAMS = (
    Upstream(
        file="host.json",
        title="Host",
        repo="monitoring-mixins/website",
        commit="8607c0eb5d9de22d796dd092ee4c9348eec3d6bb",
        path="assets/node-exporter/dashboards/nodes.json",
        license="Apache-2.0",
        # Rendered from the node exporter's mixin, which is the node exporter's work.
        notices=(
            ("monitoring-mixins/website", "8607c0eb5d9de22d796dd092ee4c9348eec3d6bb", "LICENSE"),
            ("prometheus/node_exporter", "512951b94650bfdbb5a48772b80735176a1dd43e", "LICENSE"),
            ("prometheus/node_exporter", "512951b94650bfdbb5a48772b80735176a1dd43e", "NOTICE"),
        ),
        replace=(
            ('job="node"', 'job="integrations/unix"'),
            # One host, outside Kubernetes.
            (', cluster=~"$cluster"', ""),
        ),
        drop_variables=("cluster",),
        # The node exporter runs in Alloy's container and sees only that network
        # namespace. The overview charts the host's network card from cAdvisor instead.
        drop_panels=("Network", "Network Received", "Network Transmitted"),
    ),
    Upstream(
        file="containers.json",
        title="Containers",
        repo="grafana/jsonnet-libs",
        commit="620b8b415f64286bf6ff8fe28590c81549155044",
        path="docker-mixin/dashboards_out/docker.json",
        license="Apache-2.0",
        notices=(("grafana/jsonnet-libs", "620b8b415f64286bf6ff8fe28590c81549155044", "LICENSE"),),
        # cAdvisor reports no filesystem usage per container on overlayfs.
        drop_panels=("Disk usage",),
    ),
    Upstream(
        file="postgres.json",
        title="Postgres",
        repo="prometheus-community/postgres_exporter",
        commit="90a293ce964965ad2f9bcde28cf257eed1070019",
        path="postgres_mixin/dashboards/postgres-overview.json",
        license="Apache-2.0",
        notices=(
            ("prometheus-community/postgres_exporter", "90a293ce964965ad2f9bcde28cf257eed1070019", "LICENSE"),
            ("prometheus-community/postgres_exporter", "90a293ce964965ad2f9bcde28cf257eed1070019", "NOTICE"),
        ),
        # Postgres 17 moved these out of pg_stat_bgwriter, so the exporter has none.
        drop_metrics=(
            "pg_stat_bgwriter_buffers_backend_fsync_total",
            "pg_stat_bgwriter_buffers_backend_total",
            "pg_stat_bgwriter_buffers_checkpoint_total",
        ),
    ),
    Upstream(
        file="redis.json",
        title="Redis",
        repo="oliver006/redis_exporter",
        commit="7d4e6febb63aa7b87b25c41b193190c56775e3e9",
        path="contrib/grafana_prometheus_redis_dashboard.json",
        license="MIT",
        notices=(("oliver006/redis_exporter", "7d4e6febb63aa7b87b25c41b193190c56775e3e9", "LICENSE"),),
        # Kubernetes namespaces don't exist here.
        replace=(('namespace=~"$namespace", ', ""), ('{namespace=~"$namespace"}', "{}")),
        drop_variables=("namespace",),
        # Used over maxmemory, which isn't set: a division by zero.
        drop_panels=("Memory Usage",),
    ),
    Upstream(
        file="traefik.json",
        title="Traefik",
        repo="traefik/traefik",
        commit="c0b704e1b00ccf8def472c89211e7f26ac7a1fa4",
        path="contrib/grafana/traefik.json",
        license="MIT",
        notices=(("traefik/traefik", "c0b704e1b00ccf8def472c89211e7f26ac7a1fa4", "LICENSE.md"),),
        # Its own $interval variable gives way to $__rate_interval (see adapt_query).
        replace=(
            (" over $interval", ""),
            ("count(traefik_config_reloads_total)", "count(traefik_config_reloads_total{})"),
        ),
        drop_variables=("interval",),
    ),
)

GRID_COLUMNS = 24

# A metric name and the opening brace of its label matchers.
SELECTOR = re.compile(r"([A-Za-z_][A-Za-z0-9_]*)\s*\{")
ENV_MATCHER = 'env="$env"'


def main() -> int:
    command = sys.argv[1] if len(sys.argv) == 2 else ""
    if command == "vendor":
        for upstream in UPSTREAMS:
            vendor(upstream)
        return check()
    if command == "check":
        return check()
    if command == "test-alerts":
        return test_alerts()
    usage = [line.strip() for line in __doc__.splitlines() if line.startswith("    python3")]
    print("usage:", *usage, sep="\n  ", file=sys.stderr)
    return 2


# --- vendor ---------------------------------------------------------------------------


def download(repo: str, commit: str, path: str) -> bytes:
    url = f"https://raw.githubusercontent.com/{repo}/{commit}/{path}"
    with urllib.request.urlopen(url, timeout=30) as response:
        return response.read()


def vendor(upstream: Upstream) -> None:
    dashboard = json.loads(download(upstream.repo, upstream.commit, upstream.path))
    for repo, commit, path in upstream.notices:
        # licenses/<owner>/<repo>/<file>: the copies of their files carry them.
        target = LICENSES / repo / path
        target.parent.mkdir(parents=True, exist_ok=True)
        target.write_bytes(download(repo, commit, path))

    for key in ("__inputs", "__requires", "__elements", "id", "version", "iteration", "gnetId"):
        dashboard.pop(key, None)

    dashboard["panels"] = [
        trim_panel(panel, upstream)
        for panel in dashboard.get("panels", [])
        if panel.get("title") not in upstream.drop_panels
    ]

    variables = [
        variable
        for variable in dashboard.get("templating", {}).get("list", [])
        if variable.get("type") != "datasource" and variable["name"] not in upstream.drop_variables
    ]
    for variable in variables:
        if variable.get("type") == "query":
            for key in ("query", "definition"):
                if isinstance(variable.get(key), dict):
                    variable[key]["query"] = adapt_query(variable[key]["query"], upstream)
                elif isinstance(variable.get(key), str):
                    variable[key] = adapt_query(variable[key], upstream)
    dashboard["templating"] = {"list": standard_variables() + variables}

    use_prometheus_variable(dashboard)
    dashboard.update(
        uid="universiteams-" + Path(upstream.file).stem,
        title=upstream.title,
        tags=["universiteams"],
        description=(
            f"Vendored from github.com/{upstream.repo} ({upstream.path} at "
            f"{upstream.commit[:12]}, {upstream.license}) and adapted to this stack: see "
            "terraform/grafana/dashboards/README.md."
        ),
        links=[DASHBOARD_LINKS],
        refresh="1m",
    )

    text = json.dumps(dashboard, indent=2, ensure_ascii=False)
    for name in upstream.drop_variables:
        if f"${name}" in text:
            raise SystemExit(f"{upstream.file}: ${name} is still used after dropping it")
    (DASHBOARDS / upstream.file).write_text(text + "\n")
    print(f"vendored {upstream.file} from {upstream.repo}@{upstream.commit[:12]}")


def trim_panel(panel: dict, upstream: Upstream) -> dict:
    panel = dict(panel)
    for old, new in upstream.replace:
        panel["title"] = panel.get("title", "").replace(old, new)
    if panel.get("type") == "row":
        # Rows span the grid. The Docker mixin's have no width, which Grafana's file
        # provisioning ignores and its dashboard API rejects.
        panel["gridPos"] = {**panel.get("gridPos", {}), "x": 0, "w": GRID_COLUMNS}
    if "panels" in panel:
        panel["panels"] = [
            trim_panel(child, upstream)
            for child in panel["panels"]
            if child.get("title") not in upstream.drop_panels
        ]
    if "targets" in panel:
        panel["targets"] = [
            {**target, "expr": adapt_query(target["expr"], upstream)}
            for target in panel["targets"]
            if not any(metric in target.get("expr", "") for metric in upstream.drop_metrics)
        ]
    return panel


def adapt_query(query: str, upstream: Upstream) -> str:
    for old, new in upstream.replace:
        query = query.replace(old, new)
    # Fixed windows hold too few samples at Alloy's 60 s scrape interval for rate().
    query = re.sub(r"\[\s*(?:1m|5m|\$interval|\$__interval)\s*\]", "[$__rate_interval]", query)
    # label_values(metric, label) needs braces to take the env matcher.
    query = re.sub(r"label_values\(\s*([A-Za-z_][A-Za-z0-9_]*)\s*,", r"label_values(\1{},", query)
    return SELECTOR.sub(add_env_matcher, query)


def add_env_matcher(match: re.Match) -> str:
    rest = match.string[match.end() :].lstrip()
    separator = "" if rest.startswith("}") else ", "
    return f"{match.group(1)}{{{ENV_MATCHER}{separator}"


def use_prometheus_variable(node: object) -> None:
    """Points every Prometheus data source reference at the datasource variable."""
    if isinstance(node, list):
        for item in node:
            use_prometheus_variable(item)
    elif isinstance(node, dict):
        source = node.get("datasource")
        if isinstance(source, str) and source.startswith("$"):
            node["datasource"] = dict(PROMETHEUS)
        elif isinstance(source, dict) and (
            source.get("type") == "prometheus" or str(source.get("uid", "")).startswith("$")
        ):
            node["datasource"] = dict(PROMETHEUS)
        for value in node.values():
            use_prometheus_variable(value)


def standard_variables() -> list[dict]:
    return [
        {
            "name": "datasource",
            "label": "Data source",
            "type": "datasource",
            "query": "prometheus",
            "current": {"text": "grafanacloud-prom", "value": "grafanacloud-prom"},
            "hide": 0,
            "refresh": 1,
            "options": [],
        },
        {
            "name": "env",
            "label": "Environment",
            "type": "query",
            "datasource": dict(PROMETHEUS),
            "query": "label_values(up, env)",
            "definition": "label_values(up, env)",
            "current": {"text": "prod", "value": "prod"},
            "hide": 0,
            "refresh": 1,
            "sort": 1,
            "includeAll": False,
            "multi": False,
            "options": [],
        },
    ]


DASHBOARD_LINKS = {
    "title": "Universiteams",
    "type": "dashboards",
    "tags": ["universiteams"],
    "asDropdown": True,
    "includeVars": True,
    "keepTime": True,
}


# --- check ----------------------------------------------------------------------------


def check() -> int:
    kept = sent_metrics()
    errors: list[str] = []
    uids: dict[str, str] = {}

    for path in sorted(DASHBOARDS.glob("*.json")):
        dashboard = json.loads(path.read_text())
        name = path.name
        uid = dashboard.get("uid", "")
        if not uid.startswith("universiteams-"):
            errors.append(f"{name}: its uid must start with universiteams-")
        if uid in uids:
            errors.append(f"{name}: uid {uid} is also {uids[uid]}'s")
        uids[uid] = name
        if "universiteams" not in dashboard.get("tags", []):
            errors.append(f"{name}: needs the universiteams tag, which links the dashboards")

        errors += [f"{name}, {problem}" for problem in check_layout(dashboard.get("panels", []))]

        variables = {v["name"]: v for v in dashboard.get("templating", {}).get("list", [])}
        if variables.get("datasource", {}).get("type") != "datasource":
            errors.append(f"{name}: needs a datasource variable")
        if "env" not in variables:
            errors.append(f"{name}: needs an env variable")

        for where, query, language in queries(dashboard):
            if language == "logql":
                if ENV_MATCHER not in query:
                    errors.append(f"{name}, {where}: the log query needs {ENV_MATCHER}")
                continue
            errors += [f"{name}, {where}: {problem}" for problem in check_promql(query, kept)]

    alerts = json.loads(ALERTS.read_text())
    errors += [f"alerts.json, {problem}" for problem in check_alerts(alerts, kept, runbook_anchors())]

    for error in errors:
        print(error, file=sys.stderr)
    print(f"checked {len(uids)} dashboards and {len(alerts)} alerts: {len(errors)} problems")
    return 1 if errors else 0


def check_layout(panels: list) -> list[str]:
    """Panels whose gridPos Grafana 13's dashboard API rejects: it validates the schema."""
    problems = []
    for panel in panels:
        grid = panel.get("gridPos", {})
        x, y, w, h = (grid.get(key) for key in ("x", "y", "w", "h"))
        if not all(isinstance(value, int) for value in (x, y, w, h)):
            problems.append(f'panel "{panel.get("title", "")}": gridPos needs x, y, w and h')
        elif w < 1 or h < 1 or x < 0 or y < 0 or x + w > GRID_COLUMNS:
            problems.append(
                f'panel "{panel.get("title", "")}": gridPos {grid} is off the '
                f"{GRID_COLUMNS}-column grid or has no size"
            )
        problems += check_layout(panel.get("panels", []))
    return problems


def queries(dashboard: dict):
    """Yields (where, query, language) for every panel query and query variable."""

    def walk(panels: list, default_source: object):
        for panel in panels:
            source = panel.get("datasource", default_source)
            for target in panel.get("targets", []):
                target_source = target.get("datasource", source)
                if "expr" in target:
                    language = "logql" if uid_of(target_source) == LOKI_UID else "promql"
                    yield f'panel "{panel.get("title", "")}"', target["expr"], language
            yield from walk(panel.get("panels", []), source)

    yield from walk(dashboard.get("panels", []), None)
    for variable in dashboard.get("templating", {}).get("list", []):
        if variable.get("type") == "query" and variable["name"] != "env":
            query = variable.get("query")
            query = query.get("query", "") if isinstance(query, dict) else query
            yield f'variable "{variable["name"]}"', query or "", "promql"


def uid_of(source: object) -> str:
    return source.get("uid", "") if isinstance(source, dict) else str(source or "")


def check_promql(query: str, kept: re.Pattern) -> list[str]:
    problems = []
    code = re.sub(r'"(?:[^"\\]|\\.)*"', '""', query)  # label values and regexes aside
    for match in SELECTOR.finditer(code):
        metric = match.group(1)
        if not code[match.end() :].lstrip().startswith('env=""'):
            problems.append(f"{metric}'s matchers must start with {ENV_MATCHER}")
        if not kept.fullmatch(metric):
            problems.append(f"{metric} isn't in alloy/config.alloy's keep-list or SYNTHETIC_METRICS")
    for match in re.finditer(r"(?<![\w$])([A-Za-z_][A-Za-z0-9_]*)\b(?!\s*[{(])", code):
        if kept.fullmatch(match.group(1)):
            problems.append(f"{match.group(1)} needs braces to take {ENV_MATCHER}")
    return problems


ALERT_FIELDS = {"title", "severity", "expr", "for", "summary", "runbook"}
ALERT_OPTIONAL_FIELDS = {"datasource"}
SEVERITIES = ("critical", "warning")  # alerting.tf's notification policy routes these
USAGE_DATASOURCE = "grafanacloud-usage"  # Grafana Cloud's own usage metrics: no env, no keep-list
UID_PREFIX = "universiteams-"
MAX_UID = 40  # Grafana's limit


def check_alerts(alerts: dict, kept: re.Pattern, anchors: set[str]) -> list[str]:
    problems = []
    titles: dict[str, str] = {}
    for name, alert in alerts.items():
        if not re.fullmatch(r"[a-z0-9]+(-[a-z0-9]+)*", name) or len(UID_PREFIX + name) > MAX_UID:
            problems.append(
                f"{name}: an id is lowercase words joined by hyphens, at most "
                f"{MAX_UID - len(UID_PREFIX)} characters, to make the uid {UID_PREFIX}<id>"
            )
        if missing := ALERT_FIELDS - alert.keys():
            problems.append(f"{name}: lacks {', '.join(sorted(missing))}")
        if unknown := alert.keys() - ALERT_FIELDS - ALERT_OPTIONAL_FIELDS:
            problems.append(f"{name}: alerting.tf doesn't read {', '.join(sorted(unknown))}")
        if alert.get("severity") not in SEVERITIES:
            problems.append(f"{name}: severity must be {' or '.join(SEVERITIES)}")
        if not re.fullmatch(r"[1-9]\d*[smh]", str(alert.get("for", ""))):
            problems.append(f"{name}: for is a positive duration such as 1m or 1h")
        title = alert.get("title", "")
        if title in titles:
            problems.append(f"{name}: has {titles[title]}'s title")
        titles[title] = name
        if alert.get("runbook") not in anchors:
            problems.append(f"{name}: docs/runbooks.md has no section #{alert.get('runbook')}")
        if "datasource" in alert and alert["datasource"] != USAGE_DATASOURCE:
            problems.append(f"{name}: the only other datasource is {USAGE_DATASOURCE}")
        if alert.get("datasource") != USAGE_DATASOURCE:
            problems += [f"{name}: {problem}" for problem in check_promql(alert.get("expr", ""), kept)]
    return problems


def prometheus_rules(alerts: dict) -> dict:
    """alerts.json in Prometheus's rule format (JSON is YAML), with $env set as alerting.tf
    sets it. The annotations are left out: they're Grafana templates, which Prometheus
    doesn't render the same way.
    """
    rules = [
        {
            "alert": alert["title"],
            "expr": alert["expr"].replace("$env", ENV),
            "for": alert["for"],
            "labels": {"severity": alert["severity"], "env": ENV},
        }
        for alert in alerts.values()
    ]
    return {"groups": [{"name": "universiteams", "interval": "1m", "rules": rules}]}


def test_alerts() -> int:
    rules = prometheus_rules(json.loads(ALERTS.read_text()))
    with tempfile.TemporaryDirectory() as directory:
        (Path(directory) / "alerts.rules.json").write_text(json.dumps(rules, indent=2))
        shutil.copy(PROMTOOL_TESTS, directory)
        promtool = ["--entrypoint", "promtool", prometheus_image(), "test", "rules"]
        # As this user: the directory is only theirs, and the image's user is nobody.
        user = f"{os.getuid()}:{os.getgid()}"
        command = ["docker", "run", "--rm", "--user", user, "-v", f"{directory}:/tests:ro", *promtool]
        return subprocess.run([*command, f"/tests/{PROMTOOL_TESTS.name}"]).returncode


def prometheus_image(compose: Path = OBSERVABILITY_COMPOSE) -> str:
    """The Prometheus image the local observability stack pins."""
    match = re.search(r"^\s*image:\s*(prom/prometheus:\S+)\s*$", compose.read_text(), re.M)
    if not match:
        raise SystemExit(f"no prom/prometheus image in {compose}")
    return match.group(1)


def runbook_anchors(path: Path = RUNBOOKS) -> set[str]:
    """The anchors GitHub gives the headings of a Markdown file, code blocks aside."""
    anchors, in_code = set(), False
    for line in path.read_text().splitlines():
        if line.startswith("```"):
            in_code = not in_code
        elif not in_code and (match := re.match(r"#+\s+(.*)", line)):
            anchors.add(anchor(match.group(1)))
    return anchors


def anchor(heading: str) -> str:
    """GitHub's anchor for a heading: lowercase, punctuation dropped, spaces as hyphens."""
    return re.sub(r"[^\w\- ]", "", heading.strip().lower()).replace(" ", "-")


def sent_metrics() -> re.Pattern:
    """The metrics that reach Grafana Cloud: those Alloy keeps, and the outside checks'."""
    return re.compile("|".join([kept_metrics().pattern, *SYNTHETIC_METRICS]))


def kept_metrics() -> re.Pattern:
    """The regex of the keep rule in alloy/config.alloy's prometheus.relabel."""
    config = ALLOY_CONFIG.read_text()
    match = re.search(r'action\s*=\s*"keep".*?string\.join\(\[(.*?)\]\s*,\s*"\|"\)', config, re.S)
    if not match:
        raise SystemExit(f"no keep rule built with string.join in {ALLOY_CONFIG}")
    entries = re.findall(r'"([^"]+)"', re.sub(r"//[^\n]*", "", match.group(1)))
    return re.compile("(?:" + "|".join(entries) + ")")


if __name__ == "__main__":
    sys.exit(main())
