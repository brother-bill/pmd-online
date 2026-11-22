# Trade Post Kecleon Imports counter: buy and sell a quantity on the item shelf

Fleet job 6664. Code:
`src/app/features/town/ui/dialog/trade-post-dialog/imports-counter/`.

## What changed

- The two cursor lists are gone. Before, a row read "They ask 12P · they pay
  6P · 3 left", Buy took one at a time, and Sell handed over the whole stack
  (up to 99) behind a confirmation that never named the payout.
- The counter is now `app-pmd-item-shelf`, one shelf at a time. For a
  signed-in player, two `libGameBtn` toggles with `aria-pressed` sit in a
  `libRovingToolbar` (one tab stop) and choose the shelf: "Buy from the
  brothers" or "Sell to the brothers". This is the same pattern as Your
  stall.
- Buy tiles show today's stock: the icon and name, the asking price in gold
  (`detailTone="price"`), and how many are left as the tile's badge. A
  sold-out row is `tone="blocked"`, with a ✕ marker and "Sold out today" in
  words.
- Sell tiles are vault items only, never Pokémon (`ImportTradeSchema`
  trades items). Each tile has the stack as its badge and "Pays n P". The
  buyback is today's stock row's `buyback` when the item is on the stall,
  else the contract's `importBidFor(tradeRuleFor(id))`.
- The pane, top to bottom:
  - "They ask" and "They pay" side by side (a `<dl>`). The price this
    trade uses is the one in gold.
  - How many: a `lib-game-stepper` with min 1. Its max is the stock
    (`qtyLeft`) or the stack, capped at `MARKET_CONFIG.maxListingQty`. When
    buying, it is also capped at `floor(postWallet / price)` once the Post
    has reported the wallet. The pane says which bound applies ("Your Post
    wallet covers n at this price.", "Up to n in one trade.").
  - The total, then one button: "Buy ×n for T P" or "Sell ×n for T P". The
    total line describes the button (`aria-describedby`).
- `store.summary`:
  - Buy: give "T P from your Post wallet"; get item ×n and "Into your
    Vault"; with "Kecleon Imports".
  - Sell: give item ×n and "From your Post vault"; get "T P into your Post
    wallet"; with "Kecleon Imports".
  - Status reads Review until a trade is tried. After that it shows the
    last result (Bought / Not bought, or Sold / Not sold) until the good or
    the amount changes.
- Confirmations restate the count, the price each and the total:
  - Buy, wallet known: also what the wallet keeps.
  - Buy, wallet unknown: says the Post has not reported the wallet yet.
  - Sell: says the payout into the Post wallet. This is the fix.
- The success notice for a sell also names the payout.
- The brothers' standing line (`story.square.post.kecleon.1`) stays as the
  counter's note, under the shell's subtitle. `kecleon.2` is the Buy
  shelf's empty state. The Sell shelf's empty state is its own line, which
  explains that only Post-held items sell.
- `MarketService` is unchanged. `buyImport` and `sellImport` now get the
  stepper's quantity.
- New `BALANCE.MARKET.importQtyBigStep` (10) for PageUp/PageDown and LT/RT.
- i18n:
  - Removed from en/es/ja: `story.market.imports.price`, `.sellback`,
    `.stock`, `.buy.action`, `.buy.confirm.body`, `.sell.action`,
    `.sell.heading`, `.sell.confirm.body`, and `story.market.action.import`.
  - The es/ja `sell.heading` translations moved to `imports.mode.sell`,
    which has the same English.
  - New en keys have no es/ja yet. `sell.ok` changed in English, so its
    translations are now stale (counted by `i18n:state --report`).
- The golden `trade-post-tabs.golden.json` was regenerated. The `imports`
  face changed and a new `imports (sell to the brothers)` face was added.
  Doc 29's inventory row and doc 24's Imports row record the counter.

## Behavior (decided)

- "Keep the brothers' standing line as the counter's subtitle" is done by
  keeping `kecleon.1` as the counter's own note line. The shell's
  functional subtitle for the tab ("Buy today's stock into your vault...")
  was left in place, not replaced.
- The tile badge reads "×3", the shared tile's only badge format. The
  "3 left today" wording is in the tile's accessible name and the pane.
  Changing `PmdItemTileComponent`'s badge would affect every shelf.
- A guest gets the Buy shelf and the prices, but no toggles, stepper or
  button, as before (selling reads an account's vault).
- When the wallet cannot cover one, there is no stepper or button, and the
  pane says "Your Post wallet holds n Poké, not enough for one at p P."
  Focus stays on the tile, as for a sold-out row. While the wallet is
  unknown (`postWallet` null), the bound is the stock alone.
- Frozen accounts see prices but get no trade either way. The pane carries
  `story.market.detail.frozen`.
- Every How many starts at one. Enter on How many moves focus to the
  button, and a second press trades, as on the Vault and Your stall.
- The confirm button says "Buy" / "Sell" (`story.market.action.*`) instead
  of the old "Import".
- A vault item with no trade rule would show as unpriced, with no Sell
  button. No such item exists today; it is a guard.

## Verification

From `apps/pmd-online`:

- `pnpm run test:dir src/app/features/town/ui/dialog/trade-post-dialog`:
  8 files passed (after regenerating the golden). The Imports spec has 31
  tests covering:
  - the keyboard walk for buy and sell;
  - qty bounds: stock, stack, `maxListingQty`, the wallet's affordability,
    an unknown wallet, and a wallet short of one;
  - both confirmation texts, plus the unknown-wallet buy;
  - the step header in both directions, and the result status;
  - sold-out and frozen guards, a double press, and a failed poll keeping
    the served stock.
- `test:dir` on `retro-list-sweep.spec.ts`, `features/town/services`
  (`market-save-isolation.spec.ts`), `i18n-keys.spec.ts`,
  `ui-scale.config.spec.ts` and the trade-post folder: 31 files, 789 tests
  passed.
- Town AOT `ng test --include='src/app/features/town/**/*.spec.ts'` with
  6 GiB of heap: 173 files, 2,994 tests passed.
- `pnpm run lint`, `pnpm run typecheck`, `pnpm run validate:story-keys`,
  `pnpm run i18n:state -- --check`: all passed.
- Full `pnpm run test`: 1,595 files, 27,525 tests passed (17 skipped).
- Not run: Playwright, which a fleet job cannot run. Nothing was checked on
  screen. The operator should look at the Imports tab at 2560x1440 and
  390x844: both shelves, a sold-out row, and a short wallet.
