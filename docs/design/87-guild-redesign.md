# 87. The guild redesign: a Pelipper Post Office, the guild under the square, Sentry Duty, and player guilds

_Provenance: **a design written by an automated job** (fleet job 8977,
2026-12-09, ticket #6144), from a player's wiki comment and the owner's
reply the same day. Player: "The guild being changing appearance to ampharos
instead of a pelipper (since it makes more sense he's the guild leader) and
having a guild game like the PMD Sky game. Like which pokemon it is based on
the description or pawprint could be a nice call back"
(`docs/wiki-comments/comments.json`, the first thread). Owner: "Yea I'm
thinking of moving pelipper's office into that building and just having the
guild camp setup elsewhere. Would need to find art for that though." The
owner's decision on the ticket: "approved in principle, but BRAINSTORM FIRST,
no implementation yet". **The owner answered the doc on 2026-12-09** (§0.1),
and this revision (fleet job 8986, the same day) folds those answers in. The
owner's words are marked **Owner**. The job's choices are marked **Behavior
(decided)**: those are the recommendations the owner's answer did not
change, and each build ticket in §9 says which ones it carries. One part,
the guild entrance (§3), **waits for a second owner gate on its designs**
before it is built: fleet job 9648 (2026-12-14, ticket G-2) found the hole
and drew three concepts with a recommendation in §3.5; at the owner's word
they were redrawn in 2D the same day, then painted by PixelLab into the
square (fleet job 9896), and, when the owner turned that down on
2026-12-15, built from real tiles (fleet job 9908, #6763)._

## §0 In one screen

- **Ampharos already leads the guild in the code.** He is the Lampkeeper of
  the Lampkeepers' Guild. He hosts the A1-4 induction, keeps the guild desk
  in the square at a house the v5 square art draws in his shape, and stands
  in the guild hall. What the player saw is the **building**: on the Guild
  Grounds, the door into the guild is PMDO's post office, a
  Pelipper-shaped house.
- **The post office (§2), Owner:** the Guild Grounds' Pelipper building
  opens into a Pelipper Post Office room painted from the owner's Rescue
  Team art. Two Pelippers work it: the Landing's Pelipper moves in, and a
  new second Pelipper is his coworker. **Owner:** the two have "a close,
  humorous, slightly cynical relationship": coworkers who do not really want
  to be there but need to make a living and enjoy each other's company
  (§2.3).
- **The guild entrance (§3), Owner:** not the door of Ampharos's house,
  which his desk blocks. Next to Ampharos, in the square, there is a hole
  going underground: the guild's way in. It becomes a large, lit staircase
  down into **today's guild hall, unchanged inside**. The story names the
  hole and makes sense of it. **The entrance's look waits for an owner gate
  on concepts drawn in the square's own 2D style** (§3.4, ticket G-2).
- **Story and camera (§4), Owner:** every line and camera move that names
  where the guild or the post is changes with it: the guild tour, its Skip,
  the hall's greetings, the post intro, the campaign's home for that beat,
  the Dev tools story catalog and the wiki. §4 lists each one.
- **Sentry Duty (§5):** Sentret's daily game in the hall. Name the visitor
  from four choices, on clues the game already has (type, weight, Friend
  Area, family, a silhouette). No art blocks it; owned footprint art for a
  curated pool comes later.
- **Player guilds (§6), Owner:** there is no separate guild hall. The
  Lampkeepers' hall is where every player guild is registered: the guild
  roll is the right-hand board on its back wall. Phase 1 is a roll in
  api-time with names, tags, part-built emblems, roles and moderation.
- **Tickets (§9):** eleven, in four lanes that run side by side. The map
  prep, the entrance design, the Sentry Duty engine and the guild contract
  can start at once.

### 0.1 The owner's answer (2026-12-09)

1. "NO separate guild hall. Direction 4 (player-managed guilds) uses the
   Lampkeeper's guild (the current guild interior, reached as described in
   4 below) as the shared hall where everyone registers their guild."
2. "Post office: the north Pelipper building becomes the Post Office
   interior (pelipper-post-office-interior.png, banner/strip cropped) with
   two Pelippers; the landing Pelipper moves inside. The NEW second Pelipper
   has a close, humorous, slightly cynical relationship with its coworker:
   two coworkers who don't really want to be there but need to make a
   living and enjoy each other's company. Write their dialogue in that
   voice."
3. "Story lines and camera transitions must be updated for every change
   (building swap, Pelipper move, guild entrance)."
4. "Guild entrance: Ampharos behind his desk blocks the door to his little
   house, so DON'T use that door. In the Pokémon Square hub, next to
   Ampharos, there is a hole/tunnel going underground; that's where the
   guild grounds originally were (the old Pelipper-building interior). Use
   it as the guild entrance. Make it pretty: large, a staircase, lit up. The
   story must reference the hole or make sense of it (update what it says
   today)."
5. "The hole/entrance redesign needs owner approval of the designs
   (concept/preview captures, 3D-first) BEFORE that section is built: make
   it its own ticket with an owner design gate."
6. (2026-12-14, on the first round of entrance concepts) None of A, B or
   C: the entrance sits on the 2D square, so 3D renders pasted onto a 2D
   painting do not show what it will look like. Redo them as 2D pixel art
   in the square's own painted style, drawn in place on the v5 square and
   shown on the 5327 fallback, day and night, at the square's real scale
   and camera; PixelLab may be used freely; no placeholder art, no clipped
   or misaligned pieces, each composite checked three times. Same brief.
   Keep the 3D renders only as an appendix (§3.5).

What the answer settles in §8 of the first draft: Q1 (the words) as read
there; Q2 (the post office, 1A); Q3 (Ampharos stays at his desk, the 3A
shape); Q5 (the exterior) is replaced by the entrance, and the banner and
sign ideas go to the entrance's design (§3.4); Q7 (player guilds) with the
hall answered. **Behavior (decided)**, the recommendations the answer left
standing: the Guild Grounds keep their name (Q4); Sentry Duty with clues
first and footprints later, one rewarded run a day (Q6); a player guild is
called a "Guild" on screen, and the story guild is always named in full,
"the Lampkeepers' Guild" (Q8); phases 2 and 3 of player guilds are decided
after phase 1 has players.

## §1 What is there today

### 1.1 The words

| Word | What it is in the code |
|---|---|
| **The Guild Grounds** | The district north of the square, `Scenes.DistrictNorth`. Its map, `public/maps/north.json`, is **PMDO's `base_camp_2` / `TownBase` painting** converted 1:1 (`guild-grounds-stations.ts:517-533`, `NORTH_DESCRIPTOR`, image `feature/district/north-v3.png`). So the Grounds are a "base camp" in PMDO's file names only. |
| **The guild hall** | `Scenes.GuildHall`, the room the A1-4 induction plays in, walkable since R83 (`guild-hall-stations.ts:7-30`). Its painting is Explorers of Sky's "Guild middle level" (`GUILD_HALL_IMAGE`, `feature/zone/eos/g01p03a-png-878/frame0.png`); its walkable layer is `public/maps/guild-hall.json`. In EoS that level is underground, which suits a staircase down from the square. |
| **A base camp** | One of the seven West-road grounds a player's own base stands on (`CAMP_3D_TERRAINS`, doc 67, doc 22). Nothing in this doc changes one. |

### 1.2 Who stands where

| Place | Building | Door leads to | Keeper | Code |
|---|---|---|---|---|
| Guild Grounds, north lawn | PMDO's post office (a Pelipper roof), on its `entrance_post_office` marker at (416,176) | the guild hall | none; the prompt reads "The Guild" (`story.district.north.station.guildhall`) | `guild-grounds-stations.ts:64-82`; spawn back out at `guild-door`, fallback (416,240) (`:592`, `:602`) |
| Guild hall | EoS's guild middle level | back to the Grounds, walking down off the front (`exits.grounds`) | Ampharos at the ladder's foot (`'ampharos'`, `swappable`); the left notice board opens the Team Log | `guild-hall-stations.ts:41-115` |
| The square, south-east | a leaf house; on v5 it is drawn as Ampharos (contract ids `guild-ampharos`, `counter-lampkeepers`) | nothing | Ampharos's guild desk, at (760,479) on v5 and (752,474) on the shipped square: the tour, the guild's books | `square-stations.ts:81-87`, `:276-310`; `square-v4-layout.ts:41-46`; `square-v5-reach.spec.ts:131-143` |
| The Landing | PMDO's camp signpost, used as a counter | nothing | **Pelipper**, the Trade Post (`feature: 'post'`) | `landing-stations.ts:40-53`; `landing.scene.ts:781-830`; `post-intro-cutscene.ts` |

- **There is one Pelipper in the game.** The second is new (§2.3).
- **The square has two art versions.** The v5 square (its contract and
  atlas, `square-v5-layout.ts`, from the CDN's
  `feature/hub-world/square-v5/`) draws Ampharos's house. The shipped
  fallback (`5327.png`, `square-layout.ts:130`) draws a plain leaf house.
  Presence is always sent in 5327's pixels (`square-presence.ts:6-32`). An
  entrance has to stand on both.
- **The hole is not in the code.** Nothing in `square-stations.ts`,
  `square-pois.ts`, the v4/v5 layouts, `public/maps/square.json` or any
  language pack names a hole, a tunnel or stairs in the square. The old well
  (`square-old-well.ts:36`, (547,352), the plaza's corner, Act 2's well
  scene) is a different thing in a different place. The v5 contract's
  committed fixture (`src/testing/fixtures/square-v5.json`) has no object
  for it either: around Ampharos it holds only his house (`guild-ampharos`,
  x 715, foot 472), his counter (`counter-lampkeepers`, x 731, y 483) and the
  lamp `e-guild-s` (824,393). So the hole the owner means is painted into
  the ground layer, and the story says nothing about it today. This
  job could not see either painting or the v5 contract (the fleet sandbox
  does not reach the CDN), so the entrance's design ticket starts by
  finding it and capturing it (§3.4).
- **A post office map already exists, unused.** `public/maps/postoffice.json`
  is PMDO's post office interior, imported with the West redo
  (`b5cdbfbb3`, doc 33) and listed as "an imported map with no scene or
  code path" (`map-preview-registry.ts:141-142`, kind `other` in
  `map-kinds.ts:59`). It has `Main_Desk`, `Side_Desk`, `Rescue_Owner` and
  `Connect_Owner` layers: two desks and two keepers, the layout this doc
  needs. It is PMDO's art, not the owner's Rescue Team room, so it is a
  reference for the stations, and the owner's painting replaces it (§2.4).

### 1.3 How the induction reaches the hall

The guild's A1-4 beat is offered at Ampharos's square desk. Taking the tour
plays the square leg (`story.act1.guild.tour.square.*`, ending on "Now,
NORTH!! The Guild Grounds are up that road"), then the Grounds leg
(`tour.grounds.*`, ending on "And THERE is the guild! The tree-hut"), then
the hall. Skipping goes straight to the hall
(`hub-world.scene.ts:1395-1419`, `guildTourHandOffData('hall',
Scenes.DistrictNorth)`, "by the door's curtain, as if up the north road and
in"), and the Skip's line says "The hall is up the north road, through the
tree-hut door" (`tour.skip.1`). The camera pans between stops
(`guild-tour-cutscene.ts:105-113`, `GUILD_TOUR_PAN_MS`, a cut under reduced
motion) and ends on the hall's door (`:196`). The hall plays the induction
on that arrival and records the beat (`guild-hall.scene.ts`,
`tellInduction`). The story-script catalog repeats the tour for the Dev
tools reader (`story-script-catalog.ts:957`, `:970`). Two story backdrops
paint the hall (`story-backdrops.ts:49`); they are pictures, and stay.

### 1.4 The art the owner supplied

`~/pokemon-assets/inbox/guild-redesign/pelipper-post-office-interior.png`,
on the owner's machine: the Rescue Team post office interior (a round room,
a counter across the middle, straw beds, mail bags), with a credits banner
and a sprite strip under it that are to be cropped off. **No fleet job can
open that folder.** The map ticket (G-1) needs the file copied to where a
job can read it, or uploaded to the CDN's `feature/` prefix, which agents
cannot write (`guild-grounds-stations.ts:530-531`). The crop is never
committed into `docs/`: third-party reference art left `docs/reference/` on
2026-11-25.

## §2 The Pelipper Post Office (Owner, decided)

### 2.1 What changes

- The Guild Grounds' `guildhall` door leads into a new interior,
  `Scenes.PostOffice`, and its prompt reads "Pelipper Post Office".
- The Landing's Pelipper and his Trade Post move inside, and a second
  Pelipper works beside him.
- **Behavior (decided):** the Trade Post dialog is not split into two
  dialogs. Its five counters (`POST_TABS = ['market', 'stall', 'vault',
  'imports', 'parcels']`, `trade-post-dialog.component.ts:39`) are shared
  out by which bird you speak to:

  | Pelipper | Counters | The dialog opens on |
  |---|---|---|
  | **The postmaster**, the Landing's Pelipper (his lines and his intro, moved) | Market, Stall, Imports | Market |
  | **The sorter**, the new one | Vault, Parcels | Vault |

  The strip still shows all five, so nothing is hidden behind the wrong
  bird. The dialog takes one new input, the tab it opens on.
  `GUEST_BROWSABLE_TABS` (Market, Imports) is unchanged.
- **Behavior (decided):** the gate is unchanged. Both counters read
  `TOWN_FEATURES`' `post` row (the Charter and team rank tier 4, the slow
  path through Buried Relic, `town-features.ts:182-191`) through
  `FeatureGateService.isRemembered`. The door is always open, and until the
  gate opens the two birds answer with the gate's own "not yet" line, as the
  Landing's counter does today.

### 2.2 What the Landing keeps

With Pelipper gone, the Landing's first station (`SOUTH_STATIONS`: post,
spring, fishing) goes. **Behavior (decided):** a Wingull courier on the
pier says where the post went, in walk-up lines with no dialog, so a
returning player is told. The Landing's lore stays: Pelipper still "flies
the sea route" (`en.json`, the Act 2 sea lines), because a postmaster who
works north and flies south is a courier.

