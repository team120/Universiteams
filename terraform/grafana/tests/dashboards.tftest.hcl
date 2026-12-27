# Every file in dashboards/ becomes a dashboard in the Universiteams folder, applied by a
# stack service account that can't manage users. dashboards.py check covers the JSON.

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

run "dashboards_land_in_the_folder" {
  command = apply

  assert {
    condition     = contains(keys(grafana_apps_dashboard_dashboard_v1beta1.this), "overview")
    error_message = "The overview dashboard must be applied."
  }

  assert {
    condition = alltrue([
      for dashboard in grafana_apps_dashboard_dashboard_v1beta1.this :
      dashboard.metadata.folder_uid == grafana_folder.universiteams.uid
    ])
    error_message = "Every dashboard must be in the Universiteams folder."
  }

  assert {
    condition = alltrue([
      for dashboard in grafana_apps_dashboard_dashboard_v1beta1.this :
      dashboard.metadata.uid == jsondecode(dashboard.spec.json).uid
    ])
    error_message = "Each dashboard's uid must be its JSON's, which the dashboards link to."
  }

  assert {
    condition     = output.dashboards["overview"] == "https://universiteams.grafana.net/d/universiteams-overview"
    error_message = "The dashboards output must give each dashboard's URL in the stack."
  }
}

run "terraform_signs_in_to_the_stack_as_an_editor" {
  command = apply

  assert {
    condition = (
      grafana_cloud_stack_service_account.terraform.stack_slug == "universiteams"
      && grafana_cloud_stack_service_account.terraform.role == "Editor"
    )
    error_message = "Terraform's service account must be an Editor of this stack, not an Admin."
  }

  assert {
    condition     = grafana_cloud_stack_service_account_token.terraform.service_account_id == grafana_cloud_stack_service_account.terraform.id
    error_message = "The stack provider's token must belong to Terraform's service account."
  }
}
