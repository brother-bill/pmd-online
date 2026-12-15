# The guild entrance under the square: the art order (2026-12-14, real-tile round 2026-12-15)

_For [doc 87](../../design/87-guild-redesign.md) §3.5, the Lampkeepers'
Guild's way in at the hole by Ampharos's desk. **Nothing here is finished
before the owner picks a concept** (doc 87 §3.5.7, ticket G-2's gate,
#6763). Then the build ticket (G-3) orders the rows of the picked concept
only. Every piece already exists, built from real tiles by
`scripts/guild-entrance/tile_concepts.py` and seen in the game on the pull
request's captures: the square's own art, PMDO's TownBase tiles and
Explorers of Sky's guild stair, at 1:1, held to square v5's palette and
cleaned by hand in pixelart_workbench. The order is to cut the picked
concept's pieces as shipping sheets at the same size and place, with their
foot lines and colliders; nothing is redrawn and nothing is painted lit
(owner, 2026-12-15). The first round's 3D blockouts are doc 87 §3.5.8's
appendix, kept for a 3D square later._

## The style

- **The square's own**: square v5's palette (every pixel one of its 138
  colors, which `tile_concepts.py audit` checks) and its outline, at its
  texel density, on the native 8 px tile grid (x = 4, y = 0, mod 8).
- **Unlit**: no glow in any sheet. The night is the station lights' rows
  (doc 87 §3.5.5), the lanterns cut from the square's own lamp post.
- **The Lampkeepers' mark**: the banner, the square's lamp post with a
  pennant cut from Xatu's carpet and the square's lantern on the cloth.
- **The test that matters**: each piece read in the game at the square's
  zoom, by day and at 22:00, with a walker in front of it and behind it.
  An object that stands up (a wall, the banner) has a foot line, `footY`,
  so the walker sorts against it.

## Every concept

| # | Piece | What changes |
|---|---|---|
| 0.1 | The contract (`square-v5.json`) | The new objects below added with their `footY`; the colliders re-cut (a stair is walkable, its walls are not) |
| 0.2 | Xatu's spot | Moved off the hole, to the grass west of the banner, (552, 494) (doc 87 §3.5.6) |
| 0.3 | `objects/guild-banner.png` | 27×50 at (574, 470), foot 519: the banner, mirrored so its pennant hangs west |

## Concept S, the stair

| # | Piece | Size (px), at | From |
|---|---|---|---|
| S.1 | `base.png`: Xatu's carpet, strip and pad to grass; the landing, the stair and the tunnel | 64×64 at (620, 472) | v5's cream strip (widened); EoS g01p01a's stair, six steps, cleaned; flat `#202020` under the foot wall |
| S.2 | `objects/guild-stair-wall-w.png`, `-e.png` | 16×64 at (604, 472) and (684, 472), foot 536 | TownBase's brick column: seven brick tiles and its dark front |
| S.3 | `objects/guild-stair-foot.png` | 96×16 at (604, 536), foot 552 | TownBase's brick block, twelve across |
| S.4 | `objects/dome-body.png` | the two column caps at y 464 to 472 | Xatu's column tops, cut off the dome's sheet |
| S.5 | Xatu's `dome-counter`, `dome-fence-l`, `dome-fence-r` | — | Removed |

## Concept D, the open door

| # | Piece | Size (px), at | From |
|---|---|---|---|
| D.1 | `objects/dome-body.png`, the doorway | 33×27 at (633, 441) | The gold grille out; three EoS steps, cleaned, each flipped to fall away; v5's black above |
| D.2 | `objects/dome-counter.png` | the counter, sheet x 17 to 72 from row 32 | Cut out; the columns stay, and so does the sheet's id, which the station lights hang on |
| D.3 | `base.png`, under the old counter | 55×24 at (621, 504) | v5's sand `#f8f890`, flat |
| D.4 | The `dome-body-door` window | — | Removed: it was the grille's glow |

## The guild hall's end

The hall's painting is Explorers of Sky's (`feature/zone/eos/g01p03a-png-878/frame0.png`),
not this game's. The stairs' foot in its ladder alcove is an overlay object
the hall's scene draws, built from the EoS guild stair in its own colors
with walls and a tunnel mouth, drawn in G-3 for the picked concept (doc 87
§3.5.4: a straight strip of the stair was tried and looked pasted).

## Wiring, once the art is published

1. Upload, then `pnpm run audit:asset-refs -- --write`, so
   `scripts/assets/cdn-keys.json` holds the new keys before code names them.
2. The contract's new objects come with the v5 export
   (`square_v5_atlas.py` cuts the atlas), and the night's lanterns and
   spills are rows in `square-v5-station-lights.ts` (doc 87 §3.5.5).
3. The 5327 fallback takes none of it (doc 87 §3.5.6).

Credit, in `docs/asset-attribution.md` when it lands: PMDO's TownBase
(PMDCollab/RawAsset) and Explorers of Sky's guild stair, beside the
square's own records.
