# Data the mocked OCI provider returns to every test file (mock_provider source).

override_data {
  target = data.oci_identity_availability_domains.this
  values = {
    availability_domains = [{ name = "test:CA-MONTREAL-1-AD-1" }]
  }
}

override_data {
  target = data.oci_identity_region_subscriptions.this
  values = {
    region_subscriptions = [
      { region_name = "ca-montreal-1", is_home_region = true },
      { region_name = "ca-toronto-1", is_home_region = false },
    ]
  }
}

override_data {
  target = data.oci_core_images.ubuntu
  values = {
    images = [{ id = "ocid1.image.oc1.ca-montreal-1.ubuntu-2604-a" }]
  }
}

override_data {
  target = data.oci_core_vnic_attachments.api
  values = {
    vnic_attachments = [{ vnic_id = "ocid1.vnic.oc1.ca-montreal-1.test" }]
  }
}

# A secondary IP listed first: the reserved IP must go to the primary one.
override_data {
  target = data.oci_core_private_ips.api
  values = {
    private_ips = [
      { id = "ocid1.privateip.oc1.ca-montreal-1.secondary", is_primary = false },
      { id = "ocid1.privateip.oc1.ca-montreal-1.primary", is_primary = true },
    ]
  }
}

override_data {
  target = data.oci_objectstorage_namespace.this
  values = {
    namespace = "testnamespace"
  }
}
