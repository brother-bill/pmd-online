# 33 — The West: a base on real ground, a house you walk through

_2026-09-15. The owner, after the north and south districts landed: "I want
to completely redo the West map that houses the base building and
decoration. The stone house in the north map could be a nicer base for
friends instead of the weird-looking tents. The entire terrain needs to
match the rest of the game. I should be able to walk around in my house and
interact with items, and it should be a lot more scenic — a cliff side,
distant water, cloud shadows, animations." Extends docs 22 (home building),
31 (decoration objects) and 32 (districts)._

## 1. What the West is today

`public/maps/plot.json`: a 40×30 @16px Tiled map painted from the square's
tileset — three placeholder "model homes" at the top, a fenced yard, a pond
station, a signpost, the door. Tier 0 is a tent; tiers 1–3 are a
camera-cut **overlay** drawn as Phaser primitives over the outdoor map
(`interior-set.ts`), not a place you walk: the leader stands still while the
editor cursor moves. The yard (8×4 cells) is drawn on the outdoor map since
D2. Everything on it is first-pass art the plot ticket's own comments call
"a first pass against the authored map".

## 2. What the dump gives us (converted 2026-09-15, in `public/maps/`)

PMD's **friend-area camps** — the recruitment camps the owner remembers —
are painted ground maps with 8px collision, and they are exactly the "base
on real terrain" the ask describes. Each is on the CDN under
`feature/district/` with a Tiled JSON in the repo:

| map | source | px | reads as | exits (from PMDO) |
|---|---|---|---|---|
| `forest` | forest_camp | 504×552 | torch-lit clearing walled by conifers | N, S (scripted) |
| `canyon` | canyon_camp | 1152×624 | river with a wooden bridge, sand banks, mesas; 84 flower beds placed | W, E |
| `cliff` | cliff_camp | 792×528 | grass plateau, dirt road, fences, **cliff drop south**, `Cloudy_Sky` parallax | W, E |
| `snow` | final_stop | 600×648 | snowfield, ice pillars (an **above-player** layer), snowflake dais | N, S |
| `garden` | garden_end | 408×672 | flower-lined path to a stump altar, a rug | S |
| `spring` | luminous_spring | 600×600 | the glowing evolution pool with its animated water strip (`spring-anim.png`) | S |
| `peak` | end_treacherous_mountain | 528×624 | purple boulder-walled chamber (no collision in the dump; needs authoring) | – |
| `cavestop` | rest_stop | 456×456 | grass oval in pale boulders, cave mouth | N, S |
| `hut` | guild_hut | 384×312 | **round wooden interior**: brick floor, stump table, round window, framed picture | S door |
| `postoffice` | post_office | 384×312 | **interior**: counter, mail slots, shelves | S door |
| `south` | base_camp | 504×576 | (the Landing) beach with animated sea | N, W, E |
| `north` | base_camp_2 | 912×696 | (the Guild Grounds) the town | W, N, S |

Backdrops for "distant water / cloud shadows": `bg/` on the CDN holds
`Sky.1` and `Dawn.1` (320×240 painted skies), `Clouds_Overhead.1` (768² cloud
shadows to scroll over the ground at low alpha), `Cloudy_Sky.1` (720×152,
the parallax cliff_camp already declares), and the sea strip for a horizon.

The stone dome on the north map (TownBase, south-east quadrant) and the
guild tree-hut are 24px paintings; `crop-decor.py` lifts either as a
placeable structure sprite (a "house" the player chooses), and
`House_Normal.None` (112²) is already an object.

## 3. The design

**A base is: a terrain, a house, a yard, an interior.**

- **Terrain** is one of the friend-area camps, chosen at the deed (tier 1)
  and re-choosable at Wares for a fee; the first choice is free. Each camp is
  a `DistrictScene` descriptor (doc 32) with `presence: 'plot'`, the exit
  back to the square on whichever edge PMDO gave it, and the camp's own
  animated layers (canyon river later; spring water now). The dump's
  `Decorations` points become the terrain's built-in flower beds, which the
  owner can pick up like any placed piece.
- **House** is a structure sprite placed on the terrain at an authored
  `house` Stations point per camp: the stone dome, the tree-hut, or the
  plain house, unlocked by tier; the door is the structure's bottom-centre
  cell. Tier 0 keeps the tent (`Tent.Flip`) on the same point.
- **Yard** is the terrain around the house: the yard grid becomes the
  walkable cells within N tiles of the door instead of a fixed 8×4, capped
  by tier as today. Placement rules (doc 22) unchanged.
- **Interior is a map you walk.** Entering the door transitions to an
  interior `DistrictScene` on the `hut` painting (tier 1–2) or `postoffice`
  (tier 3, the extension) — same base class, presence `'home'`, exit at the
  door. Furniture is placed on the painting's floor cells (collision from
  its 8px grid: the stump table and counter are already solid), drawn with
  D2's feet-anchoring; the walker y-sorts among them; `interact` verbs
  (sit / sleep / read / chest / water) fire from walk-up as on the plot. The
  editor opens in place: the cursor pane and palette over the scene you are
  standing in, the leader steps aside while placing (the same "sat" hold D2
  uses). Wallpaper and floor swatches tint/overlay the painting's wall band
  and floor region (masks derived from the painting once, committed as
  small PNGs) so doc 31's animated swatches still work.
- **Scenic**: a `bg/` sky behind any terrain whose painting has open edges
  (cliff, snow, spring), `Clouds_Overhead` scrolled at 6 px/s over the ground
  at alpha 0.18 (reduced motion: static), ambient particles from the room
  effects model (petals on garden, snow on snow, fireflies at dusk), the
  day/night tint the square already has.
- **Visiting** (doc 22 §6) is unchanged in shape: the snapshot gains
  `terrain` and `house`; the sanitiser clamps both to the registry.

**What this replaces**: `plot.json`'s painted map, the model homes, the
interior overlay. The plot signpost, the pond station and the Wares Kecleon
move onto whichever terrain the player picked (the terrain descriptors
carry those three points).

## 4. Tickets

- **W5a** — Terrain + house + yard: the camp descriptors, the deed choice,
  the structure sprite and door, the yard as door-radius cells, snapshot +
  sanitiser + contract, Wares entries for re-choosing. Replaces plot.json.
- **W5b** — The walkable interior: interior descriptors on `hut` /
  `postoffice`, furniture on painted floors, editor-in-place, verbs from
  walk-up, swatch masks, visiting. After W5a.
- **W5c** — Scenic layers: sky, cloud shadows, ambience per terrain,
  canyon river animation (shares W6's water seam).
- Operator: crop the stone dome and tree-hut as structure sprites
  (`crop-decor.py` on TownBase), author collision for `peak`, produce the
  swatch masks for the two interiors.

Parked: multiple houses per base, a second interior room, guests' beds.
