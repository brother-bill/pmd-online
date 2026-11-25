# Wares: two daily set slots (owner, 2026-11-24)

**This needs a pmd-contracts change AND an api-time deploy.** api-time rolls the Wares day stock
with pmd-contracts' `waresStockForDayKey` and checks every purchase against it. Until api-time is
rebuilt on this pmd-contracts and deployed, the server keeps offering the old roll (no set slots),
and the client shows whatever the server answers. Nothing breaks in between, because the client
never rolls a stock. **The operator warns the owner before that api-time deploy.** The
pmd-contracts change is in the superproject commit on this branch (`libs/pmd-shared/pmd-contracts`), and the
pmd-online commit only touches the generator that writes into it and specs/docs. Neither changes
a wire shape, so no consumer has to land first. api-time picks the new roll up from the library
with no code change of its own.

## What landed

- `libs/pmd-shared/pmd-contracts/src/wares.ts` (superproject):
  - `WARES_CONFIG.setSlots: 2`.
  - In `waresStockForDayKey`, after the everyday furniture draw (6 to 12 rows, unchanged), up to
    `setSlots` more furniture rows are drawn uniformly without replacement from the set pool,
    each with the same 1 to 3 quantity roll, at its list price, `seasonal: false`.
  - The set pool is the everyday furniture rows of `WARES_CATALOG` flagged `set: true`, less the
    rows the day's draw already holds.
  - The header doc lists the set slots as the fourth part of a day's stock.
- `libs/pmd-shared/pmd-contracts/src/market-items.generated.ts`: regenerated. 32 furniture rows carry
  `set: true` (cottage, cafe, crystal, music, spooky, winter members sold at the counter).
  `WaresCatalogRow` gains `set?: true`.
- `scripts/generate-market-items.ts` (pmd-online): emits `set: true` on a Wares furniture row when
  any `FURNITURE_SETS` row lists its id. `validate:market-items` therefore fails when a set is
  added or edited without regenerating.
- Specs:
  - `libs/pmd-shared/pmd-contracts/test/wares.spec.ts`:
    - the furniture count is now `stockSize` + `setSlots`, with at least two set rows a day;
    - a golden of three days' everyday draws, recorded from the roll before this change, proves
      those rows did not move and exactly two set rows were added;
    - no seasonal set piece outside its window;
    - every pool row turns up, and sets mix, over 2027;
    - **for every game day of 2027, every row `waresStockResponseFor` (the GET) answers passes
      `waresPurchaseVerdict` (the check) at its price and quantity, and one more is
      `over-stock`.**
  - `libs/pmd-shared/pmd-contracts/test/wares-catalog.spec.ts`: `set` appears only as `true`, only on
    furniture.
  - `src/app/shared/config/shops/shop.config.spec.ts`: for a year of days, every row the client
    shelves, checked the way `KecleonShopDialogComponent.serverAllows` checks it (qty 1, list
    price), passes api-time's verdict, and every set row the server stocks is one this build
    shelves.
  - `src/app/features/home/config/furniture-sets.config.spec.ts`: the catalog's `set` flags are
    exactly the `FURNITURE_SETS` members the counter sells.
- `docs/art/furniture-sets-2026-11/README.md`: a "Built" line under the set slots section.
- `e2e/tests/wares-shelves.spec.ts`: two comments that said "6 to 12 rows" now name the set slots.

## Behavior (decided)

- **Seasonal set pieces are not in the set pool.** The spooky and winter set members are
  `WARES_SEASONS` wares, which are out of every everyday roll all year and all stocked inside
  their window anyway. Putting them in the slots would sell Halloween pieces in March. So today's
  pool is the 21 cottage, cafe, crystal and music pieces. The five new sets in the design doc join
  it when their `FURNITURE_SETS` rows land and the catalog is regenerated.
- **"Same seed" is the same stream, continued.** The slot draw (both picks, then both
  quantities) runs on the day's `wares:<dayKey>` stream after the everyday draw and its
  quantities, so every everyday row a player could see before is still there with the same
  quantity.
- **No new wire field.** A set-slot row is an ordinary `seasonal: false` row. The GET's schema
  and the OpenAPI document are unchanged (its description, furniture rolled from the Wares
  catalog, still holds), so the generated clients do not move.
- **The flag is a bare `set: true`, not the set's id**, as the brief asked. The roll only needs
  membership. The app still owns which set a piece belongs to.

## Verification

- `libs/pmd-shared/pmd-contracts`: `pnpm run test` (all pass), `pnpm run typecheck`, `pnpm run lint`.
- `libs/contracts`: `pnpm run test` (all pass).
- `apps/pmd-online`: `pnpm run lint` (exit 0), `pnpm run typecheck` (exit 0), `pnpm run test`
  (1660 files passed), `pnpm run validate:market-items` (in sync, 405 Wares rows).
- e2e: `tests/wares-shelves.spec.ts` on the fleet bundle, 4 passed (49s). It routes the GET to
  `waresStockResponseFor`, so it ran on today's roll with the slots in.
- Not done: no live api-time run, since nothing here deploys.
