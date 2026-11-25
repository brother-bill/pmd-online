# README: running your own copy (server-guards audit P5.2)

`README.md` gains a "Running your own copy" section. It says that our
production services answer only pmd-online.com, and that a fork either builds
the community build or replaces every endpoint setting. The table covers
`googleClientId`, `apiBaseUrl`, `sentryDsn` / `sentryTunnel`, `worldUrl`,
`assetBaseUrl` and `repositoryUrl`: what ours points at, why it fails on
another origin, and what to put instead. The section also covers three
pieces outside the environment files: the CSP (it lives in the superproject's
`deploy/pages/pmd-online/_headers`), TURN credentials (served by api-time) and
the public Nostr signaling relays. It closes with a pointer to
`THIRD_PARTY_NOTICES.md` for the asset licenses.

The source is the superproject's
`guidelines/platform/open-source/server-guards-audit.md` (§5.3, P5.2). The
guards it proposes but that have not landed (P3.1 for the CDN, P4.1 and P1.1
for Sentry) are described as coming, not as in force.

## Behavior (decided)

- **The dev Google client ID stays in `environment.ts`.** The audit leaves
  that optional step to the maintainers. Moving it out would cost more than it
  gains:
  - The owner's `pnpm run dev` sign-in, and the e2e build (it shares the dev
    client through `environment.e2e.ts`), would need a local override file
    that does not exist yet.
  - `environment.spec.ts` pins a non-empty `googleClientId` for dev and e2e.
  - The ID is already in the public history, and a client ID is public by
    design. The guard that matters is P5.1: trimming the dev client's
    authorized origins in the Google Cloud Console.

  The README names the dev client so a fork knows to replace it. If the owner
  wants it gone from the tree, the next step is a gitignored
  `environment.local.ts` behind a `local` configuration in `angular.json`.
- `apiBaseUrl` is in the table even though the audit did not list it: a fork
  that proxies `/api` to our server gets nothing from it, and an empty value
  is how every online feature turns itself off.

## Verification

- `pnpm run lint:spelling`: clean.
- Docs only. No code, spec or build input changed, so the unit suite, the
  typecheck and the e2e suite were not run.
