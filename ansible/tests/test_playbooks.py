"""Tests which playbook installs what on the host.

CD runs only deploy.yml, so a file another playbook installs changes on the host only
when someone runs that playbook by hand. Run with `make ansible-check`: PyYAML comes
with ansible/.venv.
"""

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


if __name__ == "__main__":
    unittest.main()
