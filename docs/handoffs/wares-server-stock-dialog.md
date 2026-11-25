# Sudowoodo Wares: shelves from api-time's day stock, no Refresh, closed when unreachable (#4598)

## What landed

- `KecleonShopDialogComponent` at `kind === 'wares'` now reads `WaresStockService.load()`.
  - The furniture rows, the Wardrobe pieces and the Workshop's recipe scrolls come from the server's stock.
  - The new pure `waresStockShelves(rows, { ownedAccessories, knownRecipes })` in `shop.config.ts`
    turns those rows into shelf entries. It drops owned pieces and known recipes after the server's
    roll, and leaves off a row this build cannot name.
  - Furniture keeps the sales ledger, at refresh index 0, against the stock's own `dayKey`.
  - The shelves built from the save are unchanged: swatches, emotes, garden, the Workshop's
    stations/tools/materials, and Ground with Friend Areas.
- The counter has three states: `'loading' | 'open' | 'closed'`.
  - A Kecleon counter is always open.
  - While the Wares are not open, every tab shows no rows, Sell included. The empty cell says
    loading, or gives the closed line `story.shop.wares.closed`. The notice says the closed line
    too, and `act()` refuses.
  - The title stays "Sudowoodo Wares".
- Buying a server row (furniture, a Wardrobe piece or a scroll) first calls `check()` with the
  list price, before any Haggler discount, and qty 1. The check runs right before `spendMoney`.
  - `'ok'`: the purchase goes through.
  - `'stale-day'`: the stock is reloaded and the notice gives `story.shop.wares.changed`.
  - `'unreachable'`: the closed line.
  - Any other code: `story.shop.wares.refused` with `{{code}}`.
  - Rows built from the save are never checked.
- No Refresh at the Wares.
  - The footer row is drawn only when `ShopRefreshService.refreshable(kind)` is true and the
    counter is not the Mega counter.
  - `ShopRefreshService.canRefresh` now takes `(kind, count)` and refuses `'wares'`.
  - `recordRefresh` records nothing for `'wares'`, and `getRefreshCountToday` reads 0 there.
- The client-side Wares roll is deleted:
  - the `'wares'` branch of `dailyShopStock`, whose `kind` is now `KecleonShopKind`;
  - `wardrobeShelf`;
  - the scroll rotation in `workshopShelf`, which now takes only `{ ownedStations, ownedTools }`;
  - `rotation`/`dayNumber`;
  - `BALANCE.wareStockSize`, `BALANCE.wardrobeShelf` and `BALANCE.crafting.workshopScrolls`. The
    wiki's "N scrolls a day" now reads pmd-contracts' `WARES_CONFIG.scrollsPerDay`.
  - `isWaresRollCandidate` stays, because the market-items generator reads it.
- Comments describing the old roll are fixed in furniture-registry ("Seasonal by calendar since
  #4598"), accessories.config, shop-sales (the type), shop.config and the generator's header.
- en.json: `story.shop.wares.closed`, `.changed` and `.refused`. `pnpm run i18n:state` recorded the
  three new English keys, because `--check` demands it. es and ja are untouched.
- Test API: `resetGame` invalidates `WARES_STOCK_PATH` in `PmdReadService`. A failed read is
  remembered for 15s, so one test's closed counter would otherwise leak into the next one on the
  shared page.
- e2e:
  - New `e2e/helpers/wares-stock.ts`.
    - `routeWaresStock(page)` answers `GET **/api/pmd/wares` with
      `waresStockResponseFor(new Date())`, parsed by the schema.
    - It answers `POST **/api/pmd/wares/check` with `waresPurchaseVerdict` for today's
      `gameDayKey`, and a refusal comes back as Nest's `{ statusCode, message: code }`.
    - It runs once per page.
    - `closeWaresStock(page)` stacks a 503 on both routes and returns the function that removes it.
  - It is used in `wares-shelves`, `base-camps` and `base-camp-grounds`. `ui-scale-probe`'s phone
    floors use it too, so they still measure Sudowoodo's tiles rather than a closed stall.
  - `wares-shelves` is now serial and gains two tests: no Refresh button exists, and a closed
    counter (503) shows the closed line on Seating, Ground and Sell.

## Behavior (decided)

- **Haggler** still discounts only furniture, as before. The Wardrobe and scroll prices were never
  discounted. `check()` always sends the server's list price.
- **Short of Poké** is refused before `check()`, so an unaffordable press asks api-time nothing.
- **Loading** counts as not open. Sell and the save-built shelves wait for the stock too, because the
  brief puts them on sale "only while the counter is open".
- **'price-mismatch' / 'over-stock' / 'not-in-stock'** refuse with the line naming the code and
  do not reload. `WaresStockService.check` already drops the cached stock on a 409, so the next open
  reads it again.
- **Rows the build cannot name** (an id from a newer catalog) are left off, never drawn as a bare id.
- **Refresh counts** that an older build recorded for `'wares'` are ignored. So are Wares sales booked
  at refresh index above 0 earlier today.

## Verification

- `pnpm run generate:contracts` (superproject root): ran clean. `turbo run build --filter=@singularity/pmd-capture` was needed for the e2e typecheck.
- `pnpm run lint`: exit 0. `NODE_OPTIONS=--max-old-space-size=6144 pnpm exec eslint . --no-cache`: 0 errors. A bare `--no-cache` run hits Node's default 2 GiB heap.
- `pnpm run typecheck`: clean.
- `pnpm run test:dir src/app/features/town`: 161 files, 2761 passed. `src/app/shared/config`: 50 files, 1617 passed. `src/app/shell`: 28 files, 164 passed.
- `pnpm run validate:story-keys`: passed. `pnpm run validate:market-items`: in sync.
- `pnpm run e2e:build`: built.
- Full `pnpm run test`: 1572 files, 26819 passed, 17 skipped, exit 0.
- Playwright was not run, because a fleet job cannot run it. CI runs the e2e changes.

## Follow-ups

- `libs/pmd-shared/pmd-contracts/src/wares.ts` (superproject) still names `BALANCE.wareStockSize`, `BALANCE.wardrobeShelf`, `BALANCE.crafting.workshopScrolls` and shop.config's `rotation()` in its comments as "today's client numbers". Those are deleted now, so the comments should say they were the client's numbers until #4598.
