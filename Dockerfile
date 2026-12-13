# syntax=docker/dockerfile:1
# Suitable to deploy in public servers
# Use non-root user node (created by base node image)

# package.json and package-lock.json with `version` set to 0.0.0. A release changes only
# `version` in both, so the installs below, which copy these, stay cached across releases.
# Nothing in src/ reads the version from package.json.
FROM node:18-alpine AS manifests
WORKDIR /manifests
COPY package.json package-lock.json ./
RUN npm version 0.0.0 --no-git-tag-version --allow-same-version

# Every dependency, and the build. CI runs the tests on this stage.
FROM node:18-alpine AS base
LABEL org.opencontainers.image.vendor=universiteams
RUN mkdir -p /home/node/app/node_modules && chown -R node:node /home/node/app
WORKDIR /home/node/app
COPY --from=manifests --chown=node:node /manifests/ ./
USER node
RUN npm ci
# Brings the real package.json and package-lock.json too.
COPY --chown=node:node . .
RUN npm run build

# Production dependencies only. argon2 is native, so they install on the same base image
# that prod runs.
# --omit=optional too: typeorm lists ts-node as an optional peer, so the lockfile marks
# ts-node and TypeScript devOptional, and --omit=dev alone keeps them. The optional
# packages it also drops aren't used: ioredis 5 (typeorm's optional peer; bull has its own
# ioredis 4) and msgpackr-extract (a native speed-up msgpackr falls back from).
FROM node:18-alpine AS prod-deps
RUN mkdir -p /home/node/app/node_modules && chown -R node:node /home/node/app
WORKDIR /home/node/app
COPY --from=manifests --chown=node:node /manifests/ ./
USER node
RUN npm ci --omit=dev --omit=optional

FROM node:18-alpine AS prod
LABEL org.opencontainers.image.vendor=universiteams
WORKDIR /home/node/app
USER root
RUN apk add --no-cache tini
USER node
COPY --from=base --chown=node:node /home/node/app/dist ./dist
COPY --from=prod-deps --chown=node:node /home/node/app/node_modules ./node_modules
# Tini entrypoint ensures that the default signal handlers work for the software you run in your Docker image.
# For example, SIGTERM (ex. by executing docker stop) properly terminates your process, allowing for graceful shut down
ENTRYPOINT ["/sbin/tini", "--", "env", "NODE_ENV=prod", "node", "./dist/main"]

# In order to avoid issues with user matching in host (dev machine) and container
# Only use during development in your personal computers
FROM base AS dev
LABEL org.opencontainers.image.vendor=universiteams
USER root
RUN chown -R root:root /home/node/app/src /home/node/app/test /home/node/app/dist
