# 87. The guild redesign: a Pelipper Post Office, Ampharos's Guild, Sentry Duty, and player guilds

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
no implementation yet", with four directions to explore (§2 to §5). **Nothing
here is built and nothing is decided.** The job's recommendations are marked
**Rec.**; the calls are the owner's, in §8, and no build ticket is filed
before the owner answers them. §9 lists the tickets that would follow._

## §0 In one screen

- **Ampharos already leads the guild in the code.** He is the Lampkeeper of
  the Lampkeepers' Guild. He hosts the A1-4 induction, keeps the guild desk
  in the square at a house the v5 square art draws in his shape, and stands
  in the guild hall. What the player saw is the **building**: on the Guild
  Grounds, the door into the guild is PMDO's post office, a
  Pelipper-shaped house. So the fix is mostly a matter of which door leads
  where, not a recast.
- **Direction 1 (§2), Rec.:** the Guild Grounds' Pelipper building opens
  into a new **Pelipper Post Office** room painted from the owner's Rescue
  Team art. Two Pelippers work its counter: one for the Market (Market,
  Stall, Imports) and one for the mail (Vault, Parcels). The Landing's
  Pelipper moves in, and the five-counter Trade Post dialog is split
  between them with no change to the dialog itself.
- **Direction 2 (§3), Rec.:** the square's Ampharos house becomes the door
  into **today's guild hall**, unchanged inside. Ampharos keeps his desk at
  the door, so every story line that points at it stays true. Inside, the
  hall's floor goes to Sentret, the induction's clerk. The exterior gets a
  guild banner and the Lampkeepers' lantern sign (art, §6).
- **Direction 3 (§4), Rec.:** **Sentry Duty**, Sentret's daily game in the
  hall. Visitors come to the guild's front step, a set of clues is shown,
  and you name the visitor from four choices. It launches on clues the game
  already has (type, Friend Area, weight, the evolution line, the sprite's
  silhouette), so no art blocks it. A footprint card set for a curated pool
  is ordered as owned art and added when it lands.
- **Direction 4 (§5), Rec.:** **player guilds in four phases**, each
  shippable alone. A guild starts as a named roster with an emblem, a
  leader and officers (api-time only). Then a guild chat channel and a guild
  tag on the player card (pmd-world). Then a shared board of guild jobs.
  Then, last and optional, a guild hall built as a shared 3D base camp.
  Moderation (names, emblems, reports, leader removal) goes in from phase 1.
  It is not the story guild: the story guild is the Lampkeepers, and a
  player guild is a "team of teams" the Lampkeepers keep on their roll.
- **Art.** Direction 1 needs one painting (the owner's, cropped, with a
  collision mask). Direction 2 needs three or four props on the v5 square.
  Direction 3 needs nothing at launch. Direction 4 needs emblem parts in
  phase 1 and nothing more until phase 4. Full list in §6.

## §1 What is there today

### 1.1 The words

Three things share the word "camp", and the brief uses two of them:

| Word | What it is in the code |
|---|---|
| **The Guild Grounds** | The district north of the square, `Scenes.DistrictNorth`. Its map, `public/maps/north.json`, is **PMDO's `base_camp_2` / `TownBase` painting** converted 1:1 (`guild-grounds-stations.ts:517-533`, `NORTH_DESCRIPTOR`, image `feature/district/north-v3.png`). So the Grounds are a "base camp" in PMDO's file names only. |
| **The guild hall** | `Scenes.GuildHall`, the room the A1-4 induction plays in, walkable since R83 (`guild-hall-stations.ts:7-30`). Its painting is Explorers of Sky's "Guild middle level" (`GUILD_HALL_IMAGE`, `feature/zone/eos/g01p03a-png-878/frame0.png`); its walkable layer is `public/maps/guild-hall.json`. |
| **A base camp** | One of the seven West-road grounds a player's own base stands on (`CAMP_3D_TERRAINS`, doc 67, doc 22). Not a Friend Area (doc 65's "Words" note). Nothing guild-related lives on one today. |

