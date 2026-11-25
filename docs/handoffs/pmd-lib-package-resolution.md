# Scripts find the PMD libs by package resolution

Epic 74 (owner approved 2026-11-24): the shared PMD libs will move to their
own repositories, mounted as submodules. Scripts that reached them as
`../../../libs/...` would break the day they move.

## What changed

- `scripts/package-dir.ts` (new): `packageDir(name, import.meta.url,
  { source })` returns the real directory a package is mounted at. It tries
  `require.resolve('<name>/package.json')` first, and on
  `ERR_PACKAGE_PATH_NOT_EXPORTED` walks `require.resolve.paths(name)` (the
  same `node_modules` lookup Node does) for a `package.json` with that
  `name`. `source: true` refuses a package with no `src/`.
- `generate-market-items.ts` and `generate-evolution-edges.ts` write
  `src/*.generated.ts` under `packageDir('@singularity/pmd-contracts')`.
  Each usage header says the table stays in pmd-contracts because api-time
  reads it, and that after the split every item or evolution change is a
  pmd-shared PR plus pointer bumps.
- `validate-dungeon-registry.ts` imports `DEFAULT_BOARD_DUNGEONS` from
  `@singularity/pmd-contracts` (the script resolver maps it to source).
- Every `capture-*.cjs` / `probe-*.cjs` that loaded a lib by path now does
  `require('@singularity/pmd-capture/automation')` or
  `require('@singularity/pmd-contracts')`; their build hints name
  `pnpm exec turbo run build --filter=@singularity/pmd-capture`.
- `i18n-state.spec.ts`: its comment names the contracts spec by package,
  not path. `scripts/README.md` says all of the above in two sentences.
- `scripts/package-dir.spec.ts` (new, 7 tests): a lib symlinked in from
  anywhere, an exported and an unexported `package.json`, a wrong `name`, a
  missing package, a build-only install, this app's own two libs, and a
  guard that none of the scripts above mentions `libs/pmd-shared/pmd-contracts` or
  `libs/pmd-shared/pmd-capture` again.

## Behavior (decided)

- No `./package.json` export was added to either lib. The superproject's
  `library-resolution.test.mjs` and `clean-checkout-resolution.test.mjs`
  hold every export to a `dist/` `types` and `default` pair, so a string
  export would fail them. The fallback lookup needs no lib change.
- The `.cjs` scripts use the package's own export (`dist/`), not
  `packageDir`: that is what they loaded before, now by name.
- Playwright and pngjs are still required by `.pnpm` path in those scripts;
  they are not PMD libs and were out of scope.

## Verified

- `SKIP_CDN=1 pnpm run validate:content`: exit 0 (both `--check`s in sync:
  712 trade rules, 483 evolution edges). Only the CDN HEAD checks skipped.
- `pnpm run generate:market-items` and `generate:evolution-edges` on an
  unchanged tree: `git status` clean in the superproject and the app.
- `pnpm run test:dir scripts`: 76 of 76 before the guard test, and
  `package-dir.spec.ts` 7 of 7 after.
- `pnpm run lint`: exit 0. `tsc --noEmit -p scripts/tsconfig.json`: exit 0.
- Every edited `.cjs` passes `node --check`, and both package requires
  resolve from `scripts/` (with the libs built). No capture was run against
  a live build.
