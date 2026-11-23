# Trade Post Market at 1280x720: four listings a page, not two

The report came from an operator screenshot of main at 1280x720, the default
e2e window. The Market showed one row of tiles, two listings a page ("Page 1
/ 2" for four), under the intro line, the Show/Sort row, the Search row and
its two-line hint. The page had an empty band of about 75 px under the pager.

## Why 720p and not 1080p

Every 16:9 screen up to 1080p gives a dialog the same ~331 authored px of
height. At 1280x720 the pane's zoom is 2, which is
`UI_CHROME_MAX_MAGNIFICATION`, so the chrome (padding, gaps, margins) stays
full size. At 1080p it is two thirds of that. Here is the operator's
measurement turned into authored px:

- shelf top at 432 CSS px: 201.6 into the frame;
- body bottom: 331.2 less the frame edge and the footer (37) = 293.2;
- the shelf (grid and rail) was 91.6, the grid 65.6 after the rail's 26.
  That is one row of 46. Two rows need 96.

The "empty band" is the footer: 37 authored px, 74 CSS px. It holds the
Post's one live region (the notice line), which is empty until something is
announced.

## What changed

- `UI_SHORT_WINDOW_QUERY` (`(max-height: 800px)`, `ui-scale.config.ts`) and
  `PmdPointerMediaService.shortWindow`. This is a short WINDOW, wider than
  the phone-only `UI_SHORT_SCREEN_QUERY` (500px).
- Shell (`trade-post-dialog.component.ts`): on a short window the counter's
  subtitle gets `.sr-only`. It is still the tab panel's
  `aria-describedby`, so a screen reader hears it. This applies on all five
  counters.
- Market (`market-counter.component.ts`): on a short window the search hint
  gets `.sr-only` and stays the input's `aria-describedby`. A sighted player
  reads it in ngx-ui's `lib-info-tip` after the box, named "About searching"
  (`story.market.search.about`, in en/es/ja, with the translation state
  recorded). The tip's trigger (21 px) is shorter than the input (27.2), so
  the row keeps the input's height.
- The shelf gains 21.4 (subtitle) + 28 (gap and two hint lines) = 49.4, so
  the grid is 115 px: two rows of two beside the pane, four a page. Even with
  the hint at one line the grid is 102 px, still two rows.

## Checks

- Unit: `market-counter/market-shelf-room.spec.ts`.
  - DOM, through the real dialog with a FakeMediaMatcher. At 1280x720 and
    844x390 both texts fold, are still read, and the tip carries the hint.
    At 390x844 the markup is unchanged. It follows the query live.
  - Arithmetic. It reproduces main's one row of two from the operator's
    measurement. With the subtitle's and hint's own CSS numbers (read from
    source, so editing either rule fails the spec until the sum is redone),
    `itemTileFit` gives at least 2 x 2 = 4 at 1280x720. A sweep proves a
    taller box never yields fewer rows or different columns. 844x390 only
    gains height, so its page holds the same or more. 390x844 is above
    800px, so neither query holds there.
- e2e (nightly; a fleet job cannot run Playwright): `trade-post.spec.ts` now
  also counts the Market's shelf at 1280x720 (four tiles), then goes on with
  the journey at 1920x1080 as before.
- `pnpm run typecheck`, `pnpm run lint` (eslint cache cleared first, because
  a shared service gained a member), `validate:story-keys`, `test:dir
  src/app/features/town` plus the touched shared specs (197 files, 4254
  tests), and the Angular AOT run over `features/town/**` (189 files) all
  pass. The full `pnpm run test` passes too (1623 files, 28,799 tests, 17 skipped).

## Behavior (decided)

- The cutoff is 800 px of viewport height, as the brief suggested. That
  covers 1280x720, 1366x768 and a phone held sideways, and leaves 1920x1080
  (already four a page) and 390x844 untouched.
- The hint folds into an info tip instead of disappearing, so a sighted
  player keeps the instruction one focus or hover away.
- Search was NOT moved onto the Show/Sort row: at 1280x720 that row is
  already ~570 of ~596 authored px, so it would wrap and gain nothing.
- The empty footer stays. It is the live region, and a footer that grew
  when a notice arrived would re-window the grid under the player's cursor.
- The subtitle folds on every counter, not just the Market. All five are
  windowed shelves, and the line is still read.
