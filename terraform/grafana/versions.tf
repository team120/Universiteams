terraform {
  # 1.12 added the native `oci` backend.
  required_version = ">= 1.12"

  required_providers {
    grafana = {
      source  = "grafana/grafana"
      version = "~> 5.1"
    }
  }

  # Partial configuration, in the same bucket as ../ under its own key: copy
  # backend.hcl.example to backend.hcl and run `terraform init -backend-config=backend.hcl`.
  backend "oci" {}
}
