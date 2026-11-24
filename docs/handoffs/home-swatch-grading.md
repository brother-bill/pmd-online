# Home swatches: every tileset graded as wall and floor in the 3D room (#4727 T3)

Part of #4727 (ticket T3, #4732). `SWATCH_FIT` (T4, #4729) was all `fine`.
Now each of the 104 tilesets has a wall grade and a floor grade, set by
looking at the tileset in the woven 3D room (T2, #4730), never from its
name.

## What changed

| File | Change |
|---|---|
| `src/app/shared/config/swatch-fit.config.ts` | All 104 rows graded. Walls: 17 `best`, 39 `fine`, 48 `unsuited` (56 offered). Floors: 9 `best`, 70 `fine`, 25 `unsuited` (79 offered). The header now points at `curation.md` and `kept/` and no longer says every row is `fine` |
| **new** `docs/art/home-surfaces/curation.md` | The bar, totals, the three reviews, and one line of reason per tileset per surface (104 rows) |
| **new** `docs/art/home-surfaces/woven/` | The capture of all 104 rooms before any grade changed: `sheet-both-01..05.jpg` (labeled room sheets) and `capture.json` (every apply `applied`) |
| **new** `docs/art/home-surfaces/kept/` | `sheet-wall-01..03.jpg` (56 walls) and `sheet-floor-01..04.jpg` (79 floors): every offered swatch, `best` first |
| **new** `scripts/home-surfaces-kept-sheets.cjs` | Builds `kept/` from the room shots and the grades in `SWATCH_FIT`. It cuts the back wall's face for a wall and the floor's back half for a floor (clear of the player and the door). A kept row with no shot fails the run |
| `scripts/capture-home-3d-surfaces.cjs` | `--title <word>` for the sheets' heading, which said "before" whatever the run was. The default is still `before` |

## Behavior (decided)

- **The bar, applied.** A hedge, a row of treetops, tall grass, cloud, sea,
  flame or lava on a wall face is `unsuited`. So is a floor of water, sky,
  void, lawn or meadow. Crystal walls count as rock and stay. Snow or sand
  walls that read as plaster also stay. Tufts and flowers scattered on earth
  stay on a floor. Grass as the ground itself does not.
- **`best` means a built or dressed surface**: masonry, brick, logs, or laid
  paving and cobbles. Rough rock, earth, sand and ice are `fine`.
- **Nothing was cut for clipped tiles or misaligned seams.** None showed in
  any of the 104 rooms, as T2's second review found for its five.
- **Thin tilesets (T1's survey)**: the three one-middle floors are water and
  `unsuited` anyway, and the one-middle wall (SouthernCavern1) is grass.
  RockMaze's two-middle wall reads as stone courses and stays `fine`.
- **Tiny Woods' wall is `unsuited`** (a grass band upright over the dirt
  cliff). Its floor stays `fine`. A save that has cleared only Tiny Woods
  therefore sees no wallpaper on the Wares shelf. It gets the existing
  `none-here` line (T4's handoff decided that case), and any Tiny Woods
  wallpaper already owned still draws and sells back.
- The grades are a judgment from the default framing at DPR 1 under
  SwiftShader. A real GPU at a higher DPR shows the same texels sharper, so
  no grade should depend on that.

## The three reviews of the kept sheets

1. Walls: WyvernHill and TinyMeadow `best` → `fine` (sprigs along every
   cell). CrystalCave2 `unsuited` → `fine`, to match the other crystal walls.
2. Floors: the floor cut moved off the player and the door. FarAmpPlains,
   GrassMaze and AppleWoods `fine` → `unsuited` (they read as fields).
   MtSteel1 `best` → `fine` (nearly flat).
3. Everything again: TinyMeadow's wall `fine` → `unsuited` (one leaf sprig
   per cell on both bands, a grid as well as foliage). Nothing else moved.

## Specs

Only the coverage checks read a real grade. The Kecleon dialog spec and the
store's fit block seed their own tables. The store's other tests take the
first offered swatch (`offeredSwatch`). `shop.config.spec.ts`'s first-wall
lookup only reads `wareKindKey`, which ignores grades. So no spec changed.

## Reproduce

```bash
node ../../scripts/fleet-e2e-bundle.mjs pmd-online
(cd ../../dist/apps/pmd-online-e2e/browser && python3 -m http.server 4374 --bind 127.0.0.1 &)
node scripts/capture-home-3d-surfaces.cjs http://127.0.0.1:4374 \
    --out docs/art/home-surfaces/woven --shots dist/home-surfaces-woven --title woven
node scripts/home-surfaces-kept-sheets.cjs
```

Capture before grading anything `unsuited`: the editor refuses to apply it.

## Verification

From `apps/pmd-online/`, on the final grades:

- `pnpm run test:dir src/app/shared/config src/app/features/home/services
  src/app/features/town/ui/dialog/kecleon-shop-dialog`: 82 files, 2540
  tests passed (2 skipped).
- `pnpm run typecheck`: passed (all five projects).
- `pnpm run lint`: passed. No exported type, lockfile or rule changed, so
  the cached run stands.
- `pnpm run test` (full suite): 1653 of 1653 files, 29,336 tests passed
  (17 skipped), exit 0.
- `pnpm run lint:spelling`: passed after `curation.md` and this note.
- The capture: all 104 rooms, every wall and floor apply `applied`, no room
  timed out (`woven/capture.json`). No e2e spec was added or changed, so no
  Playwright spec ran.
