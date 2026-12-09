"""Unit tests for dashboards.py: how it adapts upstream queries, and what check() rejects.

    python3 -B -m unittest discover -s terraform/grafana/tests   # make dashboards-check runs it
"""

from __future__ import annotations

import re
import sys
import unittest
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parents[1]))
import dashboards  # noqa: E402

UPSTREAM = dashboards.Upstream(
    file="test.json",
    title="Test",
    repo="owner/repo",
    commit="0" * 40,
    path="dashboard.json",
    license="MIT",
    notices=(),
    replace=(('job="node"', 'job="integrations/unix"'), (', cluster=~"$cluster"', "")),
    drop_panels=("Dropped",),
    drop_metrics=("gone_total",),
)
KEPT = re.compile("(?:up|node_load1|pg_up|traefik_service_requests_total)")


class AdaptQueryTest(unittest.TestCase):
    def test_adds_the_env_matcher_first_to_every_selector(self):
        self.assertEqual(
            dashboards.adapt_query('sum(node_load1{job="node"}) / count(pg_up{a="b"})', UPSTREAM),
            'sum(node_load1{env="$env", job="integrations/unix"}) / count(pg_up{env="$env", a="b"})',
        )

    def test_adds_the_env_matcher_to_empty_braces(self):
        self.assertEqual(dashboards.adapt_query("count(pg_up{})", UPSTREAM), 'count(pg_up{env="$env"})')

    def test_gives_a_bare_label_values_metric_braces(self):
        self.assertEqual(
            dashboards.adapt_query("label_values(pg_up, job)", UPSTREAM),
            'label_values(pg_up{env="$env"}, job)',
        )

    def test_widens_fixed_rate_windows(self):
        for window in ("[1m]", "[5m]", "[$interval]", "[$__interval]", "[ 1m ]"):
            with self.subTest(window=window):
                self.assertEqual(
                    dashboards.adapt_query(f"rate(up{{}}{window})", UPSTREAM),
                    'rate(up{env="$env"}[$__rate_interval])',
                )

    def test_keeps_other_windows(self):
        self.assertEqual(
            dashboards.adapt_query("rate(up{}[1h])", UPSTREAM), 'rate(up{env="$env"}[1h])'
        )

    def test_applies_the_replacements_before_adding_env(self):
        self.assertEqual(
            dashboards.adapt_query('node_load1{job="node", cluster=~"$cluster"}', UPSTREAM),
            'node_load1{env="$env", job="integrations/unix"}',
        )


class TrimPanelTest(unittest.TestCase):
    def test_drops_listed_child_panels_and_queries_of_dropped_metrics(self):
        row = {
            "title": "Row",
            "panels": [
                {"title": "Dropped", "targets": []},
                {
                    "title": "Kept",
                    "targets": [{"expr": "rate(gone_total{}[5m])"}, {"expr": "up{}"}],
                },
            ],
        }
        trimmed = dashboards.trim_panel(row, UPSTREAM)
        self.assertEqual([panel["title"] for panel in trimmed["panels"]], ["Kept"])
        self.assertEqual(trimmed["panels"][0]["targets"], [{"expr": 'up{env="$env"}'}])


class RowTest(unittest.TestCase):
    def test_rows_span_the_grid(self):
        row = {"type": "row", "title": "Overview", "gridPos": {"h": 1, "w": 0, "x": 20, "y": 5}}
        self.assertEqual(
            dashboards.trim_panel(row, UPSTREAM)["gridPos"], {"h": 1, "w": 24, "x": 0, "y": 5}
        )


class CheckLayoutTest(unittest.TestCase):
    def test_accepts_panels_on_the_grid(self):
        panels = [
            {"title": "Row", "gridPos": {"x": 0, "y": 0, "w": 24, "h": 1}},
            {"title": "Half", "gridPos": {"x": 12, "y": 1, "w": 12, "h": 8}},
        ]
        self.assertEqual(dashboards.check_layout(panels), [])

    def test_rejects_what_grafanas_dashboard_api_rejects(self):
        for grid in (
            {"x": 0, "y": 0, "w": 0, "h": 1},  # the Docker mixin's rows
            {"x": 20, "y": 0, "w": 12, "h": 8},  # past column 24
            {"x": 0, "y": 0, "w": 12},  # no height
        ):
            with self.subTest(grid=grid):
                self.assertEqual(len(dashboards.check_layout([{"title": "P", "gridPos": grid}])), 1)

    def test_checks_panels_inside_collapsed_rows(self):
        row = {
            "title": "Row",
            "gridPos": {"x": 0, "y": 0, "w": 24, "h": 1},
            "panels": [{"title": "Inside", "gridPos": {"x": 0, "y": 1, "w": 0, "h": 8}}],
        }
        self.assertEqual(len(dashboards.check_layout([row])), 1)


