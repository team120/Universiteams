# Nightly database backups (#284). The universiteams-backup timer Ansible installs on
# the instance uploads each pg_dump archive here. The instance signs in as itself
# (instance principal), so the host holds no API key.

data "oci_objectstorage_namespace" "this" {
  compartment_id = var.tenancy_ocid
}

resource "oci_objectstorage_bucket" "backups" {
  compartment_id = oci_identity_compartment.universiteams.id
  namespace      = data.oci_objectstorage_namespace.this.namespace
  name           = "${local.name}-backups"
  access_type    = "NoPublicAccess"
  storage_tier   = "Standard"
  versioning     = "Disabled"

  lifecycle {
    prevent_destroy = true
  }
}

# Object Storage deletes each backup this many days after its upload. The service does
# it on its own behalf, which the policy's second statement allows.
resource "oci_objectstorage_object_lifecycle_policy" "backups" {
  namespace = data.oci_objectstorage_namespace.this.namespace
  bucket    = oci_objectstorage_bucket.backups.name

  rules {
    name        = "delete-old-backups"
    target      = "objects"
    action      = "DELETE"
    time_amount = var.backup_retention_days
    time_unit   = "DAYS"
    is_enabled  = true
  }

  depends_on = [oci_identity_policy.backups]
}

# Every instance in the compartment, which only holds the API host. A replaced instance
# is in the group without a change here.
resource "oci_identity_dynamic_group" "api" {
  compartment_id = var.tenancy_ocid
  name           = "${local.name}-api"
  description    = "The Universiteams API host, which uploads the database backups. Managed by Terraform."
  matching_rule  = "ALL {instance.compartment.id = '${oci_identity_compartment.universiteams.id}'}"
}

resource "oci_identity_policy" "backups" {
  compartment_id = oci_identity_compartment.universiteams.id
  name           = "${local.name}-backups"
  description    = "The API host uploads backups; Object Storage deletes old ones. Managed by Terraform."

  statements = [
    # Create only: the host can't list, read, overwrite or delete a backup, so whoever
    # takes over the host can't destroy the ones already uploaded.
    "Allow dynamic-group ${oci_identity_dynamic_group.api.name} to manage objects in compartment id ${oci_identity_compartment.universiteams.id} where all {target.bucket.name = '${oci_objectstorage_bucket.backups.name}', request.permission = 'OBJECT_CREATE'}",
    # Only what a rule that deletes objects in this bucket needs: Oracle's permission
    # list for lifecycle rules, without tiering and object versions, which aren't used.
    "Allow service objectstorage-${var.region} to manage object-family in compartment id ${oci_identity_compartment.universiteams.id} where all {target.bucket.name = '${oci_objectstorage_bucket.backups.name}', any {request.permission = 'BUCKET_INSPECT', request.permission = 'BUCKET_READ', request.permission = 'OBJECT_INSPECT', request.permission = 'OBJECT_DELETE'}}",
  ]
}
