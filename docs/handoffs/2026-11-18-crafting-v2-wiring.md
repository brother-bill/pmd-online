# Crafting v2 wiring (2026-11-18)

Follow-up to crafting v2 (#1509) and its art order
(`2026-11-18-crafting-art-order.md`). Every delivered piece now has a
registry row, a recipe and a learn source.

## What landed

- **Fixture.** `pnpm run emit:objects-manifest`: 474 sheets. The script asked
  the edge for the manifest and got a stale copy (438 sheets, `cf-cache-status:
  HIT`), so it and `audit-furniture-projection.ts` now ask past the cache
  (`?fresh=<now>`, `cache: 'no-store'`).
- **Furniture, 51 craft-only rows** (`source: 'craft'`, `shopWeight: 0`):
  the order's 32 pieces and the extra `statue_eevee`, the sixteen starter
  tents, `cafe_juice_press` and `tile_signal` (an animated floor tile on the
  strip the floor swatch and the Trigger trap already use). Each one has a
  camp model slot (`placeholder`) when it stands in the yard.
- **Items.** Materials `stone` (common), `paper` and `dye` (uncommon).
  Power-ups `meal_box`, `berry_snack`, `power_drink`, `guard_drink`,
  `swift_drink`, `stick`, `corsola_twig`, `cacnea_spike` at the order's buy
  prices, sold at about 30%, on Kecleon's counter (`shopWeight` 2 to 4, which
  the power-up spec requires), never floor loot.
- **Haul.** `stone` is common in `rock`, `cave` and `mountain` and uncommon in
  `ruin` (`BALANCE.crafting.haul.table`, edited in place: four lines).
- **Wardrobe.** The ten sources moved to `docs/art/wardrobe-src/` with their
  `WARDROBE_SOURCES` rows. `pnpm run convert:wardrobe-art` made their pixels.
  They are crafted pieces (`earnedBy: craft:<recipe>`).
- **Recipes, 72 new** (206 in all, 198 from scrolls): one per piece on the
  order's station, plus `paper`, `dye`, the tents (sewing machine: cloth,
  string, plank, dye; needle and saw), the juice press (anvil) and the signal
  tile (potter). Every invariant spec from #1509 holds.
- **Names** in `en.json` only: `story.home.furniture.<id>` and
  `story.wardrobe.<id>`. Items have no i18n namespace; their English name is
  the registry's `name`, as for every other item. No namespace carries
  descriptions, so none were added. `i18n:state` recorded the new keys.
- **Credits.** `THIRD_PARTY_NOTICES.md`: a 33-piece furniture row and an
  11-icon item row, and the Wardrobe row went from 48 to 58. Regenerated
  `credits.generated.ts`. The starter tents were already credited.
- **Docs.** Doc 53: the §15 "New art" paragraph and two scroll-cycle lines.
  The art order's intro and its delivered section now say it is wired.

## Behavior (decided)

- **Footprints.** The art order says "up to about 28 px is one tile, wider is
  two". At 2/3 a 31 to 34 px piece draws 21 to 23 px wide. That breaks the
  projection audit's rule (a), which allows 4 px either side of the
  footprint, on one cell and on two. One cell at 20 px is 0.59 to 0.65 of
  the source, close to the standard 2/3. Two cells would need about 0.85,
  which draws the piece a third bigger than its neighbors. So 34 px and under
  is one cell, wider is two, and the Outlaw Board is three. Every piece is
  one row deep, so it collides only under its base. That covers the Outlaw
  Board ("post row only") and makes the Treasure Chest 1×1, not the 2×2 the
  order proposed for a 40 px drawing. The rule and each row's scale are
  pinned in `animated-objects.config.spec.ts`.
- **Starter tents** are 4×3, `yardOnly`, with a `sleep` verb. Each 120² canvas
  draws at 64 px, like the Little House.
- **Single-effect items.** The order asked for two effects on two items. An
  `ItemDef` has one effect, so each keeps its main one. `meal_box` fills 100
  belly and does not heal. `berry_snack` heals 50 HP and does not fill belly,
  which makes it weaker than an Oran Berry for now.
- **Held-item looks** use `-look` ids (`pecha-scarf-look`, … `insomniscope-look`)
  so neither a recipe id nor a name can be mistaken for the held item.
  `guild-badge`, `explorer-hat` and `ribbon-bow` keep plain ids.
- **Learn sources.** No `story` or `rank` recipe source exists, and no hook for
  one was within reach, so Lugia, Jirachi, Manaphy, Groudon, the five
  trophies and the guild badge are scroll recipes.
- **Theme tags.** Paper and the Oran, Pecha and Cheri Berries map to
  `plant_fiber` in `recipeThemes`, so `dye` and `berry_snack` scrolls can be
  taught on a clear. The two berry baskets keep the same tags.
- **3D box cuts.** Four new storage pieces are box candidates. Their cuts are
  rejected in `BOX_CUT_REJECTED`: the gummi shelf's cut would lay its top jars
  flat, and the other three have no cut. They stay cards.
  `outlaw_board` is in `NOT_A_BOX` beside the mission board.
- **Test fillers.** Three specs used `'stone'` as a made-up filler id. It is a
  real material now, so they use `'rubble'` instead.
- **es/ja.** `wardrobe-art.spec.ts` now checks the ten new pieces in English
  only (`ENGLISH_FIRST`). They show their English names in es and ja until a
  translation lands.

## Verification

- lint (`NODE_OPTIONS=--max-old-space-size=6144`): 0 errors. typecheck: all
  five projects clean. Full unit suite: 1456 files, 26,302 tests passed.
- `audit-item-assets`, `i18n-state --check`, `validate-story-keys`,
  `validate-dungeon-registry` and `validate:credits` pass.
- The projection audit's contact sheet (`pnpm run audit:furniture-projection
  --only <ids>`) shows every piece on its footprint: feet on the bottom row,
  nothing clipped, overhang upward only. 45 of the 51 rows are `ok`. The
  other six are `new-art` under rule (d). Five are starter statues on a round
  plinth, which the silhouette test reads as a corner (a false positive). The
  sixth, the deluxe chest, really is drawn corner-on.
- **Wiki:** no wiki spec count changed.

## Not done here (outside this repo, or optional)

- **`libs/pmd-shared/pmd-contracts/src/market-items.generated.ts` (superproject).** The
  eight new consumables need rows there. `pnpm run generate:market-items`
  writes them (all `common`/`uncommon`, `vaultEligible: true`). The file lives
  in the superproject, not on this branch, so `generate-market-items.ts --check`
  (part of `validate:content`) fails until that change lands with this one.
  It also widens the daily board's reward pools.
- Follow-ups the order calls optional or that need a new mechanic:
  - an `emissive` night glow for furniture (the guild lantern, the campfire,
    Jirachi, the Wonder Tile plinth)
  - a `play` verb with a chime for the Chimecho stand
  - a `storage` verb for the Kangaskhan Rock
  - `read` lines for the Expedition Map and the Pelipper post box
  - a two-effect food kind (belly and HP) for the Meal Box and the Berry Snack
  - `story` and `rank` recipe learn sources for the rows above
- Art follow-up for the operator: a front-on redraw of
  `Treasure_Chest_Deluxe`. Optionally, tell rule (d) about round plinths, or
  add those statues to a judged-ok list.
- `scripts/audit-item-assets.ts` reads the objects manifest without busting
  the cache too. It passes, but it counts 438 sheets.
