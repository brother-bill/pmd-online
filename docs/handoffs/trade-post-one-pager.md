# Trade Post: one pager, none for one page; an empty Market that points somewhere

Polish pass 1, operator screenshots of main 00d01071b (2026-11-22), at
2560x1440 and 390x844. The empty Market showed "Page 1 / 1" (the grid's
cursor rail) with a second row under it, "PgUp · Previous · Page 1 · Next ·
PgDn" (the Post's keyset pager), with both buttons disabled. Its one line
sat at the top-left of about 500 px of blank panel at 1440p, and the search
hint wrapped under the label on a phone.

## What changed

- **The Market has ONE pager**, the rail the Kecleon shop uses (chevrons,
  the counter, the LT/RT or PgUp/PgDn key hints). It pages the grid's
  windows first, then the Post's keyset pages (`pagerFor` in
  `market-counter.component.ts`, a `PmdCursorRailHost` over both). The
  Prev/Next row is gone, and so are the `story.market.page.*` keys (en, es,
  ja, translation state).
  - The Post never says how many pages it has, so while it has a next page
    the rail says "Page 3", never "Page 3 / 4". At the Post's end it can
    count, so it says "Page 3 / 3". That is the new optional `openEnded` on
    `PmdCursorRailHost`, read by the rail for its counter, its description
    and its page announcement (`list_nav.page_open`,
    `page_announce_open`, `description_open`, `description_open_hint`).
- **No pager at all for one page or none**: the new `hideSingle` input on
  `app-pmd-cursor-rail`. It is on in the Market, Your stall (both shelves),
  Vault and Kecleon Imports. Parcels has no pager, so nothing changed there.
  It is off by default, so no other list changes.
- **The empty Market** is ngx-ui's `lib-empty-state`, centered in the
  shelf's box, with Pelipper's portrait over the line (the CDN portrait
  through `SpeciesArtCache`, which is existing art, and nothing is drawn
  while it loads or if there is none). The unfiltered line names Kecleon
  Imports and Your stall, so two `libGameBtn` buttons go there ("Go to
  Kecleon Imports", "Go to Your stall"). They go through
  `TradePostStore.openCounter`, which uses the shell's tab strip
  (`PmdTabStripComponent.select`, new), so focus lands in the new counter.
  The filtered line names the toolbar and the search, so it gets no
  buttons. An emptied page past the first keeps a rail and is a page owner,
  so it can still page back.
- **ngx-ui: `lib-empty-state` takes art** (`[libEmptyStateArt]`, drawn
  first, above the icon and outside the text column), with a spec and a
  `WithArt` story. This is a singularity commit on the same branch name
  (`libs/ngx-ui`), separate from this repository's commit. Until it lands,
  the portrait still shows, but under the line (the component's default
  slot) instead of over it. Nothing else depends on it.
- **The search hint is the field's helper text**: label, then a column
  holding the input and the hint under it, so it stays attached at every
  width.

## Behavior (decided)

- "The ngx-ui pager the Kecleon shop uses" is the local
  `app-pmd-cursor-rail` (ngx-ui has no pager). I used that rail rather than
  starting a new ngx-ui pager, which would have meant migrating every list.
  Moving the rail into ngx-ui is the existing `LIB_DIRS` plan.
- A page count spanning grid windows and Post pages counts every earlier
  Post page as a full `MARKET.pageSize`. A short page earlier on only makes
  the number run ahead, and the Post offers no total to contradict it.
- `hideSingle` is scoped to the Trade Post. Every other list still shows
  "Page 1 / 1". Turning it on everywhere is a one-line default change if the
  owner wants it.

## Verification

- `pnpm run typecheck`, `pnpm run lint` (plus `eslint --no-cache` on the
  changed directories), `validate:story-keys` and `i18n:state -- --check`
  all pass, as does ngx-ui's `lib-empty-state` spec and eslint.
- Unit: Trade Post, cursor-list and tab-strip specs (411 tests) pass. The
  Trade Post golden (`src/testing/goldens/trade-post-tabs.golden.json`) was
  regenerated, and its diff is only the changes above. The full
  `pnpm run test` then passed: 1596 files, 27,544 tests (17 skipped).
- **Not run:** Playwright. No e2e spec covers the Trade Post, and a fleet
  job cannot run Playwright (`config/fleet-e2e-guard.mjs`). The layout at
  2560x1440 and 390x844 was not seen in a browser either. Worth checking:
  the empty state's centering, and the hint under the field on a phone.
