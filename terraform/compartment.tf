resource "oci_identity_compartment" "universiteams" {
  compartment_id = var.tenancy_ocid
  name           = local.name
  description    = "Universiteams API production, managed by Terraform"

  # Lets `terraform destroy` delete the compartment instead of only forgetting it.
  enable_delete = true
}
