# Base camp: e2e journey for the bigger yard and a yard purchase (#4606, on-screen check)

Fleet job 6668, 2026-11-22. Built on the 7×7 default yard
(`yard-default-7x7.md`), the purchase at Persian's counter
(`yard-upgrade-purchase.md`) and the 3D camp's 15×15 flat yard
(`yard-3d-largest.md`).

## What changed

- **One new test in `e2e/tests/home-3d.spec.ts`**, folded into the file's
  serial run on the shared page: no new file, no cold boot, no
  `test.setTimeout`. It walks one journey:
  1. It arranges through `__pmdTestApi.arrange`, with the loop asleep: the
     Forest, tier 1 (the cabin deed), the Ring yard's price earned and then
     banked through the bank's own Deposit, and a well and a pot in the bag.
  2. On the plot it checks that the yard is 7×7, with the door on its
     middle cell.
  3. It places a 2×2 well at (0, 5) and a pot through the editor's store.
     The well's four cells are solid, and all twelve cells round it (corners
     and off-grid ground included) are walkable from the walker, judged
     against the colliders the live plot built.
  4. In the 3D camp (J), the yard is 7×7 with both pieces. It captures the
     camp at 2560×1440 and at 390×844.
  5. It takes the road home and opens Persian's counter through the square's
     real station handler. At both sizes the outline preview is in the
     viewport before buying, with its "Now" and "After" lines, and it
     captures the counter at each size. It clicks Buy and checks for
     Persian's line and an empty vault.
  6. Back on the plot the yard is 9×9 round the same door, its origin one
     cell up and left, and the well's ring is still open.
  7. In 3D the yard is 9×9, every piece is one cell right and down, and
     every piece's plot spot (origin plus cell) equals its spot before. It
     captures the camp at both sizes again.
- **Test API** (`test-api.service.ts`, specs in `arrangement-hooks.spec.ts`):
  - `depositMoney(amount)`: `SaveService.depositMoney`. There was no hook
    for banked money, and a yard upgrade is paid from the vault.
  - `plotYardWalkable(cells)`: `PlotScene.debugYardWalkable`, one boolean per
    cell, null off the plot.
- **`features/home/scenes/yard-walkable.ts`** (`yardCellsWalkable`, own
  spec): a cell is walkable when the walker's feet box on the cell's center
  is `stageGround`'s `standable` (2px clearance, on ground joined to the
  walker) against the map's obstacles plus the plot's prop boxes
  (`propObstacles`: the house and every standing piece). Its spec also
  checks the e2e's well cell against the Forest's frozen map at 7×7 and
  9×9, so a re-cut camp fails the unit suite instead of the nightly.
- **The camp probe** (`__pmdTestApi.camp3d.state()`) gains `facts`: the
  `PlotFacts` the view was built from. Their `yard` and `yardOrigin` are
  what `camp3dYardPieces` stands each piece by.
- `openCamp3d` is split, and its second half is `openCampView` for a test
  that arranged its own plot.
- `camp-3d-props.spec.ts`: a yard grown round its pieces stands every piece
  at the same world x and z (`camp3dYardPieces`, 7×7 → 9×9).
- `docs/review/yard-plots/README.md`: what the six captures are and how to
  take them.

## Behavior (decided)

- **The captures are not committed. The operator takes them.** I wrote the
  spec here, but fleet jobs cannot run Playwright. A `ci`-labeled run will
  not provide them either: `build-sites-site.yml` uploads
  `playwright-report-pmd-online` only when the suite fails, and then only
  the failed tests' evidence. So the test also writes each capture to
  `PMD_REVIEW_DIR` when that is set (`gate-event-panel.spec.ts`'s
  convention), and the README gives the one command:
  `PMD_E2E_ASSETS=live PMD_REVIEW_DIR=../docs/review/yard-plots npx playwright test home-3d.spec.ts -g "7×7 default yard"`
  from `e2e/`, after `pnpm run e2e:build`.
- **`test.slow()`**, with a comment. It is the CLAUDE.md escape hatch, not a
  `test.setTimeout`. The test opens the camp in 3D twice on CI's software
  rasterizer, where a 2560×1440 frame takes seconds, takes four camp
  captures, and makes two road transitions. The camp is paced to 2 fps once
  its drawing is proven, as the other camp walks are.
- **The probe passes the facts through, not a new per-piece readout.** A
  `Camp3dProps.ownerYardStanding` (each piece's camp-world x/z) put the
  camp's lazy chunk 91–122 B (gzip) over its hard 175 KB cap
  (`camp-3d-chunk.spec.ts`). Even a one-line scene method left it 12 B over.
  One `facts` key fits. The world x/z invariant is now
  `camp-3d-props.spec.ts`'s, over `camp3dYardPieces`, and the e2e compares
  plot spots.
- **The walkable ring is judged by `stageGround`'s rule** (the cutscene
  router's, 2px clearance), not by a real walk. A walk round the well by keys
  costs about four held-key round trips per side beside an open camp. The
  rule is stricter than the walker's own body, so it can only call open
  ground blocked, never the reverse.
- **Persian's counter is opened through `openDistrictStation('bank')`** on
  the square, the real handler, with the walk-up skipped. The road home is
  `openDistrictStation('exit:hub')`. I asserted no follow-up offer, since
  the next size is the counter's unit spec's to pin.

- **`main`'s unit suite was red, and this branch fixes it.**
  `yard-purchase.recovery.spec.ts` (#1703) listed "a row not offered" as
  `full` on a 13×13 yard, but #1701 had already put `full` on sale, so that
  buy succeeded. No row is held back any more, so the case is now a size the
  13×13 yard already holds (`farm-strip`), which is still stale. The spec
  changed and the code did not.

## Follow-up proposed (outside this lane)

FLEET_TICKET: `PlotScene` does not override `DistrictScene.stageGround`,
which reads only `this.obstacles`. On the plot the house and every standing
yard piece are in `propObstacles`, so the 3D camp's click walk (`walk3dTo`)
and staged walks route straight through them, and the Arcade collider then
stops the walker against them. The fix is to override `stageGround` in
`PlotScene` with both groups (the same list `debugYardWalkable` builds),
plus a spec.

## Checks run (from apps/pmd-online)

- `pnpm run typecheck`: all five projects pass, e2e included.
- `pnpm run lint`: passes.
- `pnpm run test:dir src/app/features/home src/app/shell`: 221 files, 6,113
  passed.
- `pnpm run test`: 1,590 files, 27,270 passed, 17 skipped. The first run
  failed only on `yard-purchase.recovery.spec.ts`, red on `main` too (above).
- `pnpm run lint:spelling`: passes after this note.
- e2e not run: Playwright refuses to run in a fleet job.
