# Move category and bag marker icons: the art order (2026-12-04)

_For [doc 85](../../design/85-bag-and-move-lists.md) §6, the bag and move
lists outside battle. The owner offered the PixelLab subscription for this
art (2026-12-04). This is the order for the operator, who draws with
PixelLab and publishes to the CDN. Nothing in the game waits on it: until a
strip is on the CDN, every row draws the vector stand-in shown in
[mockup 06](../../design/85-bag-and-move-lists/06-art-order.svg)._

## The style

- **Size**: 16×16 cells, transparent, one frame each, laid left to right
  in one PNG strip with no gap (a strip of 3 cells is 48×16).
- **Style reference**: `ui/type-icons.png`, the 18 type icons made with
  PixelLab for this game on 2026-11-04. Same outline weight, same shading,
  same read at 1× on the HUD's night-blue panel (`#0b1633`).
- **Original designs**, not the main series' category or status marks.
- **The test that matters**: each cell read at game scale on the panel,
  beside a type icon, in the F3 Asset gallery and a menu row, never in an
  image viewer at 8×.

## The order

| # | Strip | Cell | What to draw |
|---|---|---|---|
| 1 | `ui/move-category-icons.png` | 0, Physical | A hard impact burst: an eight-pointed starburst in warm orange-red, a darker core |
| 2 | `ui/move-category-icons.png` | 1, Special | Energy rings: two concentric circles around a bright dot, in cool blue |
| 3 | `ui/move-category-icons.png` | 2, Status | Two stat arrows side by side, one up and one down, in pale silver-gray |
| 4 | `ui/bag-marks.png` | 0, Sticky | A small padlock, its body in salmon red, the shackle closed |
| 5 | `ui/bag-marks.png` | 1, Use in town | A five-pointed star in mint green with a one-pixel highlight |

The three category colors must stay apart from each other for a reader
with red-green color blindness. The shape carries it anyway (a burst, rings,
arrows), and the row always prints the category's word beside the glyph in
the move box.

## Wiring, once a strip is published

1. Upload the strip, then refresh the CDN key list with
   `pnpm run audit:asset-refs -- --write`, so `scripts/assets/cdn-keys.json`
   holds the new `ui/` key. The code names the key only after that:
   `asset-refs.spec.ts` fails a static key the list does not hold. (The
   check exists because `ui/type-icons.png` was named in code and answered
   404 in production for weeks; ticket 5066, 2026-11-28.)
2. Child BM-8 of doc 85 adds one loader per strip on the
   `TypeIconSheetService` pattern (`shared/components/type-icon/`): one
   image per app, a `ready` signal, the cell by index, the vector glyph
   until `ready` and when the strip never loads.
3. Nothing else moves: the glyphs are decoration beside words, so no
   label, key or spec of a list changes when the art arrives.

Credit: original art made with PixelLab for this game, recorded in
`docs/asset-attribution.md` when it lands.