**The owner's "the north Pelipper building that today opens into the base
camp"** is read here as the Pelipper-shaped building on the Guild Grounds
(PMDO's base camp painting), which opens into the guild hall. "The guild
camp set up elsewhere" is read as the guild's home moving to Ampharos's
building (§3). If the owner meant something else by either, §8 Q1 asks.

### 1.2 Who stands where

| Place | Building | Door leads to | Keeper | Code |
|---|---|---|---|---|
| Guild Grounds, north lawn | PMDO's post office (a Pelipper roof), on its `entrance_post_office` marker at (416,176) | the guild hall | none; the prompt reads "The Guild" (`story.district.north.station.guildhall`) | `guild-grounds-stations.ts:64-82`; spawn back out at `guild-door`, fallback (416,240) (`:589-603`) |
| Guild hall | EoS's guild middle level | back to the Grounds, walking down off the front (`exits.grounds`) | Ampharos at the ladder's foot (`'ampharos'`, `swappable`); the notice board opens the Team Log | `guild-hall-stations.ts:41-115` |
| The square, south-east | a leaf house; on v5 it is drawn as Ampharos (his head for a roof, his tail light on top: contract ids `guild-ampharos`, `counter-lampkeepers`) | nothing (no door) | Ampharos's guild desk: the tour, the guild's books | `square-stations.ts:81-87`, `:276-310`; `square-v4-layout.ts:41-46`; doc 60's Ampharos row |
| The Landing | PMDO's camp signpost, used as a counter | nothing | **Pelipper**, the Trade Post (`feature: 'post'`) | `landing-stations.ts:40-53`; `landing.scene.ts:781-830`; `post-intro-cutscene.ts` |

Two consequences for the design:

- **There is one Pelipper in the game.** "Both Pelippers sit in that office"
  comes from the owner's art, a Rescue Team post office with two Pelippers
  at the counter. The second one is new (§2.2).
- **The square has two art versions.** The v5 square (its contract and
  atlas, `square-v5-layout.ts`) draws Ampharos's house. The shipped
  fallback (`5327.png`, `square-layout.ts:130`) draws a plain leaf house
  there, with a fenced yard and no counter. Presence is always sent in
  5327's pixels (`square-presence.ts:6-32`). A new door has to stand on
  both.

### 1.3 How the induction reaches the hall

The guild's A1-4 beat is offered at Ampharos's square desk. Taking the tour
plays the square leg, then goes to the Grounds (`'grounds'`), then into the
hall. Skipping it goes straight to the hall (`hub-world.scene.ts:1395-1419`,
`guildTourHandOffData('hall', Scenes.DistrictNorth)`). The hall plays the
induction on that arrival and records the beat (`guild-hall.scene.ts`,
`tellInduction`). A walk in through the door never plays it. Ampharos and
the clerk Sentret are the induction's cast (`guild-induction-cutscene.ts:45-48`).
Two story backdrops also paint the hall (`story-backdrops.ts:49`, used by
`act4-square-cutscenes.ts:1779` and `keeper-scenes.act4.ts:775`); they are
pictures, not the map, and nothing below moves them.

### 1.4 The art the owner supplied

`~/pokemon-assets/inbox/guild-redesign/pelipper-post-office-interior.png`,
on the owner's machine: the Rescue Team post office interior (a round room,
a counter across the middle, straw beds, mail bags), with a credits banner
and a sprite strip under it that are to be cropped off. **This job could not
open it** (the fleet sandbox does not reach that folder), so this doc
describes the room from the brief, and the crop's measurements are the first
step of its ticket (§9, G-2). The crop is not committed into `docs/`:
third-party reference art was taken out of `docs/reference/` on 2026-11-25,
and a painting the game ships goes to the CDN like every other.

## §2 Direction 1: the north building becomes the Pelipper Post Office

### 2.1 Options

| | What | Cost | Against |
|---|---|---|---|
| **1A (Rec.)** | A new interior map, `Scenes.PostOffice`, painted from the owner's art. The Grounds' door (`guildhall`) leads there and is relabeled "Pelipper Post Office". Both Pelippers inside. The Landing's Pelipper and the Trade Post move in. | One map (crop, collision mask, Stations layer), one `DistrictDescriptor`, a small scene, the post intro moved, the Landing's row removed | The Landing loses its first station; §2.3 |
| 1B | As 1A, but the Trade Post stays at the Landing, and the post office holds only the mail counters (Vault, Parcels) | The same map, and the Trade Post split across two places | Two places for one dialog; a player looks for the Market in the wrong one |
| 1C | No interior: the Grounds' door becomes a counter (a Pelipper at the doorway), as the Landing's signpost is today | Cheapest: a station row | Throws away the owner's art, and a closed building with a keeper at its door is what doc 32 §3 already calls scenery |

### 2.2 The two Pelippers (Rec.)

The Trade Post dialog already has five counters behind one tab strip
(`POST_TABS = ['market', 'stall', 'vault', 'imports', 'parcels']`,
`trade-post-dialog.component.ts:39`). The two Pelippers split them along the
line the game already draws, buying and selling against keeping and
sending:

