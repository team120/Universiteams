variable "tenancy_ocid" {
  description = "OCID of the tenancy (the root compartment). The compartment, quota, budget and dynamic group are created in it."
  type        = string

  validation {
    condition     = startswith(var.tenancy_ocid, "ocid1.tenancy.")
    error_message = "tenancy_ocid must be a tenancy OCID (ocid1.tenancy...), not a user or compartment OCID."
  }
}

variable "region" {
  description = "OCI region. Always Free resources exist only in the tenancy's home region."
  type        = string
  default     = "ca-montreal-1"
}

variable "config_file_profile" {
  description = "Profile in ~/.oci/config to authenticate with."
  type        = string
  default     = "DEFAULT"
}

variable "ssh_public_keys" {
  description = "Public keys authorized for the ubuntu user, such as yours and the CD deploy key. Read only when the instance is created."
  type        = list(string)

  validation {
    condition     = length(var.ssh_public_keys) > 0 && alltrue([for key in var.ssh_public_keys : can(regex("^(ssh-ed25519|ssh-rsa|ecdsa-sha2-nistp(256|384|521)) ", key))])
    error_message = "ssh_public_keys needs at least one OpenSSH public key (ssh-ed25519, ssh-rsa or ecdsa-sha2-*)."
  }
}

variable "ssh_allowed_cidrs" {
  description = "IPv4 CIDRs allowed to reach SSH. GitHub-hosted runners deploy over SSH from changing addresses, so the default is anywhere; login is key-only."
  type        = list(string)
  default     = ["0.0.0.0/0"]

  validation {
    condition     = length(var.ssh_allowed_cidrs) > 0 && alltrue([for cidr in var.ssh_allowed_cidrs : can(cidrnetmask(cidr))])
    error_message = "ssh_allowed_cidrs needs at least one IPv4 CIDR, such as 203.0.113.7/32."
  }
}

variable "ocpus" {
  description = "Ampere A1 OCPUs for the instance."
  type        = number
  default     = 2

  validation {
    condition     = var.ocpus >= 1 && var.ocpus <= local.always_free.a1_ocpus && floor(var.ocpus) == var.ocpus
    error_message = "Always Free covers ${local.always_free.a1_ocpus} Ampere A1 OCPUs in total: ocpus must be a whole number from 1 to ${local.always_free.a1_ocpus}."
  }
}

variable "memory_in_gbs" {
  description = "Instance memory in GB."
  type        = number
  default     = 12

  validation {
    condition     = var.memory_in_gbs >= 1 && var.memory_in_gbs <= local.always_free.a1_memory_gbs
    error_message = "Always Free covers ${local.always_free.a1_memory_gbs} GB of Ampere A1 memory in total: memory_in_gbs must be from 1 to ${local.always_free.a1_memory_gbs}."
  }
}

variable "boot_volume_gb" {
  description = "Boot volume size in GB. Boot and data volumes share the Always Free block storage."
  type        = number
  default     = 50

  validation {
    condition     = var.boot_volume_gb >= 50
    error_message = "OCI boot volumes are at least 50 GB."
  }
}

variable "data_volume_gb" {
  description = "Data volume size in GB, mounted by Ansible at /srv/data. Boot and data volumes share the Always Free block storage."
  type        = number
  default     = 50

  validation {
    condition     = var.data_volume_gb >= 50
    error_message = "OCI block volumes are at least 50 GB."
  }
}

variable "budget_alert_email" {
  description = "Address that receives the budget alerts."
  type        = string

  validation {
    condition     = can(regex("^[^@\\s]+@[^@\\s]+\\.[^@\\s]+$", var.budget_alert_email))
    error_message = "budget_alert_email must be an email address."
  }
}

variable "backup_retention_days" {
  description = "Days Object Storage keeps each database backup before deleting it."
  type        = number
  default     = 30

  validation {
    condition     = var.backup_retention_days >= 1 && floor(var.backup_retention_days) == var.backup_retention_days
    error_message = "backup_retention_days must be a whole number of days, at least 1."
  }
}
