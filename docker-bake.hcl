# Image build definitions for `docker buildx bake` (see README, "Building images").
# CI builds `base` for the tests and `prod-local` to check that it starts; CD builds `prod`
# for amd64 and arm64 and pushes it.

variable "IMAGE" {
  default = "ghcr.io/team120/universiteams-api"
}

variable "TAG" {
  default = "latest"
}

group "default" {
  targets = ["prod"]
}

target "_common" {
  context    = "."
  dockerfile = "Dockerfile"
  labels = {
    "org.opencontainers.image.source" = "https://github.com/team120/Universiteams"
  }
}

# Test image (Dockerfile `base` stage). CI sets its tag.
target "base" {
  inherits = ["_common"]
  target   = "base"
}

target "_prod" {
  inherits = ["_common"]
  target   = "prod"
  tags     = ["${IMAGE}:${TAG}"]
}

# Release image for amd64 and arm64 (the production host is arm64).
target "prod" {
  inherits  = ["_prod"]
  platforms = ["linux/amd64", "linux/arm64"]
}

# Release image for this machine's platform, loaded into the local Docker engine.
target "prod-local" {
  inherits = ["_prod"]
  output   = ["type=docker"]
}
