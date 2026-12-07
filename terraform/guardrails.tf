# Cost guardrails for the whole tenancy. After the Pay As You Go upgrade, anything
# beyond Always Free is billed wherever it's created, so these live in the root
# compartment and don't depend on this stack's compartment.

# Quotas are checked when a resource is created or resized. Later statements override
# earlier ones: everything is zeroed in every region first, then the Always Free
# allowance is granted in the home region only. Each allowance applies per region and
# availability domain, so without the region condition every region the tenancy
# subscribes to would get one. Montreal has a single availability domain.
# A1 launches count against both the per-AD and the regional A1 limits, so both get it.
resource "oci_limits_quota" "always_free" {
  compartment_id = var.tenancy_ocid
  name           = "${local.name}-always-free"
  description    = "Keeps the tenancy within the Always Free limits. Managed by Terraform."

  statements = [
    "zero compute-core quotas in tenancy",
    "set compute-core quota standard-a1-core-count to ${local.always_free.a1_ocpus} in tenancy where request.region = ${local.home_region}",
    "set compute-core quota standard-a1-core-regional-count to ${local.always_free.a1_ocpus} in tenancy where request.region = ${local.home_region}",
    "zero compute-memory quotas in tenancy",
    "set compute-memory quota standard-a1-memory-count to ${local.always_free.a1_memory_gbs} in tenancy where request.region = ${local.home_region}",
    "set compute-memory quota standard-a1-memory-regional-count to ${local.always_free.a1_memory_gbs} in tenancy where request.region = ${local.home_region}",
    "set block-storage quota total-storage-gb to 0 in tenancy",
    "set block-storage quota total-storage-gb to ${local.always_free.block_storage_gbs} in tenancy where request.region = ${local.home_region}",
    "set block-storage quota backup-count to 0 in tenancy",
    "set block-storage quota backup-count to ${local.always_free.volume_backups} in tenancy where request.region = ${local.home_region}",
  ]
}

# Any spend means something is outside Always Free. The amount is in the currency of
# the tenancy's rate card.
resource "oci_budget_budget" "tenancy" {
  compartment_id = var.tenancy_ocid
  display_name   = "${local.name}-tenancy"
  description    = "Any spend in the tenancy is outside Always Free. Managed by Terraform."
  amount         = 1
  reset_period   = "MONTHLY"
  target_type    = "COMPARTMENT"
  targets        = [var.tenancy_ocid]
}

resource "oci_budget_alert_rule" "actual" {
  budget_id      = oci_budget_budget.tenancy.id
  display_name   = "actual-spend"
  type           = "ACTUAL"
  threshold      = 1
  threshold_type = "PERCENTAGE"
  recipients     = var.budget_alert_email
  message        = "The OCI tenancy has actual spend. Something is outside Always Free: check Cost Analysis."
}

resource "oci_budget_alert_rule" "forecast" {
  budget_id      = oci_budget_budget.tenancy.id
  display_name   = "forecast-spend"
  type           = "FORECAST"
  threshold      = 100
  threshold_type = "PERCENTAGE"
  recipients     = var.budget_alert_email
  message        = "The OCI tenancy is forecast to spend this month. Something is outside Always Free: check Cost Analysis."
}