| Pelipper | Counters | Opens on |
|---|---|---|
| **The clerk** (the Landing's Pelipper, moved in; same lines, same intro) | Market, Stall, Imports | Market |
| **The mail Pelipper** (new) | Vault, Parcels | Vault |

Each one opens the same dialog on its own first tab, and the strip still
shows all five, so nothing is hidden behind the wrong bird. This needs one
input to the dialog (which tab opens first), not a second dialog. The
guest-browsable rule (`GUEST_BROWSABLE_TABS`, Market and Imports) is
unchanged. The second Pelipper needs a personality row in doc 60 and three
greetings in en, es and ja; **Rec.:** a sleepy night-shift bird who sorts by
smell, so its tic cannot collide with the clerk's "postal regulation 7-C".

Both counters keep the existing gate: `TOWN_FEATURES`' `post` row (the
Charter and team rank tier 4, slow path through Buried Relic,
`town-features.ts:182-191`), read through
`FeatureGateService.isRemembered`. **Rec.:** the door is always open,
because a building whose door is locked reads as broken, and the counters
answer with the gate's own "not yet" line until the rank is reached, as the
Landing's counter does today.

### 2.3 What the Landing keeps

Pelipper is the Landing's first station (`SOUTH_STATIONS`: post, spring,
fishing). With Pelipper gone, the camp signpost is a sign again.
**Rec.:** a Wingull courier on the pier who says the post moved north, with
a walk-up line and no dialog, so a returning player is told where it went.
The post intro (`square.post-intro`, `post-intro-cutscene.ts`) is
re-staged in the post office: same lines, the camera on the counter.

### 2.4 The room

Built the way the guild hall was built (`guild-hall-stations.ts:16-30`):
the painting drawn 1:1, a hand-drawn floor mask through
`author:zone-collision`, the counter and the beds ruled out, a Stations
layer with `clerk`, `mail` and `spawn`, and the obstacle fixture emitted
with `pnpm run emit:map-obstacles post-office` for the reach spec. Town zoom
3, no lighting cycle (an interior), presence `zone` with its own `zoneId`
and a place label (`location-label.ts`), the hall's shape. The music:
**Rec.:** Rescue Team's post office theme, if the music catalog has it,
otherwise the Grounds' track, so walking in changes nothing.

The painting is uploaded to the CDN's `feature/` prefix by the operator
(agents cannot upload there, `guild-grounds-stations.ts:530-531`), or
shipped in-repo the way `north.json` was. Its ticket says which.

## §3 Direction 2: Ampharos's building becomes the Guild

### 3.1 The interior swap

The guild hall moves behind the square's Ampharos house. Inside, the room
is the same map and painting. What changes:

- **A door in the square.** A `guild-door` station on the house (v5: beside
  the counter at (760,479); 5327: the yard gate beside
  `SQUARE_GUILD_DOORSTEP`, (752,474)), at least 64 px from the desk, both
  points proved by `hub-station-reach.spec.ts`. The square has no interior
  doors today, so this is its first: `HubWorldScene` gets a
  `spawns[Scenes.GuildHall]` row and a `spawnFacings` row, which a
  `DistrictScene` already supports.
- **The hall's exit** goes to `Scenes.HubWorld` instead of
  `Scenes.DistrictNorth` (`guild-hall-stations.ts:99-114`).
- **The tour.** The square leg and the Grounds leg stay. The tour ends by
  walking back to the square and in at the new door, or (simpler, **Rec.**)
  the Grounds leg ends with Ampharos saying the hall is at his house and
  the handoff going straight to the hall, as the Skip does. The Skip's
  handoff (`guildTourHandOffData('hall', Scenes.DistrictNorth)`) names the
  square instead.
- **The Grounds' door** becomes the post office's (§2), so the Grounds have
  no guild door left.

### 3.2 Where Ampharos stands

| | Ampharos | The hall's floor | Story edits |
|---|---|---|---|
| **3A (Rec.)** | Stays at his desk in the square, at the door | Sentret, the induction's clerk, takes the `ampharos` station's place (`clerk`) and runs Sentry Duty (§4); Ampharos appears in the hall only in scenes | None: A1-3's camera on the desk, the tour's offer and every "his desk" line stay true |
| 3B | Moves inside, to the ladder | Ampharos | The desk becomes Sentret's: Team Alakazam's ending (`team-alakazam-cutscene.ts`), the tour's offer and doc 60's row change, and the en/es/ja lines that point at "his desk" |
| 3C | Both: at the desk and in the hall | Ampharos | None, but one Ampharos in two places a door apart is the duplicate the owner reported on 2026-09-20 (`guild-grounds-stations.ts:194-200`) |

3A keeps the guild leader where most players are, in the square, and gives
the hall a keeper with a reason to be there. In EoS the guild master sits in
his room and the crew works the floor; 3A is the same shape.

### 3.3 Making the exterior read as an official guild

