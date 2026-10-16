# Boss floor out of DungeonScene: `BossFloor` in `boss-floor.ts` (fleet job 3517)

PR description for the branch `fleet/job-3517`.

## Why

`dungeon.scene.ts` was 12,427 lines. The boss floor was the largest
self-contained block in it, and the specs reached its privates by name on
the scene. This moves that block into a controller the scene owns, the
pattern `host-strike.ts`, `expedition-settlement.ts` and `graypatch-room.ts`
already follow. The scene is now 11,105 lines; `boss-floor.ts` is 1,654.

## What changed

**A pure move.** No await, RNG draw or save write changes order.
`combat-replay.golden.spec.ts` and `boss-scene-framing.spec.ts` pass with no
`UPDATE_GOLDENS`, and the tree stays clean after running them.

**What moved (42 methods):**

- **Floor build:** `enterBossFloor`, `spawnBosses`, `armBossScript`,
  `runBossScript`, `showBossIntro`.
- **Visit decision:** `decideBossVisit`, `isStoryGuardianRun`,
  `supportsBossPartyChoices`, `bossEncounterFor`.
- **Cutscene and camera:** `buildBossCutsceneCtx`, the formation and flank
  helpers, and every `bossScene*` framing method.
- **Cinematics and the party vote:** `runBossIntroCinematic`,
  `runBossOutroCinematic`, `bossPartyChoice`, `passBossWithoutFight`,
  `commitBossPass`, `waitForBossReaders`.
- **Settle and story:** `settleBossFormation`, `frameHeroSlot`,
  `placeGoldenChest`, `raiseBossFloorMoment`, `recordBossStoryBeat`.
- **Rewards:** `maybeClaimRaidReward`, `maybeRecruitBoss`,
  `handlePitBossVictory`, plus `prizeRun` and `registerText`, which only
  these use.

The boss-only state moved with them: the camera hold, the stand-ins, the
box measurements, the bossScript thresholds, the story beat, the visit, the
vote's abort controller, the pass flag and the encounter state.

**How the scene owns it.** A lazy private `bossFloor` getter builds the
controller over `DungeonScene.bossFloorHost(scene)`, a host object of live
getters and setters. The builder is static, so its getters read the scene's
private fields without aliasing `this` (`no-this-alias` is on, and the app
has no eslint-disable comments). Because the getter is lazy, a spec
stand-in made with `Object.create(DungeonScene.prototype)` gets a real
controller over its own fields. `onShutdown` calls `abortChoice()` and
`shutdown()` where its boss teardown used to sit, and `onPreload`'s three
resets are `beginRun()`.

**What stays in the scene:** the arena and the other state the rest of the
floor reads (`bossArena`, `bossBackdrop`, `bossIntroDone`, `bossCarry`,
`bossIntroActive`, `cutsceneActive`), and the shared helpers
(`spawnCutsceneActor`, `preloadCutscenePortraits`, `resyncPlayerGrid`,
`buildDungeonStoryScript`, `raiseDungeonMoment`, the graypatch).

**Supporting changes:** `STORY_DIALOG_BACKDROP` moved to
`story-dialog-backdrop.ts`, so the scene and the controller share one copy.
`dungeon-stage-diagnostics` reads the camera hold from
`scene.bossFloor?.bossScene`.

## The specs followed the code

- co-op-cutscene-control, boss-encounter-wiring, articuno-encounter,
  boss-spawn-lifecycle, boss-recruit-roll-wiring, dungeon-story-moments,
  run-entrants-wiring, debug-tools-gate and dungeon-stage-diagnostics now
  reach the moved methods and state on the controller.
- In `boss-arena-ambience`, a plain context object plays the whole host.
- `acquisition-cap.spec.ts` reads the scene and `boss-floor.ts` together.
  It still counts 4 `addToRoster` writes, and the raid-claim slice keys on
  `async maybeClaimRaidReward(`.
- `first-clear-cap`, `save-write-failures`, `coop-allies-wiring` and
  `dojo-writes-nothing` read code that did not move; they pass unchanged.
- The mew, moltres, lugia and boss-cutscene specs drive the cutscene
  context rather than the scene, and needed no change.

## Behaviour (decided)

- **The host interface is wide (about 70 members), not narrow.**
  `enterBossFloor` really rebuilds the floor: renderer, backdrop, state
  managers, spawn and turn system. A narrower host would have meant
  restructuring that work, which a pure move rules out. The members are
  grouped by role (services, floor state, scene machinery) and documented.
- **The moved methods and fields keep their scene names** (`bossScene`,
  `bossVisit`, …), so the diff reads as a move.

## Verification

From `apps/pmd-online`, on 2026-10-16:

- `pnpm run lint`: passes. `eslint --no-cache` also passes on every
  touched file and on `test-api.service.ts`.
- `pnpm run typecheck`: passes with `NODE_OPTIONS=--max-old-space-size=6144`.
  Without it the spec project runs out of memory at this box's default
  2 GiB heap. That is true on `main` too (about 3.07 GB needed there, 3.22 GB
  here).
- `pnpm run test:dir src/app/core/scenes/dungeon`: 46 files, 405 tests pass.
- `pnpm run test`: 993 files, 15,247 tests pass.
- No Playwright or e2e was run, per the brief.

## Next seam

The missions block: `loadActiveMissions` through `findFreeMissionTile`,
about `dungeon.scene.ts:9589–10290` now (it was :9763–10500). It holds
mission loading, objective staging, the outlaw, client and escort spawns,
the spawn helpers, and the claim and completion settlement. Not done here.

## Questions for the owner

None.

## Follow-up proposal

Give the `typecheck` script a heap flag, as `lint` already has. The spec
project needs about 3.1 GB, so it runs out of memory on `main` on any box
with a 2 GiB default heap.
