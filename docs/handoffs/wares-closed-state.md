# Sudowoodo Wares: one closed state with Try again, Sell still open

The operator's screenshot (main 22fe87517, 2560x1440, no api-time wares route reachable) showed
three problems at once. The "stall is closed" line appeared twice, in the body and in the footer.
All fifteen tabs stayed selectable. And "Page 1 / 1" sat under an empty shelf.

## What landed

- **One closed panel.** When `WaresStockService.load()` comes back closed, the shelf tabs give way
  to ONE tab, "Shelves" (`story.shop.wares.closed_state.tab`), plus Sell.
  - Its panel is `.closed-state`, centered in the body.
  - Sudowoodo's portrait comes from `loadSpeciesPortraitUrl` (dex 0185, the existing CDN art,
    `alt=""` because the line names him). With no CDN the portrait is left out.
  - Under it, the line once (`closed_state.message`, `role="status"`) and an ngx-ui primary
    `libGameBtn` reading Try again. The focus ring is the global one.
  - There is no grid, so no empty cell and no cursor rail ("Page 1 / 1") either.
  - The footer notice is cleared on close and never says the closed line for a load. The old
    `story.shop.wares.closed` key is still the footer line for a purchase check that comes back
    `'unreachable'` while the counter is open.
- **Try again** (`retryWares`) calls the new `WaresStockService.reload()`.
  - `reload()` drops the `/pmd/wares` entry from `PmdReadService` first. Without that, the cached
    failure (held for `MARKET.readCacheMs`) answers with no request sent.
  - A load already in flight is joined, not doubled. A shared 429 backoff still holds.
  - While it asks, the line reads `closed_state.retrying` and the button carries `aria-busy`. A
    second press joins the first.
  - On an answer, every shelf comes back with Seating selected and focus on its tab, because the
    button that had focus is gone. On none, the panel stays and its line is announced again.
- **en.json**: `story.shop.wares.closed_state.{tab,message,retry,retrying}`, with
  `i18n/translation-state.json` reconciled (`pnpm run i18n:state`). es and ja have no rows for
  these yet, and they had none for the old `closed` line either.

## Behavior (decided)

- **Sell stays usable while the stall is closed.** Selling reads only the bag and the registry's
  sell prices (`SHOP_PRICING`), and writes only the save (`removeFromBag`, `earnMoney`). It asks
  nothing of the stock list or api-time. #4598 had closed Sell too. The brief allowed it open on
  exactly this condition, so it is open now. `act()` refuses only a buy at a closed stall.
- **The buy tabs are hidden, not disabled.** The shared `PmdTabStripComponent` has no disabled
  tab, and a strip of fourteen dead tabs over one message is the clutter the screenshot showed.
  They are folded into the one "Shelves" tab, which keeps a tab for the closed panel beside Sell,
  so the strip's roles, LB/RB and focus handoff work unchanged.
- If the stall closes while the player is on Sell, they stay on Sell. Otherwise they land on the
  closed tab.

## Tests

- `kecleon-shop-dialog.component.spec.ts` covers the closed panel for each closed reason: the line
  once, no notice, no grid or rail, and Try again as a `libGameBtn`. It also covers the portrait
  and its absence, selling at a closed stall, Try again succeeding (shelves back, focus on the
  tab, day lines drawn), and Try again failing (the retrying line, `aria-busy`, a press while busy
  joining the first).
- `wares-stock.service.spec.ts` covers `reload` asking again after a cached failure, closing again
  on a second failure, and joining an in-flight load.
- `e2e/tests/wares-shelves.spec.ts`'s closed test is rewritten for the panel. It checks the line
  once with no footer line, the two tabs, no grid or rail, a Try again that keeps the panel while
  api-time is down, Sell working, and Try again bringing every shelf back once the stub answers.
  **Not run here**: a fleet job cannot run Playwright (`config/fleet-e2e-guard.mjs`). It
  typechecks under `tsc -p e2e/tsconfig.json`.
