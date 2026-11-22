# garden-planting e2e: the Pink Lavender bed's inspect timeout

**Verdict: the test was wrong, not the game.** A player standing by a
planted, unwatered bed with a Watering Can gets the Water prompt.

## What happened

`garden-planting.spec.ts`'s second test timed out in `inspectBed`, waiting
for `homeInteract()` to report `where: 'yard'`, the lavender, verb `water`,
`swallowed: false`. A probe against the e2e build (live CDN) showed that
three of those four already held: the verb on the bed was `water` from
(2, 6), and from the bed's three other neighbors too, so the 7x7 yard's
cell origin and the resolver were fine. It was `swallowed` that stayed
true. The cause was the planting guide, open over the plot.

- `standOnForestPlot` returns once the plot is drawn and the garden's day
  is set. The arrival's story chain (`PlotScene.playHomeStory`) is still
  running at that point, and its last step asks
  `PlantingGuideService.maybeShow()`.
- The test then put a can in the bag with a bare `addToBag`. `resetGame`
  had cleared the guide's seen flag, so when the arrival's ask came, the
  save held a can and had never seen the guide, and the guide opened. Any
  open dialog swallows the interact key, and nothing in this test closes
  the guide, so the wait ran out.
- That is the intended behavior: a player who comes home with a can sees the
  guide once, closes it, and then gets the prompt.

A second test bug sat behind the first one: the first choice row carries
the story box's `▶` cursor (an `aria-hidden` span), so
`toHaveText('Water')` on it reads `▶ Water` and fails.

## Changes

- `e2e/helpers/planting.ts`: `holdWateringCan(page)` marks the guide seen
  (`garden.planting-guide.seen`, written out because importing the service
  would pull Angular into Playwright) and adds the can, in one `arrange`.
- `garden-planting.spec.ts`: uses it in place of the bare `addToBag`, and
  checks the two choice rows by accessible name.

## Behavior (decided)

- Marking the guide seen is the right fix, not waiting for the guide and
  closing it. The guide may or may not open, depending on whether the
  arrival's ask comes before or after the can lands, so a wait for it would
  be a race. The guide's journey is the first test's subject.
- `garden-breeding.spec.ts` adds a can the same way, but it never presses
  the interact key, so a guide over its plot is harmless. Left alone.

## Verification

- The fleet guard refused the Playwright run on this runner
  (`FLEET_E2E_STATE_DIR is unset`), so the spec itself has NOT run here.
  Instead, a probe script (Playwright library against `pnpm run e2e:serve`,
  the live CDN, after `resetGame` as the fixture does) went through the
  second test's whole journey step for step, with the same waits and checks.
  It covered planting, the mound frame, the inspect text and choices,
  watering, the damp soil and sparkle, the second inspect (2 hours, watered),
  the 3D camp's damp count, the sprout and bloom frames, and the petals.
  With the fix it passed. With the old bare `addToBag` it timed out at the
  same `waitForFunction`.
- `pnpm run typecheck` passed. It needed `NODE_OPTIONS=--max-old-space-size=6144`,
  because the script's 4 GiB heap ran out on this fresh worktree's cold
  cache (exit 134).
- `pnpm run lint` passed.
- `pnpm run test:dir src/app/features/home`: 203 files, 6,136 tests passed.
- CI should still run `cd e2e && PMD_E2E_ASSETS=live npx playwright test tests/garden-planting.spec.ts`.
