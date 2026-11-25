# Nightly 45476858159: camp-3d-default, walker-wall-clearance (forest), home-3d room click walk

Fleet job 6988, 2026-11-25. The nightly on singularity 8e27b73 (pmd-online
11ef3874) failed these three tests. I reproduced each one on main 557e619b0
through the fleet e2e guard and checked whether the game or the test was at
fault. I could not read the nightly's own log (gh returns 403 for the run),
so each cause below comes from a local reproduction.

## Per test

| Test | On main before this branch | Cause | Fix |
|---|---|---|---|
| `home-3d.spec.ts:1779` room click walk | Failed every run: the second click stopped 7 to 10 px off its cell | **Game bug.** The click walk swings back and forth around its spot and stops wherever it is when the stuck timer fires | `HubWorldPlayer` steers from the live body position, sizes the steer to one physics step, and shortens the step that would overshoot (below) |
| `walker-wall-clearance.spec.ts:63` forest | Failed every run: the arrival wait timed out at 60s | **Test bug.** #4842 made `camp3d.walkerClearance()` async (its probe moved into a lazy chunk). The wait read `.house` off the Promise, so the check never came true. Garden and spring are the same, and in the nightly they were among the tests that did not run | The wait awaits the probe |
| `camp-3d-default.spec.ts:80` | Passed: 6 of 6 alone, 8 of 8 after `boss-arena-ambience` and `bubble-ink-centre`, and 1 of 1 at the nightly's own commit 11ef3874 | **Test timing.** The curtain waits for the house model for at most `HOME_3D_WALK.firstFrameSettleMs` (2.5s), then lifts anyway. The game does that on purpose, so a slow line never keeps the curtain down. The CDN's first fetch on a CI runner can run past 2.5s. Reproduced: with the house `.glb` held for 4s, the test fails with `houseHeld: true` | One arrival runs first and lets its house model finish loading. Then the walk home. The timed arrival is a fresh view: it fetches the model again, from the worker's disk mirror, rebuilds it, and must still hold the curtain until the house stands. With the same 4s delay on each file's first fetch, it passes |

## The click walk (game)

The trail of the "two cells left" click, one sample per animation frame:
`(54,62) (45,65) (36,67) (27,70) (18,73) (14,74) (20,72) (29,69) (34,68)
(29,70) (18,73) (14,74) (20,72)`. The route's goal was (24,71). The walker
went past it, came back past it the other way, and stopped as `stuck`.

There were two reasons, both in `HubWorldPlayer.update`:

1. **A stale position.** Arcade moves the body on the scene's `update`,
   before the player's listener runs, and writes it back to the sprite only
   on `postupdate`. `steer` was handed `sprite.x/y`, which was a whole
   frame's walk behind the body.
2. **A step sized by the wrong frame.** The velocity set in `update` is
   spent by the NEXT frame's physics, in however many fixed 1/60 s steps
   that frame holds. On a slow or uneven frame rate (SwiftShader under the 3D
   room, a weak device, or a 120 Hz screen the other way round), the last
   step overshot by up to a frame's walk.

What changed:

- `steer` gets the live position: the sprite plus the body's travel since
  the frame began (`livePosition`).
- `steer`'s step is one physics step (`physicsStepMs`: 1000 / `world.fps`
  under `fixedStep`; the frame's delta otherwise, and in specs).
- After each `worldstep`, while the velocity is the click walk's, a step that
  would carry the walker past `WalkerSteer.aim` (the corner or end it is
  walking at, new on `ClickWalk`, read-only) is shortened to land on it
  (`clampSteerStep`). A key or stick velocity is never touched.

This is every click walk on an outdoor map (the square, the districts, the
camp in 2D and 3D, the room), not only the room's. Unit specs:
`HubWorldPlayer.spec.ts` (live position and one-step sizing, the step clamp,
no clamp short of the aim or under a key) and `click-walk.spec.ts` (`aim`).

The e2e test now checks each click against its cell's center
(`cellToWorld(ROOM_ORIGIN, …)`, within 3 px) and no longer against the first
click's stop. The old check only passed on main because the first walk also
overshot (it stopped at y 62, with its cell's center at 72).

## Behavior (decided)

- The game's 2.5s cap on the camp curtain is unchanged. On a slow line the
  curtain still lifts onto a camp whose house model has not arrived yet; the
  model's 2D stand-in is never shown in its place, and the house appears when
  the model lands. This is not a deploy blocker. The test now leaves CDN
  latency out of the timed window rather than asserting something the game
  does not promise.
- The click-walk fix is in the shared walker, not a room-only patch, because
  the same overshoot happens on every map at a low or uneven frame rate.

## Verification

- e2e through the fleet guard, the e2e bundle built with this branch's
  `src/`: `home-3d.spec.ts` 17 of 17, twice (5.4 and 5.3 min);
  `camp-3d-default.spec.ts` 6 of 6, twice; `walker-wall-clearance.spec.ts`
  4 of 4, twice.
- `pnpm run lint` (exit 0), `pnpm run typecheck` (exit 0).
- `pnpm run test:dir src/app/core/scenes src/app/features/town/scenes/district src/app/features/home/scenes`:
  124 files, 3605 passed.
- `pnpm run test` (the full suite): 1672 files, 31468 passed, 17 skipped, exit 0.

## Notes

- The 2D camp's model prefetch (`Camp3dWalkHostComponent`) asks for the tier
  the graphics store names before any 3D view has run (`desktop` in the e2e
  build). Under SwiftShader the view then loads `phone`, so the prefetch is
  wasted on a software rasterizer. That is a small cost, out of this ticket's
  scope.
