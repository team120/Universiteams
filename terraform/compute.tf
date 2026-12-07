# Newest Canonical Ubuntu 26.04 LTS build for the A1 (aarch64) shape. A newer build only
# applies when the instance is replaced (see ignore_changes below).
data "oci_core_images" "ubuntu" {
  compartment_id           = var.tenancy_ocid
  operating_system         = "Canonical Ubuntu"
  operating_system_version = "26.04"
  shape                    = local.shape
  state                    = "AVAILABLE"
  sort_by                  = "TIMECREATED"
  sort_order               = "DESC"
}

# No user_data: Ansible configures the host in place (#283), so changing the host
# setup never replaces the instance and gives up the A1 capacity slot.
resource "oci_core_instance" "api" {
  availability_domain = local.availability_domain
  compartment_id      = oci_identity_compartment.universiteams.id
  display_name        = "${local.name}-api"
  shape               = local.shape

  shape_config {
    ocpus         = var.ocpus
    memory_in_gbs = var.memory_in_gbs
  }

  source_details {
    source_type             = "image"
    source_id               = data.oci_core_images.ubuntu.images[0].id
    boot_volume_size_in_gbs = var.boot_volume_gb
    boot_volume_vpus_per_gb = 10
  }

  create_vnic_details {
    subnet_id      = oci_core_subnet.public.id
    hostname_label = "api"
    # The reserved public IP below is attached instead of an ephemeral one.
    assign_public_ip = false
  }

  metadata = {
    ssh_authorized_keys = join("\n", var.ssh_public_keys)
  }

  # A terminated instance must not leave its boot volume behind in the block storage limit.
  preserve_boot_volume = false

  lifecycle {
    # Replacing the instance risks losing the A1 capacity slot. A new Oracle image,
    # a key change or tags Oracle adds must not trigger it. Keys are only read at
    # creation: change them on the host (see README).
    # Never add create_before_destroy: it would briefly run two A1 instances.
    ignore_changes = [source_details[0].source_id, metadata, defined_tags]

    precondition {
      condition     = var.region == local.home_region
      error_message = "Always Free resources exist only in the tenancy's home region (${coalesce(local.home_region, "unknown")}), not in ${var.region}."
    }

    precondition {
      condition     = length(data.oci_core_images.ubuntu.images) > 0
      error_message = "No Canonical Ubuntu 26.04 image for ${local.shape} in ${var.region}."
    }
  }
}

# The reserved public IP outlives the instance, so DNS and SERVER_HOST survive a
# replacement. It's attached to the primary private IP of the instance's VNIC.
data "oci_core_vnic_attachments" "api" {
  compartment_id = oci_identity_compartment.universiteams.id
  instance_id    = oci_core_instance.api.id
}

data "oci_core_private_ips" "api" {
  vnic_id = data.oci_core_vnic_attachments.api.vnic_attachments[0].vnic_id
}

resource "oci_core_public_ip" "api" {
  compartment_id = oci_identity_compartment.universiteams.id
  display_name   = "${local.name}-api"
  lifetime       = "RESERVED"
  private_ip_id  = one([for ip in data.oci_core_private_ips.api.private_ips : ip.id if ip.is_primary])
}
