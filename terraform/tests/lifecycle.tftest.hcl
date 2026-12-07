# Replacing the instance risks losing the A1 capacity slot, so changes that shouldn't
# replace it don't: a new Oracle image or new SSH keys after creation.

mock_provider "oci" {
  source = "./tests/mocks"
}

variables {
  tenancy_ocid       = "ocid1.tenancy.oc1..test"
  ssh_public_keys    = ["ssh-ed25519 AAAAC3NzaC1lZDI1NTE5AAAAITestKeyOnly test@example.com"]
  budget_alert_email = "alerts@example.com"
}

run "create" {
  command = apply

  assert {
    condition     = oci_core_public_ip.api.private_ip_id == "ocid1.privateip.oc1.ca-montreal-1.primary"
    error_message = "The reserved IP must be attached to the VNIC's primary private IP."
  }

  assert {
    condition     = oci_core_volume_attachment.data.instance_id == oci_core_instance.api.id && oci_core_volume_attachment.data.volume_id == oci_core_volume.data.id
    error_message = "The data volume must be attached to the instance."
  }
}

run "new_image_and_keys_keep_the_instance" {
  command = plan

  variables {
    ssh_public_keys = ["ssh-ed25519 AAAAC3NzaC1lZDI1NTE5AAAAIRotatedKey rotated@example.com"]
  }

  override_data {
    target = data.oci_core_images.ubuntu
    values = {
      images = [{ id = "ocid1.image.oc1.ca-montreal-1.ubuntu-2604-b" }]
    }
  }

  assert {
    condition     = oci_core_instance.api.source_details[0].source_id == "ocid1.image.oc1.ca-montreal-1.ubuntu-2604-a"
    error_message = "A newer image must not change the instance."
  }

  assert {
    condition     = oci_core_instance.api.metadata.ssh_authorized_keys == "ssh-ed25519 AAAAC3NzaC1lZDI1NTE5AAAAITestKeyOnly test@example.com"
    error_message = "New SSH keys must not change the instance."
  }
}
