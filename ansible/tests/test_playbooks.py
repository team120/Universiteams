"""Tests which playbook installs what on the host, and what a deploy does.

CD runs only deploy.yml, so a file another playbook installs changes on the host only
when someone runs that playbook by hand. Run with `make ansible-check`: PyYAML comes
with ansible/.venv.
"""

import json
import os
import subprocess
import tempfile
import textwrap
import unittest
from pathlib import Path

import yaml

ANSIBLE = Path(__file__).resolve().parent.parent
REPO = ANSIBLE.parent
BACKUP_TEMPLATES = {path.name for path in (ANSIBLE / "templates").glob("universiteams-backup*.j2")}


def is_playbook(path):
    """Whether a YAML file holds plays, unlike requirements.yml, which lists collections."""
    document = yaml.safe_load(path.read_text())
    return isinstance(document, list) and all("hosts" in play for play in document)


PLAYBOOKS = {path.name for path in ANSIBLE.glob("*.yml") if is_playbook(path)}


def tasks(playbook):
    """Yields each task of a playbook, those in blocks included, and whether it runs as root."""

    def walk(items, become):
        for task in items:
            task_become = task.get("become", become)
            yield task, task_become
            yield from walk(task.get("block", []), task_become)

    for play in yaml.safe_load((ANSIBLE / playbook).read_text()):
        yield from walk(play.get("tasks", []), play.get("become", False))


def installed_templates(playbook):
    """Maps each template a playbook installs to whether it installs it as root."""
    installed = {}
    for task, become in tasks(playbook):
        template = task.get("ansible.builtin.template")
        if template:
            for item in task.get("loop", [None]):
                installed[template["src"].replace("{{ item }}", item or "")] = become
    return installed


class BackupTest(unittest.TestCase):
    def test_finds_the_backup_templates(self):
        self.assertEqual(
            {"universiteams-backup.sh.j2", "universiteams-backup.service.j2", "universiteams-backup.timer.j2"},
            BACKUP_TEMPLATES,
        )

    def test_each_deploy_installs_the_backup_as_root(self):
        installed = installed_templates("deploy.yml")
        self.assertEqual(
            dict.fromkeys(BACKUP_TEMPLATES, True), {name: installed.get(name) for name in BACKUP_TEMPLATES}
        )

    def test_each_deploy_enables_the_backup_timer(self):
        timers = [
            task["ansible.builtin.systemd_service"]
            for task, _ in tasks("deploy.yml")
            if task.get("ansible.builtin.systemd_service", {}).get("name") == "universiteams-backup.timer"
        ]
        self.assertEqual([True], [timer.get("enabled") for timer in timers])

    def test_no_other_playbook_installs_the_backup(self):
        others = PLAYBOOKS - {"deploy.yml"}
        self.assertIn("host.yml", others)
        for playbook in sorted(others):
            with self.subTest(playbook):
                self.assertEqual(set(), BACKUP_TEMPLATES & installed_templates(playbook).keys())


