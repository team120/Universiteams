"""Tests for .github/scripts/e2e-shard.sh, which picks the E2E suites of one CI shard.

Run with: python3 -m unittest discover -s .github/scripts/tests
"""

import subprocess
import unittest
from pathlib import Path

SCRIPT = Path(__file__).resolve().parents[1] / "e2e-shard.sh"

# As `jest --listTests` prints them in the container: absolute, and in no set order.
SUITES = [
    f"/home/node/app/test/{name}.e2e-spec.ts"
    for name in [
        "user/user",
        "app",
        "project/project.enrollment",
        "auth/auth",
        "comment/comment",
        "seed/seed",
        "post/post",
    ]
]


def run(*args, stdin=""):
    return subprocess.run(
        ["bash", str(SCRIPT), *map(str, args)], input=stdin, capture_output=True, text=True
    )


def shard(index, total, suites=SUITES):
    result = run(index, total, stdin="".join(f"{s}\n" for s in suites))
    if result.returncode != 0:
        raise AssertionError(f"exit {result.returncode}: {result.stderr}")
    return result.stdout.splitlines()


class E2EShardTest(unittest.TestCase):
    def test_every_suite_lands_in_exactly_one_shard(self):
        for total in range(1, len(SUITES) + 1):
            with self.subTest(total=total):
                shards = [shard(i, total) for i in range(1, total + 1)]
                picked = [suite for s in shards for suite in s]
                self.assertEqual(sorted(picked), sorted(SUITES))
                self.assertEqual(len(picked), len(set(picked)))

    def test_shard_takes_every_nth_suite_of_the_sorted_list(self):
        ordered = sorted(SUITES)
        self.assertEqual(shard(1, 3), ordered[0::3])
        self.assertEqual(shard(2, 3), ordered[1::3])
        self.assertEqual(shard(3, 3), ordered[2::3])

    def test_input_order_does_not_change_the_shards(self):
        self.assertEqual(shard(2, 3, list(reversed(SUITES))), shard(2, 3))

    def test_one_shard_runs_everything(self):
        self.assertEqual(shard(1, 1), sorted(SUITES))

    def test_blank_lines_and_crlf_are_ignored(self):
        stdin = "\r\n".join(SUITES) + "\r\n\n  \n"
        result = run(1, 1, stdin=stdin)
        self.assertEqual(result.returncode, 0, result.stderr)
        self.assertEqual(result.stdout.splitlines(), sorted(SUITES))

    def test_duplicate_lines_count_once(self):
        self.assertEqual(shard(1, 1, SUITES + SUITES[:2]), sorted(SUITES))

    def test_empty_shard_fails(self):
        result = run(len(SUITES) + 1, len(SUITES) + 1, stdin="\n".join(SUITES))
        self.assertNotEqual(result.returncode, 0)
        self.assertEqual(result.stdout, "")

    def test_no_suites_fails(self):
        result = run(1, 1, stdin="")
        self.assertNotEqual(result.returncode, 0)
        self.assertEqual(result.stdout, "")

    def test_a_line_that_is_not_a_suite_fails(self):
        result = run(1, 1, stdin="\n".join(SUITES + ["npm warn something"]))
        self.assertNotEqual(result.returncode, 0)
        self.assertEqual(result.stdout, "")

    def test_bad_arguments_fail(self):
        bad = [(), (1,), (0, 2), (3, 2), ("a", 2), (1, "b"), (-1, 2), (1, 2, 3), ("01", 2), (1, "08")]
        for args in bad:
            with self.subTest(args=args):
                result = run(*args, stdin="\n".join(SUITES))
                self.assertEqual(result.returncode, 2)
                self.assertEqual(result.stdout, "")


if __name__ == "__main__":
    unittest.main()
