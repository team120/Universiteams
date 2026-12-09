locals {
  # dashboards/*.json by file name. dashboards/README.md says where each one comes from.
  dashboards = {
    for file in fileset("${path.module}/dashboards", "*.json") :
    trimsuffix(file, ".json") => jsondecode(file("${path.module}/dashboards/${file}"))
  }
}

resource "grafana_folder" "universiteams" {
  provider = grafana.stack

  uid   = "universiteams"
  title = "Universiteams"
}

# Read-only in Grafana's UI: change the JSON files instead (dashboards/README.md).
resource "grafana_apps_dashboard_dashboard_v1beta1" "this" {
  provider = grafana.stack
  for_each = local.dashboards

  metadata {
    uid        = each.value.uid
    folder_uid = grafana_folder.universiteams.uid
  }

  spec {
    json = jsonencode(each.value)
  }
}
