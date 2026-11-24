# Bag and Wares shelf group furniture by set (#4820 part 5)

## What changed

- `features/home/lib/furniture-sets.ts`: `furnitureSetOf(furnitureId)` (the
  set, or undefined) and `compareBySet(a, b)` (table order, a piece in no set
  after every set, a tie inside one set for the caller to break by name).
  Both read `FURNITURE_SETS` once at load, so a set added at the end of the
  table joins both surfaces with no further edit.
- Editor Bag, Furniture tab (`home-editor.store.ts` `refreshCatalogue`): rows
  sort by set, then by `def.label`, pieces in no set last. The row's meta line
  ends with the set's name ("Woodland Cottage set", `.row-set`, panned by
  `appAutoScrollLine` like the Sets tab's detail line), and `rowLabel` ends
  with the same words after the localized separator. The list is still one
  flat `appPmdCursorList`: no headings, no new focus stops. The Sets tab is
  untouched.
- Wares counter (`kecleon-shop-dialog.component.ts`): `shelvedStock` sorts
  the day's roll by set, then by the shown name (`localeCompare` in the page
  language), before the tab filter, so every furniture shelf comes out in that
  order. The rows built from the save (swatches, the garden, the workshop)
  keep their places after it, and the other counters keep the stock's order.
  `cellDetail` adds "Woodland Cottage set, 3 of 6 owned" on the Buy side, so
  it is in the cell's `aria-label` and on the Buy panel's sub line.
  `shop.config.ts` is untouched (it may not import a feature).
- i18n: `story.home.editor.row-set` and `story.shop.wares.set_progress` in
  en, es and ja, with `i18n/translation-state.json` updated by
  `pnpm run i18n:state`.

## Behavior (decided)

- "Owned" for a set's progress means distinct members with at least one copy
  in the bag, the storeroom (locked copies included, `ownedCopies`) or placed
  at home (`isFurniturePlaced`), which is the same rule the Workshop shelf
  uses for a station. It is re-read in `refresh()`, so a purchase moves the
  count. The total is the set's whole member list, not `minPieces`.
- "Hover detail" here means the Buy panel. The Wares hover card is off on
  purpose (owner, 2026-11-13: one place for a ware's details), so the set
  line goes where that card's words went: the panel's sub line and the
  cell's accessible name.
- The Sell side does not name a set, the same as the season line.
- The Bag's tie-break stays `def.label` (the English label), as the ticket
  says and as the sort was before. The Wares tie-break is the name the cell
  shows.

## Tests

- `furniture-sets.spec.ts`: `furnitureSetOf` for every member and for a piece
  in no set; `compareBySet` order and ties. `furniture-sets.config.spec.ts`
  already held "a piece is in at most one set" and "every member is a
  registry row", so it is unchanged.
- `home-editor.store.spec.ts`: the palette order. `home-editor.component.spec.ts`:
  the meta line, the accessible name, and a flat list with no headings.
- `kecleon-shop-dialog.component.spec.ts`: the Seating shelf order, the set
  progress in the label and the Buy panel (bag and placed pieces counted),
  and a purchase moving the count.

## Verification

- `pnpm run lint`: pass. `pnpm run typecheck`: pass.
- `pnpm run test:dir src/app/features/home`: 212 files, 6401 tests pass.
- `pnpm run test:dir src/app/features/town`: 190 files, 3948 tests pass.
- `pnpm run test`: 1655 files, 29371 tests pass (17 skipped).
- e2e, NOT RUN: `node ../../scripts/fleet-e2e-bundle.mjs pmd-online` built,
  but `npx playwright test tests/home-3d.spec.ts tests/wares-shelves.spec.ts`
  was refused at config load ("this fleet runner predates the named-spec
  allowance (FLEET_E2E_STATE_DIR is unset)"). Neither spec matches on the
  tail of a row's label (`home-3d` matches `^Wooden Chair,`, and
  `wares-shelves` takes the text before the first comma), so the new suffix
  should not affect them, but CI has to confirm that.
- Setup in a fresh worktree: `pnpm run i18n:state` needed
  `pnpm exec turbo run build --filter=@singularity/http-contract`, then
  `pnpm run generate:contracts`, then
  `pnpm exec turbo run build --filter=@singularity/pmd-capture`, all from the
  superproject root.
