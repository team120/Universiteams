# Terraform's account in the stack's Grafana, for the resources of the grafana.stack
# provider. Editor can manage folders, dashboards and alerting, but not users or
# permissions.
resource "grafana_cloud_stack_service_account" "terraform" {
  stack_slug = data.grafana_cloud_stack.this.slug
  name       = "terraform"
  role       = "Editor"
}

# Lives in the Terraform state only. To rotate it:
# terraform apply -replace=grafana_cloud_stack_service_account_token.terraform
resource "grafana_cloud_stack_service_account_token" "terraform" {
  stack_slug         = data.grafana_cloud_stack.this.slug
  service_account_id = grafana_cloud_stack_service_account.terraform.id
  name               = "terraform"
}
