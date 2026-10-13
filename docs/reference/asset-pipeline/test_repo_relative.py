"""`python3 -m unittest discover -s docs/reference/asset-pipeline` (no dependencies).

The cases mirror `scripts/assets/repo-relative.spec.ts`, plus one that holds
this twin to the copy the game ships: the live stamp's shape, made relative,
must equal `public/asset-attribution/versions.lock.json`.
"""

import json
import pathlib
import unittest

from repo_relative import repo_relative_stamp

SHIPPED = pathlib.Path(__file__).resolve().parents[3] / "public/asset-attribution/versions.lock.json"


class RepoRelativeStamp(unittest.TestCase):
    def test_root_and_paths_under_it_become_relative(self):
        stamp = {
            "root": "/home/someone/pokemon-assets/",
            "report": "/home/someone/pokemon-assets/pipeline/reports/x.json",
            "repos": {"A": {"remote": "git@github.com:a/b.git", "commit": "abc", "dirty": True}},
        }
        self.assertEqual(repo_relative_stamp(stamp), {
            "root": ".",
            "report": "pipeline/reports/x.json",
            "repos": {"A": {"remote": "git@github.com:a/b.git", "commit": "abc", "dirty": True}},
        })

    def test_an_absolute_path_outside_the_root_fails(self):
        for path in ["/tmp/elsewhere", "~/x", "C:\\Users\\x", "D:/x"]:
            with self.subTest(path=path), self.assertRaisesRegex(ValueError, r"\$\.repos\.A\.path"):
                repo_relative_stamp({"root": "/home/someone/pokemon-assets", "repos": {"A": {"path": path}}})

    def test_urls_and_plain_strings_pass(self):
        stamp = {"root": "/r", "u": "https://assets.tahatime.com/x", "s": "//cdn/x", "d": "v0.8.10-dirty"}
        self.assertEqual(repo_relative_stamp(stamp)["u"], "https://assets.tahatime.com/x")
        self.assertEqual(repo_relative_stamp(stamp)["s"], "//cdn/x")

    def test_matches_the_copy_the_game_ships(self):
        shipped = json.loads(SHIPPED.read_text())
        live_shape = dict(shipped, root="/home/someone/pokemon-assets")
        self.assertEqual(repo_relative_stamp(live_shape), shipped)


if __name__ == "__main__":
    unittest.main()
