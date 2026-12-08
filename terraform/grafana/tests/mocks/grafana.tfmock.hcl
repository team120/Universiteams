# Data the mocked Grafana provider returns to every test file (mock_provider source).

override_data {
  target = data.grafana_cloud_stack.this
  values = {
    id                               = "123456"
    url                              = "https://universiteams.grafana.net"
    region_slug                      = "prod-sa-east-1"
    prometheus_remote_write_endpoint = "https://prometheus-prod-40-prod-sa-east-1.grafana.net/api/prom/push"
    prometheus_user_id               = 2345678
    logs_url                         = "https://logs-prod-024.grafana.net"
    logs_user_id                     = 1234567
  }
}
