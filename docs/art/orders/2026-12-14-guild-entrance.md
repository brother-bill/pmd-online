# The guild entrance under the square: the art order (2026-12-14)

_For [doc 87](../../design/87-guild-redesign.md) §3.5, the Lampkeepers'
Guild's way in at the hole by Ampharos's desk. **Nothing here is drawn
before the owner picks a concept** (doc 87 §3.5.7, ticket G-2's gate). Then
the build ticket (G-3) orders the rows of the picked concept only. Every
piece already exists as a concept sheet, drawn in the square's own pixels
by `scripts/guild-entrance/draw_entrance.py` and seen in the game on the
pull request's captures; the order is to finish the picked one's sheets to
shipping quality (by hand, or through PixelLab with the concept sheets as
references), at the same size and place. The first round's 3D blockouts
are doc 87 §3.5.8's appendix, kept for a 3D square later._

**Owner, later on 2026-12-14:** all three concepts are made again with
PixelLab, generated into a crop of the real square with the game's own art
as the style reference, and no script-drawn art. The concept sheets below
are the layout that round generates to (their sizes and places are the
masks of `scripts/guild-entrance/pixellab-round.mjs`), not art to finish.
The round waits for the fleet runner to reach PixelLab (#6763, doc 87
§3.5.9).

## The style

- **The square's own**: square v5's palette and outline, at its texel
  density (16 px a cell). The style references are the pieces already on
  the site: `objects/dome-body.png`, `objects/guild-ampharos.png`,
  `objects/lamp-e-guild-s-824-393.png` and the lamp post the lanterns are
  cut from, `objects/lamp-w-hedge-s-208-393.png`.
- **Sizes are the concept sheets'** (doc 80's ruler, 1 L = 30 px, the
  leader): a balustrade 12 px, a newel 14 px with its lantern, a signpost
  46 px, the arch's lintel about 2.2 L.
- **The Lampkeepers' mark**: a lamp with its flame in a gold ring, on navy
  (`#24365e` and `#f2c14e` in the blockout). Original, not a main-series
  emblem.
- **The test that matters**: each piece read in the game at the square's
  zoom, by day and at 22:00, with a walker in front of it and behind it.
  An object that stands up (a post, a sign, the arch) has a foot line,
  `footY`, so the walker sorts against it.

## Every concept

| # | Piece | What changes |
|---|---|---|
| 0.1 | `base.png`, the ground under the dome's front | Xatu's carpet and the sand in front of the counter repainted as the concept's paving or stairwell |
| 0.2 | The contract (`square-v5.json`) | `dome-counter`, `dome-fence-l` and `dome-fence-r` removed; the new objects below added with their `footY`; the colliders re-cut (a stairwell is walkable, its rim and posts are not) |
| 0.3 | Xatu's spot | Moved off the hole (doc 87 §3.5.6). A counter of his own is new art only if the build gives him one |

## Concept A, the lit door

| # | Piece | Size (px), at | What it is |
|---|---|---|---|
| A.1 | `base.png`, the apron | 98×56 at (600, 472) | Cream stone flags on an 8 px grid over Xatu's enclosure |
| A.2 | `objects/dome-body.png`, the door | 24×28 at (637, 444) | The dome's black opening redrawn as a stair going down inside, behind its gold grille |
| A.3 | `objects/guild-banner.png` | 15×20 at (642, 420) | The Lampkeepers' banner on a rod over the door |
| A.4 | `windows/guild-door.png` | 24×28 at (637, 444) | The door lit from below, at dusk |
| A.5 | Two lamp posts | 27×51 | No new art: the square's own post, one mirrored |

## Concept B, the grand stair

| # | Piece | Size (px), at | What it is |
|---|---|---|---|
| B.1 | `base.png`, the stairwell and apron | 100×88 at (600, 472) | The apron along the dome's front; eight steps going down to the south, darker the deeper, into the dark under the near rim; the stone rims |
| B.2 | `objects/guild-rail-w.png`, `guild-rail-e.png` | 8×77 each | The low stone balustrade down each side |
| B.3 | `objects/guild-newel-w.png`, `guild-newel-e.png` | 9×24 each | A newel post at each rail's north end, a small lantern on it |
| B.4 | `objects/guild-sign.png` | 17×47 at (690, 438) | A signpost at the apron's east end, the Lampkeepers' board hung from its arm |
| B.5 | `windows/guild-stair-glow.png`, `guild-newel-*-glass.png` | 64×59, 5×3 | The lower steps lit from below, the newels' glass |
| B.6 | Two lamp posts | 27×51 | No new art: the square's own post at the rails' south ends |

## Concept C, the lamp arch

| # | Piece | Size (px), at | What it is |
|---|---|---|---|
| C.1 | `base.png`, the stairwell and apron | 100×86 at (600, 472) | As B.1, 72 px wide, with a footlight set into each side wall at every step |
| C.2 | `objects/guild-arch.png` | 102×69 at (597, 425) | Two stone pillars with the mark on a banner down each, a lintel, the brass cradle and the guild's lamp on top |
| C.3 | `windows/guild-arch-lamp.png` | 13×13 at (642, 426) | The lamp lit, reach 96 |
| C.4 | `windows/guild-footlights.png` | 72×61 at (612, 492) | The treads and footlights lit |

## The guild hall's end

The hall's painting is Explorers of Sky's (`feature/zone/eos/g01p03a-png-878/frame0.png`),
not this game's. The stairs' foot in its ladder alcove is an overlay object
the hall's scene draws, 60×190, in the picked concept's dressing (doc 87
§3.5.4). It is drawn in the painting's style, not repainted into it.

## Wiring, once the art is published

1. Upload, then `pnpm run audit:asset-refs -- --write`, so
   `scripts/assets/cdn-keys.json` holds the new keys before code names them.
2. The contract's new objects and windows come with the v5 export
   (`square_v5_atlas.py` cuts the atlas), and the night's lanterns and
   spills are rows in `square-v5-station-lights.ts` (doc 87 §3.5.5).
3. The 5327 fallback takes none of it (doc 87 §3.5.6).

Credit: original art for this game, recorded in `docs/asset-attribution.md`
when it lands.
