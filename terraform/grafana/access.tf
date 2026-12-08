# The stack, created by hand at sign-up: its region can't change afterwards (see
# docs/adr/0001-observability.md).
data "grafana_cloud_stack" "this" {
  slug = var.stack_slug
}

# Alloy on the API host can write metrics and logs to this stack, and nothing else: whoever
# takes the token can't read the data back.
resource "grafana_cloud_access_policy" "alloy" {
  region       = data.grafana_cloud_stack.this.region_slug
  name         = "universiteams-alloy"
  display_name = "Universiteams Alloy"
  scopes       = ["metrics:write", "logs:write"]

  realm {
    type       = "stack"
    identifier = data.grafana_cloud_stack.this.id
  }
}

# The GRAFANA_CLOUD_TOKEN secret: `terraform output -raw alloy_token`.
resource "grafana_cloud_access_policy_token" "alloy" {
  region           = data.grafana_cloud_stack.this.region_slug
  access_policy_id = grafana_cloud_access_policy.alloy.policy_id
  name             = "universiteams-alloy"
  display_name     = "Universiteams Alloy"
}
