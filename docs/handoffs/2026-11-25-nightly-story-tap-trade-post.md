# e2e nightly red: story-tap-advance (phone) and the Trade Post keyboard journey (2026-11-25)

Nightly 45476858159 (singularity 8e27b73, pmd-online 11ef3874d, 2026-11-24)
failed both. Nothing in `story/`, the Trade Post dialog, the dialog service,
the dialog frame, `shell/` or `e2e/helpers/` changed between 11ef3874d and
this branch's base (557e619b0), so both were reproduced on the current main
as they were. **Neither is a game bug; both are test faults.** Nothing here
blocks tonight's deploy.

## story-tap-advance.spec.ts, "phone"

- **Reproduced:** failed every time the file ran alone (2 of 2): `no room to
  tap (margin)`. The first run, with trade-post in the same invocation,
  passed: the canvas had not grown yet when the point was picked (below).
- **Cause (test):** since #1728 (2026-11-22) the town is a portrait fill
  scene. On a phone held upright with touch, the canvas is 390x495, flush
  with the touch deck, and the story box sits at the canvas's foot
  (y 332-493). The page outside the canvas is now the deck under the box,
  which the CDK backdrop covers. `tapPoint` only looked for a band ABOVE the
  box, written for the old 16:9 strip, so it found none. A tap on the deck
  backdrop does read the line on (now asserted).
- **Fix:** `tapPoint` takes the widest band off the canvas and clear of the
  box's rows, above or below it. The desktop case picks the same points as
  before. The phone test waits in the page for the canvas to reach the deck
  (the `ui-scale-probe` condition) before it opens the box, so the point is
  picked on the settled layout. It also asserts the tap lands on the
  backdrop. The test is renamed "phone: a tap outside the canvas, on the
  deck under the box".

## trade-post.spec.ts, "the Trade Post by keyboard"

- **Reproduced:** timed out at 90s with every assertion passed. The trace
  ends inside the final `attachShots`, at the 2560x1440 to 390x844 resize.
  Each keyboard or expect round trip cost ~0.5s on this box (load 11 on a
  4-CPU quota), and the test is a cold boot (~12s) plus ~150 round trips and
  six window resizes. The nightly's `toBeVisible` failure could not be read
  (the fleet token gets 403 on the run), but it fits the same picture: a
  journey with no margin on a slow runner.
- **Cause (test):** one test was carrying a cold boot and a five-counter
  journey inside one 90s budget.
- **Fix:** one `describe`, serial, on one page. `beforeAll` boots the signed-in
  context (with `mirrorAssets`, as `zosma-party` and `dojo-seal` do) and
  opens the Post. Three tests follow: the wallet and a Market buy, a stall
  listing, and a parcel to a friend. Each starts where the last one left
  focus. Each step and assertion is unchanged. The Heal Seed listing's
  quantity and price moved to the `describe`, because the parcel leg's write
  log repeats them. Legs took 18-26s here. No timeout raised, no `test.slow()`.

## Behavior (decided)

- Split into legs rather than `test.slow()`. The project's rule is that a
  spec that cannot finish in 90s is a bug, and a boot belongs outside a
  test's clock. A leg failing skips the legs after it, which is right for a
  journey.
- The story test asserts the deck, not the old strip, as the phone's
  "outside the canvas". That is where #1728 put the thumb, and the owner's
  2026-10-22 rule ("where the thumb rests") still holds there.

## Verification

- Through the fleet e2e guard (one worker, no retries), e2e build of this
  branch: `story-tap-advance.spec.ts` 2 passed, then 2 passed again;
  `trade-post.spec.ts` 3 passed (1.3m), then 3 passed again (1.3m).
- `pnpm run lint` and `pnpm run typecheck` pass. Only e2e spec files
  changed, so no unit folder was touched. `pnpm run test:e2e-config` passes.
