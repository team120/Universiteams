# The API host uploads backups and nothing else: whoever takes over the host can't delete
# them. Object Storage deletes them after the retention period.

mock_provider "oci" {
  source = "./tests/mocks"
}

variables {
  tenancy_ocid       = "ocid1.tenancy.oc1..test"
  ssh_public_keys    = ["ssh-ed25519 AAAAC3NzaC1lZDI1NTE5AAAAITestKeyOnly test@example.com"]
  budget_alert_email = "alerts@example.com"
}

run "host_can_only_create_backups" {
  command = apply

  assert {
    condition     = oci_identity_dynamic_group.api.matching_rule == "ALL {instance.compartment.id = '${oci_identity_compartment.universiteams.id}'}"
    error_message = "The dynamic group must match the instances in the stack's compartment."
  }

  assert {
    condition = oci_identity_policy.backups.statements == tolist([
      "Allow dynamic-group universiteams-api to manage objects in compartment id ${oci_identity_compartment.universiteams.id} where all {target.bucket.name = 'universiteams-backups', request.permission = 'OBJECT_CREATE'}",
      "Allow service objectstorage-ca-montreal-1 to manage object-family in compartment id ${oci_identity_compartment.universiteams.id} where all {target.bucket.name = 'universiteams-backups', any {request.permission = 'BUCKET_INSPECT', request.permission = 'BUCKET_READ', request.permission = 'OBJECT_INSPECT', request.permission = 'OBJECT_DELETE'}}",
    ])
    error_message = "The host must only create objects in the backups bucket, and Object Storage must only be allowed to find and delete old ones there."
  }

  assert {
    condition     = oci_objectstorage_bucket.backups.access_type == "NoPublicAccess"
    error_message = "The backups bucket must not be public."
  }
}

run "retention_defaults_to_30_days" {
  command = plan

  assert {
    condition = (
      one(oci_objectstorage_object_lifecycle_policy.backups.rules).action == "DELETE" &&
      tostring(one(oci_objectstorage_object_lifecycle_policy.backups.rules).time_amount) == "30" &&
      one(oci_objectstorage_object_lifecycle_policy.backups.rules).time_unit == "DAYS"
    )
    error_message = "Backups must be deleted after 30 days by default."
  }
}

run "retention_is_configurable" {
  command = plan

  variables {
    backup_retention_days = 7
  }

  assert {
    condition     = tostring(one(oci_objectstorage_object_lifecycle_policy.backups.rules).time_amount) == "7"
    error_message = "backup_retention_days must set the retention."
  }
}

run "rejects_less_than_a_day" {
  command = plan

  variables {
    backup_retention_days = 0
  }

  expect_failures = [var.backup_retention_days]
}

run "rejects_fractional_days" {
  command = plan

  variables {
    backup_retention_days = 1.5
  }

  expect_failures = [var.backup_retention_days]
}
