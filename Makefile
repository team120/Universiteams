all: help
##	Available commands:

SHELL:=/bin/bash

help: Makefile
	@sed -n 's/^##//p' $<

# .PHONY: A phony target is one that is not really the name of a file; 
# rather it is just a name for a recipe to be executed when you make an explicit request.

## build-dev: Build app image using dev config
build-dev:
	- docker compose -p dev -f docker-compose.dev.yml build

TAG ?= latest

# The local prod stack keeps its data in .prod-data (gitignored), the way the server uses
# its data volume. Compose resolves the relative path from the repo root.
PROD_DATA_DIR := .prod-data
PROD_COMPOSE = DATA_DIR='$(PROD_DATA_DIR)' API_TAG='$(TAG)' docker compose -p prod -f docker-compose.prod.yml
# Also removes what `make obs` adds: Alloy, under its profile, and the services of
# docker-compose.obs.yml, which this compose file doesn't list.
PROD_DOWN = $(PROD_COMPOSE) --profile observability down --remove-orphans

.PHONY: build-prod
## build-prod: Build the prod image for this machine's platform (same as make image)
build-prod: image

.PHONY: image
## image: Build the prod image for this machine's platform and load it into Docker (TAG=x.y.z, default latest)
image:
	TAG=$(TAG) docker buildx bake prod-local

.PHONY: image-push
## image-push: Build the prod image for amd64 and arm64 and push it to GitHub Container Registry (TAG=x.y.z, default latest)
image-push:
	TAG=$(TAG) docker buildx bake prod --push

## dev:	Bootstrap dev environment
dev:
	- docker compose -p dev -f docker-compose.dev.yml build
	- docker compose -p dev -f docker-compose.dev.yml up --detach --remove-orphans

## prod: Bootstrap prod environment, with its data in .prod-data
prod: build-prod
	mkdir -p '$(PROD_DATA_DIR)/postgres' '$(PROD_DATA_DIR)/letsencrypt'
	$(PROD_COMPOSE) up --detach --remove-orphans

# The prod stack with Alloy, shipping to the local Prometheus, Loki and Grafana of
# docker-compose.obs.yml instead of Grafana Cloud.
OBS_COMPOSE = $(PROD_COMPOSE) -f docker-compose.obs.yml --profile observability
# The local stack's Prometheus, whose promtool tests the alerts (dashboards-check).
PROMETHEUS_IMAGE = $(shell awk '/image: prom\/prometheus:/ { print $$2 }' docker-compose.obs.yml)

.PHONY: obs
## obs:   Run the prod stack with Alloy shipping to a local Grafana (localhost:3001), to try alloy/config.alloy
obs: build-prod
	test -f alloy.env || cp alloy.env.example alloy.env
	mkdir -p '$(PROD_DATA_DIR)/postgres' '$(PROD_DATA_DIR)/letsencrypt' '$(PROD_DATA_DIR)/node-textfile'
	$(OBS_COMPOSE) up --detach --remove-orphans
	@echo "Waiting for Postgres to accept connections..."
	@until $(OBS_COMPOSE) exec -T postgres pg_isready --quiet --host=127.0.0.1; do sleep 2; done
	@# The monitor role, with the password Alloy has, sent on psql's input as deploy.yml does.
	{ printf "\\set monitor_password '%s'\n" "$$($(OBS_COMPOSE) exec -T alloy printenv POSTGRES_MONITOR_PASSWORD)"; \
		cat alloy/monitor-role.sql; } \
		| $(OBS_COMPOSE) exec -T postgres sh -c 'psql -v ON_ERROR_STOP=1 --quiet -U "$$POSTGRES_USER" -d "$$POSTGRES_DB"'

.PHONY: dashboards
## dashboards: Download the vendored Grafana dashboards at their pinned commits and adapt them (terraform/grafana/dashboards/README.md)
dashboards:
	$(PYTHON) -B terraform/grafana/dashboards.py vendor

.PHONY: dashboards-check
## dashboards-check: Test dashboards.py, check the Grafana dashboards and alerts and that Alloy keeps every metric they query, then test the alerts with promtool (as CI does)
dashboards-check:
	$(PYTHON) -B -m unittest discover -s terraform/grafana/tests
	$(PYTHON) -B terraform/grafana/dashboards.py check
	$(PYTHON) -B terraform/grafana/dashboards.py rules
	docker run --rm -v "$(CURDIR)/terraform/grafana/tests:/tests:ro" --entrypoint promtool \
		$(PROMETHEUS_IMAGE) test rules /tests/alerts.promtest.yml

## down-dv: Tear down dev environment without deleting data volumes
down-dv:
	- docker compose -p dev -f docker-compose.dev.yml down
	- sudo rm -rf dist

