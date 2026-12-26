"""Tests that local Compose files publish ports only on loopback.

Run with: python3 -m unittest discover -s .github/scripts/tests
"""

import json
import os
import subprocess
import tempfile
import unittest
from pathlib import Path

ROOT = Path(__file__).resolve().parents[3]
LOOPBACK_ADDRESSES = {"127.0.0.1", "::1"}


def compose_config(files, env=None, profile=None):
    command = ["docker", "compose"]
    if profile:
        command.extend(["--profile", profile])
    for path in files:
        command.extend(["-f", str(path)])
    command.extend(["config", "--no-env-resolution", "--format", "json"])

    try:
        result = subprocess.run(
            command,
            cwd=ROOT,
            env=env,
            capture_output=True,
            text=True,
            check=True,
        )
    except FileNotFoundError as error:
        raise AssertionError("Docker is required to validate Compose port bindings") from error
    except subprocess.CalledProcessError as error:
        raise AssertionError(f"docker compose config failed for {files}: {error.stderr}") from error

    return json.loads(result.stdout)["services"]


def published_ports(path):
    path = Path(path)
    if not path.is_absolute():
        path = ROOT / path

    env = None
    profile = None
    files = [path]
    if path.name == "docker-compose.obs.yml":
        base = ROOT / "docker-compose.prod.yml"
        env = os.environ.copy()
        env.setdefault("DATA_DIR", "/tmp")
        profile = "observability"
        files.insert(0, base)
        base_services = compose_config([base], env, profile)
        base_ports = {
            service: config.get("ports", [])
            for service, config in base_services.items()
        }
    else:
        base_ports = {}

    services = compose_config(files, env, profile)

    return [
        (service, port)
        for service, config in services.items()
        for port in config.get("ports", [])
        if port not in base_ports.get(service, [])
    ]


def offending_ports(ports):
    return [
        (service, port)
        for service, port in ports
        if port.get("host_ip") not in LOOPBACK_ADDRESSES
    ]


class ComposePortsTest(unittest.TestCase):
    def assert_compose_ports_loopback(self, path):
        ports = published_ports(path)
        for service, port in ports:
            with self.subTest(service=service, target=port.get("target")):
                self.assertFalse(
                    offending_ports([(service, port)]),
                    f"{service} target {port.get('target')} is published outside loopback "
                    f"({port.get('host_ip')})",
                )

    def test_dev_ports_are_loopback_only(self):
        self.assert_compose_ports_loopback("docker-compose.dev.yml")

    def test_test_ports_are_loopback_only(self):
        self.assert_compose_ports_loopback("docker-compose.test.yml")

    def test_ci_ports_are_loopback_only(self):
        self.assert_compose_ports_loopback("docker-compose.ci.yml")

    def test_obs_ports_are_loopback_only(self):
        self.assert_compose_ports_loopback("docker-compose.obs.yml")

    def test_wildcard_inspector_port_is_reported(self):
        with tempfile.TemporaryDirectory() as directory:
            compose_file = Path(directory) / "compose.yml"
            compose_file.write_text(
                "services:\n"
                "  test:\n"
                "    image: alpine\n"
                "    ports: ['9229:9229', '127.0.0.1::6379']\n"
            )

            offenders = offending_ports(published_ports(compose_file))

        self.assertEqual(len(offenders), 1)
        service, port = offenders[0]
        self.assertEqual(service, "test")
        self.assertEqual(int(port["target"]), 9229)
        self.assertNotIn(port.get("host_ip"), LOOPBACK_ADDRESSES)


if __name__ == "__main__":
    unittest.main()
