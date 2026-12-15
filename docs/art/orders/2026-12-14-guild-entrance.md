# The guild entrance under the square: the art order (2026-12-14, real tiles east of Ampharos's shop 2026-12-15)

_For [doc 87](../../design/87-guild-redesign.md) §3.5, the Lampkeepers'
Guild's way in, a stairwell to the right of Ampharos's shop on the open
grass east of it (owner, 2026-12-15). **Nothing here is finished before the
owner picks** (doc 87 §3.5.7, ticket G-2's gate, #6763). Then the build
ticket (G-3) orders the picked concept's rows only. Every piece already
exists, built from real tiles by `scripts/guild-entrance/tile_concepts.py`
and seen in the game on the pull request's captures: the square's own art,
PMDO's TownBase tiles and Explorers of Sky's guild stair, at 1:1, held to
square v5's palette and cleaned by hand in pixelart_workbench. The order is
to ship the picked concept's pieces at the same size and place, with the
foot lines and colliders below; nothing is redrawn and nothing is painted
lit (owner, 2026-12-15). Xatu's booth and dome are not touched. The first
round's 3D blockouts are doc 87 §3.5.8's appendix, kept for a 3D square
later._

## The style

- **The square's own**: square v5's palette (every pixel one of its 138
  colors, which `tile_concepts.py audit` checks) at its texel density, on
  the native 8 px tile grid (x = 4, y = 0, mod 8).
- **Flush, and plainly going down**: the rim is flat paving at grass level
  (no raised block row), and the steps fall away from the player, each a
  flat shade darker, into a black opening.
- **Unlit**: no glow in any sheet. The night is the square's lamp system
  (doc 87 §3.5.5).
- **The Lampkeepers' mark**: the banner, the square's lamp post with a
  pennant cut from Xatu's carpet and the square's lantern on the cloth.
- **The test that matters**: each piece read in the game at the square's
  zoom, by day and at 22:00, with a walker at the top of the stairs.

## Both concepts

| # | Piece | Size (px), at | From |
|---|---|---|---|
| 1 | `base.png`, the rim | 64×88 at (836, 424), a ring 8 wide | TownBase (232,472)-(240,480), the brick-block top alone, its joints in the plaza's mortar (`#b89870`, `#c0b098`) and its face in the plaza's cream and sage, alternating; the side runs keep a dark inner edge, the drop into the hole |
| 2 | `base.png`, the back wall and opening | 48×24 at (844, 432) | TownBase (232,440)-(240,448) cream brick; the opening flat `#202020`, 40×16 |
| 3 | `base.png`, the steps | 48×48 at (844, 456) | The EoS guild stair (g01p01a), six steps, cleaned, each flipped to fall away; the two nearest the opening one and two shades darker |
| 4 | `objects/guild-banner.png` | 27×50 at (902, 400), foot 449 | The banner (E2 names it `guild-portal-banner`: its lanterns hang on it) |
| 5 | The contract | — | Plants on the new paving removed; colliders re-cut so the rim and steps are walkable and the back wall is not; the station at the stair head (doc 87 §3.2) |

## Concept E, the stairwell

| # | Piece | Size (px), at | From |
|---|---|---|---|
| E.1 | `objects/lamp-guild-entrance-w.png`, `-e.png` | 27×51 at (809, 463) and (902, 463), foot 512 | The square's lamp post (`lamp-e-guild-s-824-393.png`), mirrored on the east; contract lamps `guild-entrance-w` and `guild-entrance-e` |

## Concept E2, the lit portal

| # | Piece | Size (px), at | From |
|---|---|---|---|
| E2.1 | Two `sconce` lanterns | 8×12 at (846, 430) and (882, 430) | The square's lantern cut, rows in `square-v5-station-lights.ts` (doc 87 §3.5.5); no new sheet |

## The guild hall's end

The hall's painting is Explorers of Sky's (`feature/zone/eos/g01p03a-png-878/frame0.png`),
not this game's. The stairs' foot in its ladder alcove is an overlay object
the hall's scene draws, built from the EoS guild stair in its own colors
with walls and a tunnel mouth, drawn in G-3 for the picked concept (doc 87
§3.5.4).

## Wiring, once the art is published

1. Upload, then `pnpm run audit:asset-refs -- --write`, so
   `scripts/assets/cdn-keys.json` holds the new keys before code names them.
2. The contract's new objects and lamps come with the v5 export
   (`square_v5_atlas.py` cuts the atlas), and E2's lanterns are rows in
   `square-v5-station-lights.ts` (doc 87 §3.5.5).
3. The 5327 fallback takes none of it (doc 87 §3.5.6).

Credit, in `docs/asset-attribution.md` when it lands: PMDO's TownBase
(PMDCollab/RawAsset) and Explorers of Sky's guild stair, beside the
square's own records.
