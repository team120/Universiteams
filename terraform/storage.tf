# Postgres data and the Let's Encrypt certificates live here (mounted at /srv/data by
# Ansible), so replacing the instance keeps them.
resource "oci_core_volume" "data" {
  compartment_id      = oci_identity_compartment.universiteams.id
  availability_domain = local.availability_domain
  display_name        = "${local.name}-data"
  size_in_gbs         = var.data_volume_gb
  vpus_per_gb         = 10

  lifecycle {
    prevent_destroy = true

    precondition {
      condition     = var.boot_volume_gb + var.data_volume_gb <= local.always_free.block_storage_gbs
      error_message = "Always Free covers ${local.always_free.block_storage_gbs} GB of block storage, boot and block volumes combined: boot_volume_gb + data_volume_gb is ${var.boot_volume_gb + var.data_volume_gb}."
    }
  }
}

resource "oci_core_volume_attachment" "data" {
  attachment_type = "paravirtualized"
  instance_id     = oci_core_instance.api.id
  volume_id       = oci_core_volume.data.id
  display_name    = "${local.name}-data"
  # Consistent device path, stable across reboots and attachment order.
  device = "/dev/oracleoci/oraclevdb"
}
