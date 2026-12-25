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
the guild entrance (§3), **passed a second owner gate on its designs**
before it is built: fleet job 9648 (2026-12-14, ticket G-2) found the hole
and drew three concepts with a recommendation in §3.5; at the owner's word
they were redrawn in 2D the same day, then painted by PixelLab into the
square (fleet job 9896), and, when the owner turned that down on
2026-12-15, built from real tiles (fleet job 9908), then moved east of
Ampharos's shop at the owner's word the same day (fleet job 9926), and its
stairwell redone after the owner's next looks (fleet jobs 9931, 9934 and
9938, #6763). **The owner approved it on 2026-12-15: H2, natural earth**
(§3.5), recorded by fleet job 9940; its build is ticket #6236._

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
  hole and makes sense of it. **The entrance's look is the owner's pick
  (2026-12-15): H2, a natural-earth stairwell on the open grass east of
  Ampharos's shop, its two lanterns over the opening** (§3.5, ticket G-2;
  the build is #6236).
- **Story and camera (§4), Owner:** every line and camera move that names
  where the guild or the post is changes with it: the guild tour, its Skip,
  the hall's greetings, the post intro, the campaign's home for that beat,
  the Dev tools story catalog and the wiki. §4 lists each one.
- **Sentry Duty (§5):** Sentret's daily game in the hall. Name the visitor
  from four choices, on clues the game already has (type, weight, Friend
  Area, family, a silhouette). No art blocks it. Since 2026-12-20 the
  visitor's footprint card shows beside the silhouette (§5.3).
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

### 2.5 As built (G-5, fleet job 10181, 2026-12-16)

- **The scene** is `Scenes.PostOffice` (`post-office.scene.ts`, its rows in
  `post-office-stations.ts`), a lazy chunk over G-1's map: town zoom 3, no
  lighting, the Grounds' track, presence `zone` with `zoneId`
  `post-office` and the place label "Pelipper Post Office"
  (`POST_OFFICE_PLACE_KEY`), and a loading title of its own. It has the
  Tab menu, Escape, the town clock, ghosts and the Travel page, as the
  hall does.
- **The Grounds' door** is the station `postoffice` (it was `guildhall`),
  prompt "Pelipper Post Office". The way back out lands on
  `post-office-door`, fallback (416, 240), facing down the lawn. The
  hall keeps one way in, the stairs: the Grounds no longer have rows for
  it, nor it for them.
- **The two birds** stand on the map's `postmaster` and `sorter` points,
  idling toward each other. A walk-up to either one, while the `post` gate
  is shut, is the gate's own `.closed` line in that bird's name (rewritten
  for the room: "Counter's not open to you yet. Postal regulation 7-C...").
  Open, the first walk-up to either plays the intro; every later one plays
  that bird's next turn this visit (`POST_OFFICE_TURNS`, `cycleLineIndex`),
  a line or a two-line exchange with the other bird, then opens the Trade
  Post on his counter through `TradePostDialogData.tab`.
- **Behavior (decided): the story box names which Pelipper talks.** Both
  have the same face, so each line's speaker is "Pelipper the postmaster"
  or "Pelipper the sorter" (`story.district.postOffice.*.name`, the
  species through `speciesName`). The prompts read "Postmaster (Market)"
  and "Sorter (Vault)".
- **Behavior (decided): the two keep their counters visible while the gate
  is shut** (no `stationForgotten`): they are there and answer, so the room
  is never empty behind an open door.
- **The post intro** plays at the postmaster: the pan, the narrator (now
  two Pelipper behind a long counter), the letter, the "!", his four lines
  and the sorter's `story.square.post.intro.sorter`. Its campaign home is
  the post office (`square.campaign.ts`), the story stage walks up to
  `postmaster`, the journal says "at the Pelipper Post Office, on the Guild
  Grounds" (`story.square.log.story.next.post-office`), and the nudge and
  summons name it.
- **The Landing** lost its `post` station. A Wingull courier, `courier`,
  has three walk-up lines and no dialog (`COURIER_LINES`): the post moved
  north, to the Pelipper-shaped door on the Guild Grounds.
