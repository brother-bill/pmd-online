# The guild entrance under the square: the art order (2026-12-14)

_For [doc 87](../../design/87-guild-redesign.md) §3.5, the Lampkeepers'
Guild's way in at the hole by Ampharos's desk. **Nothing here is drawn
before the owner picks a concept** (doc 87 §3.5.7, ticket G-2's gate). Then
the build ticket (G-3) orders the rows of the picked concept only. Each
piece is drawn into square v5's atlas from the approved 3D blockout
(`scripts/guild-entrance/entrance-blockouts.mjs`), rendered through the
square's own projection at one texel a painting pixel (the
`concept-*-v5-*.png` captures on the pull request show it). The model is
kept for a 3D square later._

## The style

- **The square's own**: square v5's palette and outline, at its texel
  density (16 px a cell). The style references are the pieces already on
  the site: `objects/dome-body.png`, `objects/guild-ampharos.png`,
  `objects/lamp-e-guild-s-824-393.png` and the lamp post the lanterns are
  cut from, `objects/lamp-w-hedge-s-208-393.png`.
- **Sizes are doc 80's** (1 L = 30 px, the leader): a lamp post 42 px, a
  balustrade 13 px, a sign about 30 px, the arch 2.2 L.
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

| # | Piece | Size (px) | What to draw |
|---|---|---|---|
| A.1 | `objects/guild-door.png` | about 50×50, over the dome's front | The dome's door opened to 37 px wide and 44 px tall: a stone threshold step, the first steps going down inside, the back wall lit warm |
| A.2 | The same object, above the door | 23×26 | The Lampkeepers' banner hung from a rod over the door |
| A.3 | `windows/guild-door.png` | the door's opening | The door's lit sheet for the night (as `dome-body-door` is today) |
| A.4 | Lamp posts and sconces | — | No new art: two of the square's lamp posts, two `sconce` cuts |

## Concept B, the grand stair

| # | Piece | Size (px) | What to draw |
|---|---|---|---|
| B.1 | `base.png`, the stairwell | 80×96 | The open stairwell, 4 cells wide: twelve steps going down to the north, darker the deeper, and the tunnel's arched mouth in its north wall under the dome |
| B.2 | `objects/guild-stairs-rail-w.png`, `-e.png` | 9×110 each | The low stone balustrade along each side (13 px tall), with a lamp post at each end, the lanterns painted on |
| B.3 | `objects/guild-sign.png` | 24×52 | A post and arm at the stair head's west corner, the hanging board with the mark |
| B.4 | `windows/guild-stairs-*.png` | the four lanterns | Their lit sheets for the night |

## Concept C, the lamp arch

| # | Piece | Size (px) | What to draw |
|---|---|---|---|
| C.1 | `base.png`, the stairwell | 92×100 | As B.1, 72 px wide, fourteen steps, with a footlight set in each side wall at every second step |
| C.2 | `objects/guild-arch.png` | 100×90 | Two stone pillars on the north rim and a lintel over the tunnel's mouth, a banner down each pillar's face, the brass cradle and the lamp on top |
| C.3 | `windows/guild-arch-lamp.png` | 14×14 | The lamp's lit sheet (as `guild-ampharos-orb` is Ampharos's) |
| C.4 | `windows/guild-footlights.png` | 3×3 each, 14 | The footlights' lit sheets |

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
