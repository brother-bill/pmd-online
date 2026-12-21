# The guild entrance under the square: the art order (2026-12-14, the stairwell east of Ampharos's shop 2026-12-15)

_For [doc 87](../../design/87-guild-redesign.md) §3.5, the Lampkeepers'
Guild's way in, a stairwell to the right of Ampharos's shop on the open
grass east of it (owner, 2026-12-15). **Approved (owner, 2026-12-15): H2
with natural earth** (doc 87 §3.5, ticket G-2's gate, #6763). The build
ticket (G-3, #6236) orders the "both variants" and H2 rows only; H1 was not
taken. Every piece already
exists, built from real tiles by `scripts/guild-entrance/tile_concepts.py`
and seen in the game on the pull request's captures: the square's own art,
PMDO's CanyonCamp tiles and Explorers of Sky's earth stairs, at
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

**Cut (2026-12-19), waiting on the upload.** `python3 -I
scripts/guild-entrance/tile_concepts.py hall <hall painting> <sources> <out>`
cuts it (records `review/guild-hall-stair-foot/`, with the run's inputs,
`publish.json` and previews). Nothing is drawn new, and every color is the
painting's own:

| # | Piece | Size (px), at | From |
|---|---|---|---|
| F.1 | `feature/district/guild-hall-stair-foot.png`, the sheet | 54×154 at (306, 28) on the hall's painting; transparent where the painting is left as it is | The pieces below, laid over the painting |
| F.2 | The steps | six, 30 to 26 wide, from the alcove floor (316, 170) up to (318, 130) | H2's earth steps (EoS `p01p03a`, treads x 192 to 240 from y 304), NOT flipped: they rise away from the player, a rung darker each step up, H2's three tones, the west wall's shadow, worn back corners, a dark line at each end. The ramp is the alcove floor's earth (`#f7cf57` to `#9f5727`) |
| F.3 | The tunnel's mouth | 26×32 at (318, 98), arched | H2's opening, in the painted hole's dark beside the ladder (`#573f47`) with its rim (`#4f3f27`) as the drop line |
| F.4 | Where the ladder was | x 319 to 342, y 32 to 177 | Over the roof, the hall's dark (`#17173f`); the roof's root band carried across from its own column at x 344; the vault's brick over the rungs above the mouth carried across from the four columns east of it |

The alcove's own rubble and brick flank the steps: a pass with H2's
CanyonCamp walls round them read as a slab pasted on the painting. The code
draws it once `GUILD_HALL_STAIR_FOOT.shipped` is `true`
(`guild-hall-stair-foot.ts`), and the upload goes first
(`cdn-upload/README.md`).

## Wiring, once the art is published

**Done: the art is live since 2026-12-18** (#6944, doc 87 §3.6). The
upload was built by `python3 -I scripts/guild-entrance/tile_concepts.py ship
<live v5 export> <sources> <out>` (the run, its inputs, `publish.json` and
the commands are in the records README
`review/guild-entrance-h2-ship/README.md`), uploaded after the pmd-online
deploy carrying G-3 and purged; all five keys answered with `publish.json`'s
sha256 on 2026-12-18, and `pnpm run audit:asset-refs` passed. The steps,
as they ran:

1. Build the upload with `tile_concepts.py ship <live v5 export> <sources>
   <out>`: the H2 pieces over the live export, the painting under its own
   hashed key (`base-<fnv1a32>.png`, never over `base.png`), the banner
   post's collider, the atlas and `publish.json`, which lists the new keys,
   the replaced ones and the upload order. The rows above that say
   `base.png` are that hashed painting.
2. After the pmd-online deploy that carries G-3, never before (owner
   2026-12-17: the replaced contract would otherwise draw the hole for a
   build with no station, walls or exit), upload in `publish.json`'s order
   and purge the two replaced URLs, then `pnpm run audit:asset-refs`
   (`-- --write` refreshes `scripts/assets/cdn-keys.json`, which lists the
   keys the client's code names; these five are named by the contract, not
   the code, so they are not on it).
3. The code switches the stairwell on by itself when the contract carries
   the banner (`v5GuildStairsDrawn`); the opening's lanterns and spill are
   rows in `square-v5-station-lights.ts` (doc 87 §3.5.5). A later upstream
   v5 re-export goes through `ship` again, or the stairwell is gone from the
   square (the code then switches it off again). That still holds after
   this upload: `ship` is the command for every later one.
4. The 5327 fallback takes none of it (doc 87 §3.5.6).

Credit: recorded in `docs/asset-attribution.md` ("The guild stairwell on
square v5"): PMDO's CanyonCamp (PMDCollab/RawAsset), Explorers of Sky's
earth stairs (`p01p03a`) and the banner cut from the square's own lamp post
and Xatu's carpet. Square v5 itself has no record there to sit beside, and
that section says so.
