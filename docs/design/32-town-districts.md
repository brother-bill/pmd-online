# 32 — Town districts: an uncluttered square, a guild quarter north, a landing south

_2026-09-14. The owner's ask: "I do not like how cluttered the pmd-online main
hub is. Move some stuff to a new map above the hub world (like the west house
building map), and one in the south, and rearrange the Pokémon so it makes
sense." Also: some maps can be hand-painted images like the hub, others
(dojo fights) generated from dungeon tiles._

## 1. Where the clutter is (verified in code)

The Square is one painted image (`feature/hub-world/5327.png`, 944×704 =
59×44 tiles @16px) with **24 stations** in `hub-world.scene.ts:297-376`,
prompt radius 56 px, nearest-wins. Two knots:

- **The Kecleon row**: `megashop / shop / tmshop / wareshop` at y 237, 17 px
  apart, four overlapping prompt radii stacked by label offset.
- **The Play Yard clump**: `yard (540,392)`, `post (543,400)` — Munchlax and
  Pelipper **9 px apart on the same tile**, the Trade Post almost always
  winning the prompt — plus three yard tables within 30 px.

Everything else is ≥80 px clear by design. The square's painting already has
roads leaving the **top centre** and **bottom centre**, unused, and the west
road that leads to the plot (doc 22 §2) is the precedent for a second map:
an `Exits` rect on each side, a `spawn-<dir>` point, a `data.from` branch, a
direction-intent check, a `PresenceLocation`, a BGM.

The dojo does **not** consume hub space: it is a dungeon run mode with a
generated mirror-symmetric arena (`dojo-arena-builder.ts`, tileset
`WesternCave1`). That is the "generated from dungeon tiles" model, and doc
30/§5 below keeps it.

## 2. The maps: painted, 1:1, with collision for free

`~/pokemon-assets/PMDODump/RawAsset/Tile/` holds 20 hand-painted PMDO ground
maps and `DumpAsset/Data/Ground/*.rsground` holds their data. Verified
2026-09-14: every art layer's `TexLoc` is the identity, so **the painting is
the map**; `obstacles` is an `[x][y]` grid of **8 px** cells, `Tags` 1 =
blocked; `GroundObjects` with `triggerType` 2 are exits, 1 are interactables;
`Markers` are spawn anchors; `Layers[].Layer` 4 draws above the player (only
`SnowCampCliffs`, `SummitTop`, `ForestGroveTop`).

`~/pokemon-assets/scripts/sheet/rsground-to-tiled.py` converts one map into
the Tiled JSON our outdoor scenes read (plot.json shape): an image below the
player, `obstacles` rects (greedy-merged at 8 px — do not coarsen to 24 or
one-tile paths close), `Exits`, `Stations` (interactables + markers), `NPCs`
(species/form/dir from the PMDO roster), `Decorations` (the flower beds PMDO
placed), an optional image above the player, and `animLayers` (a second
sheet drawn at a `TexLoc` offset, e.g. the 10-frame sea strip). `--carve
south:x0-x1` opens an edge by clearing the band and mirroring the opposite
opening's path slice into the tree band. Output and a red/green/yellow
preview land in `custom/maps/`.

**Chosen and converted (in-repo `public/maps/north.json`, `south.json`;
images on the CDN under `feature/district/`):**

