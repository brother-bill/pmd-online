# Flower craft pieces: art delivered, wiring to do

Follow-up to the flowers v2 handoff (`2026-11-18-flower-growing-v2.md`,
call-site item 7). The four crafted pieces that had no art now have it.
All of it is live on `https://assets.tahatime.com`; nothing is left to
generate. Source: PixelLab, 2026-11-18.

| Piece | Kind | Art | Size |
|---|---|---|---|
| Bouquet | decor | `objects/Bouquet_Vase.None` (red, yellow, white, in a clay vase) and `objects/Bouquet_Wrapped.None` (paper wrap); icon `item/Bouquet.None.png` | 32×32, icon 16×16 |
| Wreath | wall decor | `objects/Wreath_Flower.None` (mixed blooms) and `objects/Wreath_Ribbon.None` (pink and blue, with a bow); icon `item/Flower_Wreath.None.png` | 32×32, icon 16×16 |
| Flower Crown | wardrobe, head | `docs/art/flowers-v2-wardrobe/Wear_Flower_Crown.None.png` (wired as the Bloom Crown: now `docs/art/wardrobe-src/Wear_Bloom_Crown.None.png`) | 16×16 |
| Lucky Charm | trinket | `item/Lucky_Charm.None.png` | 16×16 |
| Clover weeds | garden prop | `objects/Weeds_Clover.None` (a weed patch with a four-leaf clover in it) | 32×32 |

The five object sheets are in the live `objects/manifest.json` (513 sheets);
run `pnpm run emit:objects-manifest` to refresh the fixture.

## Wiring

- **Bouquet, Wreath**: `FURNITURE_REGISTRY` rows (the wreath hangs on a wall,
  in the pattern of the existing wall pieces) and the recipes from the v2
  handoff: Bouquet = 5 blooms of any colors + 1 String; Wreath = 6 blooms +
  3 Twigs. Each piece has two looks; use the second as a variant if the
  registry has variants, otherwise make it a second recipe with a color
  requirement (Wreath with a bow = 3 pink + 3 blue blooms + 3 Twigs).
- **Flower Crown**: move the PNG into `docs/art/wardrobe-src/` together with
  its `WARDROBE_SOURCES` row and `ACCESSORIES` entry (slot hat, anchor head),
  then `pnpm run convert:wardrobe-art`. Recipe: 4 blooms + 2 Plant Fiber.
  The PNG sits outside `wardrobe-src/` until then because
  `wardrobe-art.spec.ts` requires that folder to equal `WARDROBE_SOURCES`.
- **Lucky Charm**: an item row and the recipe 1 Lucky Clover + 1 String.
  What it does is a design choice: the suggestion is a held trinket that
  nudges the garden's breed chance up a little while carried, within the
  cap in `BALANCE.gardenV2`.
- **Clover weeds**: draw `Weeds_Clover.None` for a weed patch that will give
  a Lucky Clover when pulled, so a player can see which patch is worth it.
- English names and descriptions as keys in `public/i18n/en.json`; credit
  rows in the form the other PixelLab pieces use.

Wired on 2026-11-18: `records/handoffs/2026-11-18-flower-crafts.md`.
