"""Tests for .github/scripts/wait-for-main-image.sh, which waits for main's image before a promotion.

Run with: python3 -m unittest discover -s .github/scripts/tests
Stubs on PATH play the APIs. `gh` prints the next response of STUB_CI for a check-runs call and
of STUB_PUBLISH for an actions/runs call, as the API's JSON, so the script's jq filters run; the
string "fail" makes it fail. `gh run download` writes STUB_ARTIFACT into the requested directory
or exits when it is "missing". `docker` prints STUB_INDEX for --raw and would return the attacker's
STUB_TAG_DIGEST for a tag lookup. Each list is a JSON array whose last entry repeats.
"""

import json
import os
import subprocess
import tempfile
import textwrap
import unittest
from pathlib import Path

SCRIPT = Path(__file__).resolve().parents[1] / "wait-for-main-image.sh"
SHA = "0123456789abcdef0123456789abcdef01234567"
IMAGE = "ghcr.io/team120/universiteams-api"
DIGEST = "sha256:" + "a" * 64
ATTACKER_DIGEST = "sha256:" + "b" * 64

NEXT = textwrap.dedent(
    """\
    next() {
      local count_file="$STUB_DIR/$1" n
      n=$(cat "$count_file" 2> /dev/null || echo 0)
      echo $((n + 1)) > "$count_file"
      jq -r --argjson n "$n" '.[$n] // .[-1] | if type == "string" then . else tojson end' <<< "${!1}"
    }
    """
)

STUB_GH = (
    "#!/usr/bin/env bash\n"
    + NEXT
    + textwrap.dedent(
        """\
        echo "$*" >> "$STUB_DIR/gh_calls"
        if [[ "$1" == run && "$2" == download ]]; then
          dir=""
          while (($#)); do
            if [[ "$1" == -D ]]; then dir=$2; shift 2; else shift; fi
          done
          [[ "$STUB_ARTIFACT" == missing ]] && exit 1
          printf '%s\\n' "$STUB_ARTIFACT" > "$dir/image-digest.json"
          exit 0
        fi
        state=""
        for arg in "$@"; do
          [[ "$arg" == */check-runs* ]] && state=$(next STUB_CI)
          [[ "$arg" == */actions/runs* ]] && state=$(next STUB_PUBLISH)
        done
        [[ "$state" == fail ]] && exit 1
        echo "$state"
        """
    )
)

STUB_DOCKER = (
    "#!/usr/bin/env bash\n"
    + NEXT
    + textwrap.dedent(
        """\
        echo "$*" >> "$STUB_DIR/docker_calls"
        if [[ " $* " == *" --raw "* ]]; then
          value=$(next STUB_INDEX)
          [[ "$value" == missing ]] && exit 1
          printf '%s' "$value"
          exit 0
        fi
        echo "$STUB_TAG_DIGEST"
        """
    )
)


def states(value):
    return value.split(",") if isinstance(value, str) else value


def check_runs(state):
    if not isinstance(state, str) or state == "fail":
        return state
    if state == "none":
        return {"total_count": 0, "check_runs": []}
    status, conclusion = state.split(" ")
    run = {
        "name": "CI passed",
        "app": {"slug": "github-actions"},
        "started_at": "2026-12-13T20:00:00Z",
        "status": status,
        "conclusion": None if conclusion == "null" else conclusion,
    }
    return {"total_count": 1, "check_runs": [run]}


def workflow_runs(state):
    if not isinstance(state, str) or state == "fail":
        return state
    if state == "none":
        return {"total_count": 0, "workflow_runs": []}
    status, conclusion = state.split(" ")
    return {
        "total_count": 1,
        "workflow_runs": [
            {
                "id": 101,
                "path": ".github/workflows/cd.yml",
                "event": "push",
                "head_branch": "main",
                "head_sha": SHA,
                "created_at": "2026-12-13T20:00:00Z",
                "status": status,
                "conclusion": None if conclusion == "null" else conclusion,
            }
        ],
    }


def index(platforms):
    manifests = [{"platform": {"os": p.split("/")[0], "architecture": p.split("/")[1]}} for p in platforms]
    manifests.append({"platform": {"os": "unknown", "architecture": "unknown"}})
    return json.dumps({"manifests": manifests})


