# The perimeter: only SSH (from ssh_allowed_cidrs), HTTP and HTTPS reach the host,
# and the subnet routes through the internet gateway.

mock_provider "oci" {
  source = "./tests/mocks"
}

variables {
  tenancy_ocid       = "ocid1.tenancy.oc1..test"
  ssh_public_keys    = ["ssh-ed25519 AAAAC3NzaC1lZDI1NTE5AAAAITestKeyOnly test@example.com"]
  budget_alert_email = "alerts@example.com"
}

run "defaults_open_only_ssh_http_and_https" {
  command = plan

  assert {
    condition = toset([
      for rule in oci_core_default_security_list.main.ingress_security_rules :
      "${rule.protocol} ${rule.source} tcp:${join(",", [for tcp in rule.tcp_options : "${tcp.min}-${tcp.max}"])} icmp:${join(",", [for icmp in rule.icmp_options : "${icmp.type}/${icmp.code}"])}"
      ]) == toset([
      "6 0.0.0.0/0 tcp:22-22 icmp:",
      "6 0.0.0.0/0 tcp:80-80 icmp:",
      "6 0.0.0.0/0 tcp:443-443 icmp:",
      "1 0.0.0.0/0 tcp: icmp:3/4",
    ])
    error_message = "Ingress must allow only SSH, HTTP, HTTPS and ICMP type 3 code 4."
  }

  assert {
    condition     = toset([for rule in oci_core_default_security_list.main.egress_security_rules : "${rule.protocol} ${rule.destination}"]) == toset(["all 0.0.0.0/0"])
    error_message = "Egress must allow all traffic."
  }

  assert {
    condition     = oci_core_subnet.public.prohibit_public_ip_on_vnic == false
    error_message = "The subnet must accept the reserved public IP."
  }
}

run "ssh_is_limited_to_ssh_allowed_cidrs" {
  command = plan

  variables {
    ssh_allowed_cidrs = ["203.0.113.7/32", "198.51.100.0/24"]
  }

  assert {
    condition = toset([
      for rule in oci_core_default_security_list.main.ingress_security_rules :
      rule.source if length(rule.tcp_options) > 0 && rule.tcp_options[0].min == 22
    ]) == toset(["203.0.113.7/32", "198.51.100.0/24"])
    error_message = "SSH must be allowed only from ssh_allowed_cidrs."
  }

  assert {
    condition = toset([
      for rule in oci_core_default_security_list.main.ingress_security_rules :
      rule.source if length(rule.tcp_options) > 0 && rule.tcp_options[0].min != 22
    ]) == toset(["0.0.0.0/0"])
    error_message = "HTTP and HTTPS must stay open to anywhere."
  }
}

run "subnet_uses_the_managed_route_table_and_security_list" {
  command = apply

  assert {
    condition     = oci_core_default_route_table.main.manage_default_resource_id == oci_core_vcn.main.default_route_table_id && oci_core_default_security_list.main.manage_default_resource_id == oci_core_vcn.main.default_security_list_id
    error_message = "The VCN's own default route table and security list must be the managed ones."
  }

  assert {
    condition     = [for rule in oci_core_default_route_table.main.route_rules : "${rule.destination} ${rule.network_entity_id}"] == ["0.0.0.0/0 ${oci_core_internet_gateway.main.id}"]
    error_message = "The only route must send 0.0.0.0/0 to the internet gateway."
  }

  assert {
    condition     = oci_core_subnet.public.route_table_id == oci_core_default_route_table.main.id && oci_core_subnet.public.security_list_ids == toset([oci_core_default_security_list.main.id])
    error_message = "The subnet must use the managed route table and only the managed security list."
  }
}
