"""Tests for .github/scripts/release-digest.sh, the digest lookup used for rollbacks."""

import json
import os
import subprocess
import tempfile
import unittest
from pathlib import Path

SCRIPT = Path(__file__).resolve().parents[1] / "release-digest.sh"
SHA = "0123456789abcdef0123456789abcdef01234567"
VERSION = "1.2.3"
DIGEST = "sha256:" + "a" * 64

STUB_GH = r"""#!/usr/bin/env bash
echo "$*" >> "$STUB_DIR/gh_calls"
if [[ "$1" == run && "$2" == download ]]; then
  dir=""
  while (($#)); do
    if [[ "$1" == -D ]]; then dir=$2; shift 2; else shift; fi
  done
  [[ "$STUB_ARTIFACT" == missing ]] && exit 1
  printf '%s\n' "$STUB_ARTIFACT" > "$dir/image-digest.json"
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

    def run_script(self, runs, artifact=None):
        env = {
            "PATH": f"{self.tmp.name}:{os.environ['PATH']}",
            "GITHUB_REPOSITORY": "team120/Universiteams",
            "VERSION": VERSION,
            "STUB_DIR": self.tmp.name,
            "STUB_RUNS": json.dumps(runs),
            "STUB_ARTIFACT": json.dumps({"sha": SHA, "digest": DIGEST}) if artifact is None else artifact,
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
        self.assertTrue(any("run download 11" in call for call in Path(self.tmp.name, "gh_calls").read_text().splitlines()))

    def test_artifact_sha_must_match_release_run(self):
        result = self.run_script(
            {"workflow_runs": [self.successful_run()]},
            json.dumps({"sha": "f" * 40, "digest": DIGEST}),
        )
        self.assertEqual(result.returncode, 1)
        self.assertEqual(result.stdout, "")
        self.assertIn("not its run's commit", result.stderr)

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
