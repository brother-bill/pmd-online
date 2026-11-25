# pmd-online declares `@singularity/auth-contract`

Step 1 of 3, owner approved 2026-11-25. `core/services/auth/pmd-auth-api.ts`
has imported `getCurrentUser`, `logout`, `refreshToken`, `TokenPair` and
`UserPublic` from `@singularity/auth-contract` since #1821, but
`package.json` never declared it. ngx-auth lists it only as a peer and does
not re-export those names. Singularity's `scripts/turbo-task-graph.test.mjs`
("a package declares every workspace package it imports, so ^build can order
it") fails on that.

## What changed

- `package.json`, `dependencies`: `"@singularity/auth-contract": "workspace:*"`,
  just before `@singularity/ngx-auth`.

## Behavior (decided)

- No lockfile and no superproject pointer in this PR, as the brief asks. The
  operator lands both in one singularity commit right after this merges:
  in `pnpm-lock.yaml`, `importers: apps/pmd-online: dependencies:`, just
  before `'@singularity/ngx-auth':`

  ```yaml
        '@singularity/auth-contract':
          specifier: workspace:*
          version: link:../../libs/auth-contract
  ```

  then the `apps/pmd-online` pointer moves to this PR's merge commit.

## Verified (with that lockfile entry added in the worktree, then reverted)

- Superproject root: `pnpm install --frozen-lockfile --offline` passed, and
  `node --test --test-name-pattern='declares every workspace package'
  scripts/turbo-task-graph.test.mjs` passed (1/1).
- `apps/pmd-online`: `pnpm run lint` passed and `pnpm run typecheck` passed.
  Typecheck in a fresh worktree first needs
  `pnpm exec turbo run build --filter='@singularity/pmd-online^...'` from the
  root (pmd-capture and http-contract have no build receipt until then).
- Without the lockfile entry, `pnpm install --frozen-lockfile` from the root
  fails until the operator's singularity commit lands, which is why the two
  go in together.
