# Copy to backend.hcl (gitignored), fill in the namespace and run:
#   terraform init -backend-config=backend.hcl
# The same state bucket as ../, under another key.
bucket              = "universiteams-tfstate"
namespace           = "ax21srrwnkzk"
region              = "ca-montreal-1"
key                 = "grafana/terraform.tfstate"
config_file_profile = "DEFAULT"
