"""Tests for .github/scripts/changes.sh, which decides whether CI's app jobs run.

Run with: python3 -m unittest discover -s .github/scripts/tests
A stub `gh` on PATH plays the GitHub API: it prints STUB_FILES for a /files call and
STUB_HEADS (one SHA per call, in order) for a call on the PR itself.
"""

import os
import subprocess
import tempfile
import textwrap
import unittest
from pathlib import Path

SCRIPT = Path(__file__).resolve().parents[1] / "changes.sh"
SHA = "abc123"

STUB_GH = textwrap.dedent(
    """\
    #!/usr/bin/env bash
    # Stub of `gh api`, for tests.
    for arg in "$@"; do
      if [[ "$arg" == */files* ]]; then
        [[ -n "${STUB_FILES_FAIL:-}" ]] && exit 1
        printf '%s' "$STUB_FILES"
        exit 0
      fi
    done
    # A call on the PR: print the next SHA in STUB_HEADS.
    count_file="$STUB_DIR/head_calls"
    n=$(cat "$count_file" 2> /dev/null || echo 0)
    echo $((n + 1)) > "$count_file"
    read -ra heads <<< "$STUB_HEADS"
    echo "${heads[$n]:-${heads[-1]}}"
    """
)


class ChangesTest(unittest.TestCase):
    def setUp(self):
        self.tmp = tempfile.TemporaryDirectory()
        self.addCleanup(self.tmp.cleanup)
        gh = Path(self.tmp.name) / "gh"
        gh.write_text(STUB_GH)
        gh.chmod(0o755)

    def run_script(self, files=(), event="pull_request", heads=SHA, files_fail=False):
        env = {
            "PATH": f"{self.tmp.name}:{os.environ['PATH']}",
            "EVENT_NAME": event,
            "GITHUB_REPOSITORY": "team120/Universiteams",
            "PR_NUMBER": "1",
            "HEAD_SHA": SHA,
            "STUB_DIR": self.tmp.name,
            "STUB_FILES": "".join(f"{f}\n" for f in files),
            "STUB_HEADS": heads,
        }
        if files_fail:
            env["STUB_FILES_FAIL"] = "1"
        result = subprocess.run(
            ["bash", str(SCRIPT)], env=env, capture_output=True, text=True, check=True
        )
        return result.stdout.strip().splitlines()[-1]

    def test_infra_and_docs_only_skips_app_jobs(self):
        files = [
            "terraform/main.tf",
            "ansible/site.yml",
            "alloy/config.alloy",
            "traefik/traefik.yml",
            "docs/runbook.txt",
            "README.md",
            "docker-compose.prod.yml",
            "docker-compose.obs.yml",
        ]
        self.assertEqual(self.run_script(files), "app=false")

    def test_app_file_runs_app_jobs(self):
        self.assertEqual(self.run_script(["alloy/config.alloy", "src/main.ts"]), "app=true")

    def test_ci_and_test_compose_files_run_app_jobs(self):
        self.assertEqual(self.run_script(["docker-compose.ci.yml"]), "app=true")
        self.assertEqual(self.run_script(["docker-compose.test.yml"]), "app=true")

    def test_code_on_the_skip_list_runs_app_jobs(self):
        self.assertEqual(self.run_script(["docs/example.ts"]), "app=true")
        self.assertEqual(self.run_script(["terraform/helper.js"]), "app=true")

    def test_file_names_with_spaces_are_read_whole(self):
        self.assertEqual(self.run_script(["docs/a b.txt"]), "app=false")
        self.assertEqual(self.run_script(["src/a b.ts"]), "app=true")

    def test_push_and_manual_runs_run_app_jobs(self):
        self.assertEqual(self.run_script(["docs/a.md"], event="push"), "app=true")
        self.assertEqual(self.run_script(["docs/a.md"], event="workflow_dispatch"), "app=true")

    def test_listing_failure_runs_app_jobs(self):
        self.assertEqual(self.run_script(files_fail=True), "app=true")

    def test_empty_list_runs_app_jobs(self):
        self.assertEqual(self.run_script([]), "app=true")

    def test_list_at_the_api_cap_runs_app_jobs(self):
        files = [f"docs/{i}.md" for i in range(3000)]
        self.assertEqual(self.run_script(files), "app=true")

    def test_head_other_than_tested_commit_runs_app_jobs(self):
        self.assertEqual(self.run_script(["docs/a.md"], heads="other"), "app=true")

    def test_head_moving_during_listing_runs_app_jobs(self):
        self.assertEqual(self.run_script(["docs/a.md"], heads=f"{SHA} other"), "app=true")


if __name__ == "__main__":
    unittest.main()
