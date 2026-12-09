output "alloy_variables" {
  description = "The production environment's variables for alloy.env, by name (see README)."
  value = {
    PROMETHEUS_REMOTE_WRITE_URL = data.grafana_cloud_stack.this.prometheus_remote_write_endpoint
    PROMETHEUS_USERNAME         = tostring(data.grafana_cloud_stack.this.prometheus_user_id)
    LOKI_PUSH_URL               = "${data.grafana_cloud_stack.this.logs_url}/loki/api/v1/push"
    LOKI_USERNAME               = tostring(data.grafana_cloud_stack.this.logs_user_id)
  }
}

output "alloy_token" {
  description = "The GRAFANA_CLOUD_TOKEN secret: Alloy's token, which can only write metrics and logs."
  value       = grafana_cloud_access_policy_token.alloy.token
  sensitive   = true
}

output "stack_url" {
  description = "The Grafana Cloud stack."
  value       = data.grafana_cloud_stack.this.url
}

# Built from the uid: the provider leaves the resource's metadata.url empty.
output "dashboards" {
  description = "Each dashboard's URL, by file name in dashboards/."
  value = {
    for name, dashboard in grafana_apps_dashboard_dashboard_v1beta1.this :
    name => "${data.grafana_cloud_stack.this.url}/d/${dashboard.metadata.uid}"
  }
}