class DatasourceTest(unittest.TestCase):
    def test_points_prometheus_references_at_the_variable_and_leaves_others(self):
        dashboard = {
            "annotations": {"list": [{"datasource": {"type": "grafana", "uid": "-- Grafana --"}}]},
            "panels": [
                {"datasource": "${DS_PROM}", "targets": [{"datasource": {"uid": "$datasource"}}]},
                {"datasource": {"type": "prometheus", "uid": "abc"}},
            ],
        }
        dashboards.use_prometheus_variable(dashboard)
        self.assertEqual(dashboard["panels"][0]["datasource"], dashboards.PROMETHEUS)
        self.assertEqual(dashboard["panels"][0]["targets"][0]["datasource"], dashboards.PROMETHEUS)
        self.assertEqual(dashboard["panels"][1]["datasource"], dashboards.PROMETHEUS)
        self.assertEqual(
            dashboard["annotations"]["list"][0]["datasource"], {"type": "grafana", "uid": "-- Grafana --"}
        )


class CheckPromqlTest(unittest.TestCase):
    def test_accepts_kept_metrics_with_env_first(self):
        query = 'sum by (code) (rate(traefik_service_requests_total{env="$env", code=~"5.."}[$__rate_interval]))'
        self.assertEqual(dashboards.check_promql(query, KEPT), [])

    def test_rejects_a_selector_without_env_first(self):
        self.assertEqual(
            dashboards.check_promql('pg_up{job="x", env="$env"}', KEPT),
            ['pg_up\'s matchers must start with env="$env"'],
        )

    def test_rejects_a_metric_alloy_drops(self):
        self.assertEqual(
            dashboards.check_promql('node_network_receive_bytes_total{env="$env"}', KEPT),
            ["node_network_receive_bytes_total isn't in alloy/config.alloy's keep-list"],
        )

    def test_rejects_a_kept_metric_without_braces(self):
        self.assertEqual(
            dashboards.check_promql("count(pg_up)", KEPT), ['pg_up needs braces to take env="$env"']
        )

    def test_ignores_label_values_and_grafana_variables(self):
        query = 'label_replace(pg_up{env="$env"}, "up", "$1", "job", "(up)") * $up'
        self.assertEqual(dashboards.check_promql(query, KEPT), [])


class QueriesTest(unittest.TestCase):
    def test_tells_log_queries_from_prometheus_ones(self):
        dashboard = {
            "panels": [
                {"title": "Row", "panels": [{"title": "Rate", "targets": [{"expr": "up{}"}]}]},
                {
                    "title": "Logs",
                    "datasource": {"type": "loki", "uid": "${logs}"},
                    "targets": [{"expr": '{env="$env"}'}],
                },
            ],
            "templating": {
                "list": [
                    {"name": "env", "type": "query", "query": "label_values(up, env)"},
                    {"name": "job", "type": "query", "query": {"query": "label_values(up{}, job)"}},
                ]
            },
        }
        self.assertEqual(
            list(dashboards.queries(dashboard)),
            [
                ('panel "Rate"', "up{}", "promql"),
                ('panel "Logs"', '{env="$env"}', "logql"),
                ('variable "job"', "label_values(up{}, job)", "promql"),
            ],
        )


class KeptMetricsTest(unittest.TestCase):
    def test_reads_the_keep_rule_of_the_alloy_config(self):
        kept = dashboards.kept_metrics()
        for metric in ("up", "node_load15", "pg_stat_database_tup_fetched", "redis_db_keys_expiring"):
            with self.subTest(metric=metric):
                self.assertTrue(kept.fullmatch(metric))
        # Dropped: node netdev sees only Alloy's network namespace (alloy/config.alloy).
        self.assertFalse(kept.fullmatch("node_network_receive_bytes_total"))


if __name__ == "__main__":
    unittest.main()
