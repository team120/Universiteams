# Infrastructure (OCI Always Free)

Terraform provisions the production host on Oracle Cloud Infrastructure, in the tenancy's home region `ca-montreal-1`:

- an Ampere A1 VM (`VM.Standard.A1.Flex`, 2 OCPU, 12 GB, Ubuntu 26.04 LTS) with a reserved public IP;
- a 50 GB data volume for Postgres and the certificates;
- the network: a VCN, an internet gateway, a public subnet and the security list, which only opens 22, 80 and 443;
- a private `universiteams-backups` bucket for the nightly database backups, which deletes each one after `backup_retention_days` (30 by default), and the dynamic group and policy that let the host upload to it and do nothing else (see [`../ansible/README.md`](../ansible/README.md#backups));
- cost guardrails for the whole tenancy: a quota and a budget.

It doesn't configure the host. Ansible does that ([#283](https://github.com/team120/Universiteams/issues/283)).

The Grafana Cloud resources for observability are a separate root module, with its own state: [`grafana/`](grafana/README.md).

The tenancy is on Pay As You Go, so anything beyond the [Always Free limits](https://docs.oracle.com/en-us/iaas/Content/FreeTier/resourceref.htm) is billed. `terraform plan` shows no cost, so these guardrails keep compute and block storage free by construction:

| Guardrail | When it acts |
| :-------- | :----------- |
| Variable validations: `ocpus` ≤ 2, `memory_in_gbs` ≤ 12 | `terraform plan` |
| Preconditions: boot + data volume ≤ 200 GB, region is the home region | `terraform plan` |
| Tenancy quota `universiteams-always-free`: no compute or block storage outside the home region; in it, only 2 A1 cores and 12 GB of A1 memory, 200 GB of block storage and 5 volume backups | Any create or resize in the tenancy, from Terraform, the console or the CLI |
| Budget `universiteams-tenancy`: 1 a month, emails on actual spend at 1% and forecast spend at 100% | Within a day of any spend |

Object Storage has no such guardrail, and the backups take more space as the database grows, so check its usage ([Checking cost](#7-checking-cost)). If it's ever billed, the budget alerts.

## 1. OCI CLI and API key

```bash
brew install oci-cli hashicorp/tap/terraform
```

In the console, open your profile → **API keys** → **Add API key** → **Generate API key pair**. Download the private key to `~/.oci/oci_api_key.pem` (`chmod 600`), then paste the configuration preview into `~/.oci/config` and point `key_file` to the key.

Check `~/.oci/config`: `tenancy=` must start with `ocid1.tenancy.`, not `ocid1.user.`. Then this prints the Object Storage namespace:

```bash
oci os ns get
```

## 2. State bucket (once)

The state lives in a private, versioned bucket in the root compartment. Versioning keeps every earlier state, so a bad write can be rolled back.

```bash
TENANCY=$(awk -F= '/^tenancy=/ { print $2; exit }' ~/.oci/config)
oci os bucket create --compartment-id "$TENANCY" --name universiteams-tfstate \
  --public-access-type NoPublicAccess --versioning Enabled
```

## 3. Init

```bash
cd terraform
cp terraform.tfvars.example terraform.tfvars # set the tenancy OCID, SSH keys and alert email
terraform init -backend-config=backend.hcl
```

`terraform.tfvars` is gitignored. `backend.hcl` is committed: it points to production's state bucket, and nothing in it is secret. For another tenancy, set its `namespace` from `oci os ns get`.

## 4. Plan

```bash
terraform plan
```

A correct first plan says `Plan: 18 to add, 0 to change, 0 to destroy.` and creates only:

- `oci_identity_compartment.universiteams`;
- `oci_core_vcn.main`, `oci_core_internet_gateway.main`, `oci_core_default_route_table.main`, `oci_core_default_security_list.main` and `oci_core_subnet.public`;
- `oci_core_instance.api`: shape `VM.Standard.A1.Flex`, `ocpus = 2`, `memory_in_gbs = 12`, a 50 GB boot volume, and only `ssh_authorized_keys` in `metadata`;
- `oci_core_public_ip.api` with `lifetime = "RESERVED"`;
- `oci_core_volume.data` (50 GB) and `oci_core_volume_attachment.data`;
- `oci_objectstorage_bucket.backups`, `oci_objectstorage_object_lifecycle_policy.backups`, `oci_identity_dynamic_group.api` and `oci_identity_policy.backups`;
- `oci_limits_quota.always_free`, `oci_budget_budget.tenancy`, `oci_budget_alert_rule.actual` and `oci_budget_alert_rule.forecast`.

Anything else, such as another shape, a load balancer or a database, isn't free. Don't apply it.

## 5. Apply

```bash
terraform apply
```

A1 capacity is often short. Oracle then fails the instance with `Out of host capacity` and Terraform keeps everything else it created. Once you've reviewed the plan, this loop retries every 5 minutes until the instance is created. It stops as soon as any error isn't a capacity error:

```bash
log=$(mktemp)
until terraform apply -auto-approve -input=false -no-color > "$log" 2>&1; do
  # Retry only if there are errors and each one is about capacity.
  awk '/^Error: / { n++ } /Out of host capacity/ { capacity[n] = 1 }
       END { for (i = 1; i <= n; i++) if (!capacity[i]) exit 1; exit n == 0 }' "$log" || break
  echo "$(date '+%H:%M') no A1 capacity, retrying in 5 minutes"
  sleep 300
done
cat "$log"
```

A compartment created a moment ago can answer 404 for a few minutes. If the first apply fails that way, run it again.

When it's done, check the host and that a second plan has nothing to do:

```bash
$(terraform output -raw ssh_command)
terraform plan # No changes.
```

## 6. DNS at Porkbun

```bash
terraform output dns_records
```

In Porkbun, open **Domain Management** → `universiteams.com` → **DNS**, and create (or update) two A records with the reserved IP: `api` and `www.api`. Traefik needs both before it can get the Let's Encrypt certificates.

## 7. Checking cost

- The instance and the volumes are labeled **Always Free** on their details pages in the console.
- **Billing & Cost Management** → **Cost Analysis**, filtered by the `universiteams` compartment, shows 0 after 24 to 48 hours. Unfiltered, it covers the whole tenancy.
- **Governance & Administration** → **Limits, Quotas and Usage** shows usage against the quota.
- On a paid tenancy, Always Free covers [10 GB of Standard Object Storage](https://docs.oracle.com/en-us/iaas/Content/FreeTier/freetier_topic-Always_Free_Resources.htm). Both buckets are Standard, so they share it: the state with every earlier version, and the backups. Retention limits how old a backup gets, not how much space the backups take, which is about 30 times one dump at the default. This prints each bucket's exact usage, which the console only approximates and updates now and then:

  ```bash
  for bucket in universiteams-tfstate universiteams-backups; do
    echo "$bucket: $(oci os object list-object-versions --bucket-name "$bucket" --all --query 'sum(data[].size)') bytes"
  done
  ```

  Before the total reaches 10 GB, lower `backup_retention_days` and apply: Object Storage then deletes the backups older than the new limit.
- The budget emails `budget_alert_email` on any actual spend, or when spend is forecast for the month.

## Day 2

- **SSH keys**: `ssh_public_keys` is only read when the instance is created; later changes are ignored, so they never replace it. Change `~/.ssh/authorized_keys` on the host instead.
- **Ubuntu images**: a newer image doesn't replace the instance either. The host is kept up to date in place (#283).
- **Replacing the instance**: `terraform apply -replace=oci_core_instance.api` moves the reserved IP and the data volume to the new instance; then configure it again with Ansible. The old instance is terminated first, so if A1 capacity is short, the host is down until the retry loop succeeds. The host key changes, so update `SERVER_SSH_KNOWN_HOSTS`.
- **Destroying**: the data volume and the backups bucket have `prevent_destroy`, so `terraform destroy` stops. Download the backups you want to keep first; then remove `prevent_destroy` to tear everything down, quota and budget included. A bucket must be empty before it can be deleted.
- **Tests**: `terraform test` runs the configuration against a mocked provider: the cost guardrails, the network rules, that the host can only create backups, and that a new image or new keys don't change the instance. It needs no credentials; CI runs it with `fmt -check` and `validate`.
