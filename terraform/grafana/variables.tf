variable "cloud_access_policy_token" {
  description = "The Grafana Cloud access policy token Terraform signs in with (see README)."
  type        = string
  sensitive   = true
}

variable "stack_slug" {
  description = "The Grafana Cloud stack's slug: the <slug> of https://<slug>.grafana.net."
  type        = string
}