class WaitForMainImageTest(unittest.TestCase):
    def setUp(self):
        self.tmp = tempfile.TemporaryDirectory()
        self.addCleanup(self.tmp.cleanup)
        for name, body in (("gh", STUB_GH), ("docker", STUB_DOCKER)):
            stub = Path(self.tmp.name) / name
            stub.write_text(body)
            stub.chmod(0o755)

    def run_script(
        self,
        ci="completed success",
        publish="completed success",
        artifact=None,
        indexes=None,
        timeout=60,
        no_run=60,
    ):
        for path in Path(self.tmp.name).glob("*_calls"):
            path.unlink()
        for path in Path(self.tmp.name).glob("STUB_*"):
            path.unlink()
        env = {
            "PATH": f"{self.tmp.name}:{os.environ['PATH']}",
            "GITHUB_REPOSITORY": "team120/Universiteams",
            "SHA": SHA,
            "IMAGE": IMAGE,
            "TIMEOUT_SECONDS": str(timeout),
            "NO_RUN_SECONDS": str(no_run),
            "POLL_SECONDS": "0",
            "STUB_DIR": self.tmp.name,
            "STUB_CI": json.dumps([check_runs(s) for s in states(ci)]),
            "STUB_PUBLISH": json.dumps([workflow_runs(s) for s in states(publish)]),
            "STUB_ARTIFACT": json.dumps({"sha": SHA, "digest": DIGEST}) if artifact is None else artifact,
            "STUB_INDEX": json.dumps(indexes if indexes is not None else [index(("linux/amd64", "linux/arm64"))]),
            "STUB_TAG_DIGEST": ATTACKER_DIGEST,
        }
        return subprocess.run(["bash", str(SCRIPT)], env=env, capture_output=True, text=True)

    def calls(self, name):
        path = Path(self.tmp.name) / f"{name}_calls"
        return path.read_text().splitlines() if path.exists() else []

    def test_promotes_digest_from_main_artifact_without_inspecting_sha_tag(self):
        result = self.run_script()
        self.assertEqual(result.returncode, 0, result.stderr)
        self.assertEqual(result.stdout.strip(), f"digest={DIGEST}")
        self.assertTrue(any("run download 101" in call for call in self.calls("gh")))
        self.assertTrue(all(":sha-" not in call for call in self.calls("docker")))
        self.assertIn(f"--raw {IMAGE}@{DIGEST}", self.calls("docker")[0])

    def test_waits_for_ci_and_the_recorded_digest(self):
        result = self.run_script(
            ci="none,queued null,in_progress null,completed success",
            publish="in_progress null,in_progress null,in_progress null,in_progress null,completed success",
            indexes=["missing", index(("linux/amd64", "linux/arm64"))],
        )
        self.assertEqual(result.returncode, 0, result.stderr)
        self.assertEqual(result.stdout.strip(), f"digest={DIGEST}")
        self.assertEqual(len(self.calls("docker")), 2)

    def test_failed_ci_stops_at_once(self):
        for conclusion in ("failure", "cancelled", "timed_out", "skipped"):
            with self.subTest(conclusion=conclusion):
                result = self.run_script(ci=f"in_progress null,completed {conclusion}", timeout=3600)
                self.assertEqual(result.returncode, 1)
                self.assertIn(f"CI passed ended {conclusion}", result.stderr)
                self.assertEqual(result.stdout, "")

    def test_failed_publish_stops_at_once(self):
        result = self.run_script(ci="in_progress null", publish="completed failure", timeout=3600)
        self.assertEqual(result.returncode, 1)
        self.assertIn("CD's run on main", result.stderr)
        self.assertIn("ended failure", result.stderr)
        self.assertEqual(result.stdout, "")

    def test_timeout_says_it_is_waiting_for_main_recorded_digest(self):
        result = self.run_script(ci="in_progress null", publish="in_progress null", timeout=0)
        self.assertEqual(result.returncode, 1)
        self.assertIn("Gave up after 0s", result.stderr)
        self.assertIn("CI passed (in_progress null)", result.stderr)
        self.assertIn("main's CD run: in_progress null 101", result.stderr)
        self.assertEqual(result.stdout, "")

    def test_missing_recorded_image_keeps_waiting_until_timeout(self):
        result = self.run_script(indexes=["missing"], timeout=0)
        self.assertEqual(result.returncode, 1)
        self.assertIn("Gave up after 0s", result.stderr)
        self.assertIn(f"{IMAGE}'s recorded digest (main's CD run: completed success 101)", result.stderr)

    def test_unreadable_api_keeps_waiting(self):
        result = self.run_script(ci="fail,completed success", publish="fail,completed success")
        self.assertEqual(result.returncode, 0, result.stderr)
        self.assertEqual(result.stdout.strip(), f"digest={DIGEST}")

    def test_ci_reads_the_newest_github_actions_run(self):
        def run(app, started, status, conclusion):
            return {"app": {"slug": app}, "started_at": started, "status": status, "conclusion": conclusion}

        passed_after_failure = {
            "check_runs": [
                run("github-actions", "2026-12-13T21:00:00Z", "completed", "success"),
                run("github-actions", "2026-12-13T20:00:00Z", "completed", "failure"),
                run("other-ci", "2026-12-13T22:00:00Z", "completed", "failure"),
            ]
        }
        self.assertEqual(self.run_script(ci=[passed_after_failure]).returncode, 0)

        only_other_app = {"check_runs": [run("other-ci", "2026-12-13T22:00:00Z", "completed", "success")]}
        result = self.run_script(ci=[only_other_app], timeout=0)
        self.assertEqual(result.returncode, 1)
        self.assertIn("CI passed (none)", result.stderr)

        newest_failed = {
            "check_runs": [
                run("github-actions", "2026-12-13T20:00:00Z", "completed", "success"),
                run("github-actions", "2026-12-13T21:00:00Z", "completed", "failure"),
            ]
        }
        result = self.run_script(ci=[newest_failed], timeout=3600)
        self.assertEqual(result.returncode, 1)
        self.assertIn("CI passed ended failure", result.stderr)

    def test_ignores_dispatch_branch_and_other_workflow_runs(self):
        valid_shape = {
            "path": ".github/workflows/cd.yml",
            "event": "push",
            "head_branch": "main",
            "head_sha": SHA,
            "created_at": "2026-12-13T20:00:00Z",
            "status": "completed",
            "conclusion": "success",
        }
        invalid_runs = []
        for key, value in (
            ("event", "workflow_dispatch"),
            ("head_branch", "feature"),
            ("path", ".github/workflows/other.yml"),
        ):
            run = {**valid_shape, key: value, "id": len(invalid_runs) + 10}
            invalid_runs.append(run)
        result = self.run_script(publish=[{"workflow_runs": invalid_runs}], no_run=0)
        self.assertEqual(result.returncode, 1)
        self.assertIn("main had no CD run for that commit", result.stderr)
        self.assertEqual(self.calls("docker"), [])

    def test_no_main_run_never_promotes_even_if_an_image_exists(self):
        result = self.run_script(publish="none", no_run=0)
        self.assertEqual(result.returncode, 1)
        self.assertIn("main had no CD run for that commit", result.stderr)
        self.assertIn("Tag the newest commit of that push instead", result.stderr)
        self.assertEqual(self.calls("docker"), [])

    def test_artifact_sha_mismatch_fails(self):
        artifact = json.dumps({"sha": "f" * 40, "digest": DIGEST})
        result = self.run_script(artifact=artifact)
        self.assertEqual(result.returncode, 1)
        self.assertIn("not the requested commit", result.stderr)
        self.assertEqual(self.calls("docker"), [])

    def test_malformed_artifact_digest_fails(self):
        artifact = json.dumps({"sha": SHA, "digest": "sha256:bad"})
        result = self.run_script(artifact=artifact)
        self.assertEqual(result.returncode, 1)
        self.assertIn("recorded an invalid image digest", result.stderr)
        self.assertEqual(self.calls("docker"), [])

    def test_missing_artifact_fails_with_rerun_guidance(self):
        result = self.run_script(artifact="missing")
        self.assertEqual(result.returncode, 1)
        self.assertIn("no image-digest artifact", result.stderr)
        self.assertIn("GitHub allows re-runs within 30 days", result.stderr)
        self.assertIn("otherwise release a newer commit", result.stderr)
        self.assertEqual(self.calls("docker"), [])

    def test_missing_platform_fails(self):
        for platforms in (("linux/amd64",), ("linux/arm64",)):
            with self.subTest(platforms=platforms):
                result = self.run_script(indexes=[index(platforms)])
                self.assertEqual(result.returncode, 1)
                self.assertIn("has no linux/", result.stderr)
                self.assertEqual(result.stdout, "")


if __name__ == "__main__":
    unittest.main()
