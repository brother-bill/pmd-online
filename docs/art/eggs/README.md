# The Egg's art (EG-8, doc 91 §4 and §9)

_Ticket EG-8 (#6574), the art lane of the Eggs plan
([doc 91](../../design/91-eggs.md)), drawn on 2026-12-16 by fleet job
10174. The owner's art bar (2026-12-15): styled after the game's existing
original art, unlit, hand-cleaned, no soft glow, previewed in the game._

## What it adds

Three files, one Egg drawn at three sizes, kept here under `cdn/` in the
CDN's own layout. The keys are `EGG_ART` in
`src/app/shared/config/egg-art.config.ts`.

| Key (under `cdn/`) | Size | Where the game draws it |
|---|---|---|
| `item/Egg_Spotted.None.png` | 16×16 | The Egg's item icon: every bag row and tile (the storage dialog's bag tab, the town and dungeon bags), first in `itemIconChain` |
| `feature/eggs/v1/egg.png` | 24×24 | Kangaskhan Storage's Eggs tab, at 2× in its 48 px box |
| `feature/eggs/v1/hatch.png` | 256×40, eight 32×40 frames | The hatch dialog, at 3× (96×120 px) |

The hatch strip's frames, left to right (`EGG_HATCH_FRAMES`):

| # | Frame | Shown |
|---|---|---|
| 0 to 3 | Rest, lean left, rest, lean right | The wobble, looped while the hatch is written (at least 1 s) |
| 4 to 6 | A short crack, the crack all the way round, the top lifted off | Once the Egg has hatched, over 0.6 s, before the Pokémon's portrait |
| 7 | Upright, cracked all the way round | The still frame under reduced motion, while the hatch is written |

An Egg the hatch refuses (a full roster, the register not answering) never
cracks: the dialog shows frame 0, whole.

## Previews, in the game

Captured from the e2e build with the staged files served in place of the
CDN's (`scripts/capture-egg-art.cjs`, 1280×800):

- [`previews/eggs-tab.png`](previews/eggs-tab.png): the Eggs tab, a ready Egg.
- [`previews/bag-tile.png`](previews/bag-tile.png): the bag tab, the Egg carried, its tile and its detail.
- [`previews/hatch-dialog.png`](previews/hatch-dialog.png): the hatch dialog on frame 6.
- [`previews/hatch-frames.png`](previews/hatch-frames.png): the dialog's stage at each of the eight frames
  (`montage` of the per-frame captures, cropped to the stage).

## How it was made

1. **PixelLab, for the shape.** Four `create_image_pro` runs, 64 candidates
   each, on 2026-12-16:
   - `99d2f252-53c1-4787-b66d-f94f0f907227` (32×32, styled on PMDO's
     `Berry_Oran` at 2×) and `998241d1-e37d-4f14-8ad9-d3586d14d0f7` (16×16,
     styled on PMDO's `Egg.None`): rejected. The first drew 16 px eggs in
     2×2 blocks; the second traced PMDO's own Egg outline, which would not
     have been ours.
   - `449eea48-b04a-440a-b188-62cefe533348` (32×32) and
     `f755b233-bfd6-4842-a900-97f32facd1b4` (24×24), locked to the palette
     below: the shape is right (a tall egg, narrower at the top), but the
     palette lock painted every shadow as black or as a hole. **Candidate 0
     of `449eea48` is the silhouette used**, as the egg curve in the script.
2. **The drawing.** `scripts/egg-art/draw-eggs.mjs` draws every frame from
   that silhouette: an ellipse whose half-width grows toward the base, a 1 px
   black outline, the shell and spots in hard bands lit from the top left,
   the spots and the crack in the Egg's own frame so a wobble tilts them with
   the shell while the light stays put. The split frame is two pieces, each
   outlined on its own.
3. **Hand clean-up**, kept in the script as `PATCHES` so a redraw keeps it:
   the icon's one-pixel top-right spot made two pixels, and the cap's middle
   tooth's green tip made shell. PixelLab's pixel-art score for the strip:
   99 of 100 (its one note: banding).

`node scripts/egg-art/draw-eggs.mjs` writes the three files;
`node scripts/egg-art/draw-eggs.mjs --check` fails when a committed file is
not what the script draws.

**The palette**, every pixel one of these or transparent:

| Role | Value |
|---|---|
| Outline, crack | `#000000` |
| Shell, lit band | `#fffbea` |
| Shell | `#f4e7b4` |
| Shell, shade | `#d7bf7d` |
| Shell, rim of the shade | `#b39a5c` |
| Spot, lit / plain / shade | `#9ad86a` / `#58ad3e` / `#2f7a2c` |
| Inside of the split shell | `#5c4526` |

Unlit: no gradient, no dither, no glow. The crack is a dark line, and the
split shell shows its inside in shadow, never light from within.

## Published

All three files are on the CDN at their keys (2026-12-16), byte for byte
the ones under `cdn/`, with their attribution rows in
`public/asset-attribution/manual.json` and `owned-art.json`. The Egg's
registry `texture` is `Egg_Spotted.None` (2026-12-20), so the bag and a
dungeon floor draw the same Egg, and `itemIconChain` is that one link. If a
file ever fails to load, the Eggs tab falls back to the item icon and the
hatch dialog to its drawn stand-in Egg (`egg-hatch-dialog.component.ts`).
The specs hold each fallback.

## Open items

- #6574 done: the three files are published, their attribution rows are
  in `manual.json` and `owned-art.json` (provenance: PixelLab's shape, drawn
  by `draw-eggs.mjs`, CC BY-NC-SA 4.0), the Egg's registry `texture` is
  `Egg_Spotted.None` so the dungeon floor draws it too, and `ownArt` in
  `item-icon.ts` has no Egg line.