| District | Source | Playable px | Grid | Exits | Why |
|---|---|---|---|---|---|
| **North — the Guild Grounds** | `base_camp_2` / `TownBase` | 912×696 (dead rows below 696 dropped) | 114×87 @8px | west (y 504–608), north (x 112–208), **south x 112–208 carved** to meet the square's north road | A full town: the guild tree-hut at the top, a circular plaza, hedge-lined avenues, a commercial row at the bottom with four staffed stalls and a notice board, lawns fenced for a yard. 174 rects, 13 interactables, 29 NPC placements |
| **South — the Landing** | `base_camp` / `BaseCamp` + `BeachWaves` | 504×576 | 21×24 @24px | north (x 224–280, matches the square's south road), west/east (y 248–280) | The only map with real water: a 10-frame animated sea filling the bottom band, a **ferry dock**, palms, three statue plinths, a fork north. 49 rects, 13 interactables |

Both are the PMDO family the square is painted in, so nothing is repainted.

**Render at native 24 px, do not resample.** Camera zoom is the only thing
between world px and screen px; sprites are native in every scene. 24→16 is
a non-integer downscale that aliases every fence and hedge. The scenes read
object layers in world px and draw the painting with `add.image`, so the
grid size is authoring metadata. At zoom 4 a 1920×1080 canvas shows 480×270
world px; the Guild Grounds is 2× the plot's area, so **districts use zoom
3** (integer; text rule `size/16 × zoom` stays clean at 16/32). One code
touch-up: `hub-world.scene.ts:1582` hard-codes `TILE = 16`.

## 3. Who lives where

Rule: the **daily loop** stays on the square (board → shops → storage → gate);
**training and guild business** go north; **water, mail and leisure** go
south; **home goods** go west with the homes.

| Station | Today | After | Reason |
|---|---|---|---|
| dungeon gate | square E | square | the loop's exit; the Updraft column stays |
| bulletin board | square | square | the loop's start |
| Kecleon shop, TM shop | square (row) | square, **both on the north-west stall, 24 px apart** | the loop's middle. *Owner correction, playtest 2026-09-15: "The TM Kecleon store should also be next to the Kecleon shop in its old position. It's ok to move the mega evolution stones and other stuff." H4 had sent the TM counter to the south-east stall; the bug §1 measured was FOUR brothers on the carpet, not two* |
| Kangaskhan storage | square | square | the loop |
| Persian bank | square | square | banking before a run |
| Ampharos guild (charter) | square | square | early story beat must be found by a new player; §4 signposts point north from here |
| Munchlax party (Play Together) | square | square | party forming happens at the gate |
| daily visitor, Meowth coin | square | square | daily hooks belong on the busiest map |
| plot signpost | square W | square W | the west road |
| **Kecleon Wares (furniture)** | square (row) | **west road**, on the plot map beside the homes | home goods next to homes; breaks the four-Kecleon row |
| **Kecleon Mega stones** | square (row) | **north**, the shop stall | battle gear by the dojo |
| **Chansey team management / register** | square | **square**, back at (773,260) on the east road | *Owner correction, playtest 2026-09-15: "It makes sense to move the Team Register chansey back to their original spot near the dungeon entrance since that's where parties are usually made/dispatched."* H2 had moved it to the guild tree-hut door; the door keeps a walk-up line of its own (below) rather than going dead |
| **The guild tree-hut door** | — | **north**, `entrance_post_office` | what is left where the register stood: labelled "The Guild", opens the **Team Log** — the Charter page of what the town remembers and the transcript of what it has said (doc 19, doc 20 §5). A painted door whose prompt vanished with its clerk reads as scenery |
| **Marowak dojo** | square | **north**, the plaza | training |
| **Munchlax Play Yard + 3 tables + RPS Munchlax** | square (clump) | **north**, the fenced lawns | the yard is literally fenced on this painting |
| **Wobbuffet quiz tent** | square | **north**, by the guild | intake |
| **Pelipper trade post** | square (on top of the yard) | **south**, the dock | Pelipper = mail by sea; the dock is the port |
| **Whiscash pond (fishing)** | square | **south**, the sea | fishing off the ferry pier; the Sea_Cradle prop rides along |
| **Manaphy Luminous Spring** | square | **south**, the statue plinth | the water Pokémon at the water; a dedicated `LuminousSpring` map (600², exits south) is the later upgrade |

After the move the square holds **12 stations** on 59×44 tiles, none closer
than 64 px except the two Kecleons, who share one stall (below). North holds 8
(seven counters plus the tree-hut door), south 3 (with room for the canyon
riverside and the cliff picnic maps later — both are E–W corridors and the
south map has west/east exits waiting).

**H4 correction, measured off the painting.** "Spread 64 px apart" was not
possible on the north-west stall: its red carpet — the ground a keeper can
actually stand on behind the counter — is world x 279–320, **41 px wide**,
which is why four brothers ended up 17 px apart on it in the first place.
Ampharos also moved 16 px north, off 63.7 px from the bulletin board — the
last pair still inside the 64 px rule once the knots were untied.

**W2 correction, playtest 2026-09-15.** H4 answered the 41 px carpet by
sending the TM counter to the square's *other* painted red-carpet stall, in
the south-east quadrant, 473 px away. The owner's reading is the one above:
four brothers on that carpet was the bug, two is not, and the TM Kecleon
belongs beside the shop. So the pair is back on it and the rule they are held
to changes rather than relaxes — a distance bar cannot mean anything for two
keepers served across the same counter, so what has to hold is that the
**street in front of it splits between them**:

- The painting puts a sack on the carpet's west end (x 265–280) and a barrel
  on its east (305–314); the clear strip between is x 280–305, and the
  brothers stand at its ends, **24 px apart** — the widest the owner's 20–24
  px allows.
- The alcove in front of the counter is the same width: a 16 px body can
  stand at sprite x 281…305 and no further either way. Their midpoint is 292,
  so walking into the west wall offers `shop` and into the east wall offers
  `tmshop`, by ~8 px of distance margin each. `hub-station-reach.spec.ts`
  asserts that against the shipped collider layer;
  `e2e/tests/kecleon-brothers.spec.ts` walks into both walls and reads the
  prompt the scene actually resolved.
- Their two labels are the only pair in town that needs a `labelOffsetY`
  (the TM counter's sits one row higher). The mega-stone Kecleon stays north.

The register move is the same shape in reverse: `team` is a square station
again at its pre-H2 (773,260), its ambient bed comes back to (815,260) with
it, the Alakazam cutscene's `npcAt('team')` lookup resolves to Chansey again
without changing (H2 built it precisely so a move could not silence the
scene), and the tree-hut door stays a station on the Guild Grounds.

## 4. Wayfinding

- A **signpost at each road** (the plot has one already): "↑ Guild Grounds —
  Dojo · Yard · Guild", "↓ The Landing — Fishing · Trade Post · Spring".
  Locked districts read their gate the way the plot sign does (doc 19 §2).
  (The north sign read "… · Register" until the W2 correction sent the
  register back to the square; a sign may never advertise a counter that is
  not down that road.)
- The **party sidebar** names the location (`story.party.location.north/
  south`); chat's `WORLD_SCENES` gains both; `PresenceLocation` gains
  `'north' | 'south'` (doc 19 §8 anticipated exactly this).
- The transition is the plot's: walk INTO the exit rect with intent, a
  column of light (A5), fade, spawn at the paired `spawn-<dir>` point.
- Cutscenes that anchor on a moved station (`team`+`quiz` in the Alakazam
  cutscene, `bank` in the plot cutscene) get a cross-map anchor lookup or are
  re-hosted on the district; ambient chatter grows a cast per scene.

## 5. Generated maps, and where they fit

Keep the dojo as the generated-arena model. A flat room from any dungeon
tileset is 10 atlas frames: the 3×3 island of each section's blob template
(indices 0/1/2, 6/7/8, 12/13/14) for the floor plus `wall_7` around it, and
collision is four rects. That is what the 104-dungeon arenas, the Pit's
segment rooms and any future "training hall" interior should use, not
paintings. Painted maps are for places with identity; generated rooms are
for places that are one of many.

## 6. Tickets

- **H1** — One district scene: hoist the plumbing hub and plot both carry
  (station/exit anchors, colliders, camera, player, prompt, exit zone,
  presence, click logger, crisp text) into a `DistrictScene` base that takes
  a map descriptor; re-base the plot on it with no behaviour change; make
  `hub-station-reach.spec.ts` a per-map fixture spec. Prerequisite.
- **H2** — The Guild Grounds (north) on `north.json`: the scene, both exits,
  the eight moved stations, chatter cast, cutscene anchors, BGM, signpost.
- **H3** — The Landing (south) on `south.json`: the animated sea band from
  `animLayers`, the three moved stations at the dock, both exits, signpost.
- **H4** — The Square after the move: spread the Kecleons, re-home the ambient
  props, the two road signposts, Wares on the west road.
- **W2** — The owner's two corrections to §3 (playtest 2026-09-15): the TM
  Kecleon back beside the shop on the north-west carpet, Chansey's register
  back to (773,260), the tree-hut door kept as the Team Log's station.
- **W1** — The square's ground truth (playtest 2026-09-15). The map moves
  into the repo as `public/maps/square.json` — the painting stays on the CDN
  — and its `obstacles` layer is re-traced from that painting at 8px, the way
  `rsground-to-tiled.py` cut the districts': grass, path, plaza and the log
  bridge walkable; water, tree crowns, hedges, fences and building footprints
  blocked. 70 hand-drawn rects become 433. What the re-cut then forces, and
  each of these is in the owner's list too:
  - the west road's mouth moves down into the fence gap the painting leaves
    (y 292–336), with `spawn-west` on the road's own middle, and the west
    signpost moves to the mouth it points down;
  - the `board` station moves off the hedge it was standing on and onto the
    crossroads' south arm, where `Mission_Board.None` is drawn feet-anchored
    under its label — "the bulletin board should not be a bush";
  - a `canopy` object layer ships beside `obstacles`, and every ground prop
    is held to standing clear of one, which moved two flower beds off tree
    crowns;
  - ambient props and the walker sort by the row they stand on (doc 31
    §2.3's rule, in world px), so the leader is in front of a bed below them
    — "I am appearing underneath flowers around the kecleon shop".

  Two counters (`storage`, `team`) join `shop`/`tmshop`/`bank` as stations
  served ACROSS a counter rather than approachable from all eight sides: the
  painting has always drawn them inside a building and behind a desk, and
  until the hitboxes said so a player could walk through both.
- Operator: `rsground-to-tiled.py` (done), uploads under `feature/district/`
  (done for north, south, beach-waves), later maps on request
  (`luminous_spring`, `canyon_camp`, `cliff_camp`, `rest_stop` for a
  generated-vs-painted arena comparison).

Parked: the Luminous Spring as its own map; the canyon riverside and cliff
picnic maps; a guild-hall interior from `InsideHut`.