## down-pd: Tear down prod environment (and make obs) without deleting its data
down-pd:
	$(PROD_DOWN)

## clean-dv: Stop and remove both containers and data volumes from dev environment
clean-dv:
	- docker compose -p dev -f docker-compose.dev.yml down -v
	- sudo rm -rf dist

## clean-pd: Stop and remove both containers and data from prod environment (and make obs)
clean-pd:
	$(PROD_DOWN) -v
	- sudo rm -rf './$(PROD_DATA_DIR)'

## wipe: Erase universiteams service image
wipe:
	- docker compose -p dev -f docker-compose.dev.yml down
	- $(PROD_DOWN)
	- docker image rm -f $(shell docker image ls --filter label=org.opencontainers.image.vendor=universiteams -q)

.PHONY: test
## test:  Execute unit tests
test:
	docker compose -p test -f docker-compose.test.yml run --rm --no-deps test npm run test

.PHONY: test-dg
## test-dg (test-debug):  Execute unit tests in debug mode
test-dg:
	docker compose -p test -f docker-compose.test.yml run --service-ports --rm --no-deps test npm run test:debug

.PHONY: e2e
## e2e:   Execute end to end tests
e2e:
	- docker compose -p test -f docker-compose.test.yml run test npm run test:e2e
	- docker compose -p test -f docker-compose.test.yml down -v

.PHONY: e2e-dg
## e2e-dg (e2e-debug):   Execute end to end tests in debug mode
e2e-dg:
	- docker compose -p test -f docker-compose.test.yml run --service-ports test npm run test:e2e:debug --name="$(name)"
	- docker compose -p test -f docker-compose.test.yml down -v

.PHONY: cov
## cov:   Show test test coverage info
cov:
	docker compose -p test -f docker-compose.test.yml run --rm --no-deps test npm run test:cov

.PHONY: logs
## logs:   Show logs for every declared service
logs:
	docker compose logs -f

.PHONY: lint
## lint:   Run eslint in fix mode
lint:
	docker compose -p dev -f docker-compose.dev.yml run --rm --no-deps app npm run lint

.PHONY: format
## format:   Run prettier
format:
	docker compose -p dev -f docker-compose.dev.yml run --rm --no-deps app npm run format

.PHONY: lint-check
## lint-check:   Run eslint without fixing (as CI does)
lint-check:
	docker compose -p test -f docker-compose.test.yml run --build --rm --no-deps test npm run lint:check

.PHONY: format-check
## format-check:   Check formatting with prettier (as CI does)
format-check:
	docker compose -p test -f docker-compose.test.yml run --build --rm --no-deps test npm run format:check

# ansible-core needs Python 3.13 or later on this machine: the first of these found.
PYTHON ?= $(firstword $(shell command -v python3.14 python3.13 python3 2>/dev/null))
ANSIBLE_PLAYBOOK = ANSIBLE_CONFIG=ansible/ansible.cfg ansible/.venv/bin/ansible-playbook
# The production host, from Terraform's output. Override with INVENTORY=<ip>,
INVENTORY ?= $(shell terraform -chdir=terraform output -raw ansible_inventory 2>/dev/null)

.PHONY: ansible
## ansible:   Install the pinned Ansible and its collections in ansible/.venv (PYTHON=python3.13+)
ansible:
	@$(PYTHON) -c 'import sys; sys.exit(sys.version_info < (3, 13))' || { echo "ansible-core needs Python 3.13+: make ansible PYTHON=python3.13"; exit 1; }
	$(PYTHON) -m venv ansible/.venv
	ansible/.venv/bin/pip install --quiet -r ansible/requirements-lint.txt
	ansible/.venv/bin/ansible-galaxy collection install -r ansible/requirements.yml -p ansible/collections

.PHONY: ansible-lint
## ansible-lint:   Lint the playbooks (as CI does)
ansible-lint:
	cd ansible && PATH="$$PWD/.venv/bin:$$PATH" ansible-lint

.PHONY: host
## host:  Configure the production host (INVENTORY=<ip>, defaults to terraform output)
host:
	@test -n "$(INVENTORY)" || { echo "No host: run terraform apply, or pass INVENTORY=<ip>,"; exit 1; }
	$(ANSIBLE_PLAYBOOK) -i "$(INVENTORY)" ansible/host.yml

.PHONY: reset-db
## reset-db:  Replace the production database with a newly seeded one, while it holds only seed data (see ansible/README.md)
reset-db:
	@test -n "$(INVENTORY)" || { echo "No host: run terraform apply, or pass INVENTORY=<ip>,"; exit 1; }
	$(ANSIBLE_PLAYBOOK) -i "$(INVENTORY)" ansible/reset-db.yml
