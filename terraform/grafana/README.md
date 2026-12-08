# Grafana Cloud

Terraform manages the Universiteams Grafana Cloud stack's resources. Grafana Alloy on the API host ships logs and metrics to the stack (see the README's [Observability](../../README.md#observability) section and [ADR-0001](../../docs/adr/0001-observability.md)).

So far it creates:

- `grafana_cloud_access_policy.alloy` and its token, which Alloy uses: they can write metrics and logs to the stack, and nothing else.

Dashboards, alert rules, the Telegram and email contact points and the synthetic checks come next ([#319](https://github.com/team120/Universiteams/issues/319)).

It's a root module of its own, apart from [`../`](../README.md) (OCI), with its state in the same bucket under another key. The stack is free; nothing here is billed.

## 1. Stack (once)

Sign up at [grafana.com](https://grafana.com) on the free plan and create the stack:

- **Region: Brazil.** It can't be changed later; moving means a new stack. ADR-0001 explains why.
- **Slug:** the `<slug>` of `https://<slug>.grafana.net`, such as `universiteams`. Terraform finds the stack by it.

## 2. Token for Terraform (once)

In the Grafana Cloud portal, go to **Administration** → **Users and access** → **Cloud access policies** → **Create access policy**:

- **Display name:** `Terraform`
- **Realm:** the organization (all stacks)
- **Scopes:** `accesspolicies:read`, `accesspolicies:write`, `accesspolicies:delete`, `stacks:read`

Then **Add token** on it, without an expiry, and copy the token: it's shown once.

## 3. Init

It needs the OCI CLI set up for the state bucket, as in [`../README.md`](../README.md) (steps 1 and 2).

```bash
cd terraform/grafana
cp backend.hcl.example backend.hcl            # set the namespace from `oci os ns get`
cp terraform.tfvars.example terraform.tfvars  # set the token and the stack's slug
terraform init -backend-config=backend.hcl
```

Both files are gitignored.

## 4. Plan and apply

```bash
terraform plan
```

The first plan says `Plan: 2 to add, 0 to change, 0 to destroy.`: `grafana_cloud_access_policy.alloy` with the scopes `metrics:write` and `logs:write` on the stack's realm, and its token. Then:

```bash
terraform apply
```

## 5. Hand Alloy its settings

CD writes Alloy's `alloy.env` from the **production** environment's variables and secrets (see [`../../ansible/README.md`](../../ansible/README.md#deploy)). Set them from this module's outputs:

```bash
terraform output -json alloy_variables | jq -r 'to_entries[] | "\(.key) \(.value)"' |
  while read -r name value; do gh variable set "$name" --env production --body "$value"; done
terraform output -raw alloy_token | gh secret set GRAFANA_CLOUD_TOKEN --env production
openssl rand -hex 32 | gh secret set POSTGRES_MONITOR_PASSWORD --env production
```

The next deploy starts Alloy and creates Postgres's `monitor` role with that password. To deploy without a release, run **Universiteams CD** on the current release tag with its version (see [Roll back](../../ansible/README.md#roll-back)).

Then check in the stack's **Explore**: `up{env="prod"}` is 1 for every job, and Loki has logs for each `service`.

## Day 2

- **Rotating Alloy's token:** `terraform apply -replace=grafana_cloud_access_policy_token.alloy`, set `GRAFANA_CLOUD_TOKEN` again (step 5), and redeploy right away. The old token stops working at once, and Grafana Cloud refuses what Alloy sends until the redeploy: that data is lost.
- **Rotating the monitor password:** set a new `POSTGRES_MONITOR_PASSWORD` and redeploy: the deploy updates the role.
- **Terraform's own token:** if it leaks, delete it in the portal and add another to the same policy.
- **Tests:** `terraform test` runs the configuration against a mocked provider: that Alloy's token can only write to this stack, and that the outputs give `alloy.env` the right endpoints. It needs no credentials; CI runs it with `fmt -check` and `validate`.
