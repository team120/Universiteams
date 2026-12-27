# The alert channels' variables refuse what can't reach a Telegram group or a mailbox, so a
# wrong value fails at plan, not when an alert fires (README, step 3).

mock_provider "grafana" {
  source = "./tests/mocks"
}

mock_provider "grafana" {
  alias = "stack"
}

mock_provider "grafana" {
  alias  = "synthetic"
  source = "./tests/mocks/synthetic"
}

variables {
  cloud_access_policy_token = "glc_test"
  stack_slug                = "universiteams"
  telegram_bot_token        = "123456789:test"
  telegram_chat_id          = "-1001234567890"
  alert_emails              = ["alerts@example.com"]
}

run "valid_channels_plan" {
  command = plan
}

run "alerts_are_routed_by_severity" {
  command = apply

  assert {
    condition     = grafana_notification_policy.this.contact_point == grafana_apps_notifications_receiver_v1beta1.telegram.spec.title
    error_message = "An alert without a severity must go to Telegram."
  }

  assert {
    condition = [
      for policy in grafana_notification_policy.this.policy : policy.contact_point
      if anytrue([for m in policy.matcher : m.label == "severity" && m.match == "=" && m.value == "critical"])
    ] == [grafana_apps_notifications_receiver_v1beta1.telegram_and_email.spec.title]
    error_message = "Critical alerts must go to Telegram and email."
  }

  assert {
    condition = [
      for policy in grafana_notification_policy.this.policy : policy.contact_point
      if anytrue([for m in policy.matcher : m.label == "severity" && m.match == "=" && m.value == "warning"])
    ] == [grafana_apps_notifications_receiver_v1beta1.telegram_silent.spec.title]
    error_message = "Warnings must go to the silent Telegram contact point."
  }

  assert {
    condition = (
      length(grafana_apps_notifications_receiver_v1beta1.telegram_and_email.spec.email_v1) == 1 &&
      grafana_apps_notifications_receiver_v1beta1.telegram_and_email.spec.email_v1[0].addresses == var.alert_emails &&
      length(grafana_apps_notifications_receiver_v1beta1.telegram_and_email.spec.telegram_v1) == 1
    )
    error_message = "The critical contact point must email every address in alert_emails, and post to Telegram too."
  }

  assert {
    condition = (
      grafana_apps_notifications_receiver_v1beta1.telegram_silent.spec.telegram_v1[0].disable_notifications &&
      !coalesce(grafana_apps_notifications_receiver_v1beta1.telegram.spec.telegram_v1[0].disable_notifications, false) &&
      !coalesce(grafana_apps_notifications_receiver_v1beta1.telegram_and_email.spec.telegram_v1[0].disable_notifications, false)
    )
    error_message = "Only the warnings' Telegram contact point may post silently."
  }

  assert {
    condition = alltrue([
      for receiver in [
        grafana_apps_notifications_receiver_v1beta1.telegram,
        grafana_apps_notifications_receiver_v1beta1.telegram_silent,
        grafana_apps_notifications_receiver_v1beta1.telegram_and_email,
      ] :
      nonsensitive(receiver.spec.telegram_v1[0].token == var.telegram_bot_token) &&
      receiver.spec.telegram_v1[0].chat_id == var.telegram_chat_id
    ])
    error_message = "Every Telegram integration must use the bot token and chat ID from the variables."
  }

  assert {
    condition = length(distinct(flatten([
      for receiver in [
        grafana_apps_notifications_receiver_v1beta1.telegram,
        grafana_apps_notifications_receiver_v1beta1.telegram_silent,
        grafana_apps_notifications_receiver_v1beta1.telegram_and_email,
      ] :
      concat([for i in receiver.spec.telegram_v1 : i.uid], [for i in receiver.spec.email_v1 : i.uid])
    ]))) == 4
    error_message = "Each integration needs a uid of its own: Grafana requires them unique across contact points."
  }
}

run "a_person_s_chat_id_is_refused" {
  command = plan

  variables {
    telegram_chat_id = "123456789"
  }

  expect_failures = [var.telegram_chat_id]
}

