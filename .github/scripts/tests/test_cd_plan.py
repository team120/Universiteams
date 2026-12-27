"""Tests for .github/scripts/cd-plan.sh."""

import os
import subprocess
import tempfile
import unittest
from pathlib import Path

SCRIPT = Path(__file__).resolve().parents[1] / "cd-plan.sh"

STUB_GH = r"""#!/usr/bin/env bash
echo "$*" >> "$STUB_DIR/gh_calls"
[[ "$STUB_COMPARE" == fail ]] && exit 1
printf '%s\n' "$STUB_COMPARE"
"""


class CdPlanTest(unittest.TestCase):
    def setUp(self):
        self.tmp = tempfile.TemporaryDirectory()
        self.addCleanup(self.tmp.cleanup)
        stub = Path(self.tmp.name) / "gh"
        stub.write_text(STUB_GH)
        stub.chmod(0o755)

    def run_plan(self, ref, version="", compare="ahead"):
        env = {
            "PATH": f"{self.tmp.name}:{os.environ['PATH']}",
            "GITHUB_REF": ref,
            "GITHUB_SHA": "0123456789abcdef0123456789abcdef01234567",
            "GITHUB_REPOSITORY": "team120/Universiteams",
            "VERSION": version,
            "STUB_DIR": self.tmp.name,
            "STUB_COMPARE": compare,
        }
        return subprocess.run(["bash", str(SCRIPT)], env=env, capture_output=True, text=True)

    def test_main_publishes(self):
        result = self.run_plan("refs/heads/main")
        self.assertEqual(result.returncode, 0, result.stderr)
        self.assertEqual(result.stdout.strip(), "mode=publish")

    def test_tag_on_main_promotes(self):
        result = self.run_plan("refs/tags/v1.2.3", compare="identical")
        self.assertEqual(result.returncode, 0, result.stderr)
        self.assertEqual(result.stdout.strip(), "mode=promote")

    def test_tag_off_main_builds(self):
        result = self.run_plan("refs/tags/v1.2.3", compare="behind")
        self.assertEqual(result.returncode, 0, result.stderr)
        self.assertEqual(result.stdout.strip(), "mode=build")

    def test_version_selects_rollback(self):
        result = self.run_plan("refs/tags/v1.2.3", version="1.1.0")
        self.assertEqual(result.returncode, 0, result.stderr)
        self.assertEqual(result.stdout.strip(), "mode=rollback")

    def test_branch_without_version_fails_without_mode(self):
        result = self.run_plan("refs/heads/feature")
        self.assertEqual(result.returncode, 1)
        self.assertEqual(result.stdout, "")
        self.assertIn("CD runs on main, a release tag, or with a version on a release tag", result.stderr)

    def test_compare_api_failure_fails_without_mode(self):
        result = self.run_plan("refs/tags/v1.2.3", compare="fail")
        self.assertEqual(result.returncode, 1)
        self.assertEqual(result.stdout, "")
        self.assertIn("Couldn't tell whether", result.stderr)


if __name__ == "__main__":
    unittest.main()
