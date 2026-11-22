# Trade Post and Sudowoodo Wares held sideways (844x390)

Polish pass 1, an operator screenshot of main after #1726, at 844x390, as a
guest with no listings. Pelipper's portrait (about 72x72) was drawn over the
right end of the Search field and its helper line. The empty line and both
buttons (Kecleon Imports, Your stall) were not visible at all. The shelf is
about 100 px tall there, between the toolbar and the footer, and the stacked
empty state is nearly twice that. Centered with `justify-content: center`,
it overflowed up and down at once: up over the search field, and down into
the frame body's clip. Sudowoodo's closed stall (#1719) is the same layout,
a portrait over a line over a button, centered in the pane, and had the same
fault under its tab strip.

## What changed

- **Market, short screen** (`UI_SHORT_SCREEN_QUERY`, through
  `PmdPointerMediaService.shortScreen`): the empty state is one row. It uses
  ngx-ui's `layout="inline"`, has no portrait, and puts the line and both
  buttons side by side (`compactEmpty`, class `compact`). While the Market is
  empty there, the frame body scrolls (`store.scroll` is `'body'`), so a
  larger text size still reaches both buttons. A page with listings is the
  windowed grid (`'none'`) on every screen, as before. The filtered line uses
  the same row, with no buttons.
- **Wares closed state, short screen**: one row, the line and Try again, no
  portrait (`closedShort`, class `compact`). The frame body scrolls while the
  closed tab is up, and Sell stays windowed.
- **Every size**: both states center with `justify-content: safe center`.
  When one is taller than its box it overflows downward, never over the
  toolbar or the tabs. At 2560x1440 and 390x844 the states fit, so nothing
  moves.
- **ngx-ui**: no change and no singularity PR. `lib-empty-state` sets no
  `justify-content`. The overflow came from the consumer's centering in a
  box too short for it, and the lib's existing `inline` layout is the
  compact row.

## The other four counters at 844x390 (checked by arithmetic, not in a browser)

None of them has the Market's search field or its two-row toolbar, so each
shelf has about 60 to 120 authored px more than the Market's ~77.

- **Your stall, Vault, Parcels as a guest**: the sign-in state in a
  body-scroll frame, which scrolls. No change.
- **Kecleon Imports as a guest**: the note, then the shelf. The empty line is
  one grid cell (about 46 px). No change.
- **Signed in**: Your stall, Vault and Imports keep their windowed shelves.
  Each detail pane is the shared item shelf's compact pane, which scrolls.
  No change.
- **Not fixed, flagged**: the Market WITH listings and more than one window,
  at 844x390. Its rail (a 44 px touch target) plus one 46 px tile row may
  need a few px more than the ~77 authored px shelf holds. If so, the tile's
  bottom edge (the price) is clipped. That is not the reported fault, and I
  could not measure it here. The new e2e check runs only on the empty
  Market, so CI will not report it either.

## Checks

- Unit: `market-counter.component.spec.ts`, "on a phone held sideways
  (844x390)": a FakeMediaMatcher short screen gives the inline row with no
  portrait (Pelipper's portrait is served by a stand-in CDN, so leaving it
  out is a real choice) and body scroll. Turning the phone on its side
  mid-test switches it over, and listings give back the windowed grid.
  `kecleon-shop-dialog.component.spec.ts`: the closed panel is the same row,
  Sell is windowed, and turned upright it is stacked with the portrait.
  `trade-post-harness.ts`'s `render` now takes extra providers.
- e2e: `ui-scale-probe.spec.ts`'s 360x640 touch test (already a cold boot
  that opens stations from the main menu, so no new boot). It first turns
  the phone to 844x390 and opens the Trade Post as a guest. There it asserts
  that the empty line and both buttons are on screen and sit on none of the
  search input, its hint, its label or the toolbar. Then, for all five
  counters, it asserts that every control in the tab panel is reachable
  (`e2e/helpers/dialog-reach.ts`): on screen, inside every box that clips
  it, and hit by a tap at its center. Only regions a player can scroll are
  scrolled first. Then it does the same for Sudowoodo's closed stall (stock
  a 503), against the tab strip, the money line and the title. Try again
  with the stock answered leaves the counter open for the station sweep.
  **Not run here**: this fleet runner predates the named-spec allowance
  (`FLEET_E2E_STATE_DIR` unset), so the guard refuses Playwright. It runs
  in the nightly suite.
- `pnpm run lint`, `pnpm run typecheck` and `pnpm run test` (1602 files,
  27671 tests) are green.

## Behavior (decided)

- I picked compact over a scrolling stacked state as the main fix (the brief
  allowed either). On a short screen the row is enough room. The body scroll
  is the fallback for larger text sizes, and only on a short screen while
  the state is up, because a body-scroll frame reserves the scrollbar's
  column and would shift the desktop layout.
- The cutoff is the house's `UI_SHORT_SCREEN_QUERY` (max-height 500px), not
  a new number.
