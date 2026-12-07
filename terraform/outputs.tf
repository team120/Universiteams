output "public_ip" {
  description = "Reserved public IP of the API host."
  value       = oci_core_public_ip.api.ip_address
}

output "ssh_command" {
  description = "SSH into the host."
  value       = "ssh ubuntu@${oci_core_public_ip.api.ip_address}"
}

output "dns_records" {
  description = "A records to create at Porkbun for universiteams.com."
  value = [
    for host in ["api", "www.api"] :
    { host = host, type = "A", answer = oci_core_public_ip.api.ip_address }
  ]
}

output "ansible_inventory" {
  description = "Inventory for Ansible (#283): ansible-playbook -i \"$(terraform output -raw ansible_inventory)\"."
  value       = "${oci_core_public_ip.api.ip_address},"
}

output "backup_bucket" {
  description = "Bucket that holds the nightly database backups (see ansible/README.md)."
  value       = oci_objectstorage_bucket.backups.name
}