class DigestDeployTest(unittest.TestCase):
    def test_deploy_requires_and_writes_the_recorded_digest(self):
        playbook = yaml.safe_load((ANSIBLE / "deploy.yml").read_text())[0]
        digest_assertions = [
            task["ansible.builtin.assert"]
            for task in playbook["tasks"]
            if task.get("name") == "Require an image digest to deploy"
        ]
        self.assertEqual(len(digest_assertions), 1)
        assertion = digest_assertions[0]["that"]
        assertion_text = " ".join(assertion) if isinstance(assertion, list) else assertion
        self.assertIn("api_digest", assertion_text)
        self.assertIn("^sha256:[0-9a-f]{64}$", assertion_text)

        env_writes = [
            task["ansible.builtin.copy"]["content"]
            for task in playbook["tasks"]
            if task.get("name") == "Set the image tag, digest and data directory"
        ]
        self.assertEqual(len(env_writes), 1)
        self.assertIn("API_DIGEST={{ api_digest }}", env_writes[0])

    def test_compose_and_cd_deploy_use_the_digest(self):
        compose = (REPO / "docker-compose.prod.yml").read_text()
        self.assertIn("${API_DIGEST", compose)
        self.assertIn("API_TAG:-latest", compose)

        workflow = yaml.safe_load((REPO / ".github/workflows/cd.yml").read_text())
        deploy_steps = workflow["jobs"]["deploy"]["steps"]
        deploy = next(step for step in deploy_steps if step.get("name") == "Deploy")
        self.assertIn('-e api_digest="$DIGEST"', deploy["run"])

    def test_choose_version_emits_plain_digest_for_rollback_and_promote(self):
        workflow = yaml.safe_load((REPO / ".github/workflows/cd.yml").read_text())
        deploy_steps = workflow["jobs"]["deploy"]["steps"]
        choose_version = next(step for step in deploy_steps if step.get("name") == "Choose the version")
        expected_digest = f"sha256:{'a' * 64}"

        with tempfile.TemporaryDirectory() as directory:
            root = Path(directory)
            release_script = root / ".github/scripts/release-digest.sh"
            release_script.parent.mkdir(parents=True)
            release_script.write_text(f"printf '%s\\n' 'digest={expected_digest}'\n")

            for values, expected in (
                (
                    {
                        "REQUESTED": "1.2.3",
                        "GITHUB_REF_NAME": "v1.2.4",
                        "MODE": "rollback",
                        "PROMOTE_DIGEST": "",
                    },
                    ["version=1.2.3", f"digest={expected_digest}", "allow_downgrade=true"],
                ),
                (
                    {
                        "REQUESTED": "",
                        "GITHUB_REF_NAME": "v1.2.3",
                        "MODE": "promote",
                        "PROMOTE_DIGEST": expected_digest,
                    },
                    ["version=1.2.3", f"digest={expected_digest}", "allow_downgrade=false"],
                ),
            ):
                with self.subTest(mode=values["MODE"]):
                    output = root / "output"
                    environment = os.environ.copy()
                    environment.update(
                        values,
                        BUILD_DIGEST="",
                        GITHUB_OUTPUT=str(output),
                    )
                    result = subprocess.run(
                        ["bash", "-c", choose_version["run"]],
                        cwd=root,
                        env=environment,
                        capture_output=True,
                        text=True,
                        check=False,
                    )
                    self.assertEqual(result.returncode, 0, result.stderr or result.stdout)
                    self.assertEqual(output.read_text().splitlines(), expected)
                    output.unlink()

            environment = os.environ.copy()
            environment.update(
                REQUESTED="",
                GITHUB_REF_NAME="v1.2.3",
                MODE="promote",
                PROMOTE_DIGEST="not-a-digest",
                BUILD_DIGEST="",
                GITHUB_OUTPUT=str(root / "invalid-output"),
            )
            result = subprocess.run(
                ["bash", "-c", choose_version["run"]],
                cwd=root,
                env=environment,
                capture_output=True,
                text=True,
                check=False,
            )
            self.assertNotEqual(result.returncode, 0)
            self.assertIn("No valid image digest", result.stdout)


# Plays the Docker CLI: answers what community.docker asks before running a command, saves
# psql's input or `up`'s arguments, and ends as psql or Compose would.
STUB_DOCKER = textwrap.dedent(
    """\
    #!/usr/bin/env bash
    case " $* " in
      *" exec "*)
        cat > "$STUB_DIR/psql_input"
        printf '%s' "$STUB_STDERR" >&2
        exit "$STUB_RC"
        ;;
      *" up "*)
        echo "$*" > "$STUB_DIR/up_arguments"
        printf '%s' "$STUB_STDERR" >&2
        exit "$STUB_RC"
        ;;
      *" compose "*" ps "*) ;;
      *" compose "*" images "*) echo '[]' ;;
      *" compose version "*) echo '{"version": "5.8.1"}' ;;
      *" version "*) echo '{"Server": {"ApiVersion": "1.52"}}' ;;
      *" info "*) echo '{"ClientInfo": {"Plugins": [{"Name": "compose", "Version": "5.8.1"}]}}' ;;
      *) exit 1 ;;
    esac
    """
)


