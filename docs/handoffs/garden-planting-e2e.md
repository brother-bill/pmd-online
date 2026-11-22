# Planting, growth, the watered look, inspection and the guide in e2e (#4607)

Fleet job 6706, 2026-11-22. #4607 asked for an e2e spec covering the
planting behavior, plus review screenshots at 2560×1440 and 390×844.

## What shipped

- `e2e/tests/garden-planting.spec.ts`: two serial tests on the shared `{ game }` page.
  1. Buying the Watering Can at Sudowoodo Wares goes through the real counter
     (the Plants shelf, the can's cell, then Buy), with the stock stubbed by
     `routeWaresStock`. The test then checks that:
     - the planting guide opens over the counter, showing its rules and its time-lapse;
     - the time-lapse moves on by itself;
     - Pause sets `aria-pressed` and holds the caption, and pressing it again lets it run on;
     - "Read more in the Wiki" closes the guide and opens the Journal with `#flowers` in view.
  2. On a tier-1 Forest Clearing plot with a trusted server clock, a Pink
     Lavender bed (`flowers_lavender_2`) is planted through the editor store.
     The test checks that:
     - it is a seed with `plantedAt` set, and its next stage is 8 hours away;
     - the 2D yard draws the lavender strip's `stage-0` frame;
     - pressing the interact key on the cell below it reads "Pink Lavender. Seed: sprouting in about 8 hours. Not watered today." with Water first and Leave it last;
     - Water, picked from that list, records `wateredDay` and a 6-hour boost, and `garden-damp` and `garden-sparkle` appear in `sceneSprites`;
     - inspecting again reads "…in about 2 hours. Watered today.";
     - after the dock's "3D view (preview)", the camp counts one wet bed;
     - after "2D view", pinning the server clock to +8 h and then +24 h and settling gives a sprout (`stage-1`) and then a bloom (`stage-3`), with petals drawn.
- `e2e/tests/review-planting.spec.ts` is a temporary spec that is skipped
  unless `PMD_REVIEW_SHOTS=1` and is not tagged `@smoke`. It walks the same
  journey once per viewport and writes these files into
  `docs/review/planting-growth/` (`PMD_REVIEW_DIR` overrides the folder):
  - `guide`, `mound`, `inspect`, `watered-2d`, `watered-3d`, `sprout` and `bloom`, each `-<w>x<h>.png`;
  - a `-close-` crop of the middle third of the screen for each 2D shot.
- `e2e/helpers/planting.ts` holds the steps both specs share, so the screenshots
  show the path the suite tests.
- Test hook: `Camp3dScene.counts()` gains `damp`, the number of beds the 3D camp
  draws watered today (`Camp3dGarden.markCount`). The probe already returns it as
  `__pmdTestApi.camp3d.state().counts.damp`. `camp-3d-scene.spec.ts` checks it
  against the drawn wet beds (0, then 2, then 0 the next day).

## Not run here

Fleet jobs cannot run Playwright (`config/fleet-e2e-guard.mjs`), so neither spec
has run yet, and **no screenshots are committed**. Outside fleet, from
`apps/pmd-online/e2e`:

```bash
CI=1 PMD_E2E_WORKERS=1 npx playwright test garden-planting garden-breeding
PMD_E2E_ASSETS=live PMD_REVIEW_SHOTS=1 npx playwright test review-planting
```

Then commit `docs/review/planting-growth/*.png`. `garden-breeding.spec.ts` is
unchanged. Its can comes from `addToBag` after arrival, so the guide never opens
over it.

## Behavior (decided)

| Decision | Alternative, and why not |
|---|---|
| The 3D check reads `camp3d.state().counts.damp`, not a new `camp3d.gardenMarks()`. | A `gardenMarks()` method like the room's. The camp's lazy chunk measured 179,185 B gzip against the spec's 179,200 B hard cap ("never above 175 KB"). The method plus its probe line came to 179,238 B. A field on the existing `counts()` comes to 179,195 B. Raising the cap is not this ticket's call. |
| The bed is inspected by placing the walker on the cell below it (`placeWalker`) and pressing the player's own interact key. The test waits for `homeInteract()` to name the lavender's Water verb first. | Walking there. The route to a yard cell is `station-reach`'s job to prove, and a press can't place the walker precisely on a loaded runner. |
| Water is picked from the inspect choice list. | `__pmdTestApi.waterFlower`. The list is the player's path, and it lets the second inspect check "Watered today". |
| Pause is checked by watching the caption with a `MutationObserver` for two of the loop's frame periods, counted on the page's animation frames. | Asserting nothing at all. A pause only shows as the absence of change, and a slow runner can only lengthen the watch, never fail it. This counts as a command under the suite's timer rule. |
| The Forest camp, so its 3D view is offered. The bed goes at (2, 5), two rows below the door and one column clear of it. | The reset's camp, which might not be a 3D pilot camp. |
| `test.slow()` on the bed test: the plot loads off the CDN, a story box is read twice, and the 3D camp is drawn on a software rasterizer. | The 90 s default, which `home-3d.spec.ts`'s camp tests already show is tight on CI. |

## Verification

From `apps/pmd-online`, all passing:

- `pnpm exec tsc -p e2e/tsconfig.json --noEmit`.
- `pnpm run typecheck`, all five projects. It needed
  `NODE_OPTIONS=--max-old-space-size=6144`, because a cold run died at 4 GiB.
- `pnpm run lint` on a cold cache.
- `pnpm run e2e:build`.
- `pnpm run test:dir src/app/features/home/view-3d`.
- `pnpm run test`: 1,606 files, 27,756 passed, 17 skipped.

A fresh worktree first needed the libraries built: `turbo run build` for
pmd-capture and contracts, and `pnpm run generate:contracts` (it needs Java) for
`@singularity/contracts/angular`.
