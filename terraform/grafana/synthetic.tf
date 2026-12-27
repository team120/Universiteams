# Checks from outside: Grafana's public probes call the API and the frontend as their users
# do, over DNS, TLS and Traefik. They feed the api-unreachable and api-certificate-expiring
# alerts (alerts.json) and the overview dashboard.

locals {
  # By job label, which the alerts and the overview select on.
  #
  # The free tier has 100k executions a month, and each probe's run is one: these take about
  # 85k in 31 days. tests/synthetic.tftest.hcl fails when a change takes them over.
  synthetic_checks = {
    universiteams-api = {
      target       = "https://api.universiteams.com/readyz" # 503 when Postgres or Redis is down
      period       = 2 * 60 * 1000
      probes       = ["SaoPaulo", "Ohio", "Oregon"]
      status_codes = [200]
    }
    universiteams-frontend = {
      target       = "https://www.universiteams.com"
      period       = 5 * 60 * 1000
      probes       = ["SaoPaulo", "Ohio"]
      status_codes = null # any 2xx
    }
  }
}

# What the probes publish their results with: they can write to this stack and read its
# details, nothing else.
resource "grafana_cloud_access_policy" "synthetic" {
  region       = data.grafana_cloud_stack.this.region_slug
  name         = "universiteams-synthetic-monitoring"
  display_name = "Universiteams Synthetic Monitoring"
  # The scopes Synthetic Monitoring asks for.
  scopes = ["stacks:read", "metrics:write", "logs:write", "traces:write"]

  realm {
    type       = "stack"
    identifier = data.grafana_cloud_stack.this.id
  }
}

resource "grafana_cloud_access_policy_token" "synthetic" {
  region           = data.grafana_cloud_stack.this.region_slug
  access_policy_id = grafana_cloud_access_policy.synthetic.policy_id
  name             = "universiteams-synthetic-monitoring"
  display_name     = "Universiteams Synthetic Monitoring"
}

# Turns Synthetic Monitoring on in the stack, and creates the token of the
# grafana.synthetic provider. The provider doesn't mark that token as sensitive, so a plan
# that replaces this shows it, and it works until the replacement is applied (README, Day 2).
resource "grafana_synthetic_monitoring_installation" "this" {
  stack_id              = data.grafana_cloud_stack.this.id
  metrics_publisher_key = grafana_cloud_access_policy_token.synthetic.token
}

data "grafana_synthetic_monitoring_probes" "public" {
  provider   = grafana.synthetic
  depends_on = [grafana_synthetic_monitoring_installation.this]

  lifecycle {
    postcondition {
      condition = alltrue([
        for name in flatten([for check in local.synthetic_checks : check.probes]) :
        contains(keys(self.probes), name)
      ])
      error_message = "A check in synthetic.tf uses a probe that Grafana doesn't have. It has: ${join(", ", keys(self.probes))}."
    }
  }
}

resource "grafana_synthetic_monitoring_check" "this" {
  provider = grafana.synthetic
  for_each = local.synthetic_checks

  job       = each.key
  target    = each.value.target
  frequency = each.value.period # the time between runs, in ms
  timeout   = 10 * 1000
  probes    = [for name in each.value.probes : data.grafana_synthetic_monitoring_probes.public.probes[name]]

  # On every metric the check publishes, as Alloy's have.
  labels = { env = local.env }

  settings {
    http {
      valid_status_codes = each.value.status_codes
      fail_if_not_ssl    = true
    }
  }
}
