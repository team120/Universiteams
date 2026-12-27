# Grafana Cloud: the stack and its access policies. Signs in with an access policy token,
# created by hand once (see README).
provider "grafana" {
  cloud_access_policy_token = var.cloud_access_policy_token
}

# The stack's own Grafana: folders and dashboards. Signs in as the service account that
# stack.tf creates with the Cloud provider above.
provider "grafana" {
  alias    = "stack"
  url      = data.grafana_cloud_stack.this.url
  auth     = grafana_cloud_stack_service_account_token.terraform.key
  stack_id = tonumber(data.grafana_cloud_stack.this.id)
}

# The stack's Synthetic Monitoring, which has an API and a token of its own. synthetic.tf
# creates both with the Cloud provider above.
provider "grafana" {
  alias           = "synthetic"
  sm_url          = grafana_synthetic_monitoring_installation.this.stack_sm_api_url
  sm_access_token = grafana_synthetic_monitoring_installation.this.sm_access_token
}