- **Behavior (decided): the courier stands on the camp's signpost, where
  the post counter stood, not on the pier** (§2.2 says the pier). The pier
  is forty pixels of boards between the sand and Whiscash, and all of it
  is the pond's prompt; the sand at its foot is two townsfolk's (the
  Zigzagoon and Wingull of PMDO's camp). A courier there, even off the
  boards at (284, 416), took the deck's upper half from the pond and most
  of his own ground went to the Zigzagoon (`district-lane-reach.spec.ts`,
  `townsfolk-reach.spec.ts`). The signpost is the first thing off the
  road, and where a player who comes down for the post looks for it.
- **The tour's Grounds leg** gains the post office as its last stop before
  the road home (`GROUNDS_POST_STOP`, `story.act1.guild.tour.grounds.post`,
  "Pelipper and Pelipper"), which §3.6 left to this ticket.

## §3 The guild entrance under the square (Owner, design approved 2026-12-15)

### 3.1 What the owner decided

The guild's way in is **a hole next to Ampharos in the square**, not the
door of his house (his desk blocks it). It becomes **large, a staircase, lit
up**, and it leads down into today's guild hall, unchanged inside. **Where**
(owner, 2026-12-15): **to the right of Ampharos's shop**, the Ampharos-shaped
house with the red orb, on the open grass east of it. Not at Xatu's booth:
Xatu, his booth and his dome stay as they are. The story
references the hole and makes sense of it. **Its designs are approved by the
owner before it is built**: concept captures in the square's own 2D style,
built from real tiles (the square's own, PMDO's TownBase and Explorers of
Sky's), cleaned by hand, unlit, and previewed in the game (owner,
2026-12-14 and 15, #6763; the first round's 3D-first captures are kept as
§3.5.8's appendix).

### 3.2 What the build needs, whatever the design

- **A station at the hole** on both squares (v5 and 5327; each places its
  own point, §3.5.6), at least 64 px from Ampharos's desk, proved by `hub-station-reach.spec.ts` and
  `square-v5-reach.spec.ts`. Its walk-up prompt is readable text
  ("The Lampkeepers' Guild"), and walking into the stairs (a walk-into
  intent, like a road) goes down. The square has no interior entrance
  today, so `HUB_DESCRIPTOR` gets its first `spawns[Scenes.GuildHall]`
  and `spawnFacings` rows (`square-stations.ts:583-612`).
- **The hall's way out** goes up the stairs to the square, not off the
  front to the Grounds (`guild-hall-stations.ts:99-114`). **Behavior
  (decided):** the hall's `spawn` stays where it is, and the exit stays the
  front of the room, now leading up. The painted ladder stays in its
  alcove, as art only (owner, 2026-12-22, §3.5.4).
- **Light.** Lit at night only by the square's own lamp system: its lamp
  posts (contract `lamps`) and its station lanterns
  (`square-v5-station-lights.ts`), the Lampkeepers' torches. Nothing is
  painted lit (owner, 2026-12-15). The 5327 fallback gets the entrance and
  its prompt, and no new art.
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
   by script and previewed in the game beside the shipped square. Its
   approach stood, but its place did not (owner, 2026-12-15): the entrance
   goes east of Ampharos's shop, Xatu's booth stays, and the stairwell had
   to read at once as going DOWN, with no block row along it. The fifth
   round did that; the owner kept its place and its lamps over the opening
   but turned down the hole itself as ugly (2026-12-15), and the sixth round
   redoes it on PMD's own down-stairs and EoS's cave mouths (§3.5).
3. **A short section in this doc** with the three concepts, the art each
   needs, and a recommendation, then an **owner gate**. Captures of art the
   game does not own go on the pull request, not into `docs/`.

### 3.5 Entrance concepts (G-2, approved: H2, natural earth)

**Approved (owner, 2026-12-15): "H2 with natural earth, east of Ampharos's
shop, lamps over the opening, is the final guild entrance."** It is the
eighth round below, as built by `scripts/guild-entrance/tile_concepts.py`
at commit `1e790accf` and captured in `records/review/guild-entrance-h2-earth/`:

- **Where**: the open grass east of Ampharos's shop, the hole x 836 to 900,
  y 440 to 504 (§3.5.1). Xatu, his booth and his dome are untouched.
- **The rim**: the square's own grass blades hanging over the earth (H2).
- **The walls**: CanyonCamp's strata in organic shapes, three tones a face,
  the dark smudges lifted.
- **The steps**: five of Explorers of Sky's earth steps (`p01p03a`), each
  narrower and a rung darker toward the opening, back corners worn round,
  the west wall's shadow on them.
- **The opening**: a black arch, with the square's two lanterns over its
  corners (station lights, §3.5.5), and the Lampkeepers' banner at the
  north-east corner.
- **The night**: nothing painted lit; the lanterns and their spill only.
- **The fallback**: 5327 gets the entrance's prompt at its own point, no
  art (§3.5.6).

The build is ticket #6236 (G-3), from the [art order](../art/orders/2026-12-14-guild-entrance.md)'s
H2 rows. What follows is the record of how the design got here.

**H2, natural earth (the eighth round, fleet job 9938, 2026-12-15, #6763).**
The seventh round (below) made the dirt and the stairs worse: flat
horizontal stripes and uniform blocks. The owner asked for LESS blocky:
the sixth round's earth back ("organic, irregular dirt with natural
texture", which he liked) with only its few dark smudges taken out, and
natural earth or stone steps with slightly irregular, worn edges and small
stones, in the style of Explorers of Sky's cave and cliff earth, not
uniform rectangles; the soft step-by-step darkening, the grass lip, the
spot and the lamps kept. So:

- **The walls are the sixth round's organic earth again** (CanyonCamp's
  strata, three tones a face, merged into large shapes), with its dark
  smudges lifted: a darkest-tone blob floating inside a wall face, not
  touching the hole's rim, takes the face's mid tone. The dark that runs
  along the rim (under the grass lip and down the walls' outer edges)
  stays; it is the shadow, not a smudge.
- **The steps are Explorers of Sky's earth stairs**, the ones cut into the
  cliffs on `feature/zone/eos/p01p03a-png-878/frame0.png`: worn,
  wavy-edged treads with small stones. Their treads are 48 px wide, the
  widest step's width, so each step is cut from them at its own width
  (48, 42, 36, 30, 24), flipped to fall away from the player. Their 12
  colors split into the tread, the worn edge and the drop, as three tones
  a rung down the stone ramp per step, so the flight still darkens softly
  step by step into the opening; a 3×3 majority merges lone pixels and
  keeps the stones. The back corners of each step are worn round (2 px,
  then 1), so no step is a rectangle. (A stagger of the ends on alternate
  rows was tried and read as a dashed line, so it went.) The west wall's
  hard shadow stays.
- **Nothing else changed**: the spot, the hole's shape and size, the grass
  lip, the opening, the lanterns and the banner.
- **Checked the same way**: the audit is clean (no color outside v5's
  palette over 5,531 changed pixels, on the grid, nothing clipped, no stray
  seam), and the in-game captures are in the records under
  `records/review/guild-entrance-h2-earth/` (`H2-day-play.png`,
  `H2-night-play.png`, their `-crop2x` crops, the shipped square at the
  same spot, `compare-H2.png`, and the 5327 fallback). Side by side with
  the sixth and seventh rounds at 6x, it is the least blocky of the three.

**H2, cleaned up (the seventh round, fleet job 9934, 2026-12-15, #6763),
turned down: too blocky.**
The owner picked H2, the grass lip ("almost there"), and kept everything
about it: the spot, the grass lip, the two lamps over the opening, the
unlit art lit by the game's lamps. Only the dirt and the pathway were to
be cleaned: the earth walls and the steps in clean, hard-edged bands of 2
to 3 tones like the square's houses, with no blotchy dark smudges or
speckle, and the steps reading clearly as going down, each a little
darker toward the opening. So:

- **The walls are clean ledges.** CanyonCamp's strata are now read a row
  at a time (each row's mean brightness, in the cliff's own 24-row ledge
  rhythm), so every row of a wall face is one of its three tones: hard
  horizontal bands, like the cliffs PMDO draws, with no blotch and no lone
  pixel. The sixth round read them a pixel at a time and merged the result
  (a 7×7 majority), which left the blotches the owner saw.
- **The steps are clean slabs.** Each EoS step keeps its own row layout,
  flipped to fall away: a dark edge line, two rows of the drop's shadow,
  then the tread, each row one flat tone. EoS's joint marks, the speckle,
  are gone. Each step sits one rung further down the stone ramp, from
  `#f8f8a8` at the stair head to `#906830` by the opening, so the flight
  darkens step by step into the black; the west wall's hard shadow stays,
  one band darker, wider the deeper the step.
- **Nothing else changed**: the spot, the hole's shape and size, the grass
  lip, the opening, the lanterns and the banner are the sixth round's.
- **Checked the same way**: the audit is clean (no color outside v5's
  palette over 5,531 changed pixels, on the grid, nothing clipped, no stray
  seam), and the in-game captures are in the records under
  `records/review/guild-entrance-h2/` (`H2-day-play.png`,
  `H2-night-play.png`, their `-crop2x` crops, the shipped square at the
  same spot, `compare-H2.png`, and the 5327 fallback). At 2x the walls and
  steps show hard bands only.

The sixth round, fleet job 9931, 2026-12-15 (#6763). Docs, captures and
the pipeline script only: no game code changed. **Nothing here is built
before the owner picks.** The first round's 3D blockouts are §3.5.8's
appendix; the rounds between are in git history.

What the owner said of the fifth round (2026-12-15): keep the place (east
of Ampharos's shop) and keep E2's two small lamps over the opening, but the
hole and its stairs looked ugly. The light block row framing the back wall
had to go, the stairs looked odd, and the shading felt low quality. So this
round redoes the stairwell itself:

- **Modeled on PMD's own down-stairs and EoS's cave mouths**, not a framed
  box. The references: PMDO's `Stairs_Down` (`objects/Stairs_Down.None.png`,
  the dungeon stairs players know: steps falling away, lit on one side,
  dark on the other) and Explorers of Sky's openings: the stairs out of
  Spinda's Café (`feature/zone/eos/p01p04a-png-878`), narrowing between
  rock walls, and a dirt hole ringed by stones on `p01p03a-png-878`.
  Sharpedo Bluff, which the owner named, is not among the named maps on
  the CDN, so it was not used.
- **Steps with depth.** Five steps go down away from the player, each 6 px
  narrower and one band darker than the one above, between rock side walls
  that show more the deeper the step, into a black arch.
- **Shaded the square's way**: hard-edged bands of three palette tones,
  merged into large clean shapes as the square's houses and trees are, with
  no soft gradient and no smudged fill. Light comes from the upper left, so
  the west wall is the dark one, the east wall the lit one, and the west
  wall casts a hard shadow onto each step, wider the deeper the step.
- **A natural rim**, two ways (the two variants): the square's own sand-pad
  edging, or the square's grass blades hanging over the earth. No checker,
  block or frame anywhere.
- **E2's lamps kept**: two of the square's lanterns over the opening's top
  corners, lit only by the game's lamp system. Nothing is painted lit.
- **Built and checked as before**: real tiles at 1:1 (the square's own,
  PMDO's TownBase and CanyonCamp tiles, the EoS guild stair), every pixel
  in the square's palette, audited by script, three reviews, and compared
  at 2x against the owner's rejected fifth round and the square's houses
  (§3.5.2). PixelLab generated nothing.

#### 3.5.1 Where the entrance goes

**East of Ampharos's shop**, on the open grass between it and the east
gate (owner, 2026-12-15).

| | v5 (every player's square) | 5327 (the fallback) |
|---|---|---|
| Ampharos's shop | `guild-ampharos`, x 715 to 805, foot line y 472; his desk `counter-lampkeepers` on its sand pad, which ends at x 812 | the thatched house at the same place |
| The site | open grass, x 812 to the east gate, y 392 to the trees at y 560. Sudowoodo's stall stood here until it left for the player's base (2026-11-21); the game drops its objects where it reads the contract (`SQUARE_V5_RETIRED`), so the painting under them is plain grass | hedges, a tree and then forest: no open ground |
| Around it | the street lamp `e-guild-s` north-west (x 812, foot 388), the east gate's post north-east (x 907, foot 388), three flower beds | — |
| The stairwell | the hole x 836 to 900, y 440 to 504, on the native 8 px tile grid; H1's sand rim 10 px round it | no art (§3.5.6) |
| Xatu | unchanged: his booth, his dome and his spot (653, 476) stay as they are | unchanged |

#### 3.5.2 How the concepts were made

- **The pieces, all real tiles at 1:1.**
  - **The steps**: since the eighth round, five of Explorers of Sky's
    earth steps (`feature/zone/eos/p01p03a-png-878/frame0.png`, the stairs
    cut into its cliffs). Each is cut 6 px narrower than the one before
    (48, 42, 36, 30, 24) and flipped so it falls away from the player. Its
    tread, worn edge and drop take three tones one rung down the square's
    stone ramp per step (`#f8f8a8` to `#483830`), its back corners are worn
    round, and the west wall's hard shadow takes its west 2 to 6 px a band
    darker. Each step's ends meet the walls with a dark line. (The sixth
    and seventh rounds used the EoS guild's cut-stone steps instead.)
  - **The walls**: PMDO's CanyonCamp cliff strata
    (`RawAsset/Tile/8x8/CanyonCamp.png`), held to three of the square's
    browns per face, merged into large organic shapes (a 7×7 majority),
    with the dark blobs that do not touch the rim lifted to the mid tone
    (the eighth round; the seventh round's flat row stripes were turned
    down), filling whatever the narrowing steps leave: the
    west face `#483830` to `#906830`, the east face `#906830` to `#e8d088`,
    and the back wall `#685840` to `#c89838`.
  - **The opening**: flat `#202020` (the dome door's black), a 20 px arch.
  - **The drop**: a `#483830` line along the hole's west, north and east
    edges, where the ground stops.
  - **The rim**: H1 lays Ampharos's own sand pad round the hole, cut in
    nine (corners, edges, fill). H2 takes only the pad edges' grass
    blades, without the sand, and hangs them over the hole's north and
    side edges.
  - **The banner**: as before, the square's lamp post with a pennant cut
    from Xatu's carpet and the square's lantern on the cloth, at the
    north-east corner. It also carries the opening's lanterns
    (station-light rows hang on an object).
- **Into the game.**
  [`scripts/guild-entrance/tile_concepts.py`](../../scripts/guild-entrance/tile_concepts.py)
  `build` cuts, places and maps colors, and replays the workbench edits; it
  draws nothing new. It writes each variant as a whole v5 export with a
  `pieces.json`.
  [`scripts/capture-guild-entrance-2d.cjs`](../../scripts/capture-guild-entrance-2d.cjs)
  loads each export into the e2e build, places the player at the top of
  the stairs (868, 510) and lets the square's own camera follow them at its
  play zoom (3).
- **The night.** The two lanterns are station-light rows, G-3's code
  (§3.5.5). For the captures they were applied to a local build only and
  never committed; the patch is in the records beside the captures.

**The audit** (`tile_concepts.py audit`, its output beside the captures):

| Check | H1 | H2 |
|---|---|---|
| Colors outside v5's palette (138 colors) | none, over 7,871 changed pixels | none, over 5,531 changed pixels |
| Ground pieces off the native 8 px grid (x = 4, y = 0, mod 8) | none: the walls and the steps | none |
| Clipped sprites | none | none |
| Stray dark seams | none; the dark runs where the ground drops and where each step meets a wall are declared by their pieces and listed apart | the same |

The audit caught two things on the way, both fixed: the hole first sat
4 px off the grid (it moved to x 836 and widened to 64 px), and the line
where a step meets the lit east wall was a seam until each step declared
its ends.

**The three reviews and the comparison**, on the composed exports and the
in-game 2x crops, by day and at 22:00:

1. The first steps darkened by repeating one map, which saturated by the
   third step into one smudged brown block: each step now takes three hard
   tones a rung down instead. The first grass lip, CanyonCamp's own,
   read as a fringe of orange spikes, and gave way to the square's grass
   blades.
2. Beside the owner's rejected fifth round and the square's houses
   (Ampharos's and Chansey's) at 2x, the rock walls were busier than
   anything the square draws; the 7×7 merge gave them the houses' large,
   clean bands. The rejected round's framed back wall and checker rim are
   gone from both variants.
3. In the game, side by side with the shipped square: the descent reads at
   a glance, and at night the two lanterns light the opening and the rock
   around it while the stair head stays in the square's dusk. Nothing more
   to fix.

**The previews are on the pull request** and in the maintainers' records
(`records/review/guild-entrance-hole/`). They show the v5 square's layout,
Explorers of Sky's stair and SpriteCollab sprites, none of it this game's
own art, so they are not in `docs/`:

- `H1-day-play.png`, `H1-night-play.png`, `H2-day-play.png`,
  `H2-night-play.png`: the 1920×1080 view at the square's camera, the
  player at the top of the stairs, 13:00 and 22:00;
- `H1-*-crop2x.png`, `H2-*-crop2x.png`: the entrance cut from that view,
  2x nearest-neighbor;
- `today-at-H1-*`, `today-at-H2-*`: the shipped square at the same spot,
  the same way;
- `compare-H1.png`, `compare-H2.png`: the crops side by side, today on the
  left, day above, night below;
- `fallback-5327-day-play.png`, `fallback-5327-night-play.png`: the shipped
  5327 square with the entrance's prompt at its own point.

#### 3.5.3 The two variants

Both are the same stairwell: five steps going down away from the player,
each narrower and darker, between rock walls lit on the east and dark on
the west, into a black arch with the two lanterns over it, and the banner
at the north-east corner. They differ only in the rim.

**H1, the sand rim.** The hole sits in a border of the square's own sand
pad, the same pad Ampharos's desk stands on next door, grass blades and
all. The square's stations sit on pads like it, so the entrance reads as
one of them.

**H2, the grass lip.** No border: the hole is cut straight into the grass,
and the square's grass blades hang over its edges onto the earth, like a
cave mouth in a meadow. The smaller change to the square.

| | H1 | H2 |
|---|---|---|
| "Large" | 84 × 84 px with its rim; the hole 64 × 64 | 64 × 64 |
| "A staircase going down" | five steps, narrower and darker each, between walls, into the arch | the same |
| "Lit up" | E2's two lanterns over the opening | the same |
| The rim | the square's sand pad | the square's grass blades over earth |
| What it moves | nothing: Xatu, the dome and the shop stay; a few flowers and tufts that stood on the new ground go | the same |
| Art the build orders (the [art order](../art/orders/2026-12-14-guild-entrance.md)) | none drawn new: the pieces above, as built | none drawn new |

#### 3.5.4 The hall's end

**The hall keeps its painted ladder (owner, 2026-12-22, #7280).** Explorers
of Sky's painting stays as it is, with nothing laid over it. Both variants
had proposed the ladder alcove (x 306 to 360 on the painting) as the stairs'
foot (§3.2), and G-3 cut an overlay for it from H2's earth steps: a flight
rising into an arched opening where the ladder stands. Shown it before its
upload, the owner said no: "The guild stair update makes the area look weird.
Do we even need this for it to make sense?" It is not needed: the way up is
the front of the room (§3.2), and the alcove is behind the hall's wall
collider. The overlay never shipped or went to the CDN. Its code, its cut in
`tile_concepts.py` and its upload entry were removed the same day. Do not
propose it again.

#### 3.5.5 How it lights at night

Nothing is painted lit. These are the rows the captures used, the same in
both variants:

| `square-v5-station-lights.ts` | Rows |
|---|---|
| Lanterns (`SQUARE_V5_LANTERNS`) | two `sconce`s hung on the banner `guild-portal-banner` (x 908, y 400, foot 449): `portal-w` at (850, 440) and `portal-e`, mirrored, at (878, 440), reach 44 |
| Spills (`SQUARE_V5_SPILLS`) | `portal-steps` at (868, 472), reach 44, as lit as its two lanterns |

The street lamp `e-guild-s` stays as it is.

#### 3.5.6 The fallback, and Xatu

- **5327, the shipped square, gets the entrance's prompt and no new art.**
  Its painting has forest where v5 has the open grass east of the shop, so
  the entrance there is its own station point, as each square places its
  own stations (the guild desk is (760, 479) on v5 and (752, 474) on
  5327). **Behavior (decided):** the open grass just east of the shop's
  fence, about (850, 440), its prompt "The Lampkeepers' Guild", pressing it
  goes down (no walk-into: there are no stairs drawn). G-3 places it and
  proves it standable in `hub-station-reach.spec.ts`. The fallback captures
  draw that prompt there. **As built (G-3):** that grass is walled-off
  forest in 5327's collision (the nearest standable spot is 113 px away), so
  the station stands on the trees' edge south of the gate road, (808, 352),
  north-east of the shop and 122 px from the desk, and coming up the stairs
  lands on the road a step north of it, (808, 308) (§3.6).
- **Xatu stays where he is**, on both squares (owner, 2026-12-15): his
  booth, his carpet, his dome and his station are untouched.

#### 3.5.7 Recommendation

**Approved: H2 with natural earth** (owner, 2026-12-15), as the eighth
round built it (top of §3.5). H1 was not taken. What the sixth round said:

**H2, the grass lip.** The stairwell is the same in both, so this is a
choice of rim, and H2's is the one the owner's own words point to: a
natural edge, a hole in the meadow with the grass hanging over it, the way
EoS draws its cave mouths. It also changes the least of the square.

- **H1** is the alternative if the owner wants the entrance to read as one
  of the square's stations: its sand border is the pad the shops stand on.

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

### 3.6 As built (G-3, #6236, fleet job 10163, 2026-12-16)

The code is in, and **the art is live since 2026-12-18** (#6944): the
operator uploaded the v5 export carrying the H2 stairwell and the banner
(`tile_concepts.py ship`, records `review/guild-entrance-h2-ship/`) after the
pmd-online deploy carrying G-3, in `publish.json`'s order, and purged the two
replaced URLs. All five keys under `feature/hub-world/square-v5/` answered
200 on 2026-12-18 with the sha256 `publish.json` lists (the banner
`objects/guild-portal-banner.png`, the painting `base-242b7070.png`, the
atlas `atlas/square-v5-atlas-2fc2b226.png`, `square-v5.json` and
`atlas/square-v5-atlas.json`); the live index's `meta.contract` is
`7671520a`, the FNV of the live contract, which names the banner, so
`v5GuildStairsDrawn` is true and the stairwell, its walls, its walk-into
step and its lanterns are on with no code change. `pnpm run
audit:asset-refs` passed the same day. Where what shipped differs from the
approved concept (§3.5):

- **The painting is under its own hashed key**, `base-242b7070.png`, named
  in the contract's `layers.base`. The live `base.png` was left untouched,
  so a player whose cached contract still names it sees the old square, not
  a half-drawn one.
- **The banner post has a foot collider**, `[908, 445, 16, 8]`, the source
  lamp post's own (`lamp-w-hedge-s-208-393`, `[200, 384, 16, 8]` at (200,
  339)) moved with the post. The concept had none.
- **Two more plants are off the grass**, `tuft-195` and `tuft-206`, under
  the banner's sheet. That is the only pixel difference from the approved
  stills (34 px of `tuft-206` showed past the pennant).
- **A later upstream v5 re-export must go through `tile_concepts.py ship`
  again** (`scripts/guild-entrance/tile_concepts.py ship <live> <sources>
  <out>`, the art order's "Wiring" and the records README's commands). An
  export uploaded as it comes from upstream has no banner, so the stairwell
  disappears from the square, and the code then switches the walls, the
  step's exit and the lanterns off by itself (`v5GuildStairsDrawn`), leaving
  the station and its prompt, as on 5327.

- **The station** `stairs` ("The Lampkeepers' Guild", the district kit's
  readable walk-up prompt) is placed from code on both squares
  (`hub-world/square-guild-stairs.ts`): v5's stair head (868, 508), 112 px
  from the desk, and 5327's (808, 352) (§3.5.6). The presence field pairs
  the two (`v4PresenceAnchors`). `HUB_DESCRIPTOR` has its first
  `spawns` / `spawnFallbacks` / `spawnFacings` rows for `Scenes.GuildHall`:
  v5 lands on the stair head facing down, 5327 on the gate road facing up.
- **The stairwell on v5** (its walls as colliders, all but the bottom step;
  the walk-into exit `guild-stairs`, intent up, from that step) and **its two
  lanterns and their spill** (§3.5.5) switch on only when the contract
  carries the H2 export's banner `guild-portal-banner` at (908, 400), foot
  449 (`v5GuildStairsDrawn`). The live contract has carried it since
  2026-12-18 (above); without it the v5 square has the station and its
  prompt and no drawn stairs, exactly as 5327 does. The stairs are a station, not a road: no road sign, chevron or
  second prompt is drawn on the steps (`DistrictScene.exitSignShown`).
- **Dark before A1-3 (§3.3).** Until `act1.alakazam-sighting` is recorded,
  pressing the prompt or walking into the steps says
  `story.square.stairs.dark` ("Stairs. Going down. Dark all the way."), once
  per approach when walked into, and the two lanterns are held dark in the
  lamp layer (`LampLightLayerOptions.held`). Team Alakazam's scene now ends
  with the camera between the desk and the stairs (a cut under reduced
  motion), the lamps coming on, a "!" over the stairs and the Partner's
  `story.act1.alakazam.after.3`.
- **The hall** leads up the stairs to the square from its front exit;
  coming down the stairs, or through the Grounds' door, lands on its spawn
  at the stairs' foot. The Travel page's "The Guild" stop lands at the
  stairs' top. The hall's painting, ladder included, is unchanged (§3.5.4).
- **The tour (§4).** The square leg gains the stairs as its last stall
  (`story.act1.guild.tour.square.stairs`). The Grounds leg ends on the road
  back down to the square (`tour.grounds.hall` and `tour.grounds.partner`
  now say the guild is under the square), and hands back to the square for
  a third leg (`playStairsTour`): the camera pans from the north road's
  landing to the stairs at `GUILD_TOUR_PAN_MS` (a cut under reduced
  motion), Ampharos's `tour.stairs.1`, the Partner's `tour.stairs.partner`,
  and down into the hall at the stairs' foot. The Skip looks at the stairs
  and goes down them (`tour.skip.1` names them).
- **Behavior (decided):** the Grounds leg's last stop is the road home, not
  the post office §4 named: until G-5 that building still reads "The Guild"
  and leads into the hall, so "that is the post" would be wrong on screen.
  G-5 adds the post office stop with the building's change (done, §2.5:
  the post office is the stop before the road home).

## §4 Story lines and camera moves that change (Owner)

| What | Where | Changes in |
|---|---|---|
| The tour's square leg ends "Now, NORTH!! The Guild Grounds are up that road" | `story.act1.guild.tour.square.north`, `guild-tour-cutscene.ts:171`, `story-script-catalog.ts:957` | G-3: the Grounds are still the next stop, so the line stays, but the square leg gains the stairs as a stop ("And under the square, the guild. We will come back to it.") |
| The Grounds leg ends on the tree-hut door: "And THERE is the guild! The tree-hut…", the Partner's "That's the GUILD!" | `tour.grounds.hall`, `tour.grounds.partner`, `guild-tour-cutscene.ts:192-198`, `story-script-catalog.ts:970` | G-3: the last stop becomes the post office ("And that is the post. Pelipper and Pelipper."), and the tour ends back at the stairs, the camera panning down the square's north road to them, then into the hall |
| The Skip: "The hall is up the north road, through the tree-hut door"; the handoff "as if up the north road" | `tour.skip.1`, `hub-world.scene.ts:1411-1414` | G-3: "down the stairs, right behind me"; the handoff names the square, and the arrival is the stairs' foot |
| The hall's greeting: "walk straight down off the front of the hall… and you are on the Guild Grounds again" | `story.district.guildHall.ampharos.greeting.2` | G-4 moves the floor to Sentret with new greetings; G-3 makes sure no line says the Grounds are outside |
| Team Alakazam's scene ends with the camera on Ampharos's desk | `team-alakazam-cutscene.ts` | G-3: the stairs light at its end (§3.3), the camera holding on desk and stairs together |
| The Grounds' door prompt "The Guild" | `story.district.north.station.guildhall` | G-5, done: "Pelipper Post Office" (`story.district.north.station.postoffice`) |
| Pelipper's introduction: the camera pans to the Landing's counter, a letter lands, "!" | `post-intro-cutscene.ts`, `landing.scene.ts:797-830` | G-5, done (§2.5): played in the post office, the camera on the postmaster, the sorter given one line |
| The post intro's campaign home is the Landing | `square.campaign.ts:110-117` (`home: { kind: 'district', id: Scenes.DistrictSouth }`), its nudge and summons lines | G-5, done: the post office, and the nudge and summons name it |
| The Dev tools story catalog and the stage catalog say "the Landing (south road)" | `story-dev-catalog.ts:134-137`, `story-stage-catalog.ts:61` | G-5, done |
| The wiki: "The Post, at the Landing" | `wiki-shops.content.ts:170`, `:175` | G-5, done: "The Pelipper Post Office, Guild Grounds" |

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
     beside the first text clue; it never scores on its own (§5.4). It is
     the in-game sprite (the Idle row facing down, else Walk), never the
     portrait: a portrait is an opaque square, and blacking it out drew a
     black box (owner, 2026-12-19). The ink is painted INTO the picture on
     a canvas and cropped to the body
     (`features/town/lib/sentry-duty/sentry-duty-silhouette.ts`), so the
     image holds no color and its data URL names nothing. It cannot be
     dragged, selected or long-pressed, since a drag of the old filtered
     portrait showed the answer. A species with no sprite gets the blank
     shape.
  2. Its **type or types** and its **weight** (`@pkmn/data`: `types`,
     `weightkg`), in five words from "very light" to "very heavy". The
     pinned `@pkmn/data` carries no height.
  3. **Where it lives**: its Friend Area (`habitatOf`, doc 65).
  4. **Its family**: "it evolves from …" or "… into …" (`prevo` / `evos`),
     only when that species is not one of the four choices.
  The dex has no flavor text and the game ships none, so there is no
  written description clue; writing a thousand of them in three languages
  is not this ticket.
- **The footprint**, the callback itself, shows beside the silhouette on
  the same first clue, for the species that have a card (§5.3). The
  silhouette stays the primary clue, and the footprint, like it, never
  scores on its own (owner, 2026-12-20).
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

**Shipped 2026-12-20 (owner decision page, the same day).** The cards are
the main series' footprint art, Game Freak's, from the Bulbagarden
Archives, served from our CDN with credits (`THIRD_PARTY_NOTICES.md`, one
`public/asset-attribution/manual.json` row per file with its file page).
That supersedes the first plan here, owned art drawn for a curated pool
with a written description each, and the order's "never traced" line
(`docs/art/orders/2026-12-14-sentry-duty-footprints.md` says what shipped).

- **The cards**: `feature/sentry-duty/footprints/<dex4>.png`, 32×32,
  transparent, the print in one brown (`#5c3e24`). The dialog draws the
  sand card under it (`#d9bf8c` with a `#c9ab74` edge) and shows it at 2×,
  pixelated, beside the silhouette, captioned "Footprint".
- **Three kinds of species** (`features/town/lib/sentry-duty/
  sentry-duty-footprints.ts`): 42 with a print; 7 that float or fly and
  leave none (Zubat, Geodude, Gastly, Misdreavus, Slugma, Barboach,
  Woobat), whose card is the bare sand captioned "No footprint", a clue
  and not missing art; and the rest, no card and no empty slot (Generation
  VI on has no footprint art: Klefki, Fomantis, Cutiefly, Wooloo, Applin,
  Chespin, Snom, Binacle, Sandygast; Dwebble's print was a 3×3 dot and was
  dropped).
- **Never the answer by another route**: the print is repainted on a
  canvas into a data URL, as the silhouette is, so its `src` never names
  the dex number. A print that has not loaded (before the upload, or a
  failed fetch) shows no card, never the bare sand, which would say the
  wrong thing about a walker.

### 5.4 Accessibility

Every clue that scores is text. The silhouette and the footprint card
never score alone, so a player who cannot see them loses no points; both
sit in an `aria-hidden` slot beside the first text clue. The choices are `libGameBtn` cards (keyboard, pad,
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
| **Joining** | An invite to a friend from the leader or an officer, or an application one of them accepts, or, where the leader turned it on, Join with nobody asked (§6.5); 24 hours before a leaver or a removed member can join again |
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
guild card shows only server facts (rescues, raid claims). The card's
rescue count (#7037) is every board SOS a member was paid for, those from
before they joined included, thanked or not; a rescue code never counts,
and a member who leaves takes their rescues with them.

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
| 3. The board | Guild-only SOS beside friends-only; a weekly goal from rescues and clears, paid in a cosmetic. The card's rescue count (§6.2, #7037) is not that count: a player can collapse on purpose and rescue themselves from a second account, so it is open to alt accounts. Anything that pays from rescues has to choose a stricter count of its own | api-time, pmd-online |

There is no phase 4: the hall is the Lampkeepers' (Owner). Phases 2 and 3
are decided after phase 1 has players.

### 6.5 Joining without asking (Owner, decided 2026-12-24; built 2026-12-25)

A player on Discord asked for "an Auto-Approval Option for Guilds". The
owner said yes, before Season 1, with the plan first and the contract, the
server and the game each in a pull request of its own. This is that plan
(fleet job 11699), and all three are written.

**As built, the game's half (fleet job 11866,
[pictures](previews/guild-join/README.md)):** as planned below, with two
choices of its own. The card's line is for everyone but the guild's own
members, who are in it already. And the game's pinned contract is older than
the setting, so it is declared beside the settings route
(`guild-settings.route.ts`) until the pin moves. It merges only once the
server's half is deployed.

**Owner:** a guild setting, off by default, that the leader can turn on. An
application is then accepted at once while there is room. Bans and past
refusals still count.

**What it stands on.** The leader's settings route
(`PATCH /pmd/guilds/mine/settings`, #7802) is written and waits for its
deploy; the game's page for it is #7812. The new setting is one more field
on that route and one more checkbox on that page, not a second route or a
second page.

**The rules (Behavior (decided)):**

| Case | What happens |
|---|---|
| The setting is off, or the server is older than it | Nothing changes: every application waits for the leader or an officer |
| On, and there is room | The player is a member at once. No request is stored, so the limits on waiting requests do not apply |
| On, and the guild is full | Refused, "That Guild is full." Nobody is put in a queue |
| The account is banned or frozen, is in a guild, or left one less than a day ago | Refused, as today |
| The guild said "Don't ask again" to this player | Refused, as today |
| **The guild once declined this player, or removed them** | **They may ask, and a person answers, as if the setting were off** |
| The player was already waiting when it was turned on | They stay on the leader's list, and a Join button appears beside their waiting line. Nobody is let in by the switch itself. If the guild once declined or removed them, pressing Join lets nobody in: they go on waiting for a person's answer |
| It is turned off again | Members stay. New applications wait |
| The guild changes leader | The setting stays as it is; the new leader can change it |

**Why a decline and a removal count as refusals.** Today only "Don't ask
again" is remembered. A plain decline leaves no trace, and a removed player
only waits a day. With the setting on and nothing else changed, a player the
leader removed on Monday would be back on Tuesday without anybody saying
yes. So the server starts to remember both, for each guild and player, and
forgets them when somebody in that guild lets the player in. Declines and
removals from before that deploy were never stored and cannot count.

**It needs a migration:** one column for the setting, false for every guild
there is, and one small table for the refusals. Both go in one migration,
which an operator generates after the entities change. The job that changes
them stops there and says so.

**In the game:**

- **The setting** is a checkbox on the leader's page of #7812, under "Open
  to new players". It is not on the founding form, so a new guild starts
  with it off. It is hidden when the server does not send the field.
- **A guild's card** says so in words, and its button reads "Join" instead
  of "Ask to join". After the press the game reads the player's own standing
  again: a member is told "You joined", anybody else the line for an
  application that waits.
- **The roll's tiles do not change.** The owner settled their lines on
  2026-12-22 (#7504), with "Open to new players" the only one a tile may lack.
  Their look changed on 2026-12-25 (§6.6); the lines did not.

New English lines, for the owner to change in the game's pull request. No
line there today is reworded:

| Where | Line |
|---|---|
| The checkbox | Anyone can join without asking |
| Under it | Players join at once while there is room. Someone your Guild declined or removed still has to ask. |
| The guild's card | You can join without asking |
| Its button | Join |

**The order.** Each step waits for the one before it to be merged, and the
game's also waits for the server's deploy, so that no player sees a switch
that does nothing.

| Step | Where | Waits for |
|---|---|---|
| 1. The contract: the field on the settings, and an optional one on a guild's summary | pmd-shared, and singularity's generated contract | #7802 |
| 2. The server: the column, the table, joining at once, the refusals | api-time | Step 1, then the operator's migration |
| 3. The game: the checkbox, the card's line and button | pmd-online | Step 2 deployed, #7812 |

### 6.6 How the Guild Roll looks (Owner, 2026-12-25)

"Make the guild roll look nicer. Aligned columns, use portraits or icons.
More color and having more character is important." Pictures:
`docs/design/previews/guild-roll-restyle/README.md`.

- **The members** are one list in one set of columns, the same for a leader
  and for a member: portrait, name, rank, team, last online, actions. Upright
  on a phone a row is a small card with the same parts. The actions are one
  button that opens the shared row menu.
- **A face** is the party leader's species, or the pseudonym's when the save
  has no leader: a player card carries no coat, so it is never a shiny. With
  neither, or no portrait, it is the Guild's emblem.
- **A Guild's color** is its emblem's first color, dyed into the panels' navy
  so that words on it keep 4.5:1 (`guild-ground.ts`, held by its spec for all
  twelve). It is the ground of the card's header, of the section strips and of
  its tile on the roll. The swatch itself is only on the cloth hem.
- **The card's header** hangs the banner of the Lampkeepers' hall, from the
  hall's own painter. No picture was made for this.
- A rank, "Online recently" and every record have an icon and their word, so
  nothing rests on a color.

## §7 Art: what each part needs and what exists

| Part | Needs | Exists |
|---|---|---|
| Post office room | The owner's painting, cropped; a floor mask and Stations layer (authoring, not art) | The owner's image (§1.4); PMDO's `postoffice.json` as a layout reference; the tools (`author:zone-collision`, `emit:map-obstacles`) |
| The two Pelippers, the Wingull | Nothing | SpriteCollab 0279 and Wingull |
| The Grounds' building | Nothing: PMDO's building is a post office already | `north-v3.png` |
| The guild entrance | The approved concept (G-2): its pieces cut as sheets with their foot lines and colliders, the station lights' rows (§3.5.5) | The two concepts' v5 exports from real tiles (§3.5.2); the hole in the painting; the v5 station lantern code |
| Sentry Duty | Nothing more | Every sprite, the dex data, `habitatOf`, and since 2026-12-20 the footprint cards (§5.3) |
| Player guilds | Emblem parts: 8 shapes, 12 symbols | Nothing |

## §8 Questions for the owner

All answered on 2026-12-09 (§0.1). The one gate left, on the guild
entrance's designs (G-2), was passed on 2026-12-15: the owner approved H2
with natural earth (§3.5).

## §9 Tickets

Paths are under `apps/pmd-online/` unless they say otherwise. Every
pmd-online ticket that adds text also touches the three packs and
`i18n/translation-state.json`, so those tickets queue on them one at a
time.

| # | Ticket | App | Depends on |
|---|---|---|---|
| G-1 | The post office map: the owner's painting cropped, `public/maps/postoffice.json` rebuilt on it, its obstacle fixture, `map-kinds.ts` and the preview registry | pmd-online | the operator making the owner's file readable |
| G-2 | **The guild entrance design**: find the hole, concepts built from real tiles with in-game captures, a recommendation, **owner gate**. Done: H2 with natural earth approved 2026-12-15 (§3.5) | pmd-online (docs) | — |
| G-3 (#6236) | The guild entrance build, H2 as approved: the station at the hole, the stairs art and lights, the hall's way out, the tour, the Skip, Team Alakazam's ending, the dark-hole line | pmd-online | G-2's approval (given 2026-12-15) |
| G-4 | Sentry Duty in the hall: Sentret on the floor with new greetings, the dialog, the reward | pmd-online | G-6 |
| G-5 | The Pelipper Post Office: the scene, the Grounds' door, both Pelippers in their voice, the Trade Post's opening tab, the Landing's Wingull, the post intro and every §4 row it owns. Built 2026-12-16 (§2.5) | pmd-online | G-1, G-3 |
| G-6 | The Sentry Duty engine | pmd-online | — |
| G-7 | The footprint art order | pmd-online (docs) | — |
| G-8 | The guild contract | singularity | — |
| G-9 | The guild service in api-time | api-time | G-8 |
| G-10 | The Guild Roll in the game | pmd-online | G-8, G-9 |
| G-11 | The emblem parts art order | pmd-online (docs) | — |

G-5 waits for G-3 because it takes the Grounds' door away from the hall:
before G-3 the hall would have no way in.

## Open items

- #7862 done: joining without asking (§6.5), the contract: the setting, and
  the field on a guild's summary.
- #7863 done: joining without asking (§6.5), the server: the column, the
  refusals and joining at once, merged 2026-12-25. It goes live with the
  next api-time deploy, which runs its migration.
- none (built 2026-12-25, fleet job 11869) how the Guild Roll looks (§6.6).
- none (built 2026-12-25, fleet job 11866) joining without asking (§6.5), the
  game: the leader's checkbox, the card's line and Join. It merges after
  #7812, once the server's half is deployed and the owner has seen the words.
- none (built 2026-12-23, fleet jobs 11181 and 11300) the Guild Roll's
  registered guilds as a grid of tiles (owner, 2026-12-22), its page rail in
  the footer: `docs/design/previews/guild-roll/README.md`.
- #6763 done: the entrance's design, approved 2026-12-15 (H2, natural
  earth, §3.5).
- #6236 done: G-3. The code is built and the square's art is live (§3.6).
- #6944 done: the v5 export carrying the H2 stairwell and the banner, built
  by `scripts/guild-entrance/tile_concepts.py ship` over the live export,
  uploaded after the pmd-online deploy carrying G-3 and live since
  2026-12-18 (§3.6).
- none (done 2026-12-20: the footprint cards are wired, §5.3; the 42
  keys wait on `PENDING_UPLOAD` in `scripts/assets/asset-refs.ts` for the
  owner's cdn.upload job 10702, and the audit names each one to take off
  once it answers) §5.3.
