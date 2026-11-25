# pmd-online: DungeonScene becomes a lazy scene fetched under the curtain, warmed at idle (parent #4924)

The boot JS was over its cap. `DungeonScene` was an eager `{ scene: }` entry in
`shell/game-scenes.ts`, so the scene, TurnEngine, boss-floor, the floor and
arena helpers and the scene-only dialogs all loaded with the title screen. The
dungeon is now its own chunk. Every door into it puts the curtain down before
the fetch, and the game host warms the chunk at idle once the player is past
the main menu. `BOOT_JS_BUDGET` and `scripts/boot-js.mjs` are untouched.

## Boot closure, before and after

`pnpm run build`, `scripts/boot-js.mjs`. Both builds are from this branch. The
"before" build has `game-scenes.ts` and `spar-arena-entry.service.ts` put back
to `HEAD`, which restores the eager entry and the one static importer.

| | files | raw | gzip |
|---|---|---|---|
| before | 248 | 11,924 KB (148 KB **over** the 11,776 KB cap) | 3,078 KB |
| after | 262 | 11,425 KB | 2,935 KB |

The after line, quoted:
`[boot-js] Boot closure: 262 files, 11,425 KB raw, 2,935 KB gzip (cap 11,776 KB); all JS 406 files, 17,876 KB.`

93 inputs left the boot closure (512,506 bytes in output). The dungeon's chunk
is 494 KB and lazy. These are the largest inputs that left, as bytes in the
minified output:

| bytes | input |
|---|---|
| 182,968 | `features/dungeon/scenes/dungeon.scene.ts` |
| 91,626 | `features/dungeon/lib/turn-system/turn-engine.ts` |
| 29,224 | `features/dungeon/scenes/boss-floor.ts` |
| 25,739 | `features/dungeon/lib/dungeon-player/dungeon-player.ts` |
| 13,952 | `shared/config/pokemon.config.ts` |
| 11,470 | `dialog-dungeon-generator.component.ts` |
| 9,733 | `expedition-results-dialog.component.ts` |
| 6,564 | `features/dungeon/lib/dungeon-state.ts` |
| 5,677 | `features/dungeon/lib/boss/boss-arena-backdrop.ts` |
| 5,123 | `features/dungeon/scenes/floor-encounter.ts` |

No input joined the boot closure.

## What changed

| File | Change |
|---|---|
| `shell/game-scenes.ts` | `[Scenes.Dungeon]: { load: () => import('../features/dungeon/scenes/dungeon.scene').then(m => m.DungeonScene) }`; the static import is gone |
| `features/multiplayer/services/spar-arena-entry.service.ts` | `instanceof DungeonScene` became `sparArenaFloor(scene)`: a `BaseScene` whose key is `Scenes.Dungeon` and which has an `abortSparArena` function. The import is gone, and so is one of the file's two `pmd/feature-order` suppressions (`eslint-suppressions.json` 2 → 1). A spar start enters through `transitionToLazy` |
| `hub-world.scene.ts` (`changeScene`), `guild-grounds.scene.ts` (the dojo bout), `beach-intro.scene.ts` (the tutorial), `test-api.service.ts` (`startTutorialRun`) | `transitionTo(Scenes.Dungeon)` → `transitionToLazy(Scenes.Dungeon)` |
| `features/dungeon/lib/turn-system/index.ts` | `TurnEngine` is re-exported as a type only. `dungeon.scene.ts` imports the class from `./turn-engine` directly. See "Behavior (decided)" |
| `core/scenes/scene-catalog.ts` | `prefetch(key)`. It asks a lazy source once per key, shares that answer with later calls, never rejects, and does nothing for a bundled or unknown key |
| **new** `shell/phaser-game/dungeon-warmup.ts`, **new** `when-idle.ts` | `warmDungeonAtIdle`: once the current scene is past the front door, `prefetch(Scenes.Dungeon)` runs at idle. `whenIdle` is `requestIdleCallback` with a `timeout`, or a plain timer where the browser has none (Safari) |
| `shell/phaser-game/phaser-game.component.ts` | Starts the warm-up in its constructor and cancels it in `ngOnDestroy` |
| `shared/config/balance.config.ts` | `sceneLoading.prefetchIdleTimeoutMs` (4 s) |
| `core/services/scene/scene-loading.service.ts` | `BeginLoading.retry` also takes `null`, which withdraws a Retry the curtain already holds for that target |
| `core/scenes/base/base.scene.ts` | `beginCurtain` passes `retry: null` for the dungeon (it passed `undefined` before) |
| Specs | new `scene-catalog.spec.ts`; new `dungeon-warmup.spec.ts` (with `whenIdle`'s timer fallback); `game-scenes.spec.ts` (`isLazy(Scenes.Dungeon)`, nothing outside the chunk imports `dungeon.scene.ts` by value, the barrel exports TurnEngine as a type only); `scene-loading-paths.spec.ts` (`HANDOFFS` counts, and two Square → Dungeon tests: the curtain is down before the fetch and the dungeon's own curtain has no Retry; a failed chunk offers Retry, which fetches again); `scene-loading.service.spec.ts` (`retry: null`); `spar-arena-entry.service.spec.ts` (the key and shape guard, `transitionToLazy`); `beach-intro.scene.spec.ts` |

