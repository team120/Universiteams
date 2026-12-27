"""Tests for .github/scripts/boot-check.sh, which starts the production stack in CI.

Run with: python3 -m unittest discover -s .github/scripts/tests
A stub `docker` on PATH plays Compose and the app's container. STUB_READY and STUB_STATE are
JSON arrays with /readyz's and `docker inspect`'s answers, in order; the last one repeats. A
/readyz answer that isn't "ok" fails, as wget does on a 503 or a refused connection.
"""

import json
import os
import subprocess
import tempfile
import textwrap
import unittest
from pathlib import Path

SCRIPT = Path(__file__).resolve().parents[1] / "boot-check.sh"

STUB_DOCKER = textwrap.dedent(
    """\
    #!/usr/bin/env bash
    next() {
      local count_file="$STUB_DIR/$1" n
      n=$(cat "$count_file" 2> /dev/null || echo 0)
      echo $((n + 1)) > "$count_file"
      jq -r --argjson n "$n" '.[$n] // .[-1]' <<< "${!1}"
    }
    echo "$*" >> "$STUB_DIR/docker_calls"
    case " $* " in
      *" up "*) exit "$STUB_UP" ;;
      *" ps --all --quiet app "*) echo container-id ;;
      *" exec "*)
        answer=$(next STUB_READY)
        echo "$answer"
        [[ "$answer" == ok ]]
        ;;
      *" logs "*) echo "TypeError: isString is not a function" ;;
      *".State.Status"*) next STUB_STATE ;;
    esac
    """
)


class BootCheckTest(unittest.TestCase):
    def check(self, ready=("ok",), state=("running 0 healthy",), up=0, timeout=20):
        with tempfile.TemporaryDirectory() as tmp:
            stub = Path(tmp, "docker")
            stub.write_text(STUB_DOCKER)
            stub.chmod(0o755)
            env = {
                **os.environ,
                "PATH": f"{tmp}:{os.environ['PATH']}",
                "STUB_DIR": tmp,
                "STUB_READY": json.dumps(ready),
                "STUB_STATE": json.dumps(state),
                "STUB_UP": str(up),
                "API_TAG": "boot",
                "DATA_DIR": tmp,
                "TIMEOUT_SECONDS": str(timeout),
                "POLL_SECONDS": "0.1",
            }
            result = subprocess.run(
                ["bash", str(SCRIPT)], env=env, capture_output=True, text=True, timeout=30
            )
            self.calls = Path(tmp, "docker_calls").read_text().splitlines()
            return result

    def assert_fails(self, result, message):
        self.assertEqual(result.returncode, 1, result.stdout)
        self.assertIn(f"::error::{message}", result.stdout)
        self.assertIn("TypeError: isString is not a function", result.stdout)

    def test_passes_once_ready_and_healthy(self):
        result = self.check(
            ready=["refused", "503", "ok"],
            state=["running 0 starting"] * 3 + ["running 0 healthy"],
        )
        self.assertEqual(result.returncode, 0, result.stdout)
        self.assertIn("The API is ready", result.stdout)
        self.assertEqual(sum(" exec " in call for call in self.calls), 4)
        self.assertFalse(any(" logs " in call for call in self.calls))

    def test_starts_only_the_app_and_its_dependencies_from_the_production_file(self):
        self.check()
        self.assertEqual(
            self.calls[0], "compose -p boot -f docker-compose.prod.yml up --detach app"
        )

    def test_fails_at_once_when_the_app_stops_or_restarts(self):
        for state in ["exited 0 unhealthy", "restarting 1 unhealthy", "running 1 starting"]:
            with self.subTest(state=state):
                result = self.check(ready=["refused"], state=["running 0 starting", state])
                self.assert_fails(result, "The API stopped while starting")
                self.assertEqual(sum(" exec " in call for call in self.calls), 2)

    def test_an_answer_after_a_restart_does_not_count(self):
        self.assert_fails(self.check(state=["running 1 healthy"]), "The API stopped while starting")

    def test_fails_when_the_container_cannot_be_inspected(self):
        self.assert_fails(self.check(state=[""]), "The API stopped while starting (state: unknown")

    def test_fails_after_the_timeout_with_the_last_answer(self):
        result = self.check(ready=["503"], timeout=1)
        self.assert_fails(result, "The API wasn't ready after 1s. /readyz: 503.")

    def test_fails_after_the_timeout_when_never_healthy(self):
        result = self.check(state=["running 0 starting"], timeout=1)
        self.assert_fails(result, "The API wasn't ready after 1s. /readyz: ok. Healthcheck: starting.")

    def test_fails_when_the_stack_does_not_start(self):
        self.assert_fails(self.check(up=1), "The stack didn't start.")


if __name__ == "__main__":
    unittest.main()
