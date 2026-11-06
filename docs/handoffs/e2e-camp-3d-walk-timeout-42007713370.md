# The Forest camp walk's 3-minute timeout (build-sites run 42007713370)

On 2026-11-05 singularity #1360 (a lainas-list change only) failed
Playwright (pmd-online) on its first attempt:
`home-3d.spec.ts:560 › walks the Forest camp in 3D: J, the house collider
by arrow keys, E at a yard table, a pickup, and back to 2D` ran out of its
180s and ended with `locator.click: Target page, context or browser has
been closed`. The re-run passed. The run tested pmd-online `8c10bcab`
(#1291), so #1290's `software` row was already in.

Nothing here could be measured in a browser. This fleet job has no
Playwright browsers, `config/fleet-e2e-guard.mjs` refuses the config, and
its GitHub token cannot read Actions runs (the API returns 403 for
42007713370), so neither the report nor `e2e-timings.json` was readable.
What follows comes from the error text and the code.

## What the error says

The only `.click()` in that test is the dock's "2D view" button, its last
step. So every assertion before it passed, and the clock ran out during the
click's actionability checks (visible, stable over two animation frames, hit
target). Nothing can intercept that button for long: the 3D view's prompt
and chat chips are `pointer-events: none`, the step-down notice sits bottom
left and never shows on the `software` row, and the story box had closed
two round trips earlier. The test was slow all the way through. It did not
stall in one place.

## Why it is slow, and why the time varies

- CI draws the camp on SwiftShader (`--disable-gpu`). A software rasteriser
  draws as fast as the CPUs allow, so the open camp uses both of
  hub-eu-1's CPUs whatever its rate. That was ~4 fps at Low and ~19 fps on
  the `software` row, measured under `taskset -c 0,1` (doc 67 §9.2).
- Everything else the test does runs on the CPU that is left over: Phaser's
  frames (which `holdUntilBlocked` counts), each key press, each
  `page.evaluate` (~0.8s apiece beside the camp, measured in #1286), the
  Playwright worker, and the server. So the test's length is set by the
  runner's load, not by the game. The test was ~58s locally and roughly
  2.2x that on hub-eu-1, which left ~50s of headroom under 180s. A runner
  that was busier than usual used it all up.

## What changed

| Where | Change |
|---|---|
| `Camp3dScene.pace(fps)` / `paced` | A ceiling on the draw rate below the player's own fps cap (the lower of the two applies), and 0 lifts it. `setLimits` keeps it. It goes through the same `GraphicsFrameCap` as Settings → Video's cap. |
| `__pmdTestApi.camp3d.pace(fps)` (`Camp3dViewComponent`) | The e2e seam. It returns false when no camp is drawing or the camp lost its context. Auto judges none of a paced view's frames: pacing stops `GraphicsAutoRun`, and lifting the pace begins it again as on a fresh view. Otherwise a GPU box would read 2 fps as the device's speed and step its preset down. |
| `home-3d.spec.ts` | `CAMP_PACE_FPS = 2`. The Forest journey paces the camp once frames > 1 and the non-blank screenshot have proved the drawing. It lifts the pace only for the 1s bench, so the annotation stays a real number, and paces again before the click. The Cave Stop, Spring, Snow, Garden, Cliff and Canyon walks pace after their own non-blank check. Phaser's loop runs on its own requestAnimationFrame (`PhaserLoopPark.simulate` swaps its step for `headlessStep` only), so the walker steps at the display's rate. The prompt chip and the canvas's name are still written after each drawn frame, now twice a second. |

Not changed: the 180s `test.setTimeout`, which was neither raised nor
lowered (lowering it needs a CI measurement first). No test was skipped or
quarantined. The player presets are also unchanged.

## Behaviour (decided)

- The pace is a probe hook only. Players get no new setting, and the
  `fpsCaps` choices stay 30 / 60 / none.
- The rate is 2 fps. That is enough for the screenshot, the chip and the
  name to follow within half a second, and it is a small share of the CPU
  even at a quarter-second frame.

## Verification

- `pnpm run test:dir src/app/features/camp-3d`: 26 files, 428 tests, green.
  The new scene spec counts drawn frames under a pace, under a pace above
  the player's cap, across a new cap, and once lifted. The new view specs
  cover Auto ignoring paced frames and probing again after the lift, and
  `pace` refusing after a lost context. With the `autoRun.stop()` removed,
  the Auto spec fails (`low, probed` instead of `high, unprobed`).
- **Owed: the loop the ticket asked for.** Run it from a box with
  browsers, outside a fleet job:
  `cd e2e && CI=1 PMD_E2E_WORKERS=1 taskset -c 0,1 npx playwright test home-3d --grep "Forest camp" --repeat-each=10`.
  Or put the `ci` label on the PR. The step summary's slowest-tests table
  gives the journey's new time on hub-eu-1.
