# ADR-0002: Build the image once on `main` and promote it on the release tag

**Status:** Accepted
**Date:** 2026-12-13
**Issues:** epic [#343](https://github.com/team120/Universiteams/issues/343); this ADR lands with [#348](https://github.com/team120/Universiteams/issues/348)

## Context

Releases are cut by release-please: merging its release PR tags the merge commit (`v1.10.0`), and the tag starts the **Universiteams CD** workflow ([README, "Releasing"](../../README.md#releasing)). Until now that tag's run built the `prod` image from source for amd64 and arm64, pushed it as `X.Y.Z`, `latest` and `sha-<commit>`, and deployed it. Three things were wrong with that:

- **It rebuilt the release on the tag.** The image that shipped came from a build on the tag, separate from the builds on `main`, so the same commit could produce a different image, for example if a base image moved in between.
- **Nothing checked CI.** The tag deployed even if the merge commit's `CI passed` check (#344) had failed.
- **Its cache never helped.** A tag's run can read caches from its own ref and the default branch, and no two releases share a tag. So each release's build, about 3.5 minutes, started cold and saved a cache entry under `refs/tags/*` that no later run could use.

What we need:

- The image that deploys is the one `main` published for the commit, byte for byte: the same digest, with its signed attestations.
- A release whose commit failed CI deploys nothing, and says why.
- Rollbacks, prereleases and tags off `main` keep working.

## Decision

**Amended (2026-12-26):** Promotion and deployment now use the digest recorded by the successful main or release run, not the mutable `sha-<commit>` tag. Branch runs no longer build or publish images.

- **Publish on `main`.** CD runs on every push to `main`. It builds `prod` for both platforms from the head commit with `docker/github-builder`, pushes a short-SHA tag for traceability, and records the index digest in that run's `image-digest` artifact. It writes the build cache with every layer (`cache-mode: max`), under `main`, where every later run can read it. `main`'s runs are never cancelled, since a release may need their artifacts.
- **Promote on the tag.** A `v*` tag on a commit on `main` builds nothing. [`wait-for-main-image.sh`](../../.github/scripts/wait-for-main-image.sh) waits, for at most 20 minutes, until the commit's `CI passed` check succeeds and main's successful CD run records its digest. It stops at once if that check or main's CD run fails. If CI has passed but no main CD run appears for five minutes, it stops with instructions to tag the newest commit in the push. On success, `docker buildx imagetools create` adds `X.Y.Z`, plus `latest` when it isn't a prerelease, to the recorded digest, and the job checks that every tag resolves to it. A stable version then deploys by that digest.
- **Release tags off main.** A `v*` tag on a commit that isn't on `main` builds that commit, reading `main`'s cache without writing one. It records the digest in its own run; a stable version deploys by that digest.
- **Rollback and other refs.** A manual run with a `version` on a release tag looks up that version's successful release run and deploys its recorded digest. A manual run on any other branch without a version is refused; it can't build or publish.
- **No cache under tags.** The tag's runs write no build cache, and the deploy job no longer caches pip, which also saved an entry under the tag.
- **The time from tag to deployed** goes into the deploy run's summary.

## Options considered

| Option | Complexity | Speed | Fit | Verdict |
| :----- | :--------- | :---- | :-- | :------ |
| A. Build on `main`, promote on the tag with `imagetools create` | Medium | The tag adds tags in seconds, after `main`'s CI and build | The release is the image `main` published, gated on its CI; no new tool | **Chosen** |
| B. Same, but promote with `crane tag` | Medium | Same | Same result, but one more tool to install and pin | Rejected: `imagetools create` with one source and no annotations copies the index unchanged, so the digest and its attestations stay |
| C. Keep building on the tag, with `main`'s cache and a CI check | Low | Faster than before, with a warm cache | Still ships a second build, not the one `main` published | Rejected |
| D. Build in CI's own workflow and deploy from there | High | Fastest | Mixes PR checks with publishing and the production secrets, which only CD's `production` environment should hold | Rejected |

## Consequences

**Easier**

- For a release promoted from `main`, what deploys is the digest `main` recorded for a commit whose CI passed. Version tags receive that same digest, with the same provenance and signatures, but the tags aren't used as the deployment identity.
- Failed CI on a release commit on `main` stops promotion before the image gets version tags.
- Each successful publish run on `main` makes an image that can be pulled and tried.
- Builds on `main` reuse each other's cache.

**Harder**

- CI and CD still build separately: CI runs the unit and E2E tests on the `base` stage, while CD builds `prod` for both platforms. So CI's pass vouches for the commit, not for the published image, and arm64 runs no tests. (Since 2026-12-27, CI's `boot` job also builds `prod` for arm64 and checks that it starts, but that's still not the published image.)
- Each successful build on `main` adds an image of about 105 MB to GHCR. That's free for a public package. The weekly cleanup lists sha-only images older than 30 days, and deletes them only when `GHCR_CLEANUP_DELETE` is enabled ([#365](https://github.com/team120/Universiteams/issues/365)).
- A release on `main` waits for a passing CI check and the published image, usually a few minutes after the tag. If the tag's run fails or times out, re-run it after fixing the failed step or making the image available.
- Tags off `main`, which only admins and the release App can create, still rebuild. They should be rare.

**To revisit**

- Testing the published image itself, such as a smoke test of the recorded digest on both platforms before a release can promote it.
- Verifying these signatures before promoting is a possible extra check, but a signed attestation manifest must also be checked against the platform manifest its in-toto subject names, since the index that pairs them is unsigned; the recorded digest already pins the whole index.
- ~~A retention policy for old `sha-*` images.~~ Done in [#365](https://github.com/team120/Universiteams/issues/365).
- Once the first release has promoted, delete the old cache entries under `refs/tags/*` (`gh cache delete`).