## Behavior (decided)

- **The warm-up starts past the front door, not at the first `world` scene.**
  The brief said "after the first WORLD scene becomes current". A new player
  goes main menu → quiz → beach → tutorial, and neither the quiz nor the beach
  is `world` in `SCENE_REGISTRY`. A strict `WORLD_SCENES` check would therefore
  warm the chunk only after the tutorial's door had already fetched it, which
  defeats the purpose the brief gives. The trigger is the first scene that is
  not Boot, Preloader, Intro, Title or MainMenu, so the title screen and main
  menu still never share the network with the fetch.
- **The pre-fetch curtain's Retry is withdrawn at the handoff.** With a lazy
  door, `SceneLoadingService.begin` merges the handoff's curtain into the
  door's curtain for the same target. It kept `canRetry` and the door's retry
  function, so a dungeon whose `create` stalled would have offered Retry, and
  Retry would have re-entered the dungeon from the square: a second run start.
  `retry: null` withdraws it. The dungeon's own curtain has no Retry again,
  as the brief requires. The curtain before the fetch still has Retry, which is
  safe because no floor has been built.
- **TurnEngine needed a second change.** With only the scene lazy, TurnEngine
  stayed on the boot path. esbuild puts a file in a chunk by static
  reachability, whatever tree-shaking later keeps. The dungeon HUD (mounted at
  boot) imports the turn-system barrel, and the barrel re-exported the
  `TurnEngine` class. It is a type export now; a spec guards it.
- **The idle fallback timeout is 4 s** (`BALANCE.sceneLoading.prefetchIdleTimeoutMs`).
  The cold open on the beach is far longer than that.
- **Offline:** the chunk is in the lazy `scripts` service-worker group, like
  every lazy chunk. The warm-up or the first entry caches it, and an update
  fetches it again. A device that never fetched it and enters offline gets the
  curtain's Retry and Main menu.

## Verification

- `pnpm run test:dir` over `src/app/core/scenes`, `src/app/core`,
  `src/app/shell`, `src/app/features/multiplayer/services` and the beach
  intro: all green.
- `pnpm run lint`: exit 0 (142 warnings, all `no-fixed-type`, already there).
  The import-cycle check reports none at run time, with type-only cycles at
  the ceiling (111).
- `pnpm exec eslint . --no-cache --quiet`: exit 0. It ran because the barrel's
  exports changed.
- `pnpm run typecheck`: exit 0.
- `pnpm run test`: exit 0. 1685 files, 31,615 passed and 17 skipped.
- `pnpm run build`: exit 0, boot-js passes (the line is quoted above).
- E2E: `node ../../scripts/fleet-e2e-bundle.mjs pmd-online`, then
  `npx playwright test tests/dungeon-run.spec.ts tests/tutorial-rescue.spec.ts tests/move-vfx-and-floor-card.spec.ts`.
  All 4 tests passed in 2.0 minutes, including the `@smoke` Tiny Woods run and
  the tutorial's beach → dungeon door.
- `pnpm run lint:spelling`: clean after this note was written.

## Handoff

The work is committed on `fleet/job-7035`, and `git status --porcelain` is
empty after the commit.
