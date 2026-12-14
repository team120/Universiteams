"""Tests for .github/scripts/wait-for-main-image.sh, which waits for main's image before a promotion.

Run with: python3 -m unittest discover -s .github/scripts/tests
Stubs on PATH play the APIs. `gh` prints the next response of STUB_CI for a check-runs call and
of STUB_PUBLISH for an actions/runs call, as the API's JSON, so the script's jq filters run; the
string "fail" makes it fail. `docker` prints the next entry of STUB_IMAGE for an inspect of the
sha tag ("missing" fails it), and STUB_INDEX for --raw. Each list is a JSON array whose last
entry repeats. The tests give states as "<status> <conclusion>" or "none", or raw API responses.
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

# Prints the next entry of the JSON array in env var $1, counting calls in $STUB_DIR/$1.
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
          printf '%s' "$STUB_INDEX"
          exit 0
        fi
        image=$(next STUB_IMAGE)
        [[ "$image" == missing ]] && exit 1
        echo "$image"
        """
    )
)


def check_runs(state):
    """The check-runs API's answer for a `CI passed` state, or the state itself if it's raw."""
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
    """The actions/runs API's answer for a CD run state on main, or the state itself if it's raw."""
    if not isinstance(state, str) or state == "fail":
        return state
    if state == "none":
        return {"total_count": 0, "workflow_runs": []}
    status, conclusion = state.split(" ")
    run = {
        "path": ".github/workflows/cd.yml",
        "created_at": "2026-12-13T20:00:00Z",
        "status": status,
        "conclusion": None if conclusion == "null" else conclusion,
    }
    return {"total_count": 1, "workflow_runs": [run]}


def states(value):
    return value.split(",") if isinstance(value, str) else value


def index(platforms):
    manifests = [{"platform": {"os": p.split("/")[0], "architecture": p.split("/")[1]}} for p in platforms]
    # BuildKit's attestation manifests come as unknown/unknown.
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
        image=DIGEST,
        platforms=("linux/amd64", "linux/arm64"),
        timeout=60,
        no_run=60,
    ):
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
            "STUB_IMAGE": json.dumps(image.split(",")),
            "STUB_INDEX": index(platforms),
        }
        return subprocess.run(["bash", str(SCRIPT)], env=env, capture_output=True, text=True)

    def calls(self, name):
        path = Path(self.tmp.name) / f"{name}_calls"
        return path.read_text().splitlines() if path.exists() else []

    def test_ready_prints_the_digest(self):
        result = self.run_script()
        self.assertEqual(result.returncode, 0, result.stderr)
        self.assertEqual(result.stdout.strip(), f"digest={DIGEST}")
        self.assertIn(f"{IMAGE}:sha-0123456", self.calls("docker")[0])
        self.assertIn(f"{IMAGE}@{DIGEST}", self.calls("docker")[1])

    def test_waits_for_ci_and_the_image(self):
        result = self.run_script(
            ci="none,queued null,in_progress null,completed success",
            publish="in_progress null,in_progress null,in_progress null,in_progress null,completed success",
            image="missing,missing,"
            + DIGEST,
        )
        self.assertEqual(result.returncode, 0, result.stderr)
        self.assertEqual(result.stdout.strip(), f"digest={DIGEST}")
        # The image is only looked up once CI passed: on the 4th, 5th and 6th rounds.
        self.assertEqual(len([c for c in self.calls("docker") if "--raw" not in c]), 3)

    def test_failed_ci_stops_at_once(self):
        for conclusion in ("failure", "cancelled", "timed_out", "skipped"):
            with self.subTest(conclusion=conclusion):
                for f in Path(self.tmp.name).glob("STUB_*"):
                    f.unlink()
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

    def test_gives_up_after_the_timeout_and_says_what_is_missing(self):
        result = self.run_script(ci="in_progress null", publish="in_progress null", image="missing", timeout=0)
        self.assertEqual(result.returncode, 1)
        self.assertIn("Gave up after 0s", result.stderr)
        self.assertIn("CI passed (in_progress null)", result.stderr)
        self.assertIn(f"{IMAGE}:sha-0123456", result.stderr)
        self.assertEqual(result.stdout, "")

    def test_gives_up_on_a_missing_image_after_ci_passed(self):
        result = self.run_script(publish="completed success", image="missing", timeout=0)
        self.assertEqual(result.returncode, 1)
        self.assertNotIn("CI passed (", result.stderr)
        self.assertIn(f"{IMAGE}:sha-0123456 (main's CD run: completed success)", result.stderr)

    def test_unreadable_api_keeps_waiting(self):
        result = self.run_script(ci="fail,completed success", publish="fail")
        self.assertEqual(result.returncode, 0, result.stderr)
        self.assertEqual(result.stdout.strip(), f"digest={DIGEST}")

    def test_ci_reads_the_newest_github_actions_run(self):
        def run(app, started, status, conclusion):
            return {"app": {"slug": app}, "started_at": started, "status": status, "conclusion": conclusion}

        # Another app's success doesn't count, and a re-run that passed outranks an older failure.
        failed_then_passed = {
            "check_runs": [
                run("github-actions", "2026-12-13T21:00:00Z", "completed", "success"),
                run("github-actions", "2026-12-13T20:00:00Z", "completed", "failure"),
                run("other-ci", "2026-12-13T22:00:00Z", "completed", "failure"),
            ]
        }
        self.assertEqual(self.run_script(ci=[failed_then_passed]).returncode, 0)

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

    def test_publish_reads_only_cd_runs(self):
        def run(path, created, conclusion):
            return {"path": path, "created_at": created, "status": "completed", "conclusion": conclusion}

        # CI's failed run on the same commit isn't CD's, and CD's newer re-run wins.
        runs = {
            "workflow_runs": [
                run(".github/workflows/ci.yml", "2026-12-13T22:00:00Z", "failure"),
                run(".github/workflows/cd.yml", "2026-12-13T20:00:00Z", "failure"),
                run(".github/workflows/cd.yml", "2026-12-13T21:00:00Z", "success"),
            ]
        }
        self.assertEqual(self.run_script(publish=[runs]).returncode, 0)

        only_ci = {"workflow_runs": [run(".github/workflows/ci.yml", "2026-12-13T22:00:00Z", "failure")]}
        result = self.run_script(publish=[only_ci], image="missing", timeout=0)
        self.assertIn("main's CD run: none", result.stderr)

    def test_no_cd_run_on_main_fails_with_what_to_do(self):
        result = self.run_script(publish="none", image="missing", no_run=0, timeout=3600)
        self.assertEqual(result.returncode, 1)
        self.assertIn("main has no CD run for it", result.stderr)
        self.assertIn("Run Universiteams CD by hand on a branch at that commit", result.stderr)

    def test_an_image_without_a_cd_run_on_main_is_promoted(self):
        # As after a hand-run CD on a branch at the commit.
        result = self.run_script(publish="none", no_run=0)
        self.assertEqual(result.returncode, 0, result.stderr)
        self.assertEqual(result.stdout.strip(), f"digest={DIGEST}")

    def test_missing_platform_fails(self):
        for platforms in (("linux/amd64",), ("linux/arm64",)):
            with self.subTest(platforms=platforms):
                result = self.run_script(platforms=platforms)
                self.assertEqual(result.returncode, 1)
                self.assertIn("has no linux/", result.stderr)
                self.assertEqual(result.stdout, "")


if __name__ == "__main__":
    unittest.main()