### 2.3 The two Pelippers' voice (Owner)

Two coworkers who do not really want to be there, need the pay, and like
each other. Dry, never mean to the player; the cynicism is about the job,
never about each other. The postmaster keeps his shipped tic, postal
regulation 7-C (doc 60). **The sorter's tic, Behavior (decided):** counting
down to the end of the shift ("Four hours. Three hours and fifty-nine
minutes"), which collides with nobody in doc 60 §6. Sample lines, English,
for the build ticket to start from (it adds es and ja and may rewrite):

- Postmaster, greeting: "Trade Post. I'm Pelipper. That's also Pelipper.
  We get each other's letters. We read them. It's the only fun mail."
- Sorter, greeting: "Vault and parcels, this side. Market's his side. We
  split the room down the middle so we only have to talk at lunch."
- Postmaster: "Postal regulation 7-C: the counter is staffed at all times."
  Sorter: "By one of us. It doesn't say which. It doesn't say awake."
- Sorter: "Three hours, forty minutes. Then I go home and sit in a
  different straw bed, which is the dream."
- Postmaster, a parcel: "Sign here." Sorter: "Not there. They signed the
  bed again." Postmaster: "Leave it. It's a nice bed. It's theirs now."
- Sorter, closing: "We close when the bags are empty." Postmaster: "The
  bags are never empty." Sorter: "Exactly. Job security. Pass the tea."
- Sorter, on the guild under the square: "Guild's down the stairs by
  Ampharos. Bright. Loud. Inspiring. We're up here. With the bags."

The two face each other across the counter, and a walk-up to either one
sometimes plays a two-line exchange before the dialog (the shipped
`cycleLineIndex` greeting rotation, one line a visit).

### 2.4 The room

Built the way the guild hall was built (`guild-hall-stations.ts:16-30`):
the owner's painting drawn 1:1, a hand-drawn floor mask through
`author:zone-collision`, the counter and the beds ruled out, a Stations
layer with `postmaster`, `sorter` and `spawn` (PMDO's `postoffice.json` is
the reference for where two desks go), and the obstacle fixture from
`pnpm run emit:map-obstacles postoffice`. The new map replaces PMDO's at
`public/maps/postoffice.json`, so `map-kinds.ts` keeps one name and moves
it to the interior kind. Town zoom 3, no lighting cycle, presence `zone`
with its own `zoneId` and a place label (`location-label.ts`). **Behavior
(decided):** the music is the Grounds' track, so walking in changes nothing,
unless the catalog has Rescue Team's post office theme.

## §3 The guild entrance under the square (Owner, design gated)

### 3.1 What the owner decided

The guild's way in is **the hole next to Ampharos in the square**, not the
door of his house (his desk blocks it). It becomes **large, a staircase, lit
up**, and it leads down into today's guild hall, unchanged inside. The story
references the hole and makes sense of it. **Its designs are approved by the
owner before it is built**: concept captures in the square's own 2D style,
built from real tiles (the square's own, PMDO's TownBase and Explorers of
Sky's), cleaned by hand, unlit, and previewed in the game (owner,
2026-12-14 and 15, #6763; the first round's 3D-first captures are kept as
§3.5.8's appendix).

### 3.2 What the build needs, whatever the design

- **A station at the hole** on both squares (v5 and 5327), at least 64 px
  from Ampharos's desk, proved by `hub-station-reach.spec.ts` and
  `square-v5-reach.spec.ts`. Its walk-up prompt is readable text
  ("The Lampkeepers' Guild"), and walking into the stairs (a walk-into
  intent, like a road) goes down. The square has no interior entrance
  today, so `HUB_DESCRIPTOR` gets its first `spawns[Scenes.GuildHall]`
  and `spawnFacings` rows (`square-stations.ts:583-612`).
- **The hall's way out** goes up the stairs to the square, not off the
  front to the Grounds (`guild-hall-stations.ts:99-114`). **Behavior
  (decided):** the hall's `spawn` stays where it is, and the exit stays the
  front of the room, now leading up. Whether the painted ladder alcove is
  the stairs' foot is the design's call.
- **Light.** Lit at night through the v5 square's station lanterns
  (`square-v5-station-lights.ts`), the Lampkeepers' torches. The 5327
  fallback gets the entrance and its prompt, and no new art.
- **The Grounds' door** stops leading to the hall when the post office
  lands (§2). Until then both ways in work, and the hall's exit takes the
  player to the square.
- **The hall's floor.** **Behavior (decided):** Ampharos stays at his desk
  above, and Sentret, the induction's clerk, keeps the hall's floor (§5),
  so one Ampharos is never two scenes' keeper a staircase apart. Ampharos
  still appears in the hall in scenes.

### 3.3 Making sense of the hole (Behavior (decided), for the owner to read at the gate)

Today nothing names it. The fiction the game already has is a town that
forgets and remembers: features come back as the town remembers them
(`FeatureGateService.isRemembered`), and the old well "has been there the
whole time". **The hole is the Lampkeepers' old front door**: the stairs
the guild always used, gone dark when the town forgot, so the guild made do
with the tree-hut on the Grounds. When the guild's books open to the hero
(A1-3, Team Alakazam's scene), the stairs light again. So the hole is dark
and roped off before A1-3, and lit and open after it. That gives the story
three lines to add: a walk-up line at the dark hole before A1-3 ("Stairs.
Going down. Dark all the way."), a beat at the end of Team Alakazam's scene
where the lamps on the stairs come on, and the tour's new last stop (§4).
The owner's note that "that's where the guild grounds originally were" is
the same story, told from the guild's side.

### 3.4 The design gate (ticket G-2)

Docs and captures only:

1. **Find the hole** on the v5 square and on 5327, and capture both at day
   and night.
2. **Three concepts, drawn in 2D in the square's own painted style**
   (owner, 2026-12-14). The entrance sits on the 2D square, so 3D renders
   pasted onto the painting did not show what it would look like; the first
   round (3D blockouts, kept in §3.5.8) was turned down for that. Each
   concept is pixel art at the square's real scale and camera, drawn in
   place on the v5 square, shown on the 5327 fallback, by day and at night,
   with the same brief: large, a staircase going down, lit up, a
   Lampkeepers' mark. No placeholder art, no clipped or misaligned pieces,
   and each composite checked three times before it is shown. The second
   round drew them by script; the owner then asked for all three again
   through PixelLab, generated into a crop of the real square, inspired by
   the game's own Pokémon Mystery Dungeon art, and **no script-drawn art**
   (owner, 2026-12-14, #6763). He turned that round down too (2026-12-15):
   the lit parts looked odd, the art rough and AI-like, the previews poor.
   The fourth round is built from real tiles, cleaned by hand in the
   square's palette, unlit (the night from the lamp system only), audited
   by script and previewed in the game beside the shipped square (§3.5).
3. **A short section in this doc** with the three concepts, the art each
   needs, and a recommendation, then an **owner gate**. Captures of art the
   game does not own go on the pull request, not into `docs/`.

### 3.5 Entrance concepts (G-2, waiting for the owner)

The fourth round, fleet job 9908, 2026-12-15 (#6763). Docs, captures and
the pipeline script only: no game code changed. **Nothing here is built
before the owner picks a concept.** The first round's 3D blockouts are
§3.5.8's appendix. The second round (drawn by a script) and the third
(painted by PixelLab into the square) were both turned down; they are in
git history, not here. The owner's words on the third, 2026-12-15: the
lit sections "look very odd and don't light the art naturally"; they
"look rough, low quality and AI-like"; and the previews were not good
enough. So this round:

- **Real tiles first.** The entrance is built from the square's own art,
  PMDO's TownBase tiles and Explorers of Sky's stone stair, at 1:1, then
  cleaned by hand in PixelLab's pixelart_workbench and held to the square's
  own palette. PixelLab generated nothing this round.
- **Unlit art.** No glow is painted into any sprite. The night comes only
  from the square's lamp system, the station lights of
  `square-v5-station-lights.ts`, as it does for every other lamp there.
- **Real previews.** In-game captures at the square's real camera and
  zoom, day and night, with the player at the stairs, a 2x crop of the
  entrance, and the shipped square at the same spot beside each.
- **An audit before asking.** Each concept was checked by script for
  clipped sprites, stray dark seams, misalignment to the tile grid and
  colors outside the square's palette, and the crops were reviewed three
  times. Two concepts survived; a third was not made (§3.5.3).

#### 3.5.1 Where the hole is

**The hole is the dark arch of the red dome directly west of Ampharos's
desk**, Xatu's appraisal dome. It is the only opening into the ground next
to him, on both squares:

| | v5 (every player's square) | 5327 (the fallback) |
|---|---|---|
| The dome | `dome-body`, x 597 to 690, foot line y 472 | the same dome, painted at the same place |
| The hole | its door, x 632 to 667, y 442 to 470: painted black inside, behind a gold grille; the contract lights it like a window at night (`dome-body-door`) | the same black arch |
| In front of it | Xatu's stall: his counter and brick columns (one sheet, `dome-counter`) and his carpet, x 600 to 698, y 472 to 530; Xatu stands on the carpet at (653, 476) | the same, painted into the ground |
| Ampharos | his desk 107 px east, `stations.guild` (760, 479) | (752, 474) |

East of Ampharos there are only lamps, flowers and grass; south of the
dome's sand pad the trees begin at y 560. So **Xatu's counter stands in the
hole's mouth**, the same way Ampharos's desk blocks his own door, and both
concepts move Xatu (§3.5.6).

How it was found: the captures read the camera's world view
(`__pmdTestApi.cameraFrame`), so a screen point's world position is the
view's corner plus its offset over the zoom, the sum the click logger
prints. The click logger itself (Dev tools → Maps → Collider markers) could
not be used: with it on, the square never finished loading in headless
Chromium with software GL (fleet job 9648).

#### 3.5.2 How the concepts were made

- **The sources, all at 1:1.**
  - Square v5's own art: its lamp post and lantern, Xatu's carpet and brick
    columns, the cream strip before the dome.
  - PMDO's TownBase (`RawAsset/Tile/8x8/TownBase.png` in PMDCollab/RawAsset,
    the PMDODump submodule): its brick column and brick block tiles, the
    ones the square's own columns are drawn from, on their 8 px grid.
  - Explorers of Sky's guild stair (the stone stair down the guild's cliff
    in `feature/zone/eos/g01p01a-png-878/frame0.png`), 64 px wide on an
    8 px step. Its 13 colors are mapped onto the square's stone ramp (the
    colors of Xatu's counter and columns) by brightness.
  - The local `~/pokemon-assets` checkout (PMDODump, SpriteCollab) is not
    mounted on a fleet box; PMDCollab/RawAsset on GitHub is the same
    tileset the pipeline pins.
- **Hand cleanup in pixelart_workbench.** The stair's treads lost EoS's
  speckle (one flat stone each); its three lowest steps each went one flat
  shade darker than the step above, so it reads as going down without a
  gradient, and the darkest two risers were flattened to a lip and a body
  shade, keeping EoS's block joints. The banner's pennant lost the grass
  its carpet corners brought along and got a `#483830` outline on its free
  edges. The workbench's lint found 402 single-pixel clusters on the raw
  stair; after the cleanup the stair holds 9 colors.
- **Into the game.**
  [`scripts/guild-entrance/tile_concepts.py`](../../scripts/guild-entrance/tile_concepts.py)
  cuts, places and maps colors, and replays those workbench edits as
  recorded operations (the same `map_colors` and `patch_pixels`); it draws
  nothing. It writes each concept as a whole v5 export with a
  `pieces.json` (what was placed where, from what). It reproduces the
  exports the captures were made from byte for byte.
  [`scripts/capture-guild-entrance-2d.cjs`](../../scripts/capture-guild-entrance-2d.cjs)
  loads each export into the e2e build through `__pmdTestApi.useSquare`,
  places the player at the stairs and lets the square's own camera follow
  them at its play zoom (3).
- **The night.** The concepts' station lights are G-3's code (§3.5.5), so
  for the captures they were applied to a local build only and never
  committed (the patch is in the records beside the captures).

**The audit** (`tile_concepts.py audit`, its output beside the captures):

| Check | S, the stair | D, the open door |
|---|---|---|
| Colors outside v5's palette (138 colors in its ground and sheets) | none, over 8,520 changed pixels | none, over 2,804 changed pixels |
| Ground pieces off the native 8 px grid (x = 4, y = 0, mod 8: 5327 is a crop at (52, 32) of the map) | none: landing, stair, tunnel, both walls and the foot wall on it | none placed (D changes sheets and fills between Xatu's columns, which stay where they are) |
| Clipped sprites (a new sheet with art, not outline, on its top, left or right edge) | none | none |
| Stray dark seams (3+ near-black pixels along a join, light either side) | none | none |

The audit caught two things on the way, both fixed: the landing first sat
4 px off the grid (copied at v5's own strip position), and a dark seam ran
where the stair walls met the foot wall, because the walls' last tile was a
brick and not TownBase's dark front.

**The three reviews**, each on the 2x crops by day and at 22:00: the first
found S's two lowest risers noisy (four browns alternating pixel by
pixel), D's doorway steps lost behind the gold grille and the sand under
the old counter striped with the pad's dithered edge; the second found
v5's lit-door window, the grille's own glow, still painting a
grille-shaped orange blob over D's open doorway at night (D drops that
window, so the lamps light the doorway); the third, side by side with the
shipped square, found nothing more to fix.

**The previews are on the pull request** and in the maintainers' records
(`records/review/guild-entrance-tiles/`). They show the v5 square's
layout, Explorers of Sky's stair and SpriteCollab sprites, none of it this
game's own art, so they are not in `docs/`:

- `S-day-play.png`, `S-night-play.png`, `D-day-play.png`,
  `D-night-play.png`: the 1920×1080 view at the square's camera, the
  player at the stairs, 13:00 and 22:00;
- `S-*-crop2x.png`, `D-*-crop2x.png`: the entrance cut from that view,
  2x nearest-neighbor;
- `today-at-S-*`, `today-at-D-*`: the shipped square at the same spot,
  the same way;
- `compare-S.png`, `compare-D.png`: the crops side by side, today on the
  left, day above, night below;
- `fallback-5327-day-play.png`, `fallback-5327-night-play.png`: the shipped
  5327 square with the entrance's prompt.

#### 3.5.3 The two concepts

**S, the stair.** Xatu's stall becomes an open stairwell, 96 px wide over
all. The cream strip before the dome's door is its landing (v5's own,
widened to 64 px), and six of the EoS guild's stone steps go down to the
south, toward the player, each lower one a shade darker, until they run
into the black under a low wall of TownBase's brick blocks across the
foot. TownBase's brick columns line both sides, the same bricks as Xatu's
columns. Four lanterns hang over the steps from the columns, two each
side, on the brackets the square already hangs on Xatu's and the Kecleon
stall's fences. The Lampkeepers' banner stands west of the stairwell. At
night the four lanterns light the steps and the landing, and the foot stays
dark. The dome is unchanged and still Xatu's; its door is no longer the
hole, the stairwell is.

**D, the open door.** The smallest change, and the hole stays the hole.
Xatu's counter goes; his brick columns and his red carpet stay and now
lead to the dome's door, which stands open: its gold grille is gone, and
inside the arch three of the EoS steps, each flipped so it falls away and
each a shade darker, go down into the dark. The banner stands west of the
columns. At night the two lanterns already hanging on Xatu's columns light
the carpet, two sconces on the dome either side of the door light the
doorway, and the dome's own painted lantern stays lit.

| | S, the stair | D, the open door |
|---|---|---|
| "Large" | yes: 96 × 80 px, the stall's whole footprint | the stall's footprint, but the stair is the dome's door |
| "A staircase going down" | seen, six steps into the dark under the foot wall | seen through the open door, three steps into the dark |
| "Lit up" | four lanterns on the walls, a spill on the landing | Xatu's two lanterns, two sconces at the door, the dome's own lantern |
| The mark | the Lampkeepers' banner | the same banner |
| What it keeps | the dome as it is | the dome, Xatu's columns and carpet |
| New pieces | the stair (EoS), two walls and the foot wall (TownBase), the banner (v5) | the open doorway (EoS steps in the dome's sheet), the banner (v5) |
| Art the build orders (the [art order](../art/orders/2026-12-14-guild-entrance.md)) | none drawn new: the pieces above, as built | none drawn new |

**The banner** is the same in both and is the square's own art only: its
lamp post, the lantern swapped for a pennant cut from Xatu's carpet (its
corner and border, mirrored), with the lantern itself as the emblem on the
cloth. It is not a light; the lantern on the cloth is the square's lantern
art as it is everywhere else.

**What was not made.** A third concept would have been PMDO's own version of
this spot: TownBase has a rock-domed cave mouth where the square has Xatu's
dome. It would replace the dome, a landmark of the square, and its rocks
need more than a color map to sit in v5's palette, so it was left out
rather than shown weak.

#### 3.5.4 The hall's end

Both concepts still take the hall's ladder alcove (x 306 to 360 on the
hall's painting) as the stairs' foot (§3.2): the flight rises north out of
the alcove and the ladder goes. The hall is Explorers of Sky's painting, so
the EoS guild stair is its own style there. A first try this round laid
the stair strip straight into the alcove: it sat on the painting as a flat
rectangle cut off square against the void, with no walls or tunnel mouth,
so it was not shown. The foot is drawn in G-3 from the picked concept's
stair, as an overlay the hall's scene draws.

#### 3.5.5 How each lights at night

Nothing is painted lit. Each concept adds rows to the station lights in
`square-v5-station-lights.ts`, each hung on a contract object of the
concept's, so it drops if that object goes, exactly like the rows there
today. The lanterns are the square's own lantern cuts (`bracket`, `sconce`)
from its lamp post sheet. These are the rows the captures used:

| | Lanterns (`SQUARE_V5_LANTERNS`) | Spills (`SQUARE_V5_SPILLS`) | The contract |
|---|---|---|---|
| S | four `bracket`s, on `guild-stair-wall-w` at (620, 476) and (620, 500), and mirrored on `guild-stair-wall-e` at (674, 476) and (674, 500), reach 44 and 40 | `stair-head` at (652, 492), reach 46 | Xatu's `xatu-w`, `xatu-e` and `xatu-front` drop with his counter |
| D | Xatu's `xatu-w` and `xatu-e` as today (the counter sheet keeps its id and place); two `sconce`s on it beside the door, at (622, 448) and mirrored at (670, 448), reach 36 | `xatu-front` as today; `door-step` at (650, 476), reach 36 | `dome-body-door`, the window that lit the grille, is dropped with the grille |

The dome's painted lantern (`dome-painted`) stays lit in both. In S the
dome's own lit-door window stays, since its door and grille are unchanged.

#### 3.5.6 The fallback, and Xatu

- **5327, the shipped square, gets the entrance and its prompt and no new
  art.** Its black arch is already the hole. Its counter is painted into the
  ground, so it cannot move: the entrance's station stands at the counter's
  front, its prompt reads "The Lampkeepers' Guild" over the arch, and
  pressing it goes down (no walk-into, since the painting's counter blocks
  the arch). The station is one point in presence space (5327's pixels), so
  a peer at the stairs on one square stands at them on the other. The
  fallback captures draw that prompt over the arch, above Xatu's own; the
  station itself is G-3's.
- **Xatu moves off the hole on v5** (Behavior (decided), for the build
  ticket to place): both concept exports move `stations.appraisal` to the
  grass west of the banner, (552, 494), where the captures show him. On
  5327 he stays behind his painted counter, so G-3 gives the two prompts
  there an order (the entrance's above the arch, his at the counter). The
  fiction is free: the Mystic Pokémon has been standing at the guild's
  forgotten door the whole time, watching it.

#### 3.5.7 Recommendation

**S, the stair.** It is the one that answers all three of the owner's words
in the square's own look: large (the stall's whole footprint), a staircase
that visibly goes down into the dark, and lit up by four of the square's
own lanterns, with nothing painted lit. Every piece is a real tile:
the square's bricks, the EoS guild's steps, the square's lamp and carpet.

- What S costs: the dome's door stops being the hole (the dome stays,
  Xatu's), and the stair is a new walkable piece with its colliders re-cut
  around the walls and the foot wall.
- **D** is the alternative if the owner wants the smallest change: the
  dome's door becomes the way down and everything around it stays, but the
  stair is only three steps seen through the door, so it is not "large".

#### 3.5.8 Appendix: the first round's 3D blockouts

Kept for a 3D square later, not as concepts for the 2D one. These are the
first round's untextured blockouts (fleet job 9648), under the camp's light
rig and post chain, at doc 80's scale, built by
[`scripts/guild-entrance/entrance-blockouts.mjs`](../../scripts/guild-entrance/entrance-blockouts.mjs)
and rendered by
[`scripts/capture-guild-entrance.cjs`](../../scripts/capture-guild-entrance.cjs).
The gray post is the ruler, 1 L. One finding from them shaped the 2D round:
in the square's projection, a stair going down away from the viewer folds
onto itself on screen, so the open stairs go down toward the viewer.

| | Day | Night | From the hall |
|---|---|---|---|
| A | ![3D A by day](87-guild-redesign/entrance/3d/concept-A-model-day.jpg) | ![3D A at night](87-guild-redesign/entrance/3d/concept-A-model-night.jpg) | ![3D A from the hall](87-guild-redesign/entrance/3d/concept-A-hall-eye.jpg) |
| B | ![3D B by day](87-guild-redesign/entrance/3d/concept-B-model-day.jpg) | ![3D B at night](87-guild-redesign/entrance/3d/concept-B-model-night.jpg) | ![3D B from the hall](87-guild-redesign/entrance/3d/concept-B-hall-eye.jpg) |
| C | ![3D C by day](87-guild-redesign/entrance/3d/concept-C-model-day.jpg) | ![3D C at night](87-guild-redesign/entrance/3d/concept-C-model-night.jpg) | ![3D C from the hall](87-guild-redesign/entrance/3d/concept-C-hall-eye.jpg) |

## §4 Story lines and camera moves that change (Owner)

| What | Where | Changes in |
|---|---|---|
| The tour's square leg ends "Now, NORTH!! The Guild Grounds are up that road" | `story.act1.guild.tour.square.north`, `guild-tour-cutscene.ts:171`, `story-script-catalog.ts:957` | G-3: the Grounds are still the next stop, so the line stays, but the square leg gains the stairs as a stop ("And under the square, the guild. We will come back to it.") |
| The Grounds leg ends on the tree-hut door: "And THERE is the guild! The tree-hut…", the Partner's "That's the GUILD!" | `tour.grounds.hall`, `tour.grounds.partner`, `guild-tour-cutscene.ts:192-198`, `story-script-catalog.ts:970` | G-3: the last stop becomes the post office ("And that is the post. Pelipper and Pelipper."), and the tour ends back at the stairs, the camera panning down the square's north road to them, then into the hall |
| The Skip: "The hall is up the north road, through the tree-hut door"; the handoff "as if up the north road" | `tour.skip.1`, `hub-world.scene.ts:1411-1414` | G-3: "down the stairs, right behind me"; the handoff names the square, and the arrival is the stairs' foot |
| The hall's greeting: "walk straight down off the front of the hall… and you are on the Guild Grounds again" | `story.district.guildHall.ampharos.greeting.2` | G-4 moves the floor to Sentret with new greetings; G-3 makes sure no line says the Grounds are outside |
| Team Alakazam's scene ends with the camera on Ampharos's desk | `team-alakazam-cutscene.ts` | G-3: the stairs light at its end (§3.3), the camera holding on desk and stairs together |
| The Grounds' door prompt "The Guild" | `story.district.north.station.guildhall` | G-5: "Pelipper Post Office" |
| Pelipper's introduction: the camera pans to the Landing's counter, a letter lands, "!" | `post-intro-cutscene.ts`, `landing.scene.ts:797-830` | G-5: played in the post office, the camera on the postmaster, the sorter given one line |
| The post intro's campaign home is the Landing | `square.campaign.ts:110-117` (`home: { kind: 'district', id: Scenes.DistrictSouth }`), its nudge and summons lines | G-5: the post office, and the nudge and summons name it |
| The Dev tools story catalog and the stage catalog say "the Landing (south road)" | `story-dev-catalog.ts:134-137`, `story-stage-catalog.ts:61` | G-5 |
| The wiki: "The Post, at the Landing" | `wiki-shops.content.ts:170`, `:175` | G-5 |

## §5 Sentry Duty (Behavior (decided))

### 5.1 The callback

In Explorers of Sky, sentry duty is guild work: the hero stands under the
grate at the guild's entrance, a visitor steps on it, Diglett calls out a
footprint, and the hero names whose it is while Loudred shouts the answer
up. A run is a handful of visitors; a high score is paid in items. Here the
visitors come down the new stairs (§3), which is the same picture.

### 5.2 The game

- **Host:** Sentret, the clerk, on the hall's floor. Sentret is the Scout
  Pokémon, which stands on its tail to keep watch, so the job and the keeper
  are one joke. Loudred, already on the Grounds (`rps`,
  `guild-grounds-stations.ts:356-378`), shouts the answers in the result
  lines only.
- **A round:** ten visitors. The clues come one at a time, vague to exact,
  and the player picks the visitor from four choices. Right on the first
  text clue scores 3, the second 2, the third 1. A wrong answer shows the
  next clue and takes the wrong choice away. No timer.
- **Clues the game already has:**
  1. The **silhouette** of the visitor's SpriteCollab sprite (a flat tint),
     beside the first text clue; it never scores on its own (§5.4).
  2. Its **type or types** and its **weight** (`@pkmn/data`: `types`,
     `weightkg`), in five words from "very light" to "very heavy". The
     pinned `@pkmn/data` carries no height.
  3. **Where it lives**: its Friend Area (`habitatOf`, doc 65).
  4. **Its family**: "it evolves from …" or "… into …" (`prevo` / `evos`),
     only when that species is not one of the four choices.
  The dex has no flavor text and the game ships none, so there is no
  written description clue; writing a thousand of them in three languages
  is not this ticket.
- **The footprint**, the callback itself, is the first clue for the
  species that have one (§5.3).
- **The visitors:** species the player has met, with sprites (`hasSprite`).
  The wrong choices prefer the same type.
- **One rewarded run a day**, seeded by the day key and the player
  (`mixSeed`, `rng.ts`); more runs are practice with no reward. The reward
  is Poké and an item by score band plus a small rank point grant, every
  number a `sentryDuty*` key in `balance.config.ts`, bounded by what a day
  of the Play Yard pays.
- **The engine:** a pure, seeded, serializable state machine on the
  `MinigameDef` contract (doc 26 §2) with one seat, so a party version is a
  later lobby option. It plays in a dialog over the hall.

### 5.3 Footprints

Owned art (PixelLab or by hand, CC BY-NC-SA 4.0 like the rest,
`owned-art.json`) for a curated pool of the 40 to 60 species most players
meet in the first two acts, each with a written description. The mainline
footprints are Game Freak's and cover Gens 1 to 5 only
(`docs/asset-attribution.md`). The art order is ticket G-7
(`docs/art/orders/2026-12-14-sentry-duty-footprints.md`); wiring the cards
waits for the art (Open items).

### 5.4 Accessibility

Every clue that scores is text. The silhouette never scores alone, so a
player who cannot see it loses no points; a footprint scores, and carries
its written description. The choices are `libGameBtn` cards (keyboard, pad,
touch, Enter and Space), the score and each result go to a `role="status"`
region, there is no time pressure (doc 26 §8), and reduced motion skips the
visitor's walk down the stairs.

## §6 Player guilds

Another player asked for guilds players run themselves. **Owner: there is
no separate guild hall**; the Lampkeepers' hall is the shared hall where
every player guild is registered. Contract paths below are in
`@singularity/pmd-contracts` (`libs/pmd-shared/pmd-contracts/src`). api-time's
own code was not readable from this job's sandbox, so its side is described
from those contracts, which its routes implement.

### 6.1 What there is to build on

- **Teams have names** (1 to 32 characters, word-filtered, default "Rescue
  Team", `shared/lib/team/team-name.ts:33-84`), shown on the public player
  card (`http/pmd-home/routes.ts:185-216`). In Zosma a stranger sees only
  the alias (`apps/pmd-world/src/relay.ts:687-691`).
- **Friends** are a request-and-accept relation (`http/pmd-friends/routes.ts`).
  There is **no block relation** (doc 84 §5 needs one too); mutes are local
  hashes of team names (`chat-protocol.ts:163-174`).
- **Reports:** `POST /pmd/players/report`, stored for the operator, never a
  sanction, reasons `chat`, `name`, `harassment`, `cheating`, `other`, 10 a
  day per reporter (`player-report.ts:36-48`); the relay's own `report`
  frame (`apps/pmd-world/src/reports.ts`). Bans are an operator list
  (`bans.ts:5-24`), and api-time sends notices and bans through
  `/pmd/online/standing`.
- **Badges** are per player, granted by the server: `sos-rescuer`, `helper`,
  `playtester` (`shared/lib/player-badges/player-badges.ts:3-14`).
- **SOS posts can already be friends-only** (`public/i18n/en.json:1663`).
- **Zosma has no groups**: fixed rooms (`world.ts:142-144`), phase-1
  actions `presence`, `chat`, `emote`, `rhythm`, `pInvite`, `pInviteRe`
  (`WORLD_ACTIONS`, `world.ts:380-389`), and a cosmetic party tag `pt`.
  The café's head chef (doc 75, `cafe.ts:19-67`) is the closest thing to a
  role, and it lives in the relay's memory only.

### 6.2 What a player guild is (Behavior (decided))

| Part | Rule |
|---|---|
| **Name** | 3 to 24 characters, word-filtered, unique (case-folded), one rename a week |
| **Tag** | 2 to 4 letters or digits, unique, word-filtered |
| **Emblem** | Built from parts, never uploaded: 8 shapes, 12 symbols, two brand colors |
| **Members** | Signed-in accounts, one guild each, a cap of 30 |
| **Roles** | A leader, up to 4 officers, members. The leader invites, removes, promotes and renames; officers invite and remove members |
| **Joining** | An invite to a friend from the leader or an officer, or an application one of them accepts; 24 hours before a leaver or a removed member can join again |
| **Leaving** | Any time. A leader who leaves names a successor or the longest-serving officer takes over; so does a leader away 30 days; an empty guild is deleted |
| **Where** | **The Lampkeepers' hall (Owner).** The guild roll is the RIGHT-hand board on the hall's back wall, beside the left one that keeps the Team Log (`story.district.guildHall.ampharos.greeting.1` already names the two boards). Founding, the roll of every guild, a guild's card, invites and applications all open there |

**Its relation to the story guild:** a player guild is a team of teams on
the Lampkeepers' roll. "Guild Register" is taken (doc 28, verified
Pokémon), so the board is "the Guild Roll". Founding needs the Charter and
team rank tier 3. **Its relation to the badges:** a guild grants none; its
card counts members holding each, and a guild may mark itself "open to new
players", listed first for accounts under a week old. **Not built, on
purpose:** a shared bank or storage (a second trade channel outside doc
28's verified Market), and any ranking from client claims (doc 26 §5); a
guild card shows only server facts (confirmed rescues, raid claims).

### 6.3 Moderation and abuse, from phase 1

- Names and tags through `filterChatText` on the server, the rename limit,
  and an operator reset to "Guild <number>" with renames locked
  (`admin:access`).
- A `guild` reason in `PLAYER_REPORT_REASONS`; Report on the guild card.
- Operator disband; members lose nothing, because a guild owns nothing.
- "Don't ask again" on an invite, stored as a per-account block of that
  guild (a small part of doc 84's block relation, which the two share).
- Farming: one guild per account, the 24-hour wait, no reward that grows
  with guilds joined. Founding needs an account 7 days old.

### 6.4 The phases

| Phase | What ships | Systems |
|---|---|---|
| **1. The roll** (ticketed) | Found, invite, apply, join, leave, roles, emblems, the guild card at the hall's Guild Roll; the guild name and tag on the player card | pmd-contracts, api-time, pmd-online |
| 2. In Zosma | The tag beside a member's alias; a Guild chat channel beside Team and Town (doc 84), the tag stamped from a ticket claim, never from presence | pmd-contracts, pmd-world, api-time |
| 3. The board | Guild-only SOS beside friends-only; a weekly goal from confirmed rescues and clears, paid in a cosmetic | api-time, pmd-online |

There is no phase 4: the hall is the Lampkeepers' (Owner). Phases 2 and 3
are decided after phase 1 has players.

## §7 Art: what each part needs and what exists

| Part | Needs | Exists |
|---|---|---|
| Post office room | The owner's painting, cropped; a floor mask and Stations layer (authoring, not art) | The owner's image (§1.4); PMDO's `postoffice.json` as a layout reference; the tools (`author:zone-collision`, `emit:map-obstacles`) |
| The two Pelippers, the Wingull | Nothing | SpriteCollab 0279 and Wingull |
| The Grounds' building | Nothing: PMDO's building is a post office already | `north-v3.png` |
| The guild entrance | The approved concept (G-2): its pieces cut as sheets with their foot lines and colliders, the station lights' rows (§3.5.5), the hall's foot | The two concepts' v5 exports from real tiles (§3.5.2); the hole in the painting; the v5 station lantern code |
| Sentry Duty | Nothing at launch; later a footprint card per curated species | Every sprite, the dex data, `habitatOf` |
| Player guilds | Emblem parts: 8 shapes, 12 symbols | Nothing |

## §8 Questions for the owner

All answered on 2026-12-09 (§0.1). One gate is left, and it is on the
designs, not on this doc: **the guild entrance's concepts (G-2)**. Nothing
in §3's look is built before the owner picks one.

## §9 Tickets

Paths are under `apps/pmd-online/` unless they say otherwise. Every
pmd-online ticket that adds text also touches the three packs and
`i18n/translation-state.json`, so those tickets queue on them one at a
time.

| # | Ticket | App | Depends on |
|---|---|---|---|
| G-1 | The post office map: the owner's painting cropped, `public/maps/postoffice.json` rebuilt on it, its obstacle fixture, `map-kinds.ts` and the preview registry | pmd-online | the operator making the owner's file readable |
| G-2 | **The guild entrance design**: find the hole, concepts built from real tiles with in-game captures, a recommendation, **owner gate** | pmd-online (docs) | — |
| G-3 | The guild entrance build: the station at the hole, the stairs art and lights, the hall's way out, the tour, the Skip, Team Alakazam's ending, the dark-hole line | pmd-online | G-2's approval |
| G-4 | Sentry Duty in the hall: Sentret on the floor with new greetings, the dialog, the reward | pmd-online | G-6 |
| G-5 | The Pelipper Post Office: the scene, the Grounds' door, both Pelippers in their voice, the Trade Post's opening tab, the Landing's Wingull, the post intro and every §4 row it owns | pmd-online | G-1, G-3 |
| G-6 | The Sentry Duty engine | pmd-online | — |
| G-7 | The footprint art order | pmd-online (docs) | — |
| G-8 | The guild contract | singularity | — |
| G-9 | The guild service in api-time | api-time | G-8 |
| G-10 | The Guild Roll in the game | pmd-online | G-8, G-9 |
| G-11 | The emblem parts art order | pmd-online (docs) | — |

G-5 waits for G-3 because it takes the Grounds' door away from the hall:
before G-3 the hall would have no way in.

## Open items

- #6144 G-3, the entrance's build: waits for the owner's pick of a
  §3.5 concept (#6763), then the art order's rows for that concept, the
  station on both squares, Xatu's move, the hall's foot and the night's
  rows (§3.5.5).
- none (wiring the Sentry Duty footprint cards is filed once G-7's art is
  uploaded; the art order says the wiring ticket's shape) §5.3.
