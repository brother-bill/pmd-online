# The guild entrance under the square: the art order (2026-12-14, the stairwell east of Ampharos's shop 2026-12-15)

_For [doc 87](../../design/87-guild-redesign.md) §3.5, the Lampkeepers'
Guild's way in, a stairwell to the right of Ampharos's shop on the open
grass east of it (owner, 2026-12-15). **The owner picked H2 (2026-12-15); nothing
here is finished before the owner's final word on it** (doc 87 §3.5.7, ticket G-2's gate, #6763). Then the build
ticket (G-3) orders the picked variant's rows only. Every piece already
exists, built from real tiles by `scripts/guild-entrance/tile_concepts.py`
and seen in the game on the pull request's captures: the square's own art,
PMDO's TownBase and CanyonCamp tiles and Explorers of Sky's guild stair, at
1:1, held to square v5's palette and cleaned by hand in pixelart_workbench.
The order is to ship the picked variant's pieces at the same size and place,
with the colliders below; nothing is redrawn and nothing is painted lit
(owner, 2026-12-15). Xatu's booth and dome are not touched. The first
round's 3D blockouts are doc 87 §3.5.8's appendix, kept for a 3D square
later._

## The style

- **The square's own**: square v5's palette (every pixel one of its 138
  colors, which `tile_concepts.py audit` checks) at its texel density, the
  hole on the native 8 px tile grid (x = 4, y = 0, mod 8).
- **PMD's down-stairs, not a box**: the steps fall away from the player,
  each narrower and a band darker, between rock walls that show more the
  deeper the step, into a black arch. No frame, checker or block row.
- **Shaded the square's way**: hard bands of three tones, in large clean
  shapes; light from the upper left (the west wall dark, the east wall lit,
  the west wall's hard shadow on the steps).
- **Unlit**: no glow in any sheet. The night is the two lanterns over the
  opening, station-light rows (doc 87 §3.5.5).
- **The Lampkeepers' mark**: the banner, the square's lamp post with a
  pennant cut from Xatu's carpet and the square's lantern on the cloth.

## Both variants

| # | Piece | Size (px), at | From |
|---|---|---|---|
| 1 | `base.png`, the walls | the hole, 64×64 at (836, 440), where the steps are not | PMDO CanyonCamp cliff strata (0,96)-(128,160), three tones a face (west `#483830` `#685840` `#906830`, east `#906830` `#c89838` `#e8d088`, back `#685840` `#906830` `#c89838`) in organic shapes (7×7 majority), dark blobs off the rim lifted to the mid tone |
| 2 | `base.png`, the steps | five, 48 to 24 wide, at (844, 496) up to (856, 464) | Explorers of Sky's earth stairs (p01p03a, treads x 192 to 240 from y 304), each flipped to fall away, its tread, worn edge and drop three tones a rung down the stone ramp a step (lone pixels merged, the stones kept), back corners worn round, the west wall's shadow 2 to 6 px, a dark line where it meets each wall |
| 3 | `base.png`, the opening and the drop | a 20×18 arch at (858, 446); a line round the west, north and east edges | Flat `#202020`; `#483830` |
| 4 | `objects/guild-portal-banner.png` | 27×50 at (908, 400), foot 449 | The banner; the opening's lanterns hang on it |
| 5 | The contract | — | Plants on the new ground removed; colliders re-cut so the steps are walkable and the walls are not; the station at the stair head (doc 87 §3.2) |

## Variant H1, the sand rim

| # | Piece | Size (px), at | From |
|---|---|---|---|
| H1.1 | `base.png`, the rim | 84×84 at (826, 430), round the hole | Ampharos's sand pad (708,468)-(814,542), cut in nine: corners, edges, fill |

## Variant H2, the grass lip

| # | Piece | Size (px), at | From |
|---|---|---|---|
| H2.1 | `base.png`, the lip | along the hole's north edge and both sides | The grass blades off the sand pad's top, left and right edges, without the sand, hanging over the earth |

## The guild hall's end

The hall's painting is Explorers of Sky's (`feature/zone/eos/g01p03a-png-878/frame0.png`),
not this game's. The stairs' foot in its ladder alcove is an overlay object
the hall's scene draws, built from the EoS guild stair in its own colors
with walls and a tunnel mouth, drawn in G-3 for the picked variant (doc 87
§3.5.4).

## Wiring, once the art is published

1. Upload, then `pnpm run audit:asset-refs -- --write`, so
   `scripts/assets/cdn-keys.json` holds the new keys before code names them.
2. The contract's new objects come with the v5 export (`square_v5_atlas.py`
   cuts the atlas), and the opening's lanterns and spill are rows in
   `square-v5-station-lights.ts` (doc 87 §3.5.5).
3. The 5327 fallback takes none of it (doc 87 §3.5.6).

Credit, in `docs/asset-attribution.md` when it lands: PMDO's TownBase and
CanyonCamp (PMDCollab/RawAsset) and Explorers of Sky's guild stair, beside
the square's own records.
