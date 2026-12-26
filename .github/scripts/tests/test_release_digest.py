"""Tests for .github/scripts/release-digest.sh, the digest lookup used for rollbacks."""

import json
import os
import subprocess
import tempfile
import unittest
from pathlib import Path

SCRIPT = Path(__file__).resolve().parents[1] / "release-digest.sh"
SHA = "0123456789abcdef0123456789abcdef01234567"
OTHER_SHA = "fedcba9876543210fedcba9876543210fedcba98"
TAG_OBJECT_SHA = "a" * 40
VERSION = "1.2.3"
DIGEST = "sha256:" + "a" * 64

STUB_GH = r"""#!/usr/bin/env bash
echo "$*" >> "$STUB_DIR/gh_calls"
if [[ "$1" == api && "$2" == */git/ref/tags/* ]]; then
  [[ "$STUB_TAG_REF" == missing ]] && exit 1
  printf '%s\n' "$STUB_TAG_REF"
  exit 0
fi
if [[ "$1" == api && "$2" == */git/tags/* ]]; then
  [[ "$STUB_TAG_OBJECT" == missing ]] && exit 1
  printf '%s\n' "$STUB_TAG_OBJECT"
  exit 0
fi
if [[ "$1" == run && "$2" == download ]]; then
  run_id=$3
  dir=""
  while (($#)); do
    if [[ "$1" == -D ]]; then dir=$2; shift 2; else shift; fi
  done
  artifact=$STUB_ARTIFACT
  if [[ -n "$STUB_ARTIFACTS" ]]; then
    artifact=$(jq -c --arg run_id "$run_id" '.[$run_id] // "missing"' <<< "$STUB_ARTIFACTS")
  fi
  [[ "$artifact" == missing ]] && exit 1
  printf '%s\n' "$artifact" > "$dir/image-digest.json"
  exit 0
fi
[[ "$STUB_RUNS" == fail ]] && exit 1
printf '%s\n' "$STUB_RUNS"
"""


