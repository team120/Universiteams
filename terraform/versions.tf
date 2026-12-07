terraform {
  # 1.12 added the native `oci` backend.
  required_version = ">= 1.12"

  required_providers {
    oci = {
      source  = "oracle/oci"
      version = "~> 9.15"
    }
  }

  # Partial configuration: copy backend.hcl.example to backend.hcl and run
  # `terraform init -backend-config=backend.hcl`.
  backend "oci" {}
}
