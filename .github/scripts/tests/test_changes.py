"""Tests for .github/scripts/changes.sh, which decides whether CI's app and Ansible jobs run.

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

    def run_script(self, *args, **kwargs):
        return self.job_outputs(*args, **kwargs)[0]

    def job_outputs(
        self, files=(), event="pull_request", heads=SHA, files_fail=False, before="", after=""
    ):
        env = {
            "PATH": f"{self.tmp.name}:{os.environ['PATH']}",
            "EVENT_NAME": event,
            "GITHUB_REPOSITORY": "team120/Universiteams",
            "PR_NUMBER": "1",
            "HEAD_SHA": SHA,
            "BEFORE_SHA": before,
            "GITHUB_SHA": after,
            "STUB_DIR": self.tmp.name,
            "STUB_FILES": "".join(f"{f}\n" for f in files),
            "STUB_HEADS": heads,
        }
        if files_fail:
            env["STUB_FILES_FAIL"] = "1"
        result = subprocess.run(
            ["bash", str(SCRIPT)], cwd=self.tmp.name, env=env, capture_output=True, text=True, check=True
        )
        return result.stdout.strip().splitlines()

    def git(self, *args):
        return subprocess.check_output(
            ["git", "-c", "user.name=Test", "-c", "user.email=test@example.com", *args],
            cwd=self.tmp.name, text=True, stderr=subprocess.PIPE,
        ).strip()

    def commit_file(self, file):
        path = Path(self.tmp.name) / file
        path.parent.mkdir(parents=True, exist_ok=True)
        path.write_text("content")
        self.git("add", file)
        self.git("commit", "-m", file)
        return self.git("rev-parse", "HEAD")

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

    def test_pr_selects_ansible_for_its_paths_even_after_app_files(self):
        for files, expected_app in (
            (["ansible/requirements.yml"], "app=false"),
            (["src/main.ts", "ansible/host.yml"], "app=true"),
            ([".github/workflows/ci.yml"], "app=true"),
            ([".github/workflows/cd.yml"], "app=true"),
            (["docker-compose.prod.yml"], "app=false"),
            (["docs/moved.cfg", "ansible/ansible.cfg"], "app=false"),
        ):
            with self.subTest(files=files):
                self.assertEqual(self.job_outputs(files), [expected_app, "ansible=true"])

    def test_pr_without_ansible_or_ci_changes_skips_ansible(self):
        self.assertEqual(self.job_outputs(["src/main.ts"]), ["app=true", "ansible=false"])
        self.assertEqual(
            self.job_outputs([".github/workflows/release.yml"]), ["app=true", "ansible=false"]
        )

    def test_unknown_pr_changes_run_ansible(self):
        for options in (
            {},
            {"files_fail": True},
            {"files": ["docs/a.md"], "heads": f"{SHA} other"},
            {"files": [f"docs/{i}.md" for i in range(3000)]},
        ):
            with self.subTest(options=tuple(options)):
                (Path(self.tmp.name) / "head_calls").unlink(missing_ok=True)
                self.assertEqual(self.job_outputs(**options), ["app=true", "ansible=true"])

    def test_push_checks_the_full_range_and_skips_ansible_for_app_only(self):
        self.git("init", "--quiet")
        before = self.commit_file("README.md")
        ansible = self.commit_file("ansible/host.yml")
        after = self.commit_file("src/main.ts")
        self.assertEqual(
            self.job_outputs(event="push", before=before, after=after), ["app=true", "ansible=true"]
        )
        self.assertEqual(
            self.job_outputs(event="push", before=ansible, after=after), ["app=true", "ansible=false"]
        )
        self.git("rm", "ansible/host.yml")
        self.git("commit", "-m", "Remove playbook")
        self.assertEqual(
            self.job_outputs(event="push", before=after, after=self.git("rev-parse", "HEAD")),
            ["app=true", "ansible=true"],
        )
        self.assertEqual(
            self.job_outputs(event="push", before="missing", after=after), ["app=true", "ansible=true"]
        )

    def test_manual_dispatch_has_no_change_set_and_skips_ansible(self):
        self.assertEqual(self.job_outputs(event="workflow_dispatch"), ["app=true", "ansible=false"])

    def test_push_selects_ansible_for_deployment_inputs(self):
        self.git("init", "--quiet")
        before = self.commit_file("README.md")
        for file in (".github/workflows/cd.yml", "docker-compose.prod.yml"):
            with self.subTest(file=file):
                after = self.commit_file(file)
                self.assertEqual(
                    self.job_outputs(event="push", before=before, after=after),
                    ["app=true", "ansible=true"],
                )
                before = after


if __name__ == "__main__":
    unittest.main()
