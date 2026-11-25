# Dungeon spawn tables load on demand (part of #4924)

`features/dungeon/config/dungeon-spawn-tables.generated.ts` (181 KB
minified) is off the boot closure. The generated file, its generator,
`BOOT_JS_BUDGET` and `scripts/boot-js.mjs` are unchanged.

Base: `bc0d7ae4b`.

## Boot closure (`pnpm run build`, `scripts/boot-js.mjs`)

| build | files | raw | gzip | against the 11,776 KB cap |
|---|---|---|---|---|
| before (`bc0d7ae4b`) | 248 | 11,923 KB | 3,078 KB | 147 KB over: build fails |
| after (this branch) | 248 | 11,743 KB | 3,056 KB | 33 KB under: build passes |

After, the closure line reads:

```
[boot-js] Boot closure: 248 files, 11,743 KB raw, 3,056 KB gzip (cap 11,776 KB); all JS 387 files, 17,863 KB.
[boot-js] ngsw.json: 248 boot scripts prefetched, 139 left lazy.
```

The tables are now their own chunk, 185,333 bytes, in `ngsw.json`'s lazy
`scripts` group. That makes them work offline once fetched: the first run's
first floor, or the first time Set Out opens, caches them, and a deploy
fetches them again.

## What changed

- **`DungeonSpawnTablesService`** (`features/dungeon/services/`,
  `providedIn: 'root'`). `load()` runs the one
  `import('../config/dungeon-spawn-tables.generated')` and memoizes it. A
  failed load is not cached, so the next call retries. `tables` is a
  `Signal` that stays null until the load lands. The import sits behind a
  protected `importTables()`, so a spec can make it fail.
- **`DungeonRunService.buildEnemyPool` is async.** It awaits `load()` before
  anything else, the tutorial's and a story run's early answers included,
  so every run kind fetches the chunk. It draws no RNG.
  `dungeon.scene.ts`'s floor build, already async and under the floor
  curtain, awaits it.
- **`wildlifeTiers(dungeonId, tables)`** takes the table as a parameter. Its
  memo is per tables object, then per dungeon id, so a stand-in table
  never reads the real table's cached answers.
- **`gateWildlife(t, source, tables | null)`**: while `tables` is null, a
  dungeon or raid gets the heading, no tiers, and the new
  `set_out.wildlife.loading` line in the note slot (the slot the Pit's
  sentence uses, so no template change). The Pit needs no table.
- **`SetOutDialogComponent`** starts `load()` in its constructor and passes
  `tables()` into its `wildlife` computed. A failed load is reported through
  `crashReports.reportRejection('set-out/spawn-tables')`, and the section is
  then left out rather than stuck on "checking".
- **Copy**: en "Checking which Pokémon live here…", es "Comprobando qué
  Pokémon viven aquí…", ja "ここに住むポケモンを確認中…". The es and ja
  packs had no `set_out.wildlife` block before; this key is its first row.
  `pnpm run i18n:state` recorded the key.
- **Guard**: `dungeon-spawn-tables.service.spec.ts` fails when any non-spec
  file under `src/app` imports the generated module statically (a value
  import or re-export; `import type` is erased). The two exceptions are
  `restaurant.scene.ts` and `restaurant-lobby.ts`, which only the lazy
  Restaurant scene reaches. A second test fails if either of them stops
  importing it, so the allow-list only shrinks.

## Behavior (decided)

- The loading state keeps the dungeon as the section's `key`, so the faces'
  `resource()` starts as soon as the tiers arrive, with no extra
  selection change.
- After a failed load the dialog stays without Local wildlife until it is
  reopened, which runs `load()` again. It does not retry while open.
- A failed load in the floor build rejects the floor build, the same path
  any other failed floor-build step takes. No fallback pool was added.

## Specs

Updated: `dungeon-run.service.spec` (awaits the pool, plus a case where a
stand-in table shows the tutorial and a registry run both call `load()`),
`wildlife-tiers.spec` (tables passed in, plus a case with a stand-in
table), `wildlife.spec` (a loading case) and `set-out-dialog.component.spec`
(the service stubbed, plus a loading → filled case and a failure → reported
and omitted case). No scene spec under `features/dungeon/scenes/**` needed a
change: none of them runs the real `initTurnSystem` pool path.

## Verification

All run from `apps/pmd-online/` on the fleet box, 2026-11-25:

- `pnpm run test:dir src/app/features/dungeon`: 340 files, 4,491 tests passed.
- `pnpm run lint`: passed. The 16 warnings are the existing
  `ngx-ui/no-fixed-type` ones. `pnpm exec eslint --no-cache` over the
  changed files: 0 errors.
- `pnpm run typecheck`: passed (all five projects).
- `pnpm run validate:story-keys`: passed (7,831 keys; its 4,558
  missing-translation warnings were there before).
- `pnpm run i18n:state -- --check`: passed.
- `pnpm run test`: 1,684 files, 31,610 tests passed, 17 skipped.
  `combat-replay.golden.spec.ts` and `src/app/i18n-keys.spec.ts` were run
  again on their own: 30 of 30 passed.
- `pnpm run build`: passed, `scripts/boot-js.mjs` included (closure line
  above).
- E2E: `node ../../scripts/fleet-e2e-bundle.mjs pmd-online`, then
  `npx playwright test tests/dungeon-run.spec.ts tests/gate-event-panel.spec.ts`
  from `e2e/`: 3 of 3 passed in 43.6s, including `dungeon-run`'s @smoke
  test (Tiny Woods floor 1).
- `pnpm run lint:spelling` after this note: passed.