What a player has to read at a glance: this is the guild, it is official,
and it is Ampharos's. In EoS, Wigglytuff's guild is a tent in his shape at
the top of a stair, flanked by two torches, with a sign. The v5 house is
already in Ampharos's shape. Options, cheapest first (a mockup is the first
step of the art ticket, not this doc):

1. **A guild banner** on the house: the Lampkeepers' emblem (§3.4) on a
   cloth hung from the roof line. One prop.
2. **Two lanterns on posts** at the door, lit at night through the v5
   square's station lanterns (`square-v5-station-lights.ts`), the
   Lampkeepers' torches. Two props, the light code exists.
3. **A sign** over the door: "Lampkeepers' Guild", drawn into the art as
   painted lettering (art-sized, so a plain world label, not a readable one;
   the readable name stays the walk-up prompt).
4. **A stone step or plinth** in front of the door, so the house reads as
   raised above its neighbors. It changes the collision layer and the
   desk's reach, so it is the costliest.

**Rec.:** 1 + 2 + 3, on v5 only. The 5327 fallback keeps the plain house
and gets the door and its prompt, nothing else: it is the square a client
sees when v5 cannot load, and it already draws no counter.

### 3.4 The emblem

The guild needs a mark the banner, the sign and the player card share.
**Rec.:** a lit lantern inside a ring, in `--pmd-gold`, drawn once as
owned art (PixelLab or by hand) at 24 px and 64 px. The same art kit is
where a player guild's emblem parts come from (§5.3), so the story guild's
emblem is the first one built with it.

### 3.5 The Guild Grounds keep their name

After the swap the Grounds hold the dojo, the Play Yard, the café, the
Colosseum, the quiz tent, the relearner, the studio and the post office, but
not the guild. **Rec.:** keep the name: the guild's training grounds, which
is what EoS's guild has outside its door, and renaming a district costs the
wiki, the loading titles, the place labels and every "Guild Grounds" line
in three packs. §8 Q4 asks.

## §4 Direction 3: Sentry Duty

### 4.1 The callback

In Explorers of Sky, sentry duty is guild work: the hero stands under the
grate at the guild's entrance, a visitor steps on it, Diglett calls out a
footprint, and the hero names whose it is while Loudred shouts the answer up
to the visitor. A run is a handful of visitors; a high score is paid in
items. It teaches the player the species' shapes and ends the day's work.

### 4.2 The game here (Rec.)

- **Host:** Sentret, the clerk, on the hall's floor (§3.2, 3A). Sentret is
  the Scout Pokémon, which stands on its tail to keep watch, so the name of
  the job and the keeper are one joke. Loudred, already on the Grounds
  (`rps`, `guild-grounds-stations.ts:356-378`), shouts the answers in the
  result lines only, so he is not a second keeper.
- **A round:** ten visitors. For each, the clues come one at a time, from
  vague to exact, and the player picks the visitor from four choices. A
  right answer on the first clue scores 3, on the second 2, on the third 1.
  A wrong answer shows the next clue and removes the wrong choice. No
  timer.
