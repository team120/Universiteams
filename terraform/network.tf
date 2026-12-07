resource "oci_core_vcn" "main" {
  compartment_id = oci_identity_compartment.universiteams.id
  cidr_blocks    = ["10.0.0.0/16"]
  display_name   = local.name
  dns_label      = local.name
}

resource "oci_core_internet_gateway" "main" {
  compartment_id = oci_identity_compartment.universiteams.id
  vcn_id         = oci_core_vcn.main.id
  display_name   = local.name
  enabled        = true
}

# The VCN's own default route table and security list are managed in place, so no
# unused defaults with Oracle's starting rules are left in the VCN.
resource "oci_core_default_route_table" "main" {
  manage_default_resource_id = oci_core_vcn.main.default_route_table_id
  display_name               = local.name

  route_rules {
    destination       = "0.0.0.0/0"
    destination_type  = "CIDR_BLOCK"
    network_entity_id = oci_core_internet_gateway.main.id
  }
}

# The perimeter firewall. Docker publishes Traefik's ports through FORWARD, so the
# host's iptables are left as Ubuntu ships them (see #283).
resource "oci_core_default_security_list" "main" {
  manage_default_resource_id = oci_core_vcn.main.default_security_list_id
  display_name               = local.name

  dynamic "ingress_security_rules" {
    for_each = var.ssh_allowed_cidrs

    content {
      description = "SSH"
      protocol    = "6"
      source      = ingress_security_rules.value

      tcp_options {
        min = 22
        max = 22
      }
    }
  }

  dynamic "ingress_security_rules" {
    for_each = { HTTP = 80, HTTPS = 443 }

    content {
      description = "${ingress_security_rules.key} (Traefik)"
      protocol    = "6"
      source      = "0.0.0.0/0"

      tcp_options {
        min = ingress_security_rules.value
        max = ingress_security_rules.value
      }
    }
  }

  ingress_security_rules {
    description = "Path MTU discovery (fragmentation needed)"
    protocol    = "1"
    source      = "0.0.0.0/0"

    icmp_options {
      type = 3
      code = 4
    }
  }

  egress_security_rules {
    description = "All outbound traffic"
    protocol    = "all"
    destination = "0.0.0.0/0"
  }
}

resource "oci_core_subnet" "public" {
  compartment_id             = oci_identity_compartment.universiteams.id
  vcn_id                     = oci_core_vcn.main.id
  cidr_block                 = "10.0.1.0/24"
  display_name               = "${local.name}-public"
  dns_label                  = "public"
  prohibit_public_ip_on_vnic = false
  route_table_id             = oci_core_default_route_table.main.id
  security_list_ids          = [oci_core_default_security_list.main.id]
}
