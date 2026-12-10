"""Tests which playbook installs what on the host.

CD runs only deploy.yml, so a file another playbook installs changes on the host only
when someone runs that playbook by hand. Run with `make ansible-check`: PyYAML comes
with ansible/.venv.
"""

import unittest
from pathlib import Path

import yaml

ANSIBLE = Path(__file__).resolve().parent.parent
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


if __name__ == "__main__":
    unittest.main()
