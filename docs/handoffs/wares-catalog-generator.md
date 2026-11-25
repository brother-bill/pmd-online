# WARES_CATALOG in the market-items generator — handoff (#4598)

Fleet job 6625, 2026-11-22. Part of #4598 (the server owns Sudowoodo's day
stock). api-time has no item, accessory or recipe registry, so it needs the
Wares counter's candidates generated from pmd-online's registries. They now
come from the existing generator, `scripts/generate-market-items.ts`, appended
to the file it already writes,
`libs/pmd-shared/pmd-contracts/src/market-items.generated.ts`. No new regeneration path,
no change to the bump script, no new compat gate.

## What changed

pmd-online (this PR):

- `scripts/generate-market-items.ts` builds the Wares rows, checks a floor per
  kind (furniture 140, wardrobe 30, scroll 150; today 164, 34 and 207), refuses
  a duplicate id and a furniture candidate with no furniture def, and appends a
  `WaresCatalogRow` interface and a frozen `WARES_CATALOG` to the generated
  file. The file header states the derivation rule, and so does the generated
  section's own comment. TRADE_RULES and every line that existed before come
  out byte for byte unchanged: the old file is an exact prefix of the new one.
- `src/app/shared/config/shops/shop.config.ts`: the Wares roll's inline
  furniture filter is now an exported `isWaresRollCandidate(itemId)`, which
  `dailyShopStock(_, _, 'wares')` and the generator both call. The roll's
  candidate list and its order are unchanged, so the day's stock is the same.
- `shop.config.spec.ts`: a test that every rolled Wares row passes the
  predicate, and that the predicate is exactly the brief's rule over
  ITEM_REGISTRY.

Superproject half (the same bytes the bump bot regenerates):

- `libs/pmd-shared/pmd-contracts/src/market-items.generated.ts` (regenerated).
- `libs/pmd-shared/pmd-contracts/src/index.ts` exports `WARES_CATALOG` and
  `WaresCatalogRow` beside the TRADE_RULES block.
- `libs/pmd-shared/pmd-contracts/test/wares-catalog.spec.ts`: ids unique and sorted,
  prices non-negative integers with buyPrice > 0, a slot on wardrobe rows and
  only those, all three kinds present (plus each kind's id prefix and shelf,
  and the freeze).

Merge order: the pmd-online PR first. If the superproject half lands alone,
pmd-online's `validate:market-items` (in `validate:content`) reports drift
until the other lands.

## Behavior (decided)

- **Sort order is UTF-16 code units** (`<`), not `localeCompare` as
  TRADE_RULES uses. `localeCompare` depends on the locale and treats `:` and
  `_` as ignorable, so api-time could not check the order with a plain
  comparison. The spec asserts strict `<` between neighbors, which proves
  sorted and unique together.
- **The furniture filter is shared, not restated.** The brief asked to
  import the helpers rather than restate them, and the roll's filter was
  inline, so it became `isWaresRollCandidate`. Reading it in both places
  means the two sets cannot drift.
- **Rows are frozen too**, not only the array, so api-time cannot change a
  shared row in place by mistake.
- The wardrobe and scroll rows are the full catalogs `wardrobeShelf` and
  `workshopShelf` rotate through. Owned pieces and known recipes stay a
  per-player filter on the client side; the catalog carries none of that.

## Verification

From `apps/pmd-online`: `generate:market-items`, then `validate:market-items`
(exit 0, "712 rules, 636 vault-eligible, 405 Wares rows"), `lint`,
`typecheck`, `test:dir src/app/shared/config/shops` (38 passed), eslint
`--no-cache` over the changed files, and the full `pnpm run test` (1568 files,
28,645 tests passed, 17 skipped, exit 0). From `libs/pmd-shared/pmd-contracts`: `build`, `typecheck`, `test`
(348 passed, 0 failed in the main run). `validate:market-items` first needs
`pnpm exec turbo run build --filter=@singularity/contracts` from the root,
because the freshness check sees the regenerated source as newer than the
built contracts.
