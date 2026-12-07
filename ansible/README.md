# Ansible: host configuration and deploys

Terraform creates the production VM ([`../terraform/README.md`](../terraform/README.md)); these playbooks set it up and deploy the API to it.

| Playbook | What it does | Run it |
| :------- | :----------- | :----- |
| `host.yml` | Formats the data volume if it's blank and mounts it at `/srv/data`; installs the pinned Docker Engine; rotates container logs; allows only key-based SSH; turns on unattended upgrades | `make host`, once per new instance and after changing `group_vars/all.yml`. A second run changes nothing. |
| `deploy.yml` | Copies the compose file, the Traefik configuration and `docker.prod.env` to `/opt/universiteams`, then starts one version of the API and waits until every service is running | CD on each release tag, or `make deploy API_TAG=1.9.0` |

Settings shared by both are in `group_vars/all.yml`.

## Setup

Ansible runs from your machine, which needs Python 3.13 or later. Install the pinned versions in `ansible/.venv`:

```bash
$ make ansible                       # or: make ansible PYTHON=python3.13
```

The `host` and `deploy` targets read the host's address from `terraform output`. To point them at another host, pass `INVENTORY=<ip>,` (the trailing comma makes it a list of hosts).

### Trust the host key

SSH refuses hosts that aren't in `~/.ssh/known_hosts`, so add the host's key after checking it against the fingerprint the VM printed on its own console at first boot:

```bash
$ INSTANCE=$(echo 'oci_core_instance.api.id' | terraform -chdir=terraform console | tr -d '"')
$ HISTORY=$(oci compute console-history capture --instance-id "$INSTANCE" --query data.id --raw-output)
$ sleep 30   # wait until the capture succeeds
$ oci compute console-history get-content --instance-console-history-id "$HISTORY" --length 10000000 --file - \
    | sed -n '/BEGIN SSH HOST KEY FINGERPRINTS/,/END SSH HOST KEY FINGERPRINTS/p' | grep ED25519
$ ssh-keyscan -t ed25519 <ip> 2>/dev/null | ssh-keygen -lf -
```

If both show the same `SHA256:` fingerprint, add the key, and use the same line as the `SERVER_SSH_KNOWN_HOSTS` secret:

```bash
$ ssh-keyscan -t ed25519 <ip> 2>/dev/null | grep -v '^#' >> ~/.ssh/known_hosts
$ oci compute console-history delete --instance-console-history-id "$HISTORY" --force
```

If they differ, stop: something other than your VM answered on that address.

## Configure the host

```bash
$ make host
```

Run it on a new instance before its first deploy, and again whenever `group_vars/all.yml` changes. The data volume is only formatted when it has no filesystem, so a rerun never wipes data.

The host keeps itself patched: unattended-upgrades installs Ubuntu's security updates every day and reboots at 09:00 UTC when one needs it. Docker starts only once the data volume is mounted, and every container comes back on its own.

Docker is held at the versions in `group_vars/all.yml`. To upgrade it, change them and run `make host`.

## Deploy

CD deploys each release tag (`v1.9.0`) after building its image. The **production** environment needs these secrets:

| Secret | Value |
| :----- | :---- |
| `SERVER_HOST` | The reserved IP, from `terraform output public_ip` |
| `SERVER_USER` | `ubuntu` |
| `SERVER_SSH_PRIVATE_KEY` | The private half of the CD deploy key (below) |
| `SERVER_SSH_KNOWN_HOSTS` | The host's checked `known_hosts` line (above) |
| `POSTGRES_USER`, `POSTGRES_PASSWORD`, `ACCESS_TOKEN_SECRET`, `REFRESH_TOKEN_SECRET`, `EMAIL_VERIFICATION_LINK_SECRET`, `FORGET_PASSWORD_VERIFICATION_LINK_SECRET`, `SENDGRID_API_KEY`, `SENDINBLUE_API_KEY`, `SUPER_ADMIN_EMAIL`, `SUPER_ADMIN_PASSWORD` | The app's settings; `create-env-file.sh` writes them to `docker.prod.env` |

Postgres sets its user and password only when it creates the database, the first time it starts. Changing `POSTGRES_USER` or `POSTGRES_PASSWORD` later doesn't change them in the database.

To deploy by hand, create `docker.prod.env` in the repository root with `./create-env-file.sh ENV=prod ...`, then:

```bash
$ make deploy API_TAG=1.9.0
$ make deploy API_TAG=1.9.0 ENV_FILE=path/to/docker.prod.env   # an environment file kept elsewhere
```

The deploy pulls only images the host doesn't have yet: the new version of the API, and Traefik, Postgres and Redis on the first deploy. Their tags are pinned in `docker-compose.prod.yml`; to upgrade one, change its tag and deploy. Containers whose configuration didn't change keep running.

### Roll back

Deploy the older version: rerun the **Universiteams CD** workflow on its tag (Actions → Universiteams CD → Run workflow, then pick the tag), or `make deploy API_TAG=<version>`.

The API runs its database migrations when it starts, and an older version doesn't undo them. Roll back only to a version that works with the current schema, or restore a backup.

### The CD deploy key

CD signs in as `ubuntu` with its own key, `universiteams-cd`. `host.yml` authorizes the public half from `ssh_authorized_keys` in `group_vars/all.yml`. To rotate it:

1. `ssh-keygen -t ed25519 -C universiteams-cd -N '' -f ~/.ssh/universiteams_cd_ed25519_new`
2. Add the new public key to `ssh_authorized_keys`, move the old one to `ssh_revoked_keys`, and run `make host`.
3. Put the new private key in the `SERVER_SSH_PRIVATE_KEY` secret.

## Replacing the instance

`terraform apply -replace=oci_core_instance.api` keeps the reserved IP and the data volume. The new instance has a new host key: check it and update `known_hosts` and `SERVER_SSH_KNOWN_HOSTS` as above, then run `make host` and deploy. The database and the certificates are still on the data volume.

## Firewall

The OCI security list (`terraform/network.tf`) is the firewall: it lets in 22, 80 and 443 only. The playbooks leave the host's iptables alone. Ubuntu's rules allow only SSH on `INPUT`, and Docker publishes Traefik's ports through `FORWARD`. Never run `netfilter-persistent save` or `reload` on the host: it would wipe Docker's rules.
