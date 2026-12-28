# Grafana Cloud

Terraform manages the Universiteams Grafana Cloud stack's resources. Grafana Alloy on the API host ships logs and metrics to the stack (see the README's [Observability](../../README.md#observability) section and [ADR-0001](../../docs/adr/0001-observability.md)).

So far it creates:

- `grafana_cloud_access_policy.alloy` and its token, which Alloy uses: they can write metrics and logs to the stack, and nothing else.
- `grafana_cloud_stack_service_account.terraform` and its token, an **Editor** of the stack's Grafana: Terraform signs in with it to manage what's inside the stack ([`stack.tf`](stack.tf)).
- The **Universiteams** folder, and a dashboard in it for each JSON file in [`dashboards/`](dashboards/README.md).
- The Telegram and email contact points, and the notification policy that routes alerts to them by severity ([`alerting.tf`](alerting.tf)).
- An alert rule for each alert in [`alerts.json`](alerts.json), in the Universiteams folder. [`docs/runbooks.md`](../../docs/runbooks.md) says what to do when each one fires.
- Synthetic Monitoring, turned on in the stack, with the token its probes publish with, and its two checks: the API's `/readyz` and the frontend, called from outside by Grafana's public probes ([`synthetic.tf`](synthetic.tf)).
- Grafana's side of the tunnel to production's Postgres: a private data source connect (PDC) network, and the token the agent on the API host joins it with ([`pdc.tf`](pdc.tf)). The agent is in `docker-compose.prod.yml`, and [`ansible/README.md`](../../ansible/README.md#the-grafana-tunnel) says what it can reach.

It's a root module of its own, apart from [`../`](../README.md) (OCI), with its state in the same bucket under another key. The stack is free; nothing here is billed.

## 1. Stack (once)

Sign up at [grafana.com](https://grafana.com) on the free plan and create the stack:

- **Region: Brazil.** It can't be changed later; moving means a new stack. ADR-0001 explains why.
- **Slug:** Grafana generates it at sign-up. It's the `<slug>` of the stack's URL, `https://<slug>.grafana.net`, and Terraform finds the stack by it (`stack_slug`). Production's is `friendlysalsa2394`.

## 2. Token for Terraform (once)

Terraform signs in to Grafana Cloud with an access policy token you create by hand: the one thing it can't create for itself. This token can create and delete other tokens, Alloy's included, so it stays on your machine, in `terraform.tfvars`. Alloy gets a separate, write-only token that Terraform creates (step 5), and so does Synthetic Monitoring: it needs no token by hand.

An access policy is a set of permissions (scopes) on a realm; its tokens carry those permissions.

1. Open the access policies page, either:
   - in the [Cloud Portal](https://grafana.com): pick the organization, then **Security** → **Access Policies**; or
   - in the stack (`https://<slug>.grafana.net`): **Administration** → **Cloud access policies**.
2. **Create access policy**, with:
   - **Display name:** `Terraform`.
   - **Realm:** the stack. Created from inside the stack, the policy gets the stack's realm without asking; the Cloud Portal's dialog asks, so pick the stack there. That's all Terraform needs here.
   - **Scopes:** **Access Policies**: Read, Write and Delete (`accesspolicies:read`, `accesspolicies:write`, `accesspolicies:delete`), **Stacks**: Read (`stacks:read`), and **Stack Service Accounts**: Write (`stack-service-accounts:write`), for Terraform's own account in the stack. If one isn't listed, **Add scope** finds it.
3. On the new policy, **Add token**:
   - **Display name:** who and where it's for, such as `terraform-<your name>`.
   - **Expiration date:** a year ahead, as Grafana recommends. When it expires, Terraform's calls fail with a 401; add another token to the same policy. Production doesn't notice: Alloy uses its own token.
4. **Copy to clipboard**: the token, which starts with `glc_`, is shown only once. Paste it straight into `terraform.tfvars` (step 4), not into a chat or a ticket.

If the token leaks, delete it on the policy's page, then add a new one.

A policy created before the dashboards lacks `stack-service-accounts:write`: edit the policy and add it. If `terraform plan` then fails with a 403 on `grafana_cloud_stack_service_account.terraform`, add a new token to the policy and put it in `terraform.tfvars`.

## 3. Alert channels (once)

Every alert goes to a Telegram group, routed by its `severity` label: a `critical` one also goes by email, and a `warning` arrives without sound. Terraform reads the group and the addresses from `terraform.tfvars` (step 4), and `terraform plan` refuses to run without them. `terraform.tfvars.example` has a line for each.

### Telegram bot

Alerts come from a bot of our own.

1. In Telegram, open **@BotFather**, the official bot that creates bots (it has a blue check mark), and send `/newbot`.
2. Give the bot a name, such as `Universiteams alerts`, and a username ending in `bot`, such as `universiteams_alerts_bot`.
3. BotFather answers with the bot's token, which looks like `123456789:AA...`. Set it as `telegram_bot_token`. Anyone with the token can post as the bot, so keep it only in `terraform.tfvars`.

### Telegram group

1. Create a group with the people who should get the alerts, and add the bot to it.
2. In the group, send `/start@<bot username>`. In a group, a bot sees only commands addressed to it, so a plain message won't work.
3. In a browser, open `https://api.telegram.org/bot<token>/getUpdates`, with the bot's token after `bot`. Find your message's `"chat":{"id":-...` and copy the number, including the minus sign. Set it as `telegram_chat_id`. If `result` is empty, send the command again and reload.

When some of a group's settings change, Telegram turns the group into a supergroup. The supergroup gets a new ID that starts with `-100`, and alerts sent to the old ID fail. `getUpdates` then shows the new ID as `migrate_to_chat_id`: update `telegram_chat_id` and apply again.

### Email

`alert_emails` lists the addresses that critical alerts also go to. Grafana Cloud sends the emails itself, so there's no mail server to set up.

Grafana Cloud emails only members of the stack's organization. Invite each address to the organization in the Cloud Portal ([grafana.com](https://grafana.com)), and have it accept, before the apply; the free plan allows 3 members. Otherwise the apply fails on `grafana_apps_notifications_receiver_v1beta1.telegram_and_email` with a 400, and the server's reason, which the provider doesn't show, is that the addresses are `not members of this organization`.

### Check them

After the apply that creates the contact points, open **Alerting** → **Notification configuration** → **Contact points** in the stack. Open each of the three and use **Test**: `Telegram` and `Telegram and email` post to the group with sound, `Telegram, silent` without, and `Telegram and email` also mails every address in `alert_emails`.

## 4. Init

It needs the OCI CLI set up for the state bucket, as in [`../README.md`](../README.md) (steps 1 and 2).

```bash
cd terraform/grafana
cp terraform.tfvars.example terraform.tfvars  # set the token, the stack's slug and the alert channels
terraform init -backend-config=backend.hcl
```

`terraform.tfvars` is gitignored. `backend.hcl` is committed, like [`../backend.hcl`](../backend.hcl): the same bucket, under another key.

## 5. Plan and apply

```bash
terraform plan
```

On a new stack, the first plan adds 39 resources:

- `grafana_cloud_access_policy.alloy`, with the scopes `metrics:write` and `logs:write` on the stack's realm, and its token;
- Terraform's service account in the stack, and its token;
- the **Universiteams** folder and its six dashboards;
- Synthetic Monitoring: the installation, the policy and token its probes publish with, and the two checks;
- the tunnel's network and its token;
- the three contact points and the notification policy;
- the 17 alert rules.

Later plans add, change or delete only what differs from the stack. Then:

```bash
terraform apply
terraform output dashboards   # each dashboard's URL
```

Run it again after merging a change to this module. CI doesn't apply this module yet ([#296](https://github.com/team120/Universiteams/issues/296)).

The outside checks report within a few minutes. In **Explore**, `max by (job, probe) (probe_success{env="prod"})` should be `1` for the five of them: three for `universiteams-api`, two for `universiteams-frontend`. Check it after the apply that creates them: no data counts as OK, so without that `env` label their alerts would never fire. Synthetic Monitoring puts it on every metric in stacks that started using it after September 2026; [older ones have to migrate](https://grafana.com/docs/grafana-cloud/observe-and-act/testing/synthetic-monitoring/migrate-labels/).

On a new stack, the first apply can fail right after creating the folder, with `403 getFolderByUidForbidden` and `Permissions needed: folders:read`. Grafana gives the folder's creator, Terraform's service account, its permissions on the folder a moment after creating it, and the provider reads the folder back at once. The folder is fine, but Terraform marks it tainted, so the next apply would delete and recreate it. Instead:

```bash
terraform untaint grafana_folder.universiteams
terraform apply
```

## 6. Hand Alloy its settings

CD writes Alloy's `alloy.env` from the **production** environment's variables and secrets (see [`../../ansible/README.md`](../../ansible/README.md#deploy)). Set them from this module's outputs:

```bash
terraform output -json alloy_variables | jq -r 'to_entries[] | "\(.key) \(.value)"' |
  while read -r name value; do gh variable set "$name" --env production --body "$value"; done
terraform output -raw alloy_token | gh secret set GRAFANA_CLOUD_TOKEN --env production
openssl rand -hex 32 | gh secret set POSTGRES_MONITOR_PASSWORD --env production
```

The next deploy starts Alloy and creates Postgres's `monitor` role with that password. To deploy without a release, run **Universiteams CD** on the current release tag with its version (see [Roll back](../../ansible/README.md#roll-back)).

Then check in the stack's **Explore**: `up{env="prod"}` is 1 for every job, and Loki has logs for each `service`.

## 7. Hand over the tunnel's settings

The tunnel lets the stack's Grafana query production's Postgres as [`grafana_read`](../../ansible/README.md#the-grafana_read-role), a role that can only read some columns. An [agent](../../ansible/README.md#the-grafana-tunnel) on the API host opens it from the inside, so the host opens no port. Set the agent's settings in the **production** environment:

```bash
terraform output -json pdc_variables | jq -r 'to_entries[] | "\(.key) \(.value)"' |
  while read -r name value; do gh variable set "$name" --env production --body "$value"; done
terraform output -raw pdc_token | gh secret set GCLOUD_PDC_SIGNING_TOKEN --env production
```

The next deploy starts the agent. Until then the network has no agent, and a data source that uses it can't connect.

The token goes straight from the state to GitHub. Don't print it, and don't save a plan with `-out` where others can read it: a plan's output hides the token, but the file holds it as plain text, as the state does.

Then create the data source by hand: that keeps the role's password out of the Terraform state, and Terraform's account an Editor. In the stack, **Connections** → **Add new connection** → **PostgreSQL** → **Add new data source**, with:

- **Name:** `Universiteams prod Postgres (read-only)`.
- **Host URL:** `postgres:5432`, as the agent's allowlist has it. An IP address or another name is refused.
- **Database name:** `universiteams`.
- **Username** and **Password:** `grafana_read` and its [password](../../ansible/README.md#the-grafana_read-role), from your password manager.
- **TLS/SSL Mode:** `disable`. Postgres has no certificate; the tunnel encrypts the traffic up to the host.
- **Max open:** 2. The role allows 3 connections.
- **Private data source connect:** `Universiteams prod Postgres`.

**Save & test** then says that the connection works. If the data source has a **Permissions** tab, remove **Viewer** and **Editor** from it, so only admins can query.

## Day 2

- **Rotating Alloy's token:** `terraform apply -replace=grafana_cloud_access_policy_token.alloy`, set `GRAFANA_CLOUD_TOKEN` again (step 6), and redeploy right away. The old token stops working at once, and Grafana Cloud refuses what Alloy sends until the redeploy: that data is lost.
- **Rotating the monitor password:** set a new `POSTGRES_MONITOR_PASSWORD` and redeploy: the deploy updates the role.
- **Rotating the tunnel's token:** `terraform apply -replace=grafana_cloud_private_data_source_connect_network_token.postgres`, then set `GCLOUD_PDC_SIGNING_TOKEN` again (step 7) and redeploy. The old token stops working at once, but an SSH certificate it already got lasts up to an hour.
- **If the tunnel's token leaks:** it can't read the stack, and the host has no port for it. But whoever joins the network with it receives queries meant for Postgres, and can ask the data source for `grafana_read`'s password. Rotate the token, then that [password](../../ansible/README.md#the-grafana_read-role), in the data source too.
- **Closing the tunnel:** delete the data source that uses it in Grafana. To remove the network too, delete [`pdc.tf`](pdc.tf), its two outputs and [its test](tests/pdc.tftest.hcl), and apply.
- **The Telegram bot's token:** if it leaks, send `/revoke` to @BotFather and pick the bot. Put the new token in `terraform.tfvars` and apply: alerts don't reach Telegram until then.
- **Who gets the alerts:** add or remove people in the Telegram group; for email, change `alert_emails` and apply.
- **Routing:** Terraform owns the stack's whole notification policy, and its contact points are read-only in the UI: change [`alerting.tf`](alerting.tf) and apply. An apply replaces any policy added by hand.
- **Terraform's own token:** when it expires or leaks, add a new one to the `Terraform` policy (step 2), delete the old one, and update `terraform.tfvars`.
- **Terraform's account in the stack:** its token lives only in the Terraform state, without an expiry. To rotate it: `terraform apply -replace=grafana_cloud_stack_service_account_token.terraform`.
- **Synthetic Monitoring's token:** Terraform signs in to its API with a token that lives only in the Terraform state, without an expiry. To rotate it, replace it first, then apply the rest, since Terraform can't read the checks while it has no token: `terraform apply -replace=grafana_synthetic_monitoring_installation.this -target=grafana_synthetic_monitoring_installation.this`, then `terraform apply`. The first command prints the old token, because the provider doesn't mark it as sensitive. Run it on your own machine, never where the output is kept, such as CI, and see it through: applying it deletes the old token, but if you cancel, the token you just saw still works.
- **Outside checks:** change them in [`synthetic.tf`](synthetic.tf). The free tier has 100k executions a month, and each location's run counts as one: `terraform test` fails if they'd take more. Grafana retires a location now and then; the plan then fails and lists the ones it has.
- **Dashboards:** [`dashboards/README.md`](dashboards/README.md) says where each one comes from and how to change one.
- **Alerts:** each entry of [`alerts.json`](alerts.json) becomes a rule that evaluates `expr` every minute, as a Prometheus alerting rule: every series it returns fires, once it has returned it for `for`. So `expr` includes the comparison, such as `max(pg_up{env="$env"}) < 1`; Grafana runs it as it runs the Prometheus rules it converts. Write it like a dashboard's query, with `env="$env"` first in every selector: Terraform puts `prod` in its place. `severity` is `critical` or `warning`, which picks the contact point. `summary` is the message, a Grafana template, and `runbook` is the section of [`docs/runbooks.md`](../../docs/runbooks.md) the alert links to: add the section with the alert. `datasource` is only for Grafana Cloud's own usage metrics, `grafanacloud-usage`. An expression that returns nothing is OK, so one for a metric that neither Alloy nor the outside checks send would never fire: `make dashboards-check` refuses it, along with a broken runbook link. For an expression with more logic than a comparison, add cases to [`tests/alerts.promtest.yml`](tests/alerts.promtest.yml): made-up series, and whether the alert fires on them.
- **Tests:** `terraform test` runs the configuration against a mocked provider: that Alloy's token can only write to this stack, that the outputs give `alloy.env` the right endpoints, that every dashboard lands in the folder under its JSON's uid, that Terraform's account in the stack is an Editor, that alerts reach the contact point for their severity, that every alert rule has a routed severity, its runbook and `prod` in its query, that the outside checks stay within the free tier and have the labels their alerts select, that the tunnel's network and token are production's in this stack, and that the alert channels' variables refuse a person's chat ID, a malformed bot token and a missing or malformed address. It needs no credentials; CI runs it with `fmt -check` and `validate`, and `make dashboards-check` checks the dashboards' JSON and `alerts.json`. It then runs promtool's tests of the alerts, with the Prometheus image that `docker-compose.obs.yml` pins, so it needs Docker: `dashboards.py test-alerts` writes `alerts.json`'s expressions, with `$env` set as Terraform sets it, as a Prometheus rule file in a temporary directory, and runs the tests there.