def run_tasks(tmp, play, tasks, variables=None, environment=None, rc=0, stderr=""):
    """Runs some of a play's tasks here, with a stub docker that ends with rc and stderr."""
    stub = Path(tmp, "docker")
    stub.write_text(STUB_DOCKER)
    stub.chmod(0o755)
    for task in tasks:
        if "ansible.builtin.import_tasks" in task:
            task["ansible.builtin.import_tasks"] = str(ANSIBLE / task["ansible.builtin.import_tasks"])
    playbook = Path(tmp, "playbook.yml")
    playbook.write_text(
        json.dumps(
            [
                {
                    "hosts": "localhost",
                    "gather_facts": False,
                    "vars": {**play["vars"], "repo_dir": str(REPO), "deploy_dir": str(REPO), **(variables or {})},
                    "tasks": tasks,
                }
            ]
        )
    )
    return subprocess.run(
        ["ansible-playbook", "-v", "-i", "localhost,", "-c", "local", str(playbook)],
        env={
            **{name: value for name, value in os.environ.items() if not name.startswith(("GCLOUD_", "POSTGRES_"))},
            "ANSIBLE_CONFIG": str(ANSIBLE / "ansible.cfg"),
            "ANSIBLE_COLLECTIONS_PATH": str(ANSIBLE / "collections"),
            "PATH": f"{tmp}:{os.environ['PATH']}",
            "STUB_DIR": tmp,
            "STUB_RC": str(rc),
            "STUB_STDERR": stderr,
            **(environment or {}),
        },
        capture_output=True,
        text=True,
        check=False,
    )


class GrafanaReadRoleTest(unittest.TestCase):
    """Runs deploy.yml's own tasks for the grafana_read role, against a stub docker.

    CI's boot job runs the SQL itself (.github/scripts/grafana-read-role-check.sh).
    """

    PASSWORD = "0123456789abcdef" * 4
    CHECK = "Require a usable password for the grafana_read role, if there is one"
    ROLE = "Create or update the role that reads the database from Grafana"

    def setUp(self):
        self.play = yaml.safe_load((ANSIBLE / "deploy.yml").read_text())[0]
        self.names = [task["name"] for task in self.play["tasks"]]

    def deploy(self, password, rc=0, stderr=""):
        """Runs the two tasks, and returns the result and what psql got, None if it didn't run."""
        with tempfile.TemporaryDirectory() as tmp:
            tasks = [dict(self.play["tasks"][self.names.index(name)]) for name in (self.CHECK, self.ROLE)]
            environment = {} if password is None else {"POSTGRES_GRAFANA_READ_PASSWORD": password}
            result = run_tasks(tmp, self.play, tasks, environment=environment, rc=rc, stderr=stderr)
            sent = Path(tmp, "psql_input")
            return result, sent.read_text() if sent.exists() else None

    def test_sends_the_password_and_the_file_to_psql(self):
        result, sent = self.deploy(self.PASSWORD)
        self.assertEqual(0, result.returncode, result.stdout + result.stderr)
        first, rest = sent.split("\n", 1)
        self.assertEqual(f"\\set grafana_read_password '{self.PASSWORD}'", first)
        self.assertEqual((ANSIBLE / "files/grafana-read-role.sql").read_text().strip(), rest.strip())
        self.assertNotIn(self.PASSWORD, result.stdout + result.stderr)

    def test_skips_the_role_without_a_password(self):
        # GitHub passes a secret that isn't set as an empty value.
        for password in (None, ""):
            with self.subTest(password=password):
                result, sent = self.deploy(password)
                self.assertEqual(0, result.returncode, result.stdout + result.stderr)
                self.assertIsNone(sent)

    def test_refuses_a_malformed_password(self):
        for password in ("short", "x" * 40 + "'", "x" * 40 + "\n"):
            with self.subTest(password=password):
                result, sent = self.deploy(password)
                self.assertNotEqual(0, result.returncode)
                self.assertIn("Nothing was deployed", result.stdout)
                self.assertNotIn(password, result.stdout + result.stderr)
                self.assertIsNone(sent)

    def test_a_failure_shows_the_reason_without_the_password(self):
        reason = 'ERROR:  column "type" of relation "project" does not exist'
        result, _ = self.deploy(self.PASSWORD, rc=3, stderr=f"{reason} {self.PASSWORD}")
        self.assertNotEqual(0, result.returncode)
        self.assertIn("The API is deployed and running", result.stdout)
        self.assertIn("of relation", result.stdout)
        self.assertNotIn(self.PASSWORD, result.stdout + result.stderr)

    def test_checks_the_password_first_and_touches_the_role_once_the_api_runs(self):
        self.assertLess(self.names.index(self.CHECK), self.names.index("Create the deploy directories"))
        self.assertGreater(
            self.names.index(self.ROLE),
            self.names.index("Require every service to be running, with the API at this digest"),
        )

    def test_cd_passes_the_secret_to_the_playbook(self):
        workflow = yaml.safe_load((REPO / ".github/workflows/cd.yml").read_text())
        deploy = next(step for step in workflow["jobs"]["deploy"]["steps"] if step.get("name") == "Deploy")
        self.assertEqual(
            "${{ secrets.POSTGRES_GRAFANA_READ_PASSWORD }}", deploy["env"]["POSTGRES_GRAFANA_READ_PASSWORD"]
        )


