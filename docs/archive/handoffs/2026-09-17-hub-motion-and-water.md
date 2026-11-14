# Hub movement and stationary river shimmer — job 733

Read first: `2026-09-15-districts-and-west.md`, the #108 / job-608 clock
handoff in commit `f0bc81a`, and the below-5-fps follow-up `6686cb5`.
Both clock fixes are already on this branch. The district camera already
sets `fixedStep = false`; neither earlier regression was reintroduced.

## What reproduced

One Chromium/SwiftShader instance, local `ng serve`, `?debug`, using
`__pmdTestApi.cameraSample()` and `frameStats()`, inspecting the same
camera/physics settings exposed by `tuneCamera()`. Diagnostics used direct Chrome DevTools Protocol, not Playwright.
The app renders at 1920×1080; this software renderer manages about 8–9 fps.

A 60-frame live walk with the original river visible averaged 115.66 ms per
frame (50 samples after warmup), with simulation/wall time ratio 1.012.
Hiding the river averaged 110.00 ms, ratio 0.992. That small, noisy difference
is not evidence that water alone caused the movement regression. With the
player collider disabled for isolation, displacement agreed with velocity ×
delta within 6e-14 world pixels. No unexplained open-ground freeze reproduced.
With collision enabled, corrections changed a frame's displacement by up to
19.47 world pixels relative to velocity × delta.

A controlled replay through the **real Phaser game**, sampling the same camera
hook after each rendered step, makes the collision fault repeatable:

- Reset the sprite's Arcade body to `(480, 350)` in Pokémon Square, hold left
  at 160 px/s, feed twelve 317 ms game steps. The wall is x=416…432; the
  16px walker must stop at sprite x=440.
- **Before:** x=440 on the first frame, then x=392 on the second: a 48px
  jump through the wall (192px at the hub's ×4 camera zoom).
- **After:** x=440 on all twelve frames. No penetration or corrective snap.

For the comparison, the before path uses Arcade's original `world.update`
listener and the after path uses `stepDistrictPhysics`; all art, colliders,
input, renderer and camera settings are identical. These are deliberately
controlled frame intervals, not a claim that the browser sustained that rate.

A second replay disables the collider and checks free movement at 144Hz,
60Hz, 33ms, 148ms and 317ms intervals. Before and after both advance by
1.111111, 2.666667, 5.28, 23.68 and 50.72 world px respectively; maximum
after error is 1.2e-12 px. Re-enabling the old fixed 60Hz physics at 144Hz
reproduces **15 stationary frames out of 24**, with 2.666667px jumps on
moving frames. The new path has **zero stationary frames** and consumes the
entire frame without carrying a fixed-step remainder.

## Changes and limits

`installDistrictPhysics` replaces the automatic physics listener once per
visit, before player input's existing update listener. Long frames are split
into at most 16.667ms collision steps (4px at running speed). Only the first
step syncs bodies from sprites; subsequent `world.step` calls preserve
`prevFrame`, so the existing postupdate publishes the entire displacement
once before camera rendering. Shutdown removes the listener. Paused physics
stays paused, including a pause caused by a collision callback.

This addresses the measured collision snap after the real-time clock fix.
It does not turn a software renderer into a smooth 60fps renderer, and the
measurements do not establish that every possible GPU/main-thread stall has
been fixed. Open-ground movement was already correct in this reproduction.
The existing clock spike guard and camera follow settings are preserved.

## Water before and after

Before: the cropped river texture advanced one pixel every 125ms (8px/s),
under a WebGL bitmap mask. Its glints physically translated downstream.

After: a cached, pre-masked 12-frame atlas fades the painting's actual glints
in place at 6fps. The base cyan stays unchanged; patches use different phases.
No gameplay RNG, runtime texture upload, tile offset or bitmap mask is needed.
The river stays at `(47, 1)`, size `225×702`; the bridge remains at depth 3,
above water at depth 2. Reduced motion leaves the original painting alone.
Failed pixel fetches still leave the complete original painting visible.

Measured from the generated atlas over the shipped CDN painting:

- 14,608 opaque water pixels in each frame, matching the old mask.
- 2,338 RGB pixel changes summed across frames 1–11 relative to frame 0.
- **Zero** alpha/mask changes; **zero** changed pixels outside the water.
- Position and texture coordinates do not translate. Visual inspection keeps
  the painted bank, bridge shadow and glints aligned with the source art.

## Verification

Unit regressions cover full-frame displacement, thin-wall collision,
pause/shutdown, stationary glints, excluded shoreline and seamless cycling.
The existing river e2e assertion now expects frame changes at fixed coordinates
instead of sliding tile offsets. E2E execution is left to deploy CI, as required
for this fleet job; no Playwright suite was run here.

Checks run on the implementation:

- `pnpm exec eslint .`: exit 0, no diagnostics.
- `pnpm exec tsc --noEmit -p <config>`: exit 0 for `tsconfig.app.json`,
  `tsconfig.spec.json`, `tsconfig.editor.json`, `scripts/tsconfig.json` and
  `e2e/tsconfig.json`, no diagnostics.
- The unrestricted `pnpm run test` exhausted available threads
  (`pthread_create: Resource temporarily unavailable`, worker termination
  timeouts). No timeout, retry or assertion was relaxed.
- Full suite with `pnpm run test --runner-config=/tmp/pmd-vitest.config.mjs`,
  where the temporary config exports `{ test: { maxWorkers: 2 } }`:
  **271 files passed / 1 failed; 3,427 tests passed / 2 failed.** The failures
  are both in `party-session-emote.spec.ts`, reading `rooms[0].peerId` and
  `rooms[0].actions` from an empty mock room list. All new regressions and the
  combat goldens pass. This is not a fully green unit suite.
- Baseline confirmation: archived untouched `e8159f8` into a temporary sibling
  directory, linked the same installed dependencies, and ran its **full**
  suite with the same two-worker config. Result: **269 files passed / 1 failed;
  3,420 tests passed / 2 failed**, with the identical two party-emote failures
  and stack locations. Those files are unchanged by this patch. Their mock
  setup needs a separate follow-up; it is not being skipped or weakened here.
