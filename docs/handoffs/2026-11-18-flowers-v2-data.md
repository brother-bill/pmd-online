# Flowers v2 data: twelve breeds, items, recipes, model slots

Owner request, 2026-11-18: "much more robust flower growing. We need a dozen
more breeds of flowers. They also need to have 3d models." The rules landed in
#1515 (`2026-11-18-flower-growing-v2.md`), the art in
`2026-11-18-flower-art-order.md`. This ticket is the DATA half: every row the
art needs. The next ticket draws it (v2 handoff items 8 and 9).

## What landed

| File | What |
|---|---|
| `src/testing/fixtures/objects-manifest.json` | Re-emitted: 508 sheets, the 34 `Flower_<Species>_Base/Petals.None` strips among them. |
| `shared/config/flower-species.config.ts` | Twelve rows (rose … gracidea) exactly as the art order: colors, 27-row tables, hybrid, stock, seed row, Wild row, `firstSeed`. `pink` 0xf09ac0 and `green` 0x6fbf5a in `FLOWER_COLOUR_TINT`. All 17 rows carry `stageStrip`. `models` is now `flower_seed`, `flower_sprout`, and `flower_<species>_bloom` for bud, bloom and wilted. |
| `shared/config/flower-genetics.ts` | `FLOWER_STAGE_STRIP_SHEETS` (the 34 strip keys), so specs, the audit and the icon chain can tell a stage strip from a sway strip. Stale comments fixed. |
| `shared/config/model-registry.ts` | The 25 `flower_<species>_<stage>` placeholders are gone. 19 rows, `flowerShipped()`: shipped, tiered, scale 0.5, yOffset 0. `flowerModelId` and `gardenModelIds` changed with them. |
| `public/asset-attribution/manual.json`, `THIRD_PARTY_NOTICES.md`, `credits.generated.ts` | A `kind: "model"` row for each of the 19 (sha256 of the desktop tier, triangles per tier), and notice rows for the PixelLab strips (34), the PixelLab icons (16) and the Tripo models (19). |
| `shared/config/furniture-registry.ts` | 36 bed rows, `flowers_<species>_1`, `_2` and `_wild`, each a still `prop()` on `Flower_<Species>_Base.None` through `stageStripBed()`. Labels, and the article for "Cosmos". |
| `shared/config/item-registry.ts` | Materials: `bloom_<colour>` ×10, `compost`, `lucky_clover`, `honey`. Tools: `watering_can_copper`, `watering_can_gold` (`GARDEN_CAN_IDS`). Info-pane lines for the garden tools and Compost. |
| `shared/config/balance.config.ts` | `BALANCE.gardenV2.canPrice` (Copper 1500/300, Gold 4000/800). |
| `shared/config/shops/shop.config.ts` | `gardenShelf` offers the next can above the best one owned; the cans file under Plants. |
| `features/town/ui/dialog/kecleon-shop-dialog` | Three lines: passes the owned cans to `gardenShelf`. |
| `shared/config/craft-recipes.config.ts` | Copper and Gold Watering Can, and Compost. |
| `shared/lib/craft-resolver/craft-catalog.ts` | The cans' source is Kecleon's counter (the garden shelf). |
| `shared/lib/items/item-icon.ts` | A bed on a stage strip shows its seed icon in the bag, not the strip. |
| `scripts/audit-furniture-projection.ts`, `docs/art/furniture-projection-audit.json` | A stage-strip bed is judged on its bloom frame. Rerun: 346 rows, all 36 new beds `ok`, no old row changed. |
| `public/i18n/en.json`, `i18n/translation-state.json` | 36 `story.home.furniture.*`, 12 `story.home.garden.species.*`, 2 `story.home.garden.colour.*`. `i18n:state` re-run. |
| `docs/design/31-*.md` | §2.4's art bullet says what landed. |

## Behavior (decided)

- **New beds are 2×2, `feet: 3`.** A 32 px frame is two cells, as on the 32 px
  sway strips. Every delivered frame stands on pixel row 28 (measured on the
  PNGs), so 3 px below the contact line. The projection audit agrees.
- **Labels name the color the stock blooms** ("Yellow Sunflower", "Red Mum").
  Rose, orchid and gracidea bloom pink from both of their beds (`021` and
  `101`), so their `021` bed is the "Cutting".