- **Clues the game already has** (no art needed):
  1. The **silhouette** of the visitor's own SpriteCollab sprite, in one
     flat color (a shadow fill is a tint of the sprite the visitor walks in
     with), shown beside the first text clue (§4.4).
  2. Its **type or types**, and its **weight**, from the dex (`@pkmn/data`
     species: `types`, `weightkg`), said as a word in five bands ("very
     light" to "very heavy"). The pinned `@pkmn/data` carries no height, so
     there is no height clue.
  3. **Where it lives**: its Friend Area (`habitatOf`, doc 65).
  4. **Its family**: "it evolves from …" or "it evolves into …", from the
     dex's `prevo` / `evos`, shown only when the named species is not one
     of the four choices.
  The dex has no flavor text and the game ships none, so a written
  "description" is not on the list; writing one per species is a content
  job of over a thousand rows in three languages, and nobody has asked for
  it.
- **The footprint** (the callback itself) is a fifth clue, first in the
  list, for the species that have one (§4.3). Without it the game is whole.
- **The visitors:** drawn from species the player has met (recruited,
  fought or seen in a Friend Area), with sprites (`hasSprite`), so the
  answers are learnable. The choices are drawn from the same pool,
  preferring the same type so the silhouette is not the whole answer.
- **One run a day**, seeded by the day key (`mixSeed` of the day and the
  player's id, `rng.ts`), so a replay is the same ten visitors and cannot
  be farmed. Further runs are free practice with no reward.
- **The reward:** **Rec.:** on the day's run, Poké and a guild reward item
  by score band (as EoS did), plus a small rank point grant, all bounded in
  `balance.config.ts` (`sentryDuty*` keys). §8 Q6 asks for the numbers'
  shape.
- **The engine:** a pure, seeded, serializable state machine on the
  `MinigameDef` contract (doc 26 §2) with one seat, so a party version
  (each seat guesses, the fastest right answer scores) is a later lobby
  option and not a rewrite. It plays in a dialog over the hall, like the
  yard's tables.

### 4.3 Footprints

| Option | What | Against |
|---|---|---|
| 4A | The mainline footprint images | Game Freak's art, for Gens 1 to 5 only, and not in any pack the game ships under (`docs/asset-attribution.md`) |
| **4B (Rec.)** | An owned footprint set for a curated pool: the 40 to 60 species most players meet in the first two acts, drawn as owned art (PixelLab or by hand, CC BY-NC-SA 4.0 like the rest, `owned-art.json`) | An art order; grows by batches |
| 4C | No footprints, clues only | Loses the callback the player asked for |

4B ships after the clues version, and the game shows the footprint clue
only where a footprint exists.

### 4.4 Accessibility

Every clue that scores is text. The silhouette is shown beside the first
text clue and never scores on its own, so a player who cannot see it loses
no points. A footprint does score, so each one in the curated pool comes
with a written description ("three round toes and a heel"), and that is
the one hand-written part. The choices are
`libGameBtn` cards (keyboard, pad, touch, Enter and Space), the score and
each result go to a `role="status"` region, there is no time pressure
(doc 26 §8), and reduced motion skips the visitor's walk-in.

### 4.5 Where else it could go

The hall is **Rec.**, because it is the guild's work and the hall has no
game. The Grounds' Play Yard (doc 26) is the alternative, as a table; it
would make it a yard game paid in tickets, which loses the "guild work"
reading.

## §5 Direction 4: player guilds

Another player asked for guilds players run themselves. This section says
what one would be, what the servers would need, and how to get there in
steps that each ship alone. Contract paths below are in
`@singularity/pmd-contracts` (`libs/pmd-shared/pmd-contracts/src` in the
superproject). api-time's own code was not readable from this job's
sandbox, so its side is described from those contracts, which are what its
routes implement.

### 5.1 What there is to build on

- **Teams already have names.** A team name is 1 to 32 characters, passes
  the shared word filter, defaults to "Rescue Team"
  (`shared/lib/team/team-name.ts:33-84`), and leaves the device in the
  save, the home snapshot, presence and SOS posts. The public player card,
  `/pmd/players/{id}`, shows it (`http/pmd-home/routes.ts:185-216`). In
  Zosma a stranger sees only the alias (`apps/pmd-world/src/relay.ts:687-691`).
- **Friends** are a request-and-accept relation in api-time
  (`http/pmd-friends/routes.ts`). There is **no block relation** (doc 84
  §5 needs one too), and mutes are local hashes of team names
  (`chat-protocol.ts:163-174`).
- **Reports** exist twice: `POST /pmd/players/report`, stored for the
  operator and never a sanction, with reasons `chat`, `name`,
  `harassment`, `cheating` and `other` and a limit of 10 a day per reporter
  (`player-report.ts:36-48`, `http/pmd-home/routes.ts:267-309`), and the
  relay's own `report` frame, a log line over hashed recent lines
  (`apps/pmd-world/src/reports.ts`). Bans are an operator list the relay
  re-reads (`bans.ts:5-24`), and api-time sends notices and bans through
  `/pmd/online/standing`.
- **Badges** are per player and granted by the server: `sos-rescuer`,
  `helper` (the owner, or the Discord Helper role) and `playtester`
  (`shared/lib/player-badges/player-badges.ts:3-14`). They show on the
  player card and in home visits.
- **SOS posts can already be friends-only** (the SOS dialog's
  `friends-only` option, `public/i18n/en.json:1663`).
- **The closest thing to a player role on a server is the café's head chef**
  (doc 75): one per world, in the relay's memory only, with a rotation,
  a tenure limit, an account-age gate through the ticket's `ca` claim, and a
  word-filtered name (`apps/pmd-world/src/cafe.ts:19-67`).
- **Zosma has no groups.** Its rooms are a fixed list (`hub`, `north`,
  `south`, `club`, `restaurant`, `world.ts:142-144`), its phase-1 actions are
  `presence`, `chat`, `emote`, `rhythm`, `pInvite` and `pInviteRe`
  (`WORLD_ACTIONS`, `world.ts:380-389`), and the party tag `pt` is
  cosmetic. Worlds fill Zosma first, so most players share one world.

Nothing in the repository mentions a player guild or a clan today.

### 5.2 What a player guild is (Rec.)

| Part | Rec. | Why |
|---|---|---|
| **Name** | 3 to 24 characters, word-filtered, unique (case-folded), one rename a week | The team name's rules, tighter, because a guild name is shown to strangers |
| **Tag** | 2 to 4 letters or digits, unique, word-filtered, shown beside a member's alias | Strangers in Zosma see aliases, not team names |
| **Emblem** | Chosen from parts, never uploaded: one of 8 shapes, one of 12 symbols, two colors from the brand palette | An uploaded image is a moderation queue; parts cannot spell anything |
| **Members** | Accounts, not teams. One guild per account. A cap of 30, signed-in players only | A guest has no account to hold a seat; one guild each stops the guild-hopping farm below |
| **Roles** | Leader (one), officers (up to 4), members. The leader invites, removes, promotes and renames; officers invite and remove members | Small and fixed; no custom permissions |
| **Joining** | An invite from the leader or an officer to a friend, or an application the leader or an officer accepts. 24 hours before an account that left or was removed can join again | Invites only between friends keeps invite spam to people who already accepted each other |
| **Leaving** | Any time. A leader who leaves names a successor, or the longest-serving officer takes over; a leader away 30 days is replaced the same way; a guild with nobody left is deleted | No guild is ever stuck without a leader |
| **Board** | Phase 3 (§5.4) | |
| **Hall** | Phase 4, optional (§5.4) | |

**Its relation to the story guild.** The Lampkeepers' Guild is the town's
story guild, and stays the only one Ampharos runs. A player guild is a team
of teams that the Lampkeepers keep on their register: it is founded at
Ampharos's desk (a "Charter a guild" row, behind the Charter and a team rank
**Rec.:** tier 3), and its card lives in the hall, on the notice board, next
to the Team Log. **The word "Guild Register" is taken** (doc 28: verified
Pokémon and items), so the player's list of guilds is "the guild roll" in
the UI, and §8 Q8 asks what a player guild is called on screen.

**Its relation to the badges.** A guild grants no badge and needs none. The
guild card shows how many members hold each badge, which makes a
rescue-minded guild visible. A Helper gets no power over a guild, but a
guild may mark itself "open to new players", and the roll lists those first
for an account under a week old. **Rec.:** no "Helper guild" type.

**What a guild does not have, on purpose:**

- **No shared bank or shared storage.** Doc 28 binds trade to verified goods
  through the Market. A guild chest would be a second trade channel outside
  it, and the first thing a farm or a scam would use.
- **No guild-against-guild ranking** from anything a client claims. A P2P
  result cannot be verified (doc 26 §5). The only numbers a guild card shows
  are ones api-time already holds as fact: confirmed rescues (the rescue
  routes) and raid claims.

### 5.3 Moderation and abuse (from phase 1, not after)

- **Names and tags** go through `filterChatText` on the server, with the
  rename limit. The operator can reset a guild's name and tag to
  "Guild <number>" and lock renames from the admin tools (`admin:access`).
- **Reports:** a `guild` reason added to `PLAYER_REPORT_REASONS`, so a
  report on a guild's name reaches the same operator queue; the guild card
  has Report like the player card.
- **Disband:** the operator can disband a guild; members keep everything
  they own, because a guild owns nothing.
- **Harassment:** a removed member can be reported from the removal
  notice. An invite can be declined with "don't ask again", stored on the
  server as a per-account block of that guild (a small part of the block
  relation doc 84 needs, so the two should share it).
- **Farming:** one guild per account, the 24-hour rejoin wait, and no
  reward that grows with the number of guilds a player has been in.
- **Account age:** founding a guild needs an account at least 7 days old
  (the `ca` claim idea, but in api-time, since founding is an api-time
  call).

### 5.4 The phases

| Phase | What ships | Systems | Needs |
|---|---|---|---|
| **1. The roll** | Found, invite, apply, join, leave, roles, emblem, the guild card; the guild's name and tag on the player card | pmd-contracts (a new `http/pmd-guilds/routes.ts`), api-time (two tables, the routes, the admin actions, the report reason), pmd-online (a dialog at Ampharos's desk and in the hall, the card) | Emblem parts (§6) |
| **2. In Zosma** | The tag beside a member's alias; a Guild chat channel beside Team and Town (doc 84) | pmd-contracts (a ticket claim `g` with the guild id, and a phase-2 action), pmd-world (stamp the tag from the ticket, never from presence; fan `chat` with `c: 'g'` to the sender's guild in the same world; a rate bucket), api-time (mint the claim) | Doc 84 step 2's relay work, which this shares |
| **3. The board** | Guild-only SOS (a scope beside friends-only); a weekly guild goal summed from confirmed rescues and clears, paid in a cosmetic (a banner color, an emblem part) | api-time (the rescue routes' scope, the goal), pmd-online (the board tab) | None |
| **4. The hall (optional)** | A guild's own 3D camp, decorated by its officers with the home builder and visited like a home | api-time (a guild layout, like a home layout), pmd-online (the camp, doc 67; the editor, doc 77; the visit, P2P as a home visit is) | A hall model set (§6) |

**Rec.:** build phase 1 with all of §5.3, and decide 2 to 4 after it has
been played. A guild channel in Zosma is chat to a group of up to 30, which
is the moderation surface doc 84 already asked the owner to be careful
with.

## §6 Art: what each option needs and what exists

| Option | Needs | Exists |
|---|---|---|
| 1A post office | The interior painting cropped from the owner's art; a collision mask and Stations layer (authored, not art); a second Pelipper (the sprite exists: SpriteCollab 0279); a Wingull for the Landing (sprite exists) | The owner's image (§1.4); the authoring tools (`author:zone-collision`, `emit:map-obstacles`) |
| 1A's exterior | Nothing: PMDO's building is already a post office | `north-v3.png` |
| 3A guild door | Nothing for the door itself (a station, a prompt) | Both squares |
| 3.3 exterior | A guild banner, two lantern posts, a painted sign, on the v5 atlas (owned art) | The v5 Ampharos house; the v5 station lantern code |
| 3.4 emblem | A lantern-in-a-ring mark at 24 and 64 px | Nothing |
| 4 Sentry Duty | Nothing at launch; later a footprint card per curated species, with a written description of each | Every sprite (silhouettes), the dex data, `habitatOf` |
| 5 phase 1 | Emblem parts: 8 shapes, 12 symbols, the color tokens | Nothing |
| 5 phase 4 | A guild-hall model set for a 3D camp (a big tent or a lodge, a banner, a board) | The 3D camp, its model registry and its builder (doc 67) |

## §7 3D first

The owner's rule for camp changes is 3D first. Directions 1 to 3 change no
camp: the post office and the guild hall are interiors drawn from 2D
paintings, as the Club and the café are, and the square and the Grounds are
2D districts. The one camp in this doc is phase 4's guild hall (§5), which
is specified on the 3D camp (doc 67, doc 79's look, doc 80's scale
standard) and has no 2D version.

## §8 Questions for the owner

1. **The words.** Is "the north Pelipper building" the post office on the
   Guild Grounds (it opens into the guild hall today, and the Grounds' map
   is PMDO's base camp), and is "the guild camp elsewhere" the guild moving
   to Ampharos's house? **Rec.:** yes to both, as §1.1 reads them.
2. **The post office (§2.1).** 1A, the Landing's Pelipper and the whole
   Trade Post move in, two Pelippers splitting its counters (§2.2)?
   **Rec.:** 1A, with the Wingull courier left at the Landing.
3. **Ampharos (§3.2).** 3A, he keeps his desk at the new door and Sentret
   keeps the hall, or 3B, he moves inside? **Rec.:** 3A.
4. **The Grounds' name (§3.5).** Keep "Guild Grounds"? **Rec.:** keep it.
5. **The exterior (§3.3).** Banner, lanterns and sign on the v5 square, and
   the emblem (§3.4) as owned art? **Rec.:** yes, ordered as one art batch.
6. **Sentry Duty (§4).** Clues first with owned footprints later (4B), one
   rewarded run a day, Poké and an item by score band plus a small rank
   grant? **Rec.:** yes; the numbers are the build ticket's, bounded by the
   yard's daily ticket value.
7. **Player guilds (§5).** Build phase 1 (and its moderation, §5.3) now,
   and decide phases 2 to 4 after it has players? **Rec.:** yes.
8. **The on-screen word for a player guild (§5.2).** "Guild" (the players'
   own word; the story guild is then always "the Lampkeepers"), or another
   word so the two never blur ("Society", after EoS's Expedition Society,
   or "Brigade")? **Rec.:** "Guild", with the story guild always named in
   full.

## §9 Tickets (after the owner answers, not before)

Listed with their likely touches, in the order they can land. None is
filed until §8 is answered, and an answer that changes a recommendation
changes its ticket. Paths are under `apps/pmd-online/` unless they say
otherwise. Every ticket's touches include the specs beside the files it
changes and the three language packs (`public/i18n/en.json`, `es.json`,
`ja.json`, plus `i18n/translation-state.json`) when it adds text.

**The swap (directions 1 and 2).** G-1 is first: it makes the hall
reachable from the square before G-3 takes the Grounds' door away from it.

| # | Ticket | Likely touches | Depends on |
|---|---|---|---|
| G-1 | **The guild door in the square.** A `guild-door` station at the Ampharos house on both squares; the hall's exit goes back to the scene the player came from; the tour's and the Skip's handoff name the square; the hall's floor station becomes Sentret's (3A) | `features/town/scenes/hub-world/square-stations.ts`, `square-v4-layout.ts`, `hub-world.scene.ts`, `features/town/scenes/district/guild-hall-stations.ts`, `guild-hall.scene.ts`, `guild-tour-handoff.ts`, `guild-hall.spec.ts`, `guild-tour.spec.ts`, `town-doors.spec.ts`, `src/testing/station-reach.ts`, `features/town/scenes/hub-world/hub-station-reach.spec.ts`, `square-v5-reach.spec.ts`, `e2e/tests/guild-grounds-round-trip.spec.ts` | — |
| G-2 | **The post office painting.** Crop the owner's art, author its floor mask and Stations layer, emit its obstacle fixture; an operator step uploads the painting | `public/maps/post-office.json`, `src/testing/fixtures/post-office-obstacles.json` | the operator copies the owner's file to where the job can read it |
| G-3 | **The Pelipper Post Office.** `Scenes.PostOffice` (descriptor, scene, scene registry and catalog rows, place label, loading title); the Grounds' door retargeted and relabeled; two Pelippers; the Trade Post dialog's first-tab input; the Landing's Pelipper removed and the Wingull courier added; the post intro re-staged | `shared/enums/scenes.ts`, `shell/game-scenes.ts`, `shared/config/scene-registry.ts`, `shared/config/maps/map-kinds.ts`, `shared/config/loading-titles.ts`, `features/multiplayer/lib/location-label.ts`, `features/town/scenes/district/post-office*.ts` (new), `guild-grounds-stations.ts`, `landing-stations.ts`, `landing.scene.ts`, `post-intro-cutscene.ts`, `features/town/ui/dialog/trade-post-dialog/trade-post-dialog.component.ts`, `docs/design/60-character-bible.md` | G-1, G-2 |
| G-4 | **The exterior and emblem art order** (§3.3, §3.4): a PixelLab order with sizes and a mockup | `docs/art/orders/<date>-guild-exterior.md` (new) | — |
| G-5 | **Wire the exterior art** on the v5 square: banner, lantern posts with their night light, sign | `features/town/scenes/hub-world/square-v5-*.ts`, `square-v5-station-lights.ts` | G-4's art uploaded |

**Sentry Duty (direction 3).**

| # | Ticket | Likely touches | Depends on |
|---|---|---|---|
| G-6 | **The engine.** A pure, seeded `MinigameDef` with one seat: the visitor draw, the clue order, the scoring, the day seed; `sentryDuty*` numbers | `features/town/lib/sentry-duty/**` (new), `shared/config/balance.config.ts` | — |
| G-7 | **The game in the hall.** Sentret's station opens the dialog; the day's run and its reward; the status region; text for every clue | `features/town/ui/dialog/sentry-duty-dialog/**` (new), `guild-hall-stations.ts`, `guild-hall.scene.ts`, `app.config.ts` if it is opened by key | G-1, G-6 |
| G-8 | **The footprint art order** for the curated pool, each with its written description | `docs/art/orders/<date>-sentry-footprints.md` (new) | — |
| G-9 | **Wire the footprints** as the first clue where one exists | `features/town/lib/sentry-duty/**` | G-6, G-8's art uploaded |

**Player guilds, phase 1 (direction 4).** The shared contract goes first.

| # | Ticket | App | Likely touches | Depends on |
|---|---|---|---|---|
| G-10 | **The guild contract:** routes and schemas, the `guild` report reason | singularity (`libs/pmd-shared/pmd-contracts`) | `libs/pmd-shared/pmd-contracts/src/http/pmd-guilds/**` (new), `http/pmd.ts`, `player-report.ts` | — |
| G-11 | **The guild service:** tables, routes, limits, admin reset and disband | api-time | api-time's pmd module (named by that ticket's planning run, which can read it) | G-10 |
| G-12 | **The guild in the game:** the dialog at Ampharos's desk and in the hall, the guild card, the name and tag on the player card, Report | pmd-online | `features/town/ui/dialog/guild-roll-dialog/**` (new), `features/town/ui/player-card/player-card.component.ts`, `square-stations.ts`, `guild-hall-stations.ts`, `app.config.ts` | G-10, G-11, G-1 |
| G-13 | **The emblem parts art order** | pmd-online | `docs/art/orders/<date>-guild-emblems.md` (new) | — |

Phases 2 to 4 are not ticketed: §8 Q7 recommends deciding them after phase
1 has players.
