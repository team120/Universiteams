# Credentials come from the OCI CLI config file (~/.oci/config), see README.
provider "oci" {
  region              = var.region
  config_file_profile = var.config_file_profile
}
