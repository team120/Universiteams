# The alerts, from alerts.json (at the end), and where they go: every alert to the Telegram
# group, critical ones also by email (README, step 3). All of it is read-only in Grafana's
# UI; change it here.
#
# An integration's uid must be unique across all of the stack's contact points.

resource "grafana_apps_notifications_receiver_v1beta1" "telegram" {
  provider = grafana.stack

  metadata {
    uid = "universiteams-telegram"
  }

  spec {
    title = "Telegram"

    telegram_v1 {
      uid     = "universiteams-telegram"
      token   = var.telegram_bot_token
      chat_id = var.telegram_chat_id
    }
  }
}

resource "grafana_apps_notifications_receiver_v1beta1" "telegram_silent" {
  provider = grafana.stack

  metadata {
    uid = "universiteams-telegram-silent"
  }

  spec {
    title = "Telegram, silent"

    telegram_v1 {
      uid                   = "universiteams-telegram-silent"
      token                 = var.telegram_bot_token
      chat_id               = var.telegram_chat_id
      disable_notifications = true
    }
  }
}

resource "grafana_apps_notifications_receiver_v1beta1" "telegram_and_email" {
  provider = grafana.stack

  metadata {
    uid = "universiteams-telegram-and-email"
  }

  spec {
    title = "Telegram and email"

    telegram_v1 {
      uid     = "universiteams-critical-telegram"
      token   = var.telegram_bot_token
      chat_id = var.telegram_chat_id
    }

    email_v1 {
      uid          = "universiteams-critical-email"
      addresses    = var.alert_emails
      single_email = true
    }
  }
}

# The stack's one routing tree, replaced whole. Alerts are routed by their severity label;
# one without it goes to the root's contact point.
#
# Its replacement, grafana_apps_notifications_routingtree_v1beta1, needs a feature toggle and
# names the tree, which this stack calls "user-defined" and newer Grafana "default". Move to it
# with the provider's state hand-off, never a destroy: destroying this resets the routing.
resource "grafana_notification_policy" "this" {
  provider = grafana.stack

  contact_point = grafana_apps_notifications_receiver_v1beta1.telegram.spec.title
  group_by      = ["alertname"]

  group_wait      = "30s"
  group_interval  = "5m"
  repeat_interval = "4h"

  policy {
    matcher {
      label = "severity"
      match = "="
      value = "critical"
    }
    contact_point = grafana_apps_notifications_receiver_v1beta1.telegram_and_email.spec.title
  }

  policy {
    matcher {
      label = "severity"
      match = "="
      value = "warning"
    }
    contact_point = grafana_apps_notifications_receiver_v1beta1.telegram_silent.spec.title
  }
}

locals {
  # The environment the alerts watch: their expressions' $env, as in the dashboards.
  env = "prod"

  # alerts.json by id, each with one shape; docs/runbooks.md has a section for each.
  alerts = {
    for id, alert in jsondecode(file("${path.module}/alerts.json")) : id => {
      title      = alert.title
      severity   = alert.severity
      datasource = try(alert.datasource, "grafanacloud-prom")
      expr       = replace(alert.expr, "$env", local.env)
      for        = alert.for
      summary    = alert.summary
      runbook    = "https://github.com/team120/Universiteams/blob/main/docs/runbooks.md#${alert.runbook}"
    }
  }
}

# Each alert is a Prometheus alerting rule, as Grafana runs one it converts: A is the
# expression, comparison included, and every series it returns fires. B is 1 for any value
# A returns, NaN and infinities included, and C, the condition, fires where B is. An alert
# resolves as soon as its series is gone, and no series at all is OK: production-sends-no-
# telemetry is the alert for missing metrics. So promtool tests these same expressions
# (tests/alerts.promtest.yml).
#
# Read-only in Grafana's UI: change alerts.json instead (dashboards.py check checks it).
resource "grafana_apps_rules_alertrule_v1beta1" "this" {
  provider = grafana.stack
  for_each = local.alerts

  metadata {
    uid        = "universiteams-${each.key}"
    folder_uid = grafana_folder.universiteams.uid
  }

  spec {
    title = each.value.title
    for   = each.value.for
    # Spelled as the API wants: it refuses "OK", which the provider's docs give.
    no_data_state                   = "Ok"
    exec_err_state                  = "Error"
    missing_series_evals_to_resolve = 1

    labels = {
      severity = each.value.severity
      env      = local.env
    }

    annotations = {
      summary     = each.value.summary
      runbook_url = each.value.runbook
    }

    trigger {
      interval = "1m"
    }

    expressions = {
      A = {
        datasource_uid      = each.value.datasource
        relative_time_range = { from = "10m", to = "0s" }
        model               = jsonencode({ refId = "A", expr = each.value.expr, instant = true, range = false })
      }
      B = {
        datasource_uid = "__expr__"
        model          = jsonencode({ refId = "B", type = "math", expression = "is_number($A) || is_nan($A) || is_inf($A)" })
      }
      C = {
        datasource_uid = "__expr__"
        source         = true
        model = jsonencode({
          refId      = "C"
          type       = "threshold"
          expression = "B"
          conditions = [{ evaluator = { type = "gt", params = [0] } }]
        })
      }
    }
  }
}
