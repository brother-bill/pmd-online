# Trade Post Market: the shop's shelf, toolbar toggles, a buy that restates the trade

The Market counter (`trade-post-dialog/market-counter/`) no longer draws a
six-column `<table>`. It uses the layout the Kecleon counters and Kangaskhan
Storage share.

## What changed

- **Layout.** `app-pmd-item-shelf` holds an `appPmdIconGrid` +
  `appPmdItemTileFit` grid of `button[appPmdItemTile]` with its
  `app-pmd-cursor-rail`. The detail pane is beside it, or under it on a
  portrait phone (the shelf's own `portraitDetail`).
  - Item tile: icon, item name, stack as the badge, total price in gold.
  - Pokémon tile: `app-pokemon-icon` projected as the art, with
    "Name Lv n". Portraits come from a `SpeciesArtCache`.
  - Sold, taken down or expired: `tone="blocked"`, a marker (✕ or ⌛), and
    the status in the label.
- **Detail pane.** Shows the seller (or "A quiet trader"), the price, the
  listed and expiry dates and `describeItem` (a Pokémon gets its own line).
  If a signed-in player's wallet is short or the account is frozen, the pane
  says so. Buy reads "Buy for N Poké", and its accessible name starts with
  those same words. Buy is disabled with the reason stated for a blocked
  listing or a frozen account, and a guest gets no Buy.
- **Keyboard.** Arrows move the grid cursor. Enter, Space, a click or A opens
  the pane with focus on Buy, and Escape or B goes back to the cell.
- **Buying.** Buy sets `store.summary`: give "N P from your Post wallet", get
  the good, with the seller, status "Review".
  - The confirmation (`defaultTo: 'cancel'`) restates the trade in one
    sentence, with the wallet after the purchase and "lands in your Vault".
    Two variants cover a wallet that is short and a wallet the Post has not
    reported yet.
  - "Not now" clears the summary. A finished buy shows "Bought" or "Not
    bought" and returns focus to the cell.
- **Filters and sort.** Kind (Everything, Items, Pokémon) and sort (Newest,
  Price low to high, Price high to low, Expiring soon) are `libGameBtn`
  toggles with `aria-pressed`, in one `libRovingToolbar` with two named
  groups.
  - A sort change is announced in the store's live region after its page
    lands, because the reload clears the notice.
  - The search is always shown, with a visible label and hint, and it works
    under Everything too.
  - Any change to the query resets the page trail.
- **Empty states.** An empty Market says to check Kecleon Imports or list
  from Your stall. A filtered one says to show Everything or clear the
  search.
- **Scroll.** `store.scroll` is `'none'`. The Market is registered in
  `retro-list-sweep.spec.ts` and in doc 29's table, and the old shared
  "Market and Parcels" row is now a Parcels-only row. Doc 24 §8 has a dated
  note.

## Behavior (decided)

- **Two pagers, one direction.** The grid windows the page in hand
  (`MARKET.pageSize`, 12 listings), and the keyset pager turns the Post's
  pages. `PageOwnerService` gives a page input to the grid whenever focus is
  not on the pager. So I added a `pageEdge` output to `PmdIconGridDirective`:
  a page turn asked for past the first or last window emits it rather than
  doing nothing, and the Market turns the Post's page there. LT/RT and
  PgUp/PgDn are therefore never dead. Arrows past the end still go to the
  dialog walk. The pager keeps `appPmdPager`. I did not use the grid's
  external-pages mode, because its rail would print "Page n / N" and a
  keyset pager cannot know N.
- **Search under Everything.** A whole item name or id (`matchItemId`) is
  sent as `itemId`, and any other text as `species`. The contract has no
  free-text field.
- **Price on a tile** is the listing's `total` (what the buyer pays), not
  `priceEach`.
- **Summary tone** for "Review" is `waiting`. A finished buy leaves the
  summary at `done` or `refused` until the tab changes.
- **Removed keys.** The table's keys (`story.market.table.caption`,
  `story.market.column.*`, `story.market.sort.{action,ascending,descending,unsorted}`)
  are gone from all three packs, and `i18n:state` dropped their records.
  The new keys are English only, which the policy allows. The es and ja
  `story.market.empty.market`, `search.hint`, `buy.action` and
  `buy.confirm.body` lines are now stale by computation.
- **i18n state.** Running `pnpm run i18n:state` also recorded the
  `story.shop.wares.*` keys from #1704. `main` had left them unrecorded,
  which made `--check` fail.
- **Golden.** The DOM golden (`src/testing/goldens/trade-post-tabs.golden.json`)
  was regenerated for the two Market faces. Its `normalize()` now also
  folds the shelf pane's UUID label and Angular Aria's grid ids, which
  differ from run to run.
- **Harness.** `src/testing/trade-post-harness.ts` gives the `DialogService`
  stub a `walkFocus` (the grid calls it) and stubs `PortraitLoaderService`
  (no CDN in specs).

## Verification

From `apps/pmd-online/`: `test:dir` on `trade-post-dialog` (89 tests), the
sweep, isolation and icon-grid specs (149), lint, typecheck,
`validate:story-keys`, `i18n:state -- --check`, the town AOT `ng test
--include` with the 6 GiB heap (172 files, 2885 tests), and `pnpm run test`.
The first full run failed one check, `dialog-focus-indicator.spec.ts`: the
toolbar toggles' 4px top padding was less than the ring's 5px. Their padding
is `--ui-space-3` (6px) now, as the shop's actions use, and the rerun
passed: 1590 files, 27317 tests (17 skipped). No e2e changed. A fleet job
cannot run Playwright.
