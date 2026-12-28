# The tunnel's network belongs to this stack and to production, its token joins that network,
# and the outputs give the agent what it needs without the token.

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

run "the_network_is_production_s_in_this_stack" {
  command = apply

  assert {
    condition     = grafana_cloud_private_data_source_connect_network.postgres.stack_identifier == "123456"
    error_message = "The network must belong to this stack."
  }

  # Grafana spreads a network's queries over all its agents: a shared one would mix databases.
  assert {
    condition     = grafana_cloud_private_data_source_connect_network.postgres.name == "universiteams-prod-postgres"
    error_message = "The network must be named after its environment, so another one doesn't join it."
  }

  assert {
    condition = (
      grafana_cloud_private_data_source_connect_network.postgres.region == "prod-sa-east-1"
      && grafana_cloud_private_data_source_connect_network_token.postgres.region == "prod-sa-east-1"
    )
    error_message = "The network and its token must be in the stack's region."
  }

  assert {
    condition     = grafana_cloud_private_data_source_connect_network_token.postgres.pdc_network_id == grafana_cloud_private_data_source_connect_network.postgres.pdc_network_id
    error_message = "The token must belong to the tunnel's network."
  }

  assert {
    condition     = nonsensitive(output.pdc_token == grafana_cloud_private_data_source_connect_network_token.postgres.token)
    error_message = "pdc_token must be the tunnel's token, not another one."
  }
}

run "pdc_variables_reach_the_stack" {
  command = plan

  assert {
    condition = output.pdc_variables == {
      GCLOUD_PDC_CLUSTER       = "prod-sa-east-1"
      GCLOUD_HOSTED_GRAFANA_ID = "123456"
    }
    error_message = "pdc_variables must hold the agent's cluster and the stack's ID, and nothing else: they aren't secret."
  }
}
