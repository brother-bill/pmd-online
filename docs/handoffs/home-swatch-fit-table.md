# Home swatches: the per-tileset fit table (SWATCH_FIT) and its consumers

Part of #4727. This adds the contract and the code that reads it. The
grading pass, T3 (#4732), fills in the grades.

## What changed

- `src/app/shared/config/swatch-fit.config.ts`: `SWATCH_FIT`, one explicit
  row per tileset in `DUNGEON_REGISTRY` (104), each
  `{ wall: SwatchGrade; floor: SwatchGrade }` with
  `SwatchGrade = 'best' | 'fine' | 'unsuited'`. Every row is seeded
  `fine`/`fine`, so nothing a player sees changes yet.
  - `swatchGrade(def, fit?)`: an animated (sheet) swatch is always `fine`.
    An atlas swatch reads its own tileset and section. An atlas with no row
    reads `fine`.
  - `swatchOffered(def, fit?)`: the grade is not `unsuited`.
  - `compareSwatchFit(a, b, fit?)`: `best`, then `fine`, then by id.
  - The table argument defaults to `SWATCH_FIT`.
- `src/app/shared/lib/home-layout/swatch-fit.token.ts`: `SWATCH_FIT_TABLE`,
  a root `InjectionToken` whose factory returns `SWATCH_FIT`. The store and
  the Wares counter read the table through it, so a spec can seed the grades
  it needs. No `provideX()`, so `app.config.ts` is untouched.
- `swatchShelf(cleared, fit?)` (`shop.config.ts`) drops what is not offered
  and sorts with `compareSwatchFit`. `unlockedSwatches` is unchanged, so the
  dev menu and the other code that reads it see every row.
- `HomeEditorStore`'s `swatches` drops what is not offered and sorts the
  same way. `applySwatch` still refuses anything not in that list
  (`swatch-locked`). A room already wearing an unsuited ref keeps it, and
  undo still restores one. No registry row was removed.
- Specs:
  - New `swatch-fit.config.spec.ts`: the table covers exactly the
    registry's tilesets, every grade is known, and the accessors and the
    ordering are tested.
  - `shop.config.spec.ts`: the shelf drops an unsuited row, puts `best`
    first, and still offers a sheet swatch whose still atlas is unsuited.
    "Both swatches of a cleared dungeon" now passes an all-`fine` table.
  - `home-editor.store.spec.ts`: tests that took the first wall or floor in
    `SWATCH_LIST` now take the first offered one (`offeredSwatch`). A new
    "swatch fit" block seeds a table: an unsuited swatch is left out of the
    list and refused, `best` comes first, and a room wearing an unsuited
    wallpaper keeps it through an apply and an undo.
  - `kecleon-shop-dialog.component.spec.ts`: the Wares swatch block seeds
    Tiny Woods' wall `fine` (so T3 cannot break the Tiny Woods tests) and
    its floor `unsuited`. A new test checks that the floor is off the Floor
    shelf and that the Sell tab still lists the one in the bag.
- No new user-visible string.

## Behavior (decided)

- A swatch that is owned, not applied, and unsuited is hidden from the
  editor. It stays in the bag or storeroom and still sells back at the Wares
  counter: the Sell list reads the bag by category (`furniture`), not the
  shelf. The Kecleon dialog spec pins this. The rejected alternative was to
  list such swatches last under a divider.
- An atlas with no row in the table reads `fine`, not `unsuited`. A gap
  should never hide a theme a player may already own, and the coverage
  spec fails until the row is added anyway.
- An animated swatch is `fine` whatever its still atlas's row says. The
  atlas pair is only the picture it shows until its strip is on the CDN.
- When everything cleared is unsuited, the shelf's empty line is the
  existing `none-here` ("nothing cleared makes one"), which is still true.

## For T3 (#4732)

- Edit the rows in `SWATCH_FIT` in place. No spec pins a real grade except
  the coverage checks, so any grades pass.

## Verification

From `apps/pmd-online/`: `pnpm run typecheck`, `pnpm run lint`, the
`test:dir` runs for `src/app/shared/config`, `src/app/features/home/services`,
`src/app/features/home/ui/home-editor` and
`src/app/features/town/ui/dialog/kecleon-shop-dialog`, and the full
`pnpm run test` (1634 files, 29,100 tests) all pass. No e2e spec was added or
changed.