class TunnelAgentTest(unittest.TestCase):
    """Runs deploy.yml's own tasks for the tunnel's agent, against a stub docker.

    CI's boot job runs the agent itself (.github/scripts/pdc-agent-check.sh).
    """

    SETTINGS = {
        "GCLOUD_PDC_CLUSTER": "prod-sa-east-1",
        "GCLOUD_HOSTED_GRAFANA_ID": "123456",
        "GCLOUD_PDC_SIGNING_TOKEN": "glc_eyJvIjoiMTIzIn0+/=",
    }
    CHECK = "Require usable settings for the tunnel's agent, if there are any"
    AGENT = "Run the agent of the tunnel from Grafana to the database"
    SERVICES = "Require every service to be running, with the API at this digest"

    def setUp(self):
        self.play = yaml.safe_load((ANSIBLE / "deploy.yml").read_text())[0]
        self.names = [task["name"] for task in self.play["tasks"]]

    def task(self, name):
        return dict(self.play["tasks"][self.names.index(name)])

    def deploy(self, settings, rc=0, stderr=""):
        """Runs the agent's two tasks. Returns the result, the agent's environment file with its
        mode, and how Compose was called, the last two None if there's none."""
        with tempfile.TemporaryDirectory() as tmp:
            compose_file = self.play["vars"]["compose_file"]
            Path(tmp, compose_file).write_bytes((REPO / compose_file).read_bytes())
            result = run_tasks(
                tmp,
                self.play,
                [self.task(self.CHECK), self.task(self.AGENT)],
                variables={"deploy_dir": tmp},
                environment=settings,
                rc=rc,
                stderr=stderr,
            )
            written, up = Path(tmp, "pdc-agent.env"), Path(tmp, "up_arguments")
            return (
                result,
                (written.read_text(), written.stat().st_mode & 0o777) if written.exists() else None,
                up.read_text() if up.exists() else None,
            )

    def test_writes_the_settings_and_starts_only_the_agent(self):
        result, written, up = self.deploy(self.SETTINGS)
        self.assertEqual(0, result.returncode, result.stdout + result.stderr)
        text, mode = written
        self.assertEqual(self.SETTINGS, dict(line.split("=", 1) for line in text.splitlines()))
        self.assertEqual(0o600, mode)
        self.assertIn("--profile tunnel", up)
        self.assertIn("--wait ", up)
        self.assertTrue(up.rstrip().endswith("-- pdc-agent"), up)
        self.assertNotIn(self.SETTINGS["GCLOUD_PDC_SIGNING_TOKEN"], result.stdout + result.stderr)

    def test_skips_the_agent_without_all_its_settings(self):
        # GitHub passes a variable or a secret that isn't set as an empty value.
        for missing in ({}, *({**self.SETTINGS, name: ""} for name in self.SETTINGS)):
            with self.subTest(settings=missing):
                result, written, up = self.deploy(missing)
                self.assertEqual(0, result.returncode, result.stdout + result.stderr)
                self.assertIsNone(written)
                self.assertIsNone(up)

    def test_refuses_a_malformed_setting(self):
        for name in self.SETTINGS:
            for malformed in ("glc_with space", "glc_line\nOTHER=1", "glc_line\n", "glc_'quoted'"):
                with self.subTest(name=name, malformed=malformed):
                    result, written, up = self.deploy({**self.SETTINGS, name: malformed})
                    self.assertNotEqual(0, result.returncode)
                    self.assertIn("Nothing was deployed", result.stdout)
                    self.assertNotIn(malformed, result.stdout + result.stderr)
                    self.assertIsNone(written)
                    self.assertIsNone(up)

    def test_a_failure_says_that_the_api_runs(self):
        reason = "container universiteams-pdc-agent-1 exited (1)"
        result, _, _ = self.deploy(self.SETTINGS, rc=1, stderr=reason)
        self.assertNotEqual(0, result.returncode)
        self.assertIn("The API is deployed and running", result.stdout)
        self.assertIn(reason, result.stdout)
        self.assertNotIn(self.SETTINGS["GCLOUD_PDC_SIGNING_TOKEN"], result.stdout + result.stderr)

    def test_checks_the_settings_first_and_starts_the_agent_last(self):
        self.assertLess(self.names.index(self.CHECK), self.names.index("Create the deploy directories"))
        self.assertEqual(self.AGENT, self.names[-1])

    def test_the_rest_of_the_stack_doesn_t_wait_for_the_agent(self):
        start = self.task("Start the stack")["community.docker.docker_compose_v2"]
        self.assertEqual(["observability"], start["profiles"])
        compose = yaml.safe_load((REPO / "docker-compose.prod.yml").read_text())["services"]
        self.assertEqual(["tunnel"], compose["pdc-agent"]["profiles"])
        for service in compose.values():
            self.assertNotIn("pdc-agent", service.get("depends_on", []))

    def test_an_earlier_agent_doesn_t_fail_the_services_check(self):
        digest = f"sha256:{'a' * 64}"
        services = [*self.play["vars"]["expected_services"]]
        for agent in ([], ["running"], ["restarting"], ["exited"]):
            for missing in ([], ["postgres"]):
                with self.subTest(agent=agent, missing=missing), tempfile.TemporaryDirectory() as tmp:
                    containers = [
                        {
                            "Service": service,
                            "State": "exited" if service in missing else "running",
                            "Image": f"ghcr.io/team120/universiteams-api:1.2.3@{digest}",
                        }
                        for service in services
                    ] + [{"Service": "pdc-agent", "State": state, "Image": "grafana/pdc-agent"} for state in agent]
                    result = run_tasks(
                        tmp,
                        self.play,
                        [self.task(self.SERVICES)],
                        variables={"compose": {"containers": containers}, "api_tag": "1.2.3", "api_digest": digest},
                    )
                    self.assertEqual(bool(missing), result.returncode != 0, result.stdout + result.stderr)

    def test_cd_passes_the_settings_to_the_playbook(self):
        workflow = yaml.safe_load((REPO / ".github/workflows/cd.yml").read_text())
        deploy = next(step for step in workflow["jobs"]["deploy"]["steps"] if step.get("name") == "Deploy")
        self.assertEqual(
            {
                "GCLOUD_PDC_CLUSTER": "${{ vars.GCLOUD_PDC_CLUSTER }}",
                "GCLOUD_HOSTED_GRAFANA_ID": "${{ vars.GCLOUD_HOSTED_GRAFANA_ID }}",
                "GCLOUD_PDC_SIGNING_TOKEN": "${{ secrets.GCLOUD_PDC_SIGNING_TOKEN }}",
            },
            {name: value for name, value in deploy["env"].items() if name.startswith("GCLOUD_")},
        )


if __name__ == "__main__":
    unittest.main()