class ReleaseDigestTest(unittest.TestCase):
    def setUp(self):
        self.tmp = tempfile.TemporaryDirectory()
        self.addCleanup(self.tmp.cleanup)
        stub = Path(self.tmp.name) / "gh"
        stub.write_text(STUB_GH)
        stub.chmod(0o755)

    def run_script(self, runs, artifact=None, tag_ref=None, tag_object=None, artifacts=None):
        env = {
            "PATH": f"{self.tmp.name}:{os.environ['PATH']}",
            "GITHUB_REPOSITORY": "team120/Universiteams",
            "VERSION": VERSION,
            "STUB_DIR": self.tmp.name,
            "STUB_RUNS": json.dumps(runs),
            "STUB_ARTIFACT": json.dumps({"sha": SHA, "digest": DIGEST}) if artifact is None else artifact,
            "STUB_ARTIFACTS": json.dumps(artifacts) if artifacts is not None else "",
            "STUB_TAG_REF": json.dumps({"object": {"type": "commit", "sha": SHA}})
            if tag_ref is None
            else tag_ref,
            "STUB_TAG_OBJECT": json.dumps({"object": {"type": "commit", "sha": SHA}})
            if tag_object is None
            else tag_object,
        }
        return subprocess.run(["bash", str(SCRIPT)], env=env, capture_output=True, text=True)

    def test_uses_only_the_newest_successful_push_run_for_exact_release_tag(self):
        def run(run_id, created, **overrides):
            return {
                "id": run_id,
                "path": ".github/workflows/cd.yml",
                "event": "push",
                "head_branch": f"v{VERSION}",
                "head_sha": SHA,
                "created_at": created,
                "status": "completed",
                "conclusion": "success",
                **overrides,
            }

        runs = {
            "workflow_runs": [
                run(10, "2026-12-13T20:00:00Z"),
                run(11, "2026-12-13T21:00:00Z"),
                run(12, "2026-12-13T22:00:00Z", event="workflow_dispatch"),
                run(13, "2026-12-13T23:00:00Z", head_branch="v1.2.30"),
                run(14, "2026-12-14T00:00:00Z", path=".github/workflows/other.yml"),
                run(15, "2026-12-14T01:00:00Z", conclusion="failure"),
            ]
        }
        result = self.run_script(runs)
        self.assertEqual(result.returncode, 0, result.stderr)
        self.assertEqual(result.stdout.strip(), f"digest={DIGEST}")
        calls = Path(self.tmp.name, "gh_calls").read_text().splitlines()
        self.assertIn("api repos/team120/Universiteams/git/ref/tags/v1.2.3", calls)
        self.assertTrue(any("run download 11" in call for call in calls))

    def test_peels_annotated_tag_to_its_commit(self):
        result = self.run_script(
            {"workflow_runs": [self.successful_run()]},
            tag_ref=json.dumps({"object": {"type": "tag", "sha": TAG_OBJECT_SHA}}),
            tag_object=json.dumps({"object": {"type": "commit", "sha": SHA}}),
        )
        self.assertEqual(result.returncode, 0, result.stderr)
        calls = Path(self.tmp.name, "gh_calls").read_text().splitlines()
        self.assertIn(f"api repos/team120/Universiteams/git/tags/{TAG_OBJECT_SHA}", calls)
        self.assertEqual(result.stdout.strip(), f"digest={DIGEST}")

    def test_ignores_newer_branch_run_that_impersonates_the_release_tag(self):
        impersonating_run = self.successful_run(
            id=21,
            head_sha=OTHER_SHA,
            created_at="2026-12-14T00:00:00Z",
        )
        result = self.run_script(
            {"workflow_runs": [self.successful_run(id=20), impersonating_run]},
            artifacts={
                "20": {"sha": SHA, "digest": DIGEST},
                "21": {"sha": OTHER_SHA, "digest": DIGEST},
            },
        )
        self.assertEqual(result.returncode, 0, result.stderr)
        self.assertEqual(result.stdout.strip(), f"digest={DIGEST}")
        calls = Path(self.tmp.name, "gh_calls").read_text().splitlines()
        self.assertTrue(any("run download 20" in call for call in calls))
        self.assertFalse(any("run download 21" in call for call in calls))

    def test_only_branch_run_that_impersonates_the_release_tag_fails(self):
        impersonating_run = self.successful_run(id=21, head_sha=OTHER_SHA)
        result = self.run_script(
            {"workflow_runs": [impersonating_run]},
            artifacts={"21": {"sha": OTHER_SHA, "digest": DIGEST}},
        )
        self.assertEqual(result.returncode, 1)
        self.assertEqual(result.stdout, "")
        self.assertIn("No successful release run for v1.2.3", result.stderr)
        self.assertFalse(any("run download" in call for call in Path(self.tmp.name, "gh_calls").read_text().splitlines()))

    def test_missing_release_tag_fails_before_run_lookup(self):
        result = self.run_script(
            {"workflow_runs": [self.successful_run()]},
            tag_ref="missing",
        )
        self.assertEqual(result.returncode, 1)
        self.assertEqual(result.stdout, "")
        self.assertIn("Release tag v1.2.3 could not be resolved", result.stderr)
        calls = Path(self.tmp.name, "gh_calls").read_text().splitlines()
        self.assertTrue(any("git/ref/tags/v1.2.3" in call for call in calls))
        self.assertFalse(any("actions/runs" in call for call in calls))

    def test_artifact_sha_must_match_release_run(self):
        result = self.run_script(
            {"workflow_runs": [self.successful_run()]},
            json.dumps({"sha": "f" * 40, "digest": DIGEST}),
        )
        self.assertEqual(result.returncode, 1)
        self.assertEqual(result.stdout, "")
        self.assertIn("not its tag commit", result.stderr)

    def test_missing_successful_release_run_fails(self):
        result = self.run_script({"workflow_runs": [self.successful_run(conclusion="failure")]})
        self.assertEqual(result.returncode, 1)
        self.assertEqual(result.stdout, "")
        self.assertIn("No successful release run for v1.2.3", result.stderr)

    def test_missing_artifact_explains_rollback_limit(self):
        result = self.run_script({"workflow_runs": [self.successful_run()]}, "missing")
        self.assertEqual(result.returncode, 1)
        self.assertEqual(result.stdout, "")
        self.assertIn("released before this change", result.stderr)
        self.assertIn("older than 90 days", result.stderr)
        self.assertIn("Release a fix instead", result.stderr)

    def test_malformed_digest_fails(self):
        result = self.run_script(
            {"workflow_runs": [self.successful_run()]},
            json.dumps({"sha": SHA, "digest": "sha256:bad"}),
        )
        self.assertEqual(result.returncode, 1)
        self.assertEqual(result.stdout, "")
        self.assertIn("has an invalid digest", result.stderr)

    @staticmethod
    def successful_run(**overrides):
        return {
            "id": 20,
            "path": ".github/workflows/cd.yml",
            "event": "push",
            "head_branch": f"v{VERSION}",
            "head_sha": SHA,
            "created_at": "2026-12-13T20:00:00Z",
            "status": "completed",
            "conclusion": "success",
            **overrides,
        }


if __name__ == "__main__":
    unittest.main()
