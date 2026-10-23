#!/bin/sh
# Playwright's `executablePath` for a browser in a network-matrix topology
# (`topology.ts`): run the real Chromium inside the peer's network namespace.
# PMD_NETNS_PID is the process holding that namespace, PMD_NETNS_CHROMIUM the
# browser binary Playwright would have started; both come from the launch's env.
exec nsenter -t "$PMD_NETNS_PID" -U -n --preserve-credentials -- "$PMD_NETNS_CHROMIUM" "$@"
