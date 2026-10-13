"""Repo-relative CDN provenance stamp, for the asset pipeline's upload.

The pipeline stamps `staging/meta/versions.lock.json` with `root` set to the
operator's absolute checkout path, which names a home folder, and the CDN
serves that file publicly. This is the Python twin of the game repo's
`scripts/assets/repo-relative.ts`, so the uploaded stamp and the copy in the
game's `public/asset-attribution/` come out identical: `root` becomes "." and
any path under it loses the prefix. Every other field (remotes, commits,
dirty flags) is kept exactly as given.

Any OTHER absolute path is an error rather than a silent pass, so a new field
in the stamp cannot carry one onto the CDN unnoticed.

Drop this file into `pipeline/bin/` beside `snapshot.py`; README.md in this
folder says where to call it. As a filter it reads a stamp on stdin and writes
the relative stamp on stdout:

    python3 pipeline/bin/repo_relative.py < pipeline/versions.lock.json \
        > pipeline/staging/meta/versions.lock.json
"""

import json
import re
import sys

# A filesystem path no reader of a public file should see: POSIX, `~`, or a drive letter.
ABSOLUTE_PATH = re.compile(r"^(?:/(?!/)|~/|[A-Za-z]:[\\/])")


def repo_relative_stamp(stamp):
    root = stamp.get("root") if isinstance(stamp, dict) else None
    prefix = re.sub(r"[\\/]+$", "", root) if isinstance(root, str) else None

    def relative(value, at):
        if isinstance(value, str):
            if prefix is not None and re.sub(r"[\\/]+$", "", value) == prefix:
                return "."
            if prefix is not None and (value.startswith(prefix + "/") or value.startswith(prefix + "\\")):
                return value[len(prefix) + 1:]
            if ABSOLUTE_PATH.match(value):
                raise ValueError(f"Absolute path outside the stamp root at {at}: {value}")
            return value
        if isinstance(value, list):
            return [relative(item, f"{at}[{index}]") for index, item in enumerate(value)]
        if isinstance(value, dict):
            return {key: relative(item, f"{at}.{key}") for key, item in value.items()}
        return value

    return relative(stamp, "$")


def dumps(stamp):
    """The stamp as the pipeline writes it: two-space indent, UTF-8, trailing newline."""
    return json.dumps(stamp, indent=2, ensure_ascii=False) + "\n"


if __name__ == "__main__":
    sys.stdout.write(dumps(repo_relative_stamp(json.load(sys.stdin))))
