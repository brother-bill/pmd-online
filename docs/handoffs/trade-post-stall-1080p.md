# Trade Post stall at 1920x1080: four picks a page, the description whole

The operator ran the Trade Post keyboard e2e on main (after PR 1765) at
1920x1080: Your stall > List something new. They saw three problems:

- The pick shelf showed one row of tiles, two stacks a page ("Page 1 / 2"
  for four). The row was y 722-858 and the pager ran to 940.
- The detail pane cut the description ("Revives a fainted team member with
  full HP and half PP") off at its foot, at y ~900-920.
- An empty band of ~95 px sat under the pager, and the four step-header
  cards took 220 px above the shelf.

This is the same family as the Market at 1280x720 (#1767), and it reuses
that fix's approach: fold or shorten what sits above the shelf, and prove
the result by arithmetic.

## Why 1080p

Every 16:9 screen gives the pane the same ~331 authored px of height. At
1080p the pane's zoom is 3 and chrome is two thirds. Here is the operator's
measurement turned into authored px:

- shelf top: (722 - 43.2) / 3 = 226.3;
- shelf foot: 298.9, so the shelf is 72.7;
- grid: 72.7 less the pager's 18 = 54.7. That is one row of 46. Two rows
  need 96.

The pane is as tall as the shelf. Its content down to the description needs
72.85 (both edges, the 40 px thumb head, the gap, and the description's
line, wrapped with the shipped font's advances). It overflowed by about
0.2 authored px, the clipped line in the screenshot. The band is the footer:
the Post's one live region, empty until something is announced.

## What changed

- **Stall** (`stall-counter.component.ts`): the meter and the toolbar share
  one `.stall-bar`. The line is the toggles' height, so the meter's own line
  and the 6 under it go to the shelf (18.3 at 1080p, 20.3 at 720p). DOM order
  is unchanged: meter, then the full note (on a line of its own,
  `flex: 1 0 100%`), then the toolbar. A narrow pane wraps the toolbar under
  the meter, with 4 of chrome between them where there were 6.
- **Step header** (`shared/components/trade-summary`): a new `compact` input.
  It halves the cells' padding and gaps and draws the art at 16 px, so a
  two-line cell is 55.6 px, not 73.6. Every word stays. The party trade
  table does not set it, so nothing changes there.
- **Shell** (`trade-post-dialog.component.ts`): on a landscape window
  (`!PmdPointerMediaService.portraitDetail`) the step header is `compact`
  and its margin is 4, not 8. While a step header is up, the subtitle is
  `.sr-only`. It is still the tab panel's `aria-describedby`, and the step
  header takes its place. The short window still folds it as before.
- The shelf gains 61.7 at 1080p: a grid of 116.4, two rows of two, four a
  page, and a pane of 134.4 for its 72.85 down to the description. At 720p it
  gains 42.3 (the subtitle was folded there already). That gives a grid of
  88.6, one full row, and a pane of 114.6 against the 80.85 it needs. It
  was 72.3 there: clipped too.

## Checks

- Unit: `stall-counter/stall-shelf-room.spec.ts` (14 tests).
  - DOM, through the real dialog with a FakeMediaMatcher. At 1920x1080,
    1280x720 and 844x390 the cards are compact and the subtitle is folded
    but still read. Your listings (no step header) draws the subtitle. At
    390x844 nothing changes, and turning the window follows live. The bar
    holds the meter, the full note and the toolbar in reading order. A pick
    still opens the pane on How many.
  - Arithmetic. It reproduces main's one row of two and the clipped
    description at 1080p from the operator's numbers. With the rules' own
    CSS values (read from source), it gives at least 4 a page at 1080p with
    the description inside the pane, and one full row with an unclipped
    description at 720p. A sweep shows 844x390 never holds fewer, the
    wrapped bar never costs a portrait window height, and the meter and both
    toggles fit on one line on 1080p, 720p, 768p, 1440p and 844x390.
- The Trade Post DOM golden (`src/testing/goldens/trade-post-tabs.golden.json`)
  was regenerated. Its diff is only the stall bar, and the folded subtitle
  and compact cards on the faces with a step header.
- e2e (nightly; a fleet job cannot run Playwright, so this was reasoned from
  the component, not run): `trade-post.spec.ts` keeps its "four picks at
  1920x1080" count, which is now true. It adds a check that the description
  sits inside the pane's scroll region, and counts at least one row of
  picks at 1280x720 before going back to 1080p. The operator runs it after
  merge.
- `pnpm run typecheck` and `pnpm run lint` (eslint cache cleared first,
  since a shared component gained an input) pass. So does `test:dir` over
  `features/town`, `shared/components` and `shared/config` (292 files, 6886
  tests), and the full `pnpm run test` (1626 files, 28,831 tests, 17
  skipped).

## Behavior (decided)

- "Height is short" is any landscape window, not a viewport-height cutoff.
  Every 16:9 screen gives the pane the same authored height, so 1080p is as
  short as 720p in the units the layout uses. Only chrome differs. A
  portrait window (`portraitDetail`) keeps the roomy cards and the drawn
  subtitle.
- The subtitle folds while a step header is up, on every counter that sets
  one (Market buy, Vault, Imports, Parcels send, the stall's form). The step
  header says what the player is doing, so the intro line is the one to go.
- The empty footer stays, as the Market fix decided. It is the live region,
  and a footer that grew when a notice arrived would re-window the grid
  under the player's cursor. The three changes above give the shelf enough
  height without it.
- Compact cards keep 16 px art rather than dropping it. The words already
  say everything, and the art is what makes the header scannable.
