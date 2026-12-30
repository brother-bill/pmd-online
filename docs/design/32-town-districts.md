# 32 — Town districts: an uncluttered square, a guild quarter north, a landing south

_Provenance: **written by the owner** (PR #94, 2026-09-14, from the owner's ask quoted below). Automated jobs have since edited it in place as each part shipped._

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
roads leaving the **top center** and **bottom center**, unused, and the west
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
the Tiled JSON our outdoor scenes read (the shape of `public/maps/*.json`, read
by `core/scenes/district-kit/district-map.ts`; corrected 2026-10-12: this said
`plot.json`, which W5a deleted, 883bba9e, #119): an image below the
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
| **South — the Landing** (redrawn on 2026-12-30, §8) | `base_camp` / `BaseCamp` + `BeachWaves` | 504×576 | 21×24 @24px | north (x 224–280, matches the square's south road), west/east (y 248–280) | The only map with real water: a 10-frame animated sea filling the bottom band, a **ferry dock**, palms, three statue plinths, a fork north. 49 rects, 13 interactables |

Both are the PMDO family the square is painted in, so nothing is repainted.

**Render at native 24 px, do not resample.** Camera zoom is the only thing
between world px and screen px; sprites are native in every scene. 24→16 is
a non-integer downscale that aliases every fence and hedge. The scenes read
object layers in world px and draw the painting with `add.image`, so the
grid size is authoring metadata. At zoom 4 a 1920×1080 canvas shows 480×270
world px; the Guild Grounds is 2× the plot's area, so **districts use zoom
3** (integer; text rule `size/16 × zoom` stays clean at 16/32). One code
touch-up: `hub-world.scene.ts:1582` hard-codes `TILE = 16`.

**The square is a painted map too (#1887, 2026-10-12).** `square.json` names
`feature/hub-world/5327.png` in one image layer and the square draws it with
`add.image` at zoom 3, like every other outdoor map. It used to be 2,596
tiles of 16 px at zoom 4, which seamed and looked closer than the rest of
town. `district.scene.spec.ts` now fails on an outdoor map with tile layers
or a different zoom.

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
| **Kecleon Wares (furniture)** | square (row) | **the player's base**, beside the west road: Sudowoodo's stall (the plot's `wares` walk-up, one point per camp in `wares-stall.ts`) | H4 put it on the plot map beside the homes. *Owner 2026-10-13: the stall is removed from the base entirely and the same shop (every shelf, the stock, prices, the Change of Ground) moves to Sudowoodo, a new keeper on the square outside the base area.* *Owner playtest 2026-11-21: Sudowoodo and his stall move off the square to the player's own camp, on the ground the west road arrives on, outside the yard: a 3D stand (`sudowoodo_stand`) with Sudowoodo behind it.* |
| **Kecleon Mega stones** | square (row) | **north**, the shop stall | battle gear by the dojo |
| **Chansey team management / register** | square | **square**, back at (773,260) on the east road | *Owner correction, playtest 2026-09-15: "It makes sense to move the Team Register chansey back to their original spot near the dungeon entrance since that's where parties are usually made/dispatched."* H2 had moved it to the guild tree-hut door; the door keeps a walk-up line of its own (below) rather than going dead |
| **The guild tree-hut door** | — | **north**, `entrance_post_office` | what is left where the register stood: labeled "The Guild", opens the **Team Log** — the Charter page of what the town remembers and the transcript of what it has said (doc 19, doc 20 §5). A painted door whose prompt vanished with its clerk reads as scenery |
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
- **Every exit is drawn and named** (owner playtest 2026-11-13: "I can't
  tell how to return to the pokemon square ... the hitbox is hard to tell
  since its invisible"). `district-exit-signs.ts` turns the exit rects the
  overlap fires on into signs; `DistrictScene` draws each one
  (`district-exit-markers.ts`: a gold wash that fades in from the map's
  edge, with no box, and gold chevrons down a 40 px road patch leading in) and, nearest-wins with the stations (measured to the trigger),
  offers "[E] To Pokémon Square →" over it, the place named by the loading
  curtain's own row. Pressing leaves exactly as walking in does (same
  gates), and a screen reader hears it once per approach. The plot hands
  the same signs to the camp's 3D view (`PlotFacts.exits`: a dirt trail, a
  gold wash on the trigger, a low shaft of light). A new map gets all of it
  by having exits. The road tile and arrow art are rows in
  `exit-marker-art.config.ts`, requested only once `shipped`.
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
  a map descriptor; re-base the plot on it with no behavior change; make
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

## 7. The Stadium's doorway — reading a club from the street

The rhythm club (doc 26 §10) opens from the `stadium` station on the Guild
Grounds. It shipped as a Bellossom standing on open grass, which is not a club
— and the owner has now asked for the same thing twice. In the feature's
original brief: *"have a simple light outside of the building so it is known
that its a dance club from outside."* After playing it (2026-09-20): *"I want
those rgb dancing lights outside the dance room too, by the bellossom. ideally
we add some furniture or some addition to the map so that players can see its
a club from the outside."*

### First, it moved

The station was placed at (224,616) by flooding the obstacle layer from the
south arrival and taking the nearest legal spot clear of the map's 29 painted
townsfolk. That objective — *nearest to where the player lands* — was the
wrong one: it put the club's door, and then a whole lit facade, in the
corridor every player walks up. The owner's correction, the same day: *"The
stadium should be moved somewhere better in the north hub. maybe on the west
edge of the room instead of being in the middle of the room pathing."*

It is now at **(76,512)**, the west lawn — the pocket bounded by the painted
tree cluster on the west (x≤69), the north-south path on the east (x≥150) and
the town road on the south (y≥561). Nothing routes through it. Re-picked with
the same harness (`src/testing/station-reach.ts`) rather than by eye, and
better on every axis the specs read: eight of eight approach octants from
**both** the south arrival and the west gate, 172px from the nearest other
station (was 85), 106px from the nearest townsfolk (was 85). One thing the
harness does not check and a human has to: the lane north from the road at
x=76 is clear, so walking up to the club is a straight line rather than a
detour around the mission board's invisible collider at x 88–128.

Moving it is three edits that must land together — the marker's x/y on
`north.json`'s Stations layer (id 277), `pnpm run emit:map-obstacles north` so
the fixture the reach specs flood carries the new position, and the row's
`x`/`y` fallback in `guild-grounds-stations.ts`. The station COUNT does not
move: 23 markers, 22 named anchors, one of them relocated.

### What is there now

A lit marquee arch standing behind her, on the ground line 2px above her own,
with its west shoulder tucked into the tree crowns so it reads as built rather
than dropped:

- **The board** carries the club's name (`story.rhythm.club.marquee`, keyed in
  en/es/ja like all story text) with a hue-cycling rim along its lower lip.
- **Two posts** frame a dark doorway taller than the 32px Pokémon standing in
  it, each with one shaded inner edge so the pair reads as a frame rather than
  as two bars.
- **Three lamps** hang inside the top of the doorway — a housing, a constant
  warm bulb, and a colored beam sweeping on its own triangle wave.
- **Two pools of light** on the ground: a warm one on the threshold and a
  wider hue-cycling one spilling onto the grass around the keeper's feet.

No new art. It is one `Graphics` of rectangles and circles, one `Graphics` of
triangles and ellipses, and one crisp world-text label — the same materials
the club's interior is built from, which is deliberate: the outside is meant
to be recognizably the same place, at a scale an exterior can carry.

Code: `features/town/scenes/district/club-marquee.ts` (geometry, tuning, the mount),
`shared/lib/lights/rgb-rig.ts` (the reusable hue-ring / sweep / breath
arithmetic, and the flash-safety measurements), asserted in
`district-props.spec.ts`.

### Nothing here is solid

An arch is a hole, and the thing a player does at this entrance is walk into
it and press E. Making the structure solid would have meant editing
`north.json`'s obstacle layer and re-emitting the fixture — and, the part that
would actually have bitten, arguing with `district-station-reach.spec.ts`,
which requires `stadium` to be approachable from **all eight octants** and its
keeper (who is `swappable`) to stand on ground the walker can reach. A wall
behind her removes three of those octants. The map's colliders are byte-for-
byte what they were, so `src/testing/station-reach.ts` stays honest about what
is solid outdoors.

The one cost of a walk-through arch is that the y-sort correctly draws 62px of
structure over a player standing in its mouth, and they vanish. The fix is the
fade, not a collider: the facade eases to half opacity while the walker's feet
are above its ground line and inside the board's span, and eases back. Under
`prefers-reduced-motion` the same fade happens instantly rather than over
seven frames — it is feedback, not decoration.

### Depth

Everything joins the districts' one y-sort rule (`districtPropDepth`,
`DISTRICT_DEPTHS.actor`, W8). The whole rig is one prop standing on its own
ground line, so a player south of the arch draws in front of it and a player
up on the road draws behind it, exactly as they do with a keeper or a stump
table. The light layer sits 0.0005 over the facade — well under the actors'
own 0.002 tie-break, so light settles against the structure it is thrown on
and never against a body.

### WCAG 2.2 AA, 2.3.1 — measured, not claimed

An RGB rig on a town map is the textbook way to fail the three-flashes rule,
so the numbers are computed from the shipped ring and shipped alphas in
`district-props.spec.ts` rather than asserted in a comment:

| quantity | value | bound |
|---|---|---|
| ring steps inside the 1/3s window (64 steps / 12s) | 1.78, worst case 2 | — |
| ring's own luminance swing over that window | 0.181 | — |
| one wash on screen (alpha 0.20 + 0.03 breath) | **0.042** | < 0.10 |
| the deepest stack the geometry allows (two washes) | **0.083** | < 0.10 |
| reddest color on the ring, R/(R+G+B) | **0.693** | < 0.80 |
| cone sweep per window | ~6°, ~3px of beam edge | continuous |
| the breath | 0.385 swells/sec | < 3/sec |
| the whole lit box, at zoom 3 on 1600×900 | ~2% of the viewport | < 25% |

Three of those are design decisions made for the rule and then kept because
they also look better outdoors: the 12-second rotation (the interior's is 8),
the 0.78 saturation (the interior's is 0.85), and the 32px beam length, which
stops a cone exactly at the light pool's top edge so a cone and the pool can
never be painted over the same pixel. That is what keeps the deepest stack of
hue-cycling washes at **two** — two adjacent beams crossing, or a beam over
its own bulb halo — and two is what the alpha budget is divided by. The
threshold puddle is drawn in the bulb's constant warm color precisely so it
can overlap everything without entering the budget at all.

Under `prefers-reduced-motion` the rig **parks rather than going dark**, which
is the interior's idiom: beams hold at their `fromDeg`, the ring freezes at
step 0 (every surface keeps its own offset, so it stays multicolored), the
breath stops, and the alphas drop to their dimmer parked values. A club that
switches its sign off does not read as a calmer club; it reads as a shut one.

### What it costs per frame

Two `Graphics` and one `Text`. The facade and the sign are drawn once at build
time and never again. The light layer is a single `Graphics` — not nine
Shapes, because Phaser's Shapes are not batched and nine of them would be
eight needless draw calls a frame, which is the mistake the interior measured
with sixty rectangles. Per frame it does one `clear()` and nine fills (three
cones, three bulb halos, the board rim, two pools) with no allocation.

Usually not even that: the redraw is skipped entirely when the rig is off
camera — the Guild Grounds are 912×696 behind a ~533×300 viewport, so the
marquee is out of shot for most of a walk round the map — and when the
reduced-motion opt-out is on, where it is drawn once and parked. What still
runs on a skipped frame is one comparison: is the walker behind the arch.

## 8. The Landing, redrawn (2026-12-30)

The owner approved a map of our own for the south, in place of the converted
`base_camp`. `public/maps/south.json` is 960×704, as wide as the square and
drawn at its zoom, so a Pokémon is as tall on both.

- **Where it comes from.** `scripts/landing-v2/pack.py` reads the approved art
  folder (kept with the maintainers, never in this public repository) and
  writes the map, `landing-art.generated.ts` and six files for the CDN under
  `feature/landing/v2/` ([list](../reference/landing-v2/upload-allowlist.json)):
  the ground, one sheet of everything that stands on it, and the water. The
  old `feature/district/south.png` stays on the CDN for older games.
- **Its ground.** 299 rectangles, one road in from the north. The west path is
  closed. The old map's points keep their names (`sign`, `ferry`,
  `statue_center`), each at what stands for it now, because players' stories
  are written with them (`map-stage-anchors.ts`).
- **What stands on it** (`landing-scenery.ts`) is sorted by its foot, so a
  walker passes behind a palm, a pillar and a rock. A palm sways for a second
  and a half and rests for one to two, never in step with its neighbors
  (`BALANCE.landingPalms`); the plants take the square's sway. All of it is
  still under reduced motion.
- **Its sea** (`landing-water.ts`, `landing-water-layer.ts`) is computed on the
  graphics card on whole pixels, one loop in three seconds. The Canvas
  renderer and a weak device get the same loop as twelve pictures; reduced
  motion gets one still.
- **The sea wakes in two steps.** While the pond is shut it is gray and still,
  day and night, and the harbor theme plays. `square.pond` gives it its color
  and its movement back over `BALANCE.landingSea.wakeMs`, and the beach its
  song, under the line "The gray lifts off the water" (the picture is a cut
  under reduced motion). `act2.sea-sound`
  then adds the waves under the song, here and at the lake; the song does
  not start again. `landing-sea-stages.ts` is the one place that says which
  step has what. Whether the sea is gray asks the pond's own door
  (`FeatureGateService.isRemembered('pond')`), so nobody fishes over gray
  water: a pond opened by rank has a blue sea too. Only the arrival that plays
  `square.pond` starts gray with the door open. A save that has heard the sea,
  or that cannot be read, always shows it blue.
- **The pier** has the two arms of doc 108, six places a side, with Whiscash
  at the east tip and Lapras, the ferry, in the water beside it. Two boards
  step down from its planks to the beach, and two more lie half under the
  sand. Other players who are fishing stand at those places
  (`landing-peers.ts`).
- **Two releases in one town.** Positions are shared as they are, so a player
  on the older map can be told to stand in the sea. Whoever is drawn here is
  drawn on the nearest ground to where they say they are.

## 9. Open items

The six tickets of §6 (H1-H4, W1, W2) all shipped; what is left was parked by
the owner.

- none (parked by the owner in §6) The Luminous Spring as its own map, the canyon riverside and cliff picnic maps off the Landing's east and west exits, and a guild-hall interior from `InsideHut`.
- none (operator-side, on request) The `luminous_spring`, `canyon_camp`, `cliff_camp` and `rest_stop` uploads for a generated-versus-painted arena comparison (§6, "Operator").
