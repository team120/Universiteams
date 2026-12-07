locals {
  name  = "universiteams"
  shape = "VM.Standard.A1.Flex"

  # Always Free limits for the home region:
  # https://docs.oracle.com/en-us/iaas/Content/FreeTier/resourceref.htm
  # The variable validations, the storage precondition and the tenancy quota all read them.
  always_free = {
    a1_ocpus          = 2
    a1_memory_gbs     = 12
    block_storage_gbs = 200
    volume_backups    = 5
  }

  # Montreal has a single availability domain.
  availability_domain = data.oci_identity_availability_domains.this.availability_domains[0].name

  home_region = one([
    for subscription in data.oci_identity_region_subscriptions.this.region_subscriptions :
    subscription.region_name if subscription.is_home_region
  ])
}

data "oci_identity_availability_domains" "this" {
  compartment_id = var.tenancy_ocid
}

data "oci_identity_region_subscriptions" "this" {
  tenancy_id = var.tenancy_ocid
}
