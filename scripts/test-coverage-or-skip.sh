#!/usr/bin/env bash
# Runs the project's coverage command, but exits 0 (with a printed note)
# if the package has no spec files. Used by per-package `test:coverage`
# scripts so a workspace without tests doesn't fail the whole turbo run.
#
# Usage in package.json:
#     "test:coverage": "bash ../../scripts/test-coverage-or-skip.sh ng test --configuration=coverage"
#
# A package WITH at least one *.spec.ts or *.test.ts under src/ runs the
# command verbatim and propagates its exit code. A package without any specs
# prints a single line and exits 0, so turbo doesn't tear down everyone else.
set -euo pipefail

if [ "$#" -lt 1 ]; then
    echo "test-coverage-or-skip.sh: usage: <command...>" >&2
    exit 2
fi

if find src -type f \( -name '*.spec.ts' -o -name '*.test.ts' \) -print -quit | grep -q .; then
    exec "$@"
else
    pkg=$(node -p 'require("./package.json").name' 2>/dev/null || basename "$PWD")
    echo "[$pkg] No *.spec.ts / *.test.ts files under src/ — skipping coverage."
    exit 0
fi