- **Only the rose and the lavender are sold** (`shopWeight` 3). Every other
  new bed has `shopWeight` 0 until its first-seed system hands it out. The
  spec now fails a non-shop species with a bed on the roll.
- **The "unusual" rules are not fields yet** (sunflower shade, cosmos double
  cloning, hyacinth fragrance, mum winter, windflower drift, lavender no
  weeds, bellflower Chimecho, orchid indoor, poppy closing in rain, lotus on
  water, gracidea clone-only). Each one is a garden-lib rule, out of a data
  ticket. Until then the lotus plants anywhere.
- **The cans are a ladder.** The shelf offers the plain can, then Copper once
  you own one, then Gold. A crafted better can needs the can below it as a
  `tools` entry, so it is not spent: the recipe spec forbids spending a tool.
  The better cans sell back (300 / 800), above the ore a craft spends.
- **Compost**: 3 Plant Fiber + 1 Oran Berry makes 3. One Compost a craft would
  break doc 53 §7's "crafted beats raw" rule at every material band.
- **Bloom rows are all the common band.** Colors are not rare by themselves
  now (purple and blue are ordinary on hyacinth and windflower).
- **No item row for the seed bag.** The service keeps bags in the garden
  record (`seedBags`). The `Seed_Bag.None` icon is unused, ready for the Team
  Log's seed-bag list (v2 item 10).
- **Bag icon of a new bed** is its `Seed_*` icon. A base strip without petals
  is only stems.
- **`'pull'` on the weeds row is not done.** It is not data only:
  `InteractVerb` keys `HOME_INTERACT` in `features/home/lib/home-interact.ts`,
  so the verb needs its row there and a handler in `plot.scene.ts` (v2 item 3).

## Visible until the drawing ticket lands

Resolved by `2026-11-18-flowers-v2-in-play.md`: the strips, the editor
thumb and the 3D tint, poses and per-cell plants are drawn. Kept for history.

- In 2D a new bed draws its WHOLE base strip (five stages, no petals) in its
  2×2 box, and the editor palette's thumb does the same. The 2D renderer must
  draw `row.stageStrip` (base, then tinted petals, frame
  `FLOWER_STRIP_FRAMES.indexOf(stage)`), in `placed-props.ts` and the editor's
  thumb. The rose and lavender beds are on the Wares roll today, so ship the
  drawing ticket with this one or right after.
- In 3D every flower now asks for a shipped model. Until `camp-3d-props.ts`
  tints `petals` and poses `head`, blooms show white petals and a bud or a
  wilt shows as a full bloom. Model facts: root `flower_<id>` > `stem` (`pad`
  on the lotus, `soil` on seed and sprout) and `head` > `petals` (material
  `petals`). Every file stands at y = 0 and fits 1 × 1 units; heights 0.35
  (seed) to 1.43 (sunflower). A 2×2 bed should draw four plants.

## Needs art (recipes not added)

| Recipe | Output | Sheet wanted |
|---|---|---|
| Bouquet (decor) | furniture, 1×1 surface piece | `objects/Bouquet.None`, 24×24 (drawn at 16×16) |
| Wreath (wall decor) | furniture, wall layer | `objects/Flower_Wreath.None`, 24×24 |
| Lucky Charm (trinket) | item | `item/Lucky_Charm.None`, 16×16 |

Flower Crown already exists: the `flower-crown` wardrobe piece, with art and
a 6 Plant Fiber + 2 Twigs recipe. It is unchanged. The v2 recipes ask for
"blooms of any colors", and a recipe input is one item id, so Bouquet, Crown
and Wreath need either fixed colors or an "any bloom" input in the resolver.

## Market items

`libs/pmd-shared/pmd-contracts/src/market-items.generated.ts` would change: +36 rows,
the new beds (furniture, 50 / 12). Materials and tools are not in it. Eight
more rows (crafting v2's meal box, drinks, berry snack, throwables) were
already pending from #1514. Not edited here; the pointer bump regenerates it.

## Checks

`pnpm exec eslint . --no-cache` 0 errors; import cycles at the ceiling (116);
typecheck; `i18n:state --check`; `validate:story-keys`; `audit:items` (CDN
HEAD checks) pass. Full unit suite: 1460 files, 26,553 tests passed.
