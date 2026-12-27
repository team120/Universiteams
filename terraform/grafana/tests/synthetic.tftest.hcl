# The checks from outside stay within the free tier, and the alerts find their metrics.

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

run "checks_stay_within_the_free_tier" {
  command = apply

  # Grafana counts each probe's run, per started minute of its duration.
  assert {
    condition = sum([
      for check in grafana_synthetic_monitoring_check.this :
      length(check.probes) * ceil(check.timeout / 60000) * ceil(31 * 24 * 60 * 60 * 1000 / check.frequency)
    ]) <= 100000
    error_message = "The checks must take at most the free tier's 100k executions in a 31-day month: run them less often, or from fewer probes."
  }
}

run "the_api_is_checked_as_the_alerts_expect" {
  command = apply

  # api-unreachable needs two failing locations, so one bad probe can't fire it, and says 3.
  assert {
    condition     = length(grafana_synthetic_monitoring_check.this["universiteams-api"].probes) == 3
    error_message = "The API must be checked from 3 probes, as the api-unreachable alert says."
  }

  assert {
    condition = alltrue([
      for id in ["api-unreachable", "api-certificate-expiring"] : strcontains(
        jsondecode(grafana_apps_rules_alertrule_v1beta1.this[id].spec.expressions["A"].model).expr,
        "{env=\"${grafana_synthetic_monitoring_check.this["universiteams-api"].labels.env}\", job=\"${grafana_synthetic_monitoring_check.this["universiteams-api"].job}\"}"
      )
    ])
    error_message = "The alerts on the API's check must select its env and job labels: with others they'd find no data, which is OK, and never fire."
  }

  # The mocked provider leaves enabled null: the real one's default is true.
  assert {
    condition     = alltrue([for check in grafana_synthetic_monitoring_check.this : coalesce(check.enabled, true) && startswith(check.target, "https://")])
    error_message = "Every check must be enabled and use HTTPS."
  }
}

run "the_probes_can_only_publish_to_the_stack" {
  command = apply

  assert {
    condition = (
      toset(grafana_cloud_access_policy.synthetic.scopes) == toset(["stacks:read", "metrics:write", "logs:write", "traces:write"])
      && [for realm in grafana_cloud_access_policy.synthetic.realm : [realm.type, realm.identifier]] == [["stack", "123456"]]
    )
    error_message = "The probes' policy must have only the scopes Synthetic Monitoring asks for, on this stack."
  }

  assert {
    condition = (
      grafana_synthetic_monitoring_installation.this.stack_id == "123456"
      && nonsensitive(grafana_synthetic_monitoring_installation.this.metrics_publisher_key == grafana_cloud_access_policy_token.synthetic.token)
    )
    error_message = "Synthetic Monitoring must be installed on this stack, and publish with its own token."
  }
}

# After the runs above, which install Synthetic Monitoring: the plan reads the probes.
run "a_probe_grafana_doesnt_have_is_refused" {
  command = plan

  override_data {
    target = data.grafana_synthetic_monitoring_probes.public
    values = {
      probes = { Ohio = 2, SaoPaulo = 4 }
    }
  }

  expect_failures = [data.grafana_synthetic_monitoring_probes.public]
}