run "a_token_without_the_bot_id_is_refused" {
  command = plan

  variables {
    telegram_bot_token = "only-the-secret-part"
  }

  expect_failures = [var.telegram_bot_token]
}

run "no_email_address_is_refused" {
  command = plan

  variables {
    alert_emails = []
  }

  expect_failures = [var.alert_emails]
}

run "a_malformed_email_address_is_refused" {
  command = plan

  variables {
    alert_emails = ["alerts.example.com"]
  }

  expect_failures = [var.alert_emails]
}

run "every_alert_rule_is_routed" {
  command = apply

  assert {
    condition     = length(grafana_apps_rules_alertrule_v1beta1.this) == length(jsondecode(file("alerts.json")))
    error_message = "Every alert in alerts.json must become a rule."
  }

  assert {
    condition = alltrue([
      for rule in grafana_apps_rules_alertrule_v1beta1.this :
      rule.metadata.folder_uid == grafana_folder.universiteams.uid && startswith(rule.metadata.uid, "universiteams-")
    ])
    error_message = "Every rule must be in the Universiteams folder, under a universiteams- uid."
  }

  assert {
    condition = alltrue([
      for rule in grafana_apps_rules_alertrule_v1beta1.this :
      contains(flatten([
        for policy in grafana_notification_policy.this.policy :
        [for m in policy.matcher : m.value if m.label == "severity" && m.match == "="]
      ]), rule.spec.labels.severity) && rule.spec.labels.env == "prod"
    ])
    error_message = "Every rule's severity must have a route in the notification policy, and its env must be prod."
  }

  # promtool tests alerts.json's expressions with $env set to prod (dashboards.py test-alerts), so
  # Grafana must run exactly those.
  assert {
    condition = alltrue([
      for id, alert in jsondecode(file("alerts.json")) :
      jsondecode(grafana_apps_rules_alertrule_v1beta1.this[id].spec.expressions["A"].model).expr == replace(alert.expr, "$env", "prod")
    ])
    error_message = "Every rule's query must be its expression in alerts.json, with $env set to prod."
  }

  # As Grafana runs a Prometheus rule it converts: every series A returns fires.
  assert {
    condition = alltrue([
      for rule in grafana_apps_rules_alertrule_v1beta1.this :
      join(",", keys(rule.spec.expressions)) == "A,B,C" &&
      rule.spec.expressions["C"].source && !coalesce(rule.spec.expressions["A"].source, false) &&
      jsondecode(rule.spec.expressions["B"].model).expression == "is_number($A) || is_nan($A) || is_inf($A)" &&
      jsondecode(rule.spec.expressions["C"].model).expression == "B" &&
      jsondecode(rule.spec.expressions["C"].model).conditions[0].evaluator == { type = "gt", params = [0] } &&
      rule.spec.missing_series_evals_to_resolve == 1
    ])
    error_message = "Every rule must fire on each series A returns, and resolve when it's gone, as Prometheus does."
  }

  assert {
    condition = alltrue([
      for rule in grafana_apps_rules_alertrule_v1beta1.this :
      startswith(rule.spec.annotations.runbook_url, "https://github.com/team120/Universiteams/blob/main/docs/runbooks.md#") &&
      rule.spec.no_data_state == "Ok"
    ])
    error_message = "Every rule must link its runbook, and treat no data as Ok: production-sends-no-telemetry covers missing metrics."
  }

  # The values the stack's API accepts (its OpenAPI schema's AlertRuleNoDataState and
  # AlertRuleExecErrState): the mocked provider takes any string, and the provider's docs
  # spell Ok as OK, which the API refuses.
  assert {
    condition = alltrue([
      for rule in grafana_apps_rules_alertrule_v1beta1.this :
      contains(["NoData", "Ok", "Alerting", "KeepLast"], rule.spec.no_data_state) &&
      contains(["Error", "Ok", "Alerting", "KeepLast"], rule.spec.exec_err_state)
    ])
    error_message = "A rule's no_data_state and exec_err_state must be values Grafana's API accepts, spelled as it spells them."
  }
}
