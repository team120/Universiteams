# Ansible: host configuration and deploys

Terraform creates the production VM ([`../terraform/README.md`](../terraform/README.md)); these playbooks set it up and deploy the API to it.

| Playbook | What it does | Run it |
| :------- | :----------- | :----- |
| `host.yml` | Formats the data volume if it's blank and mounts it at `/srv/data`; installs the pinned Docker Engine; rotates container logs; allows only key-based SSH; turns on unattended upgrades | `make host`, once per new instance and after changing `group_vars/all.yml`. A second run changes nothing. |
| `deploy.yml` | Copies the compose file, the Traefik configuration and `docker.prod.env` to `/opt/universiteams`, then starts one version of the API and waits until every service is running | Only by the CD workflow: on each release tag, or by hand to roll back (below). It refuses to run anywhere else. |

Settings shared by both are in `group_vars/all.yml`.

## Setup

Ansible runs from your machine, which needs Python 3.13 or later. Install the pinned versions in `ansible/.venv`:

```bash
$ make ansible                       # or: make ansible PYTHON=python3.13
```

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

Run it on a new instance before its first deploy, and again whenever `host.yml` or `group_vars/all.yml` changes. The data volume is only formatted when it has no filesystem, so a rerun never wipes data.

The host keeps itself patched: unattended-upgrades installs Ubuntu's security updates every day and reboots at 09:00 UTC when one needs it. Docker starts only once the data volume is mounted, and every container comes back on its own.

Docker is held at the versions in `group_vars/all.yml`. To upgrade it, change them and run `make host`.

## Deploy

Only the **Universiteams CD** workflow deploys, so deploys never overlap and always run the reviewed workflow. It deploys each stable release tag (`v1.9.0`) after building its image. `deploy.yml` refuses to run outside GitHub Actions, and refuses a version older than the deployed one unless it's a rollback (below), so a release whose build finished late can't replace a newer one. The **production** environment needs these secrets:

| Secret | Value |
| :----- | :---- |
| `SERVER_HOST` | The reserved IP, from `terraform output public_ip` |
| `SERVER_USER` | `ubuntu` |
| `SERVER_SSH_PRIVATE_KEY` | The private half of the CD deploy key (below) |
| `SERVER_SSH_KNOWN_HOSTS` | The host's checked `known_hosts` line (above) |
| `EMAIL_USER` | The From address of every email, a sender verified in Brevo: `info@universiteams.com` |
| `POSTGRES_USER`, `POSTGRES_PASSWORD`, `ACCESS_TOKEN_SECRET`, `REFRESH_TOKEN_SECRET`, `EMAIL_VERIFICATION_LINK_SECRET`, `FORGET_PASSWORD_VERIFICATION_LINK_SECRET`, `SENDGRID_API_KEY`, `SENDINBLUE_API_KEY`, `SUPER_ADMIN_EMAIL`, `SUPER_ADMIN_PASSWORD` | The app's settings; `create-env-file.sh` writes them to `docker.prod.env` |

Postgres sets its user and password only when it creates the database, the first time it starts, and the API seeds the super admin then too. Changing `POSTGRES_USER`, `POSTGRES_PASSWORD` or `SUPER_ADMIN_PASSWORD` later doesn't change them in the database.

`create-env-file.sh` writes each value in single quotes, which Compose reads literally, so a `$` or a `#` in a secret is safe. A value can't contain a single quote, a backslash or a line break: the script rejects it.

The deploy pulls only images the host doesn't have yet: the new version of the API, and Traefik, Postgres and Redis on the first deploy. Their tags are pinned in `docker-compose.prod.yml`; to upgrade one, change its tag and deploy. Containers whose configuration didn't change keep running.

A new Postgres major is the exception. Postgres keeps each major's data in its own directory, `/srv/data/postgres/<major>/docker`, and refuses to start a new major while an older one's data is there. Move the data first, with `pg_upgrade` or a dump and restore.

### Roll back

Actions → **Universiteams CD** → **Run workflow**. Under *Use workflow from*, pick the current release tag; under *version*, enter the version to go back to, such as `1.8.1`. CD then deploys that published image without building it, with the current release's compose file and playbook. The **production** environment accepts only release tags, so a run from a branch doesn't deploy.

The same run with the current version redeploys it, for example after changing a secret.

The API runs its database migrations when it starts, and an older version doesn't undo them. Roll back only to a version that works with the current schema, or restore a backup.

### The CD deploy key

CD signs in as `ubuntu` with its own key, `universiteams-cd`. `host.yml` authorizes the public half from `ssh_authorized_keys` in `group_vars/all.yml`. To rotate it:

1. `ssh-keygen -t ed25519 -C universiteams-cd -N '' -f ~/.ssh/universiteams_cd_ed25519_new`
2. Add the new public key to `ssh_authorized_keys`, move the old one to `ssh_revoked_keys`, and run `make host`.
3. Put the new private key in the `SERVER_SSH_PRIVATE_KEY` secret.

## Replacing the instance

`terraform apply -replace=oci_core_instance.api` keeps the reserved IP and the data volume. The new instance has a new host key: check it and update `known_hosts` and `SERVER_SSH_KNOWN_HOSTS` as above, then run `make host` and redeploy the current version from CD (see Roll back). The database and the certificates are still on the data volume.

## Firewall

The OCI security list (`terraform/network.tf`) is the firewall: it lets in 22, 80 and 443 only. The playbooks leave the host's iptables alone. Ubuntu's rules allow only SSH on `INPUT`, and Docker publishes Traefik's ports through `FORWARD`. Never run `netfilter-persistent save` or `reload` on the host: it would wipe Docker's rules.
