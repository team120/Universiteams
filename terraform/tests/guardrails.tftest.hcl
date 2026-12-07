# Cost guardrails: the defaults stay within Always Free and larger sizes fail at plan.
# Every test file plans against a mocked OCI provider: no credentials or network
# access needed. Run `terraform test` from terraform/.

mock_provider "oci" {
  source = "./tests/mocks"
}

variables {
  tenancy_ocid       = "ocid1.tenancy.oc1..test"
  ssh_public_keys    = ["ssh-ed25519 AAAAC3NzaC1lZDI1NTE5AAAAITestKeyOnly test@example.com"]
  budget_alert_email = "alerts@example.com"
}

run "defaults_stay_within_always_free" {
  command = plan

  assert {
    condition     = oci_core_instance.api.shape == "VM.Standard.A1.Flex"
    error_message = "The instance must use the Always Free Ampere A1 shape."
  }

  assert {
    condition     = oci_core_instance.api.shape_config[0].ocpus == 2 && oci_core_instance.api.shape_config[0].memory_in_gbs == 12
    error_message = "The instance must have 2 OCPUs and 12 GB."
  }

  assert {
    condition     = oci_core_instance.api.source_details[0].boot_volume_size_in_gbs == "50" && oci_core_instance.api.source_details[0].boot_volume_vpus_per_gb == "10"
    error_message = "The boot volume must be 50 GB at 10 VPUs/GB."
  }

  assert {
    condition     = data.oci_core_images.ubuntu.operating_system == "Canonical Ubuntu" && data.oci_core_images.ubuntu.operating_system_version == "26.04" && data.oci_core_images.ubuntu.shape == "VM.Standard.A1.Flex"
    error_message = "The instance must boot the full Ubuntu 26.04 LTS image for the A1 shape."
  }

  assert {
    condition     = keys(oci_core_instance.api.metadata) == tolist(["ssh_authorized_keys"])
    error_message = "The instance metadata must only carry SSH keys: no user_data."
  }

  assert {
    condition     = oci_core_instance.api.create_vnic_details[0].assign_public_ip == "false"
    error_message = "The instance must not get an ephemeral public IP."
  }

  assert {
    condition     = oci_core_public_ip.api.lifetime == "RESERVED"
    error_message = "The public IP must be reserved."
  }

  assert {
    condition     = oci_core_volume.data.size_in_gbs == "50" && oci_core_volume.data.vpus_per_gb == "10"
    error_message = "The data volume must be 50 GB at 10 VPUs/GB."
  }

  assert {
    condition     = oci_core_volume_attachment.data.attachment_type == "paravirtualized" && oci_core_volume_attachment.data.device == "/dev/oracleoci/oraclevdb"
    error_message = "The data volume must be paravirtualized at /dev/oracleoci/oraclevdb."
  }

  assert {
    condition = oci_limits_quota.always_free.compartment_id == var.tenancy_ocid && oci_limits_quota.always_free.statements == tolist([
      "zero compute-core quotas in tenancy",
      "set compute-core quota standard-a1-core-count to 2 in tenancy where request.region = ca-montreal-1",
      "set compute-core quota standard-a1-core-regional-count to 2 in tenancy where request.region = ca-montreal-1",
      "zero compute-memory quotas in tenancy",
      "set compute-memory quota standard-a1-memory-count to 12 in tenancy where request.region = ca-montreal-1",
      "set compute-memory quota standard-a1-memory-regional-count to 12 in tenancy where request.region = ca-montreal-1",
      "set block-storage quota total-storage-gb to 0 in tenancy",
      "set block-storage quota total-storage-gb to 200 in tenancy where request.region = ca-montreal-1",
      "set block-storage quota backup-count to 0 in tenancy",
      "set block-storage quota backup-count to 5 in tenancy where request.region = ca-montreal-1",
    ])
    error_message = "The tenancy quota must allow only the Always Free compute and block storage, in the home region only."
  }

  assert {
    condition     = oci_budget_budget.tenancy.amount == 1 && oci_budget_budget.tenancy.targets == tolist([var.tenancy_ocid])
    error_message = "The budget must be 1 a month on the whole tenancy."
  }

  assert {
    condition = (
      oci_budget_alert_rule.actual.type == "ACTUAL" && oci_budget_alert_rule.actual.threshold == 1 &&
      oci_budget_alert_rule.forecast.type == "FORECAST" && oci_budget_alert_rule.forecast.threshold == 100
    )
    error_message = "The budget must alert on ACTUAL spend at 1% and FORECAST spend at 100%."
  }
}

run "rejects_more_than_2_ocpus" {
  command = plan

  variables {
    ocpus = 4
  }

  expect_failures = [var.ocpus]
}

run "rejects_more_than_12_gb_of_memory" {
  command = plan

  variables {
    memory_in_gbs = 24
  }

  expect_failures = [var.memory_in_gbs]
}

run "rejects_more_than_200_gb_of_block_storage" {
  command = plan

  variables {
    boot_volume_gb = 100
    data_volume_gb = 150
  }

  expect_failures = [oci_core_volume.data]
}

run "rejects_a_region_other_than_home" {
  command = plan

  variables {
    region = "us-ashburn-1"
  }

  expect_failures = [oci_core_instance.api]
}

run "rejects_a_user_ocid_as_tenancy" {
  command = plan

  variables {
    tenancy_ocid = "ocid1.user.oc1..test"
  }

  expect_failures = [var.tenancy_ocid]
}
