# Private data source connect (PDC): the tunnel that lets the stack's Grafana query
# production's Postgres, as the read-only grafana_read role (ansible/README.md). An agent on
# the API host opens it from the inside, over SSH, so the host opens no port. These are only
# Grafana's side: the network that a data source picks, and the token the agent joins it with.
#
# Grafana spreads a network's queries over every agent that joined it. Another environment
# needs a network of its own, or its database would answer some of production's queries.
resource "grafana_cloud_private_data_source_connect_network" "postgres" {
  region           = data.grafana_cloud_stack.this.region_slug
  name             = "universiteams-${local.env}-postgres"
  display_name     = "Universiteams ${local.env} Postgres"
  stack_identifier = data.grafana_cloud_stack.this.id
}

# The GCLOUD_PDC_SIGNING_TOKEN secret: `terraform output -raw pdc_token`. It can only get
# SSH certificates for this network: it reads nothing from the stack, and opens nothing on the
# host. But an agent that joins with it receives the queries meant for Postgres, and the data
# source signs in to that agent: treat a leak as one of grafana_read's password too (README,
# Day 2).
resource "grafana_cloud_private_data_source_connect_network_token" "postgres" {
  region         = grafana_cloud_private_data_source_connect_network.postgres.region
  pdc_network_id = grafana_cloud_private_data_source_connect_network.postgres.pdc_network_id
  name           = "universiteams-${local.env}-postgres"
  display_name   = "Universiteams ${local.env} Postgres"
}
