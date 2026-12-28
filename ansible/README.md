# Ansible: host configuration and deploys

Terraform creates the production VM ([`../terraform/README.md`](../terraform/README.md)); these playbooks set it up and deploy the API to it.

| Playbook | What it does | Run it |
| :------- | :----------- | :----- |
| `host.yml` | Formats the data volume if it's blank and mounts it at `/srv/data`; installs the pinned Docker Engine; rotates container logs; allows only key-based SSH; turns on unattended upgrades; installs the OCI CLI the backups upload with | `make host`, once per new instance and after changing `host.yml` or a setting it uses in `group_vars/all.yml`. A second run changes nothing. |
| `deploy.yml` | Copies the compose file, the Traefik and Alloy configurations, `docker.prod.env` and `alloy.env` to `/opt/universiteams` and installs the nightly backup (below), then starts one digest-pinned API image, waits until every service is running, creates or updates the Postgres roles Alloy and Grafana sign in as, and starts the agent of the Grafana tunnel | Only by the CD workflow: on each release tag, or by hand to roll back (below). It refuses to run anywhere else. |
| `reset-db.yml` | Replaces the database with a newly seeded one, keeping the current one as `previous`. It refuses once anyone has signed up | `make reset-db`, after a seed change, while production holds only seed data (see [Reset the database to the seed](#reset-the-database-to-the-seed)) |

Settings shared by all of them are in `group_vars/all.yml`.

## Setup

Ansible runs from your machine, which needs Python 3.13 or later. Install the pinned versions in `ansible/.venv`:

```bash
$ make ansible                       # or: make ansible PYTHON=python3.13
```

`make ansible-check` lints the playbooks and tests which one installs what, as CI does.

`make host` reads the host's address from `terraform output`. To point it at another host, pass `INVENTORY=<ip>,` (the trailing comma makes it a list of hosts).

### Trust the host key

SSH refuses hosts that aren't in `~/.ssh/known_hosts`, so add the host's key after checking it against the fingerprint the VM printed on its own console at first boot:

```bash
$ INSTANCE=$(echo 'oci_core_instance.api.id' | terraform -chdir=terraform console | tr -d '"')
$ HISTORY=$(oci compute console-history capture --instance-id "$INSTANCE" --query data.id --raw-output)
$ sleep 30   # wait until the capture succeeds
$ oci compute console-history get-content --instance-console-history-id "$HISTORY" --length 10000000 --file - \
    | sed -n '/BEGIN SSH HOST KEY FINGERPRINTS/,/END SSH HOST KEY FINGERPRINTS/p' | grep ED25519
$ ssh-keyscan -t ed25519 <ip> 2>/dev/null | grep -v '^#' > host_key   # scan once
$ ssh-keygen -lf host_key
```

If both show the same `SHA256:` fingerprint, add the line you checked, and put the same line in the `SERVER_SSH_KNOWN_HOSTS` secret:

```bash
$ cat host_key >> ~/.ssh/known_hosts
$ gh secret set SERVER_SSH_KNOWN_HOSTS --env production < host_key
$ rm host_key
$ oci compute console-history delete --instance-console-history-id "$HISTORY" --force
```

If they differ, stop: something other than your VM answered on that address.

## Configure the host

```bash
$ make host
```

Run it on a new instance before its first deploy, and again whenever `host.yml` or a setting it uses in `group_vars/all.yml` changes. CD doesn't run it: a change to it reaches the host only when you do. The data volume is only formatted when it has no filesystem, so a rerun never wipes data.

The host keeps itself patched: unattended-upgrades installs Ubuntu's security updates every day and reboots at 09:00 UTC when one needs it. Docker starts only once the data volume is mounted, and every container comes back on its own.

Docker is held at the versions in `group_vars/all.yml`. To upgrade it, change them and run `make host`.

## Deploy

Only the **Universiteams CD** workflow deploys, so deploys never overlap and always run the reviewed workflow. It deploys each stable release by the digest recorded by the successful main run (or the tag run for an off-main release), not by trusting the mutable version tag. `deploy.yml` refuses to run outside GitHub Actions, and refuses a version older than the deployed one unless it's a rollback (below), so a release whose build finished late can't replace a newer one. The **production** environment needs these secrets:

| Secret | Value |
| :----- | :---- |
| `SERVER_HOST` | The reserved IP, from `terraform output public_ip` |
| `SERVER_USER` | `ubuntu` |
| `SERVER_SSH_PRIVATE_KEY` | The private half of the CD deploy key (below) |
| `SERVER_SSH_KNOWN_HOSTS` | The host's checked `known_hosts` line (above) |
| `EMAIL_USER` | The From address of every email, a sender verified in Brevo: `info@universiteams.com` |
| `POSTGRES_USER`, `POSTGRES_PASSWORD`, `ACCESS_TOKEN_SECRET`, `REFRESH_TOKEN_SECRET`, `EMAIL_VERIFICATION_LINK_SECRET`, `FORGET_PASSWORD_VERIFICATION_LINK_SECRET`, `SENDGRID_API_KEY`, `SENDINBLUE_API_KEY`, `SUPER_ADMIN_EMAIL`, `SUPER_ADMIN_PASSWORD` | The app's settings; `create-env-file.sh` writes them to `docker.prod.env` |
| `GRAFANA_CLOUD_TOKEN` | Alloy's token, which can only write metrics and logs: `terraform output -raw alloy_token` in `terraform/grafana` |
| `POSTGRES_MONITOR_PASSWORD` | The password of `monitor`, the Postgres role Alloy reads statistics as: 16 or more letters, digits, or `-._~`, such as `openssl rand -hex 32` |
| `POSTGRES_GRAFANA_READ_PASSWORD` | Optional: the password of `grafana_read`, the Postgres role for reading data from Grafana ([below](#the-grafana_read-role)): 32 or more of the same characters. Without it, the deploy skips that role |
| `GCLOUD_PDC_SIGNING_TOKEN` | Optional: the token the agent of the Grafana tunnel connects with ([below](#the-grafana-tunnel)): `terraform output -raw pdc_token` in `terraform/grafana`. Without it, the deploy skips the agent |

And these variables, from `terraform output alloy_variables` in `terraform/grafana`: `PROMETHEUS_REMOTE_WRITE_URL`, `PROMETHEUS_USERNAME`, `LOKI_PUSH_URL` and `LOKI_USERNAME`. `create-alloy-env-file.sh` writes them, with the two secrets above, to `alloy.env`, Alloy's environment, kept apart from the app's. It fails the deploy before it reaches the host if any is missing. [`terraform/grafana/README.md`](../terraform/grafana/README.md#6-hand-alloy-its-settings) sets them all.

Two more variables go with `GCLOUD_PDC_SIGNING_TOKEN`: `GCLOUD_PDC_CLUSTER` and `GCLOUD_HOSTED_GRAFANA_ID`, from `terraform output pdc_variables` there. The deploy skips the agent if either is missing.

Postgres sets its user and password only when it creates the database, the first time it starts, and the API seeds the super admin then too. Changing `POSTGRES_USER`, `POSTGRES_PASSWORD` or `SUPER_ADMIN_PASSWORD` later doesn't change them in the database.

`create-env-file.sh` writes each value in single quotes, which Compose reads literally, so a `$` or a `#` in a secret is safe. A value can't contain a single quote, a backslash or a line break: the script rejects it.

The deploy pulls only images the host doesn't have yet: the API's exact `tag@sha256:digest`, and Traefik, Postgres, Redis and Alloy on the first deploy. A retagged local image cannot satisfy the API's digest reference. The other services' tags are pinned in `docker-compose.prod.yml`; to upgrade one, change its tag and deploy. Containers whose configuration didn't change keep running. Alloy restarts when `alloy/config.alloy` changed, since Compose doesn't see a change to a mounted file.

After the stack is up, the deploy creates the `monitor` role, or sets its password, with [`alloy/monitor-role.sql`](../alloy/monitor-role.sql). The password reaches `psql` on its input, never on a command line.

Then the deploy creates or updates the `grafana_read` role ([below](#the-grafana_read-role)). Last, it starts the agent of the Grafana tunnel ([below](#the-grafana-tunnel)).

A new Postgres major is the exception. Postgres keeps each major's data in its own directory, `/srv/data/postgres/<major>/docker`, and refuses to start a new major while an older one's data is there. Move the data first, with `pg_upgrade` or a dump and restore.

### The grafana_read role

`grafana_read` is for querying production's data from Grafana, through [the tunnel](#the-grafana-tunnel). It can read only the columns granted in [`files/grafana-read-role.sql`](files/grafana-read-role.sql), which leave out emails, names, password hashes, session secrets and what users write, except project names. It can't write. Postgres logs every query it runs, and Alloy ships that log to Grafana Cloud.

Generate its password in your password manager, 32 or more letters and digits, and keep it there: Grafana will need it too, and GitHub never shows a secret again. Then store it, pasting it when `gh` asks, and deploy:

```bash
$ gh secret set POSTGRES_GRAFANA_READ_PASSWORD --env production
```

To rotate the password, set a new one the same way, redeploy, and put it in Grafana's data source too.

- **Without the secret,** the deploy shows a warning and leaves the role as it is, or missing. A malformed password stops the deploy before it changes anything.
- **If the role's step fails,** the CD run fails and says why, but the API is already running the new version, and the role keeps what it had. Nothing needs a rollback: fix the cause and deploy again.
- **To let it read a new column or table,** add it to the file. Nothing is readable by default. A migration that renames or drops a column in the file has to change the file too: CI's `boot` job fails otherwise.
- **After `make reset-db`,** redeploy the current version ([Roll back](#roll-back)). Until then, the role can't sign in, because the new database doesn't have its limits yet. That's also so if the reset fails and puts the old database back.
- **To remove access,** run `ALTER ROLE grafana_read NOLOGIN` as the superuser and delete the secret, or the next deploy lets it sign in again.

### The Grafana tunnel

Grafana Cloud queries Postgres through a tunnel ([private data source connect](https://grafana.com/docs/grafana-cloud/connect-externally-hosted/private-data-source-connect/)). Its agent, `pdc-agent` in `docker-compose.prod.yml`, connects out to Grafana over SSH, so the host opens no port for it. [`terraform/grafana`](../terraform/grafana/README.md#7-hand-over-the-tunnels-settings) creates Grafana's end and the agent's settings, and says how to create the data source.

Grafana can reach only `postgres:5432` through it. Two things see to that:

- **The agent refuses any other destination** (`PermitRemoteOpen`).
- **The agent shares a Docker network only with Postgres.** The app, Redis and Traefik aren't on it.

What Grafana can do in Postgres is up to the role it signs in as. CI's `boot` job checks all this against a stand-in for Grafana's end (`.github/scripts/pdc-agent-check.sh`).

- **Without its three settings,** the deploy shows a warning and leaves the agent as it is, or missing.
- **If the agent can't connect,** for example because of a wrong token, the CD run fails and says so, but the API is already running the new version. Nothing needs a rollback: see the agent's logs in Grafana, `{env="prod", service="pdc-agent"}`, fix the cause and redeploy.
- **To close the tunnel,** delete the secret, or the next deploy opens it again. Then, on the host, in `/opt/universiteams`:

  ```bash
  $ docker compose -p universiteams -f docker-compose.prod.yml --profile tunnel rm --stop --force pdc-agent
  $ rm pdc-agent.env
  ```

### Roll back

Actions → **Universiteams CD** → **Run workflow**. Under *Use workflow from*, pick the current release tag; under *version*, enter the version to go back to, such as `1.8.1`. CD finds that version's successful release run and deploys the digest its `image-digest` artifact recorded, with the current release's compose file and playbook. It does not resolve the mutable version tag. The artifact is retained for 90 days; a release from before digest recording or one older than 90 days can't be rolled back by digest, so release a fix instead. The **production** environment accepts only release tags, so a run from a branch doesn't deploy.

The same run with the current version redeploys it, for example after changing a secret.

The API runs its database migrations when it starts, and an older version doesn't undo them. Roll back only to a version that works with the current schema, or restore a backup.

### The CD deploy key

CD signs in as `ubuntu` with its own key, `universiteams-cd`. `host.yml` authorizes the public half from `ssh_authorized_keys` in `group_vars/all.yml`. To rotate it:

1. `ssh-keygen -t ed25519 -C universiteams-cd -N '' -f ~/.ssh/universiteams_cd_ed25519_new`
2. Add the new public key to `ssh_authorized_keys`, move the old one to `ssh_revoked_keys`, and run `make host`.
3. Put the new private key in the `SERVER_SSH_PRIVATE_KEY` secret.

## Backups

Each deploy installs `universiteams-backup.timer` and the script it runs, so a change to them, to `backup_time` or to `backup_bucket` reaches the host with the next release. Every day at 06:00 UTC (`backup_time`), or when the host starts if it was off at that time, the timer runs `universiteams-backup.service`, which:

1. waits up to 5 minutes for Postgres to accept connections, since after a boot it may still be starting;
2. dumps the database with `pg_dump` inside the Postgres container, in its compressed custom format;
3. reads the whole archive with `pg_restore`, without a database, so a truncated or corrupt dump isn't uploaded. This checks the file, not that it restores: see [Check that a backup restores](#check-that-a-backup-restores);
4. uploads it to the `universiteams-backups` bucket as `universiteams-<UTC time>.dump`.

The host signs in to OCI as itself (instance principal), so it holds no API key. It can only create objects in that bucket. It can't list, read, overwrite or delete them, so whoever takes over the host can't destroy the backups already uploaded. Object Storage deletes each backup after `backup_retention_days`, 30 by default (see the Terraform README).

On the host:

```bash
$ systemctl list-timers universiteams-backup.timer   # next and last run
$ journalctl -u universiteams-backup                 # what each run printed
$ sudo systemctl start universiteams-backup          # back up now
```

When a dump or an upload fails, the service exits with an error and shows in `systemctl --failed` until a later run succeeds. The journal says why, and Alloy ships it to Grafana Cloud (`{unit="universiteams-backup.service"}`). After each upload, the script writes the time and the dump's size to `/srv/data/node-textfile/backup.prom`, which Alloy ships as `universiteams_backup_last_success_timestamp_seconds` and `universiteams_backup_last_size_bytes`. The **Universiteams overview** dashboard shows how long ago the last one was, and an alert fires when it's more than 26 hours ([No backup in 26 hours](../docs/runbooks.md#no-backup-in-26-hours)).

### Get a backup

The host can't read the backups, so download them on your machine, with the OCI CLI set up for Terraform. A dump holds production data: keep it in a private directory outside the repo, readable only by you (`umask 077`; `scp` keeps that mode on the host). Names sort by time, so the last one is the newest:

```bash
$ dir=$(mktemp -d)   # only you can open it
$ oci os object list --bucket-name universiteams-backups --all --query 'data[].name'
$ name=$(oci os object list --bucket-name universiteams-backups --all --query 'sort(data[].name)[-1]' --raw-output)
$ (umask 077 && oci os object get --bucket-name universiteams-backups --name "$name" --file "$dir/latest.dump")
```

### Check that a backup restores

This restores the backup into a scratch database on your machine and starts the API on it, without touching production. Run it from the repo root, in the same shell as above: the scratch containers take the names `docker.test.env` expects.

```bash
$ docker network create restore-check
$ docker run -d --name postgrestest --network restore-check --env-file docker.test.env postgres:18.7-alpine
$ docker run -d --name redistest --network restore-check redis:8.8.5-alpine
$ docker exec postgrestest sh -c 'until pg_isready -q -h 127.0.0.1; do sleep 1; done'
$ docker exec -i postgrestest sh -c \
    'pg_restore --exit-on-error --single-transaction --no-owner --no-acl -U "$POSTGRES_USER" -d "$POSTGRES_DB"' \
    < "$dir/latest.dump" &&
  docker run --rm --name restore-api --network restore-check --env-file docker.test.env \
    -p 127.0.0.1:3000:3000 ghcr.io/team120/universiteams-api:<version>
```

The restore either completes or changes nothing, and the API starts only if it completed. `--no-acl` leaves out the grants, because the scratch server doesn't have the `grafana_read` role they name. Once the API logs that it started, <http://localhost:3000/docs> loads, and logging in as a production user works. Stop it with Ctrl+C. Then delete the containers with their volumes, which hold the restored data, and the dump:

```bash
$ docker rm -fv postgrestest redistest && docker network rm restore-check && rm -r "$dir"
```

### Restore production

The backup goes into a new database first, while the API keeps running. Only once it's complete does the API switch to it, and the current database stays until the API works on the restored one. Copy the dump to the host, where only `ubuntu` can read it, and sign in:

```bash
$ scp "$dir/latest.dump" ubuntu@<ip>:
$ ssh ubuntu@<ip>
$ cd /opt/universiteams
$ dc() { docker compose -p universiteams -f docker-compose.prod.yml "$@"; }
```

1. Restore into a database named `restored`. If this fails, production hasn't changed: drop `restored` and stop here. On a server without the `grafana_read` role, add `--no-acl`; the next deploy creates the role and its grants. A backup doesn't hold the database's own privileges, so the `REVOKE` keeps `grafana_read` from creating temporary tables in the new one.

   ```bash
   $ dc exec -T postgres sh -c 'createdb -U "$POSTGRES_USER" restored &&
       psql -U "$POSTGRES_USER" -d restored -c "REVOKE TEMPORARY ON DATABASE restored FROM PUBLIC" &&
       pg_restore --exit-on-error --single-transaction --no-owner -U "$POSTGRES_USER" -d restored' < ~/latest.dump
   ```

2. Stop the API, swap the two databases in one transaction (the current one becomes `previous`), and start the API:

   ```bash
   $ dc stop app
   $ dc exec -T postgres sh -c 'psql -U "$POSTGRES_USER" -d postgres -v ON_ERROR_STOP=1 --single-transaction \
       -c "SELECT pg_terminate_backend(pid) FROM pg_stat_activity WHERE usename = \$\$grafana_read\$\$" \
       -c "ALTER DATABASE \"$POSTGRES_DB\" RENAME TO previous" -c "ALTER DATABASE restored RENAME TO \"$POSTGRES_DB\""'
   $ dc start app
   ```

   A database in use can't be renamed, so the first command closes the connections Grafana keeps open. The swap renames both databases or neither, so if it fails, for example while a backup is reading the database, run it again before starting the API.

3. Wait until `dc ps app` shows the API `healthy` and <https://api.universiteams.com/docs> loads. If it doesn't, swap back the same way: stop the API, rename `"$POSTGRES_DB"` to `restored` and `previous` to `"$POSTGRES_DB"`, then start it.

4. Once it works, delete the previous database and the dump:

   ```bash
   $ dc exec -T postgres sh -c 'dropdb -U "$POSTGRES_USER" previous' && rm ~/latest.dump
   ```

## Reset the database to the seed

The seed runs once, as the `SeedDb` migration, so a database that already has it doesn't get later changes to it. While production holds nothing but seed data, it gets a seed change from a database seeded again:

```bash
$ make reset-db
```

It asks you to type `reset`, then:

1. Refuses unless the super admin, whom the seed creates last, is the newest user. Anyone who signed up since would be deleted. Once there are real users, ship a seed change as a migration instead.
2. Refuses if a database named `previous` is left from an earlier reset or restore. Drop it as below once you're sure it isn't needed.
3. Backs up the database now, as the nightly timer does, and stops if the backup fails.
4. Stops the API, renames the database to `previous` and creates an empty one. The API runs every migration on it when it starts, the seed included. The API is down for about a minute.
5. Checks that the new database holds the seed and prints its counts. If anything fails along the way, it puts the previous database back and starts the API on it.

Don't run it while a deploy is running. The release that's deployed decides what the seed holds, so deploy a seed change before resetting.

Once the API looks right, delete the old database, on the host with `dc` as in [Restore production](#restore-production):

```bash
$ dc exec -T postgres sh -c 'dropdb -U "$POSTGRES_USER" previous'
```

To go back to it instead, swap the two databases with the API stopped, then delete `seeded`, the database the reset created, the same way:

```bash
$ dc stop app
$ dc exec -T postgres sh -c 'psql -U "$POSTGRES_USER" -d postgres -v ON_ERROR_STOP=1 --single-transaction \
    -c "ALTER DATABASE \"$POSTGRES_DB\" RENAME TO seeded" -c "ALTER DATABASE previous RENAME TO \"$POSTGRES_DB\""'
$ dc start app
```

## Replacing the instance

`terraform apply -replace=oci_core_instance.api` keeps the reserved IP and the data volume. The new instance has a new host key: check it and update `known_hosts` and `SERVER_SSH_KNOWN_HOSTS` as above, then run `make host` and redeploy the current version from CD (see Roll back). The database and the certificates are still on the data volume.

## Firewall

The OCI security list (`terraform/network.tf`) is the firewall: it lets in 22, 80 and 443 only. The playbooks leave the host's iptables alone. Ubuntu's rules allow only SSH on `INPUT`, and Docker publishes Traefik's ports through `FORWARD`. Never run `netfilter-persistent save` or `reload` on the host: it would wipe Docker's rules.
