# The guild entrance under the square: the art order (2026-12-14, PixelLab round 2026-12-15)

_For [doc 87](../../design/87-guild-redesign.md) §3.5, the Lampkeepers'
Guild's way in at the hole by Ampharos's desk. **Nothing here is finished
before the owner picks a concept** (doc 87 §3.5.7, ticket G-2's gate,
#6763). Then the build ticket (G-3) orders the rows of the picked concept
only. Every piece already exists as PixelLab's concept, painted into a crop
of square v5 and written into a v5 export by
`scripts/guild-entrance/pixellab_concepts.py`. The job ids, seeds and
prompts are in
[`pixellab-provenance.json`](../../design/87-guild-redesign/entrance/pixellab-provenance.json).
The order is to bring the picked one to shipping quality: the standing
pieces cut out with their foot lines, and any soft or noisy pixels cleaned
(a PixelLab inpaint on that spot, or by hand), at the same size and place.
No script-drawn art (owner, 2026-12-14). The first round's 3D blockouts
are doc 87 §3.5.8's appendix, kept for a 3D square later._

## The style

- **The square's own**: square v5's palette and outline, at its texel
  density (16 px a cell). PixelLab was given the square itself as context,
  so the style references are the pieces already on the site:
  `objects/dome-body.png`, `objects/guild-ampharos.png`,
  `objects/lamp-e-guild-s-824-393.png` and the sand and grass of `base.png`.
- **The Lampkeepers' mark**: a gold oil lamp on navy, as PixelLab drew it
  on every banner. Original, not a main-series emblem.
- **The test that matters**: each piece read in the game at the square's
  zoom, by day and at 22:00, with a walker in front of it and behind it.
  An object that stands up (a post, a sign, the arch) has a foot line,
  `footY`, so the walker sorts against it.

## Every concept

| # | Piece | What changes |
|---|---|---|
| 0.1 | `base.png`, the ground under the dome's front | Xatu's carpet and the sand in front of the counter repainted as the concept's paving or stairwell (the concept export holds it) |
| 0.2 | The contract (`square-v5.json`) | `dome-counter`, `dome-fence-l` and `dome-fence-r` removed; the new objects below added with their `footY`; the colliders re-cut (a stairwell is walkable, its rim and posts are not) |
| 0.3 | `objects/dome-body.png` | Xatu's two brick column caps, painted into the dome's own sheet, go |
| 0.4 | Xatu's spot | Moved off the hole, to (566, 498) (doc 87 §3.5.6). A counter of his own is new art only if the build gives him one |

## Concept A, the lit door

| # | Piece | Size (px), at | What it is |
|---|---|---|---|
| A.1 | `base.png`, the apron | 104×78 at (598, 464) | Cream flagstones with a curb over Xatu's enclosure |
| A.2 | `objects/dome-body.png`, the door and banner | 44×58 at (628, 414) | The dome's black opening repainted as a stair going down inside, behind a gold grille, and the Lampkeepers' banner over it |
| A.3 | `windows/guild-door.png` | 36×32 at (632, 440) | The doorway lit from below, at dusk |
| A.4 | Two lamp posts | 27×51 | No new art: the square's own post, one mirrored |

## Concept B, the grand stair

| # | Piece | Size (px), at | What it is |
|---|---|---|---|
| B.1 | `base.png`, the landing and stairwell | 112×98 at (594, 462) | The landing at the dome's door, the steps going down to the south into the dark, the balustrades' run |
| B.2 | `objects/guild-newel-w.png`, `guild-newel-e.png` | about 12×20 each, at (612, 464) and (668, 464) | The newel posts with their small lanterns, cut out of B.1 |
| B.3 | `objects/guild-sign.png` | about 20×30 at (686, 462) | The signpost hanging the Lampkeepers' banner, cut out of B.1 |
| B.4 | `windows/guild-newel-*.png`, `guild-stair-glow.png` | 12×20 each, 44×44 | The newels lit, the lower steps glowing (the foot stays black) |
| B.5 | Two lamp posts | 27×51 | No new art: the square's own post at the stair's foot |

## Concept C, the lamp arch

| # | Piece | Size (px), at | What it is |
|---|---|---|---|
| C.1 | `base.png`, the stairwell and curb | 120×150 at (590, 410) | The stairwell going down into the dark, its curb, the footlights in its walls, the ground around the arch's feet |
| C.2 | `objects/guild-arch.png` | about 80×72 at (608, 404) | The two pillars with a banner each, the lintel, the brass cradle and the guild's lamp, cut out of C.1 with its foot line at the pillars' feet (about y 483) |
| C.3 | `objects/dome-body.png` | the panes behind the arch | The dome's door and lower arcade, hidden behind the arch, stop lighting (their window pixels are cut) |
| C.4 | `windows/guild-arch-lamp.png`, `guild-footlights.png` | 20×20 at (640, 404), 48×68 at (624, 436) | The lamp lit, reach 96; the footlights and the treads' warm wash |

## The guild hall's end

The hall's painting is Explorers of Sky's (`feature/zone/eos/g01p03a-png-878/frame0.png`),
not this game's. The stairs' foot in its ladder alcove is an overlay object
the hall's scene draws, about 72×180, from the picked concept's PixelLab
view of the alcove (doc 87 §3.5.4; job ids in the provenance file). It is
painted in the painting's style, not into it.

## Wiring, once the art is published

1. Upload, then `pnpm run audit:asset-refs -- --write`, so
   `scripts/assets/cdn-keys.json` holds the new keys before code names them.
2. The contract's new objects and windows come with the v5 export
   (`square_v5_atlas.py` cuts the atlas), and the night's lanterns and
   spills are rows in `square-v5-station-lights.ts` (doc 87 §3.5.5).
3. The 5327 fallback takes none of it (doc 87 §3.5.6).

Credit: PixelLab generator output for this game, under PixelLab's terms,
recorded in `docs/asset-attribution.md` when it lands.
