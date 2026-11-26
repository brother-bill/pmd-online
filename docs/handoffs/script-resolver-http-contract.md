# Script resolver: @singularity/http-contract from source

Follow-up to ticket 4804 (pmd-online is its own install root). The bump
gate (Bump submodule pointers run 45795480266) held `apps/pmd-online` at
a27f8e4 on "content validators (validate:content)":
`Cannot find module …/pmd-contracts/node_modules/@singularity/http-contract/dist/index.js`.
Code: `scripts/ts-extension-resolver.mjs`, `scripts/library-resolution.test.mjs`.

## What changed

- The resolver's `SOURCES` maps `@singularity/http-contract` to
  `libs/kit/http-contract/src/index.ts`, beside pmd-contracts and
  auth-contract (both import it). Its source uses extensionless relative
  imports, which the hook already resolves.
- The header comment lists the three mapped packages, why each must be
  mapped (nothing in this root builds a library dist), and why pmd-capture
  stays compiled.
- Two new tests in `library-resolution.test.mjs`:
  - a static one that walks each mapped library's source and fails when
    it loads, at run time, a workspace package `SOURCES` does not map;
  - a real Node fixture where a mapped library imports a mapped dependency
    whose `dist/` was never built.
  Both fail with the mapping removed.

## Behavior (decided)

- The static test follows Node's type stripping: it skips only a whole
  `import type` / `export type` declaration, because `import { type X }`
  still loads its module (measured on Node 22 under both strip and
  transform modes). A type-only import of an unmapped package therefore
  does not fail it, since it breaks no script.
- The resolver's map is read from its text in the test, not imported,
  because importing the hook would register it in the test process.

## The sweep

With every `libs/**/dist` absent:

- `validate:content` passes (it reads the live CDN; it was reachable).
- A static walk of all 37 resolver-loaded entries in `package.json` plus
  the 15 `scripts/*.spec.ts` files, resolving each run-time import through
  the real hook (355 modules), finds no other unmapped package. The only
  `@singularity/*` packages they reach are pmd-contracts and http-contract.
- Run for real: `validate:market-items`, `validate:evolution-edges`,
  `validate:boot-assets`, `rhythm:validate`, `i18n:state --check`,
  `audit:items`, `audit:sleep-anims`, `audit:move-vfx`,
  `audit:furniture-fit`, `audit:model-scale`, `audit:furniture-projection`,
  `generate:fishing-pools` and `test:dir scripts` (120 specs) all load and
  pass. `audit:sprite-atlases` was stopped after ten minutes of live CDN
  reads; its module graph is in the static walk.
- `@singularity/pmd-capture` is compiled-only on purpose. No
  `package.json` entry loads it. The e2e project reads its source through
  `e2e/tsconfig.json`'s `paths`, so the gate never builds it. Only the
  hand-run `scripts/capture-*.cjs` / `probe-*.cjs` tools `require` its
  dist, and their headers say to run
  `pnpm --filter @singularity/pmd-capture run build` first.

## Found, not fixed (outside this ticket)

- `generate:fishing-pools` and `generate:zone-registry` write a stale
  import path into their generated files (`../../../shared/config/fishing/fishing.config`
  for `./fishing.config`, `./zone-contract` for `../lib/zones/zone-contract`).
  So `generate:zone-registry src/testing/fixtures/zone-manifest.json --check`
  fails "needs regeneration" on `main`. Both generated files were restored.
- `audit:map-collision` dies with `window is not defined`: it loads
  Phaser's ESM build in Node.
- `generate:spawn-tables` needs the uncommitted third-party FAQ text
  (`docs/faq/README.md`). That is by design.
