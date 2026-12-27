# Alloy's token can write metrics and logs to this stack and do nothing else, and the
# outputs give alloy.env what it needs to reach the stack.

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

run "alloy_can_only_write_to_the_stack" {
  command = apply

  assert {
    condition     = toset(grafana_cloud_access_policy.alloy.scopes) == toset(["metrics:write", "logs:write"])
    error_message = "Alloy's policy must only write metrics and logs."
  }

  assert {
    condition = [for realm in grafana_cloud_access_policy.alloy.realm : [realm.type, realm.identifier]] == [
      ["stack", "123456"],
    ]
    error_message = "Alloy's policy must apply to the stack only."
  }

  assert {
    condition = (
      grafana_cloud_access_policy.alloy.region == "prod-sa-east-1"
      && grafana_cloud_access_policy_token.alloy.region == "prod-sa-east-1"
    )
    error_message = "The policy and its token must be in the stack's region."
  }

  assert {
    condition     = grafana_cloud_access_policy_token.alloy.access_policy_id == grafana_cloud_access_policy.alloy.policy_id
    error_message = "Alloy's token must belong to Alloy's policy."
  }
}

run "alloy_variables_reach_the_stack" {
  command = plan

  assert {
    condition = output.alloy_variables == {
      PROMETHEUS_REMOTE_WRITE_URL = "https://prometheus-prod-40-prod-sa-east-1.grafana.net/api/prom/push"
      PROMETHEUS_USERNAME         = "2345678"
      LOKI_PUSH_URL               = "https://logs-prod-024.grafana.net/loki/api/v1/push"
      LOKI_USERNAME               = "1234567"
    }
    error_message = "alloy_variables must hold the stack's write endpoints and usernames, Loki's with its push path."
  }
}
