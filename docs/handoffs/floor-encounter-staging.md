# Floor encounters play the Keeper runner's staging directions

This is the enabler for the five floor-encounter Keeper scenes (the three
mochi-bound, the mouth and the Lost and Found;
`docs/audit/2026-11-20-cutscene-staging.md`, "What it cannot stage"). No
spec carries a direction yet, so every floor encounter plays exactly as it
did before this change.

## What changed

- **`features/dungeon/scenes/floor-staging.ts` (new)** is the ONE executor
  of `KeeperStagingDirection`: `playStagingDirection(host, entry, state)`
  and `endStaging` (the pan's reframe), behind a narrow `StagingHost`
  (`bodies` by id through `keeperBody`, the walk `origin`, `director`,
  `camera`, `reducedMotion`, optional `mayWalk`, `reframe`). The body
  builders live there too: `cutsceneActorBody`, `heroBody`, and
  `liveEntityBody` (a turn-system entity, which never walks).
- To keep the file out of the type-import cycle (the ceiling is 111), the
  contract types are declared in it: `CutsceneActor` and `CutsceneBody`
  are re-exported from `boss-cutscene.ts`, and `KeeperActorId`,
  `KeeperFaceTarget` and `KeeperStagingDirection` are re-exported from
  `keeper-scene.ts`. Every importer is unchanged. `BossEncounterContext`
  and `boss-floor.ts` are untouched.
- **`keeper-scene.ts`**: `sayBeats` builds a `StagingHost` over the boss
  floor (`keeperStagingHost`) and plays through the shared executor.
  `keeper-scene-directions.spec.ts` is unchanged and green.
- **`floor-encounter.ts`**: `floorEncounterLines` became
  `floorEncounterBeats`. It keeps the lines, the staging directions and
  `{ sfx }`, and its doc comment lists what a floor drops. The controller's
  `play` batches consecutive lines into one `say`, as `sayBeats` does. A
  played direction closes the batch. A dropped one does not, so the box
  never blinks for nothing. The input is held across a staged block
  (`holdInput`), and a pan reframes onto the leader at the block's end.
  Every step checks the generation, so a `clear` stops the block, still
  hands the input back, and leaves the camera to the new floor.
- **`dungeon.scene.ts`**: `floorStage` (the leader, the local ally, the
  bound mini-boss by id, a `CutsceneDirector`, Reduce motion from
  `uiSettings`, `followLeader` as the reframe, sfx), `holdInput`, and
  `spawnFloorEncounterActor`, a display actor with a body.
  `declareFloorEncounterAnimations` declares
  `keeperSceneAnimations(def.scene, def.species)` for the sleeper, the
  scene body and the stand-in on the cutscene stage, and adds the Keeper's
  one-shots to the live mini-boss's own load, so nothing loads whole. It
  also preloads the hero's and the Partner's one-shots.
  `sayFloorEncounter` puts `cutsceneActive` back the way it found it, so
  the block's hold survives a box closing.

## Behavior (decided)

- `keeper` is the encounter's body: the live bound enemy for its intro, the
  sleeper or scene actor, and a display stand-in for a freed mini-boss's
  outro. `hero` is the local leader. `partner` is the first ally that is not
  a teammate's ghost, or null, and then its directions are skipped.
- The floor is live, so a `walk` moves only a display-only Keeper
  (`floorMayWalk`). A walk on the live mini-boss, the hero or the Partner is
  skipped. Face, emote, anim and pan still play on them.
- **The outro stand-in spawns only when the resolved outro has a staging
  direction that names the Keeper** (`stagingNames`: it walks, faces,
  emotes, pans or poses the Keeper, or turns someone toward it). The ticket
  also asks that a spec with no directions play exactly as it does today,
  and a stand-in on every freed mini-boss would be a new sprite in every
  outro. It stands at the tile `poll` last saw the enemy on, and walk
  offsets are measured from there. It is taken down after the lines, or
  by `clear`.
- Walk offsets are measured from the Keeper's tile when the block begins:
  the enemy's position for the bound line, the staged tile for a sleeper
  or scene body, the last tile for the stand-in.
- The cast's `enter` and `leave` are dropped on a floor along with black,
  backdrop, prop, cameo, music, white, prompt and pause. There is no cast on
  a floor, so a cast id is off stage.
- `floor-staging.ts` does not spawn anything (the scene does), so it needs
  no `stage-audit` marker.

## Verification

From `apps/pmd-online/`: `pnpm run lint` (0 errors; import cycles 111 of a
ceiling of 111), an uncached `eslint` over `features/dungeon/scenes/` and
`features/story/config/` (0 errors), `pnpm run typecheck` (exit 0),
`pnpm run test:dir src/app/features/dungeon/scenes` (64 files, 676 tests),
and `pnpm run test` (1555 files, 28,344 passed, 17 skipped). The goldens
passed, `combat-replay.golden.spec.ts` included, with no golden file
changed. `pnpm run lint:spelling` ran after this note was written.

New specs: `floor-staging.spec.ts` covers each direction on a fake host,
the walk policy, an off-stage body, Reduce motion and the
`cutsceneBeatDeadlineMs` bound. `floor-encounter.spec.ts` adds the order of
lines and directions, the outro stand-in spawned and removed, no stand-in
without a Keeper direction, the generation guard across `clear` (both mid
stand-in spawn and mid block), the sleeper walking, and a host with no
stage.

## Environment note

The worktree had no generated `@singularity/contracts` Angular client and a
stale `pmd-contracts` dist. Typecheck needed `pnpm run generate:contracts`
from the superproject root, then `pnpm run build` in `libs/contracts`
(after `rm -rf libs/pmd-shared/pmd-contracts/dist` and its turbo build). Both outputs
are gitignored.
