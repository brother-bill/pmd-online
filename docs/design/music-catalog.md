# Music catalog: which song plays when

_Provenance: the tags, vibes and favorites are the owner's (listening pass,
2026-11-28: "a mapping for future agents to know which song to use ...
a good variance in song usage that we can enforce"). The scene uses were
derived from those tags by the operator, then reviewed and corrected by an
automated job (fleet job 7361), which marked every hand change in the data.
The picker's numbers and the variety limit are that job's choices._

## The pieces

| File | What it is |
|---|---|
| `src/app/shared/config/music-vibes.data.json` | The source. One row per library track (302: the CDN's 298 game and Stadium tracks, the owner's two originals, the night's song and the camp's song, below): the owner's `tags` and `vibe` (**the owner's words: never rewrite them**), `favorite` (the 21 "nice song +1" tracks), `uses`, `usesNote` (why a hand change was made), `inGame`, `retired`. Specs and tools import it, and so does the Dev tools Music page, in its own lazy chunk (`music-page-chunk.spec.ts`). The game proper never does. |
| `scripts/generate-music-catalog.ts` | Writes `music-catalog.generated.ts` from the JSON: id, uses, two flags and an ambience kind where there is one, per track, about 20 KB raw, instead of the whole pass. Run `pnpm run generate:music-catalog` after any edit to the JSON. `music-catalog.spec.ts` fails when the two drift. |
| `src/app/shared/config/music-catalog.ts` | The API: `tracksFor(use)`, `pickTrack(use, { avoid, seed })`, `favoriteTracks()`, `ambienceTracks(kind?)`, `catalogTrack(id)`, `isRetiredTrack(id)`. |
| `src/app/shared/config/music-registry.ts` | Today's FIXED choices: one constant or table slot per scene, and `DUNGEON_BGM`, every dungeon's regular-floor track with its reason. #5120 moves scenes onto the picker. |
| `BALANCE.musicPick` | The picker's numbers: `favoriteWeight` 3, `otherWeight` 1, `recentWindow` 3. |

## The uses

| Use | The scene it means |
|---|---|
| `explore` | A dungeon floor's loop, a walk through the wild. |
| `reveal` | A story beat that turns: a discovery, a plot line, a mystery opening. |
| `danger` | Something is wrong right now: an alarm, a chase, an ambush (Monster House). |
| `dread` | Slow menace: a spooky dungeon, a villain's scheme, a nightmare. |
| `boss` | A boss fight. |
| `legendary` | A legendary Pokémon's domain, encounter or fight; the world-scale stakes. |
| `town` | A town bed: the square, a shop, the guild, a friend area, a harbor. |
| `rest` | Calm downtime: a menu, a camp, a quiet room. |
| `night` | Evening and night skies. |
| `heartfelt` | Warmth between characters: a thank-you, a reunion. |
| `triumph` | A win or a big open: a clear jingle, a title screen, the credits. |
| `farewell` | A parting, a sacrifice, a goodbye. |
| `sacred` | A holy or dreamlike place: a spirit, a shrine, a dream. |
| `sea` | The sea or a coast. |
| `comedy` | A silly moment, a goofy character. |
| `festival` | A celebration or a dance. |
| `ambience` | A track the owner's notes name as ambience: the sound of a place more than a song. Each carries a kind (below). |

A track may serve several uses. Every use has at least three tracks (the
spec fails otherwise). The thinnest today is `festival`, with three;
`night` has five since the night's song (2026-12-26).

## Ambience tracks

The owner's listening pass names fifteen tracks as ambience (2026-11-28, for
#5114: "ambient sound can use our new music data"). Each has the `ambience`
use and an `ambience` kind in the JSON, which the generated table carries as
a fourth field and `MusicTrack.ambience` exposes. `ambienceTracks(kind?)`
lists them.

| Kind | Tracks (the owner's words) |
|---|---|
| `sea` | 69 Southern Island ("water splashing on coast and wind ambience"), 73 Legendary Island ("piano, wind, and coast water splash ambience"), 303 On the Beach at Dusk, both arrangements in one loop (the owner's pick for the beach, 2026-12-30) |
| `river` | 75 Healing Forest ("trickling river water ambience") |
| `underwater` | 74 Deep Sea Current, 76 Seafloor Cave ("underwater ambience") |
| `wind` | 55 Rayquaza's Domain, 66 Rainbow Peak, 68 Cryptic Cave, 70 Final Island, 78 Stratos Lookout |
| `fire` | 39 and 40 The Mountain of Fire, 77 Volcanic Pit |
| `plain` | 155 Temporal Pinnacle, 160 Have to Get Home ("ambient") |

The "dialogue ambience" and "background ambience" notes (58, 105, 109, 112,
100) describe a song's mood under a scene, not a place's sound, and are not
ambience tracks.

A place's ambient bed (`ambience-registry.ts`, `AmbienceService`) plays one
of them as the place's music, in place of the place's own track, with the
place's own loop under it (a recording of a quiet beach at the Landing, generated noise elsewhere). The track is a fixed choice and lives
in `music-registry.ts` (`AMBIENCE_BGM`), so the variety rules count it.
Today: the Landing once its pond is open (303; its waves come with A2-0a, `landing-sea-stages.ts`), and the lake over it, which
claims nothing: song and waves go on from the beach. Under any other music (a theme, a cutscene) the loop ducks to
`BALANCE.ambience.duckLevel` and comes back up when that music ends.

A claim belongs to the scene visit that made it (owner playtest
2026-11-29): the next scene's `init` lets every claim go, whatever the
exit, so the loop ebbs and the place's track fades out before the next
scene asks for its own music. Both layers ride the MUSIC slider: the
track as every track does, and the loop at `MUSIC_BASE_VOLUME` × its row's
`level` (at most 1) × master × music. The loops are mastered well under
the library (the sea -25.3 LUFS, the lake -27.4, against their tracks'
-13.9 and -19.2), which is what keeps them under the music. There is no
Ambience slider.

## How to pick a song

- A scene asks `pickTrack(use, { avoid, seed })`. **Never hard-code a library
  id in a scene**: a fixed choice goes in `music-registry.ts` as a named
  constant, and a spec fails on a quoted `<game>/<slug>` anywhere else
  (the radio's title table is the one exception).
- `avoid` is what played recently, newest last. The newest is never picked
  while the use has another track, and the last `recentWindow` are skipped
  while any other track is left.
- A favorite is `favoriteWeight` times as likely as another track of the
  same use.
- `seed` makes the pick deterministic: the same seed and `avoid` give the
  same track, so a party that shares a seed (a run's seed, a floor's)
  hears one song. Without a seed it is `Math.random`. Neither touches the
  gameplay RNG stream, so picking music never moves a combat roll.
- A retired track is never offered.

## The Music page

Dev tools → Music → Music page (owner R19, `docs/debug-tools.md`) lists
every track with the owner's notes, Play, and where it plays. The owner
edits tags, vibes and favorites there (kept in that browser) and exports
them in the listening page's shape; folding an export back in is step 1
below, the owner's words as they are.

## How to add or change a track

1. Edit its row in `music-vibes.data.json`. Keep the owner's `tags` and
   `vibe` as they are. To change `uses` by hand, add a `usesNote` starting
   `review:`, `by hand:` or `twin:` that says why.
2. Run `pnpm run generate:music-catalog`.
3. A new favorite needs nothing else for the café: it joins every new run's
   jukebox (`RESTAURANT_FAVORITE_TRACKS`, derived). It does need a title row
   in `RADIO_TRACK_TITLE_KEYS` and in the three packs, which
   `radio-track.spec.ts` asks for.
4. A track the owner has neither described nor used is `retired: true`: it
   stays on the CDN and in the asset references, and nothing offers it.
   An undescribed track the game already plays takes the uses of its
   described twin by title (`usesNote: "twin: ..."`), or goes on the
   spec's `UNDESCRIBED_IN_GAME_WITHOUT_USES` list for the owner.

## The variety rules (`music-catalog.spec.ts`)

- Every described track has at least one use, and every use at least three
  tracks.
- **No track is the fixed choice of more than 3 scenes.** A scene is a
  constant or story-score slot in `music-registry.ts`, one per dungeon for
  the dungeon tables (`DUNGEON_BGM`, and `THEME_BGM` as its fallback), one
  per encounter file for the shared guardian score (`BOSS_CUTSCENE_BGM`),
  and one per story point for the story score's own tracks
  (`STORY_SCORE_BGM`, counted row by row in `story-score.config.ts`). The
  café's playlists are a jukebox, not a scene. A boss scene table
  (`BOSS_INTRO_BGM`, `BOSS_FIGHT_BGM`, `BOSS_OUTRO_BGM`) and the floor
  scenes' table (`STORY_FLOOR_BGM`) count one scene per row. `FIXED_CHOICE_ALLOWLIST` held today's offenders with their counts
  and reasons, and is empty since 2026-11-29: the thirteen theme-tag
  dungeon tracks (the forest's Apple Woods played in 11 dungeons) left when
  every dungeon got its own track (below), and the three guardian cutscene
  tracks when the bosses got their own (below). The list only shrinks: a
  count may not grow, a lower count must be written down, and a track back
  under the limit must leave.
- **No two bosses share an after-battle track** unless `BOSS_OUTRO_SHARED`
  allows it with a reason (empty today), and no boss's after-battle track is
  its own dungeon's floor track unless `OUTRO_IS_FLOOR_TRACK` allows a
  namesake theme that fits.
- **Every favorite has a scene.** Seventeen of the 21 had none on
  2026-11-28; the story score placed them all (R20, below).

## Dungeon tracks

Owner, 2026-11-29: "you're telling me all of our dungeons 100+ use the same
22 songs? surely we have more variance?" Until then a dungeon's regular
floors played its first theme tag's track (`THEME_BGM`), so 104 dungeons
shared 22 tracks. Now every dungeon has its own row in `DUNGEON_BGM`
(`music-registry.ts`), `{ track, why }`, in story order, and
`bgmForDungeon` reads it. `THEME_BGM` is only the fallback for a def with
no row, and no registry dungeon uses it. Boss floors, the guardian cutscene
score, the story score, the Keeper scenes' cues and the café are separate
tables and did not change.

How a row is chosen (the order the choices were made in):

1. **The dungeon's own theme**, where the library has one (Mt. Thunder,
   Stormy Sea, Temporal Tower, Apple Woods and about fifty more), or the
   owner's pick where they made one (Tiny Woods plays Rescue Team DX's Mt.
   Thunder, 2026-10-27).
2. **An owner favorite that fits** the dungeon's tags and guardian (Mt.
   Freeze for Mt. Faraway, Mt. Blaze DX for Reshiram's Wyvern Hill, the
   Blizzard Island medley for Snow Path).
3. **Otherwise the owner's tags and vibe** against the dungeon's theme
   tags, guardian and place in the story: calm, cheerful and playful tracks
   early, tense and eerie ones deep in the post-game, and the owner's
   ambience notes where they describe the place ("underwater ambience" for
   the Water Maze, the hot, bubbling-lava ambience for Solgaleo's Solar
   Cave).
   The mazes take the three random-dungeon themes.

Only `explore` tracks are offered, so a track the owner's review took off
dungeon duty (a title theme, a dojo, a town; its `usesNote` says so) never
plays on a floor. Town and camp beds are left out too, so a dungeon never
sounds like home. Each row's `why` names the owner's tags or note behind
it, and the Dev tools Music page shows it beside the dungeon ("its regular
floors: ..."). The one row that is not a registry dungeon is the Marowak
Dojo's bouts, which keep the canon dojo theme.

The rules (`dungeon-bgm.spec.ts`):

- Every registry dungeon has a row, and every row names a registry dungeon
  (or the dojo) and gives a reason.
- Every dungeon's track is a catalog `explore` track, never retired, never a
  town, camp or ambient bed.
- **No track plays under more than 2 dungeons**, and **two dungeons next to
  each other in story order never share one**.
- At least 100 distinct tracks across the registry (103 on 2026-11-29: only
  the Spacial Cliffs theme is shared, by its own cliffs and the rift they
  lead to).

A new dungeon gets a row here in the same change; the spec fails without
one.

## The story score

`features/story/config/story-score.config.ts` gives every built story beat
played in town (the square, a station, the Landing, the Guild Grounds) one
row: a `track` from the scene's first line, `silence` (optionally over an
ambient bed), `map` (the map's own track, on purpose) or `scene` (the scene
plays its own, listed in `plays`), and optionally a `cue` the scene brings
in at its own moment. Each row's `why` quotes the owner's note that
justifies the track. `DistrictScene.runStoryScene` applies the row when a
beat's scene starts and gives the map its own track back after, so no
cutscene restores music by hand; a scene's `playScoreCue` resolves through
the same row. `STORY_SCORE_USES` is where each track is used, and
`STORY_SCORE_OWNER_FLAGGED` the six story points the owner named as wrong
or weak music, which the Dev tools Music page marks for review.

Its spec holds the score's own rules: every played town beat has a row, no
track is the choice of more than 3 story points, every favorite is used
(here or as the guardians' fight theme), and favorites are used more often
than other tracks on average.

## Boss scenes

Every boss's after-battle scene has its own track (owner playtest
2026-11-29: "all the music is the same for the outro for the bosses (like
bidoof's song)"): `BOSS_OUTRO_BGM` in `music-registry.ts`, keyed by the
boss's `BOSS_ENCOUNTERS` id, each row with the boss's name and a `why` that
quotes the owner's tags or notes against what happens in the scene. Keeper
scenes, the voiced guardian template and the bespoke Act 1 scenes (Moltres,
Mewtwo, Lugia's heal) all read it; Bidoof, and the plain template a raid or
the pit plays, keep `BOSS_CUTSCENE_BGM.heartwarming`. A family of Keepers
written as one thread keeps one family of tracks: the Regi archive on
Rescue Team's chiptune arrangements, the Swords of Justice on three friend
areas, the bickering Forces of Nature on matching chiptunes, and the loyal
three on DX's two endings and its parting.

Act 1's guardians also have their own arrival (`BOSS_INTRO_BGM`) and fight
(`BOSS_FIGHT_BGM`) tracks in place of the shared room and fight themes:
the three beasts, written as siblings, fight to the three arrangements of
one theme, each lower and slower than the last. `boss-scene-music.spec.ts`
holds every fought boss but Bidoof to a row, every row to a real encounter,
and Act 1 to at most two moments per track.

## Music from the first line (Acts 2-4)

Owner playtest 2026-11-29: "no appropriate music is being played in this
scene for a lot of the early dialogue" (The Hour Before), "should play
better appropriate music for when the cutscene begins instead of waiting to
play something halfway through" (Evensong), and on Calyrex "would be nice
to have better music". Every story scene of Acts 2 to 4 now has its own
track under its first line (ticket #5223):

- **Town scenes** are the story score's rows (above). The Hour Before was
  the one `silence` row; it opens on "At the End of the Road" now, the tower
  plays "Goodnight" at the door, the song stops mid-phrase when the door
  shuts, and the opening comes back under the hold (`playScoreOpening`).
- **Keeper scenes** each have an arrival row in `BOSS_INTRO_BGM`. A calm,
  swift or playful Keeper plays it from the walk-in. Where the arrival
  changes the music (a loud Keeper's thunderclap, a solemn one's music
  dying, an unseen one leaving the floor's track on), the row's `firstLine`
  brings the track in as the Keeper speaks (`keeperSceneMusic` in
  `keeper-scene.ts`). Act 1's rows keep their cuts. A scene that turns
  mid-way takes a second cue at the turn: `{ music }` in its blocks
  (Calyrex's crossing, `KEEPER_CUE_BGM.crossing`; Pecharunt's unbinding).
- **Floor scenes** with a track of their own are `STORY_FLOOR_BGM` (Darkrai
  at the Chasm's mouth, the Lost and Found): the floor's track crossfades to
  it and comes back after.

`story-scene-music.spec.ts` (in `features/dungeon/config/`) reads what
sounds at each scene's first line from those tables and fails a scene with
dialogue that opens on silence, the map's track or the floor's, unless
`FIRST_LINE_ALLOWLIST` gives the reason the silence is written: the
dreaming star ("The music has gone quiet"), the three mochi-bound rescues
(one line over a mini-boss on the live floor) and the farewell (no music
under the goodbye). Its variety rules: no two Keepers share an arrival
track, none is its own floor's or after-battle track, and no track is fixed
to more than three story moments of the three acts (fights and the shared
template left out). Acts 2-4 used 98 distinct library tracks before the
ticket and 134 after.

## The café jukebox

Every favorite is on the head chef's song list in Spinda's Café: each new
run's playlist is the ten day tracks, the radio's shelf, then the favorites
not already on the dial, then the earned records. Records keep their
quests. A favorite that the 2026-11-26 shelf rework retired (the Blizzard
Island medley) is back. The run playlist's wire bound
(`BALANCE.restaurant.run.playlistMax`) went from 48 to 72 for it, so a
build from before cannot join a run a newer host starts until it updates.

## The owner's original tracks

Owner, 2026-11-29: "i liked night-A and sacred-B if we wanted to keep
those". Two tracks made for this game with the owner's ElevenLabs
subscription, not ripped from a game, leveled to the library's loudness
(-14.6 LUFS) and uploaded to `sound/original/` (75 s each). They are rows
299 and 300 of the listening pass, with `source: "original"`, and the
Music page files them under "Original" rather than a game.

| Track | Id | Uses | Where it plays |
|---|---|---|---|
| Night Town ("calm music-box night theme") | `original/night-town` (`NIGHT_TOWN_BGM`) | night, town, rest | Nowhere new since 2026-12-26 (it was the night's music, below); a café run saved before then |
| Sacred Shrine ("slow reverent shrine theme") | `original/sacred-shrine` (`STORY_SCORE_BGM.sacredShrine`, `BOSS_CUTSCENE_BGM.pass`) | sacred, legendary | Three story points, below; the café radio's shelf |

**The camp's song** (owner, 2026-12-26). "Wayfarer's Rest" by Olde World
Melodies (`custom/wayfarers-rest`, `CAMP_BGM`, row 302) plays by day in every
base camp, in place of each ground's friend-area theme; those themes stay
where Friend Areas and region maps use them. The song ends on a fade and
starts over under it (`BALANCE.musicLoop.wayfarersRest`).

**The night's song** (owner, 2026-12-26). "Realm of Sovereign Grimoire" by
kamikazeC300 (`custom/realm-of-sovereign-grimoire`, `NIGHT_BGM`, row 301) took
Night Town's place: Pokémon Square, every base camp and Evensong after dark,
and the café radio's shelf. The recording stops mid-phrase, but its opening
theme comes back 157.503 s after it was first heard. The file is cut so that
the return runs into the opening in the near-silence before a downbeat, so the
intro plays once and the rest goes round (`BALANCE.musicLoop.sovereignGrimoire`,
through `loopPoint`). Its artist is credited in `THIRD_PARTY_NOTICES.md` and
`audio.json`. A new version of the file takes a new name, so no cache holds
the old one.

**Night.** A town map may name a `nightBgm` beside its `bgm`
(`DistrictDescriptor`). `placeTrackAt` picks it while the lighting clock is
in its `night` phase (21:00 to 05:00 New York time, the sky the map draws),
never under Always daytime or on a map with no outdoor lighting. Every place
that gives a map its music back reads the hour through `mapMusic()`, and a
map that stays up across dusk or dawn crossfades over
`BALANCE.nightMusic.crossfadeMs`, but only while the music playing is still
one of the map's own two tracks: a story scene, an ambient bed or a room's
theme keeps the music until it hands it back. Before this no town music had
a night variant.

**Sacred Shrine's story points**, each one a calm sacred or legendary moment
whose track also played somewhere else:

1. A2-4b, the first Lantern Festival (`act2.jirachi-day-4`): names of
   forgotten things set on the water, a rite, for which doc 68 asks for the
   calmest track. It played Time Gear (Remix), which also carries day 6 and
   Two seats and is on the café's favorites.
2. A2-4c, Jirachi asleep in its crystal at the bottom of Wish Cave, and
3. A3-5c, the star dreaming in The Nightmare: the two Keeper scenes that let
   the team by without a fight (`pass`). Both played Heartwarming, the
   reconciliation theme of every guardian, with nothing reconciled.

Harrowfield's shrine carrot (A4-1a) keeps Rescue Team DX's Dream: the
owner already tagged it sacred, and no other scene plays it. The variety
rule holds: the spec counts Sacred Shrine as two fixed scenes (a story-score
row and the guardian table's `pass` slot, one encounter file) and Night
Town as one, every one under three.

**Loops.** Neither original loops cleanly on its own: Night Town plays to its
last sample and steps straight to its first (a click), and Sacred Shrine
fades out over its last four seconds into 0.6 s of silence. `loopSeam`
names both, and `MusicService` warms a second element and starts it just
before the seam while the ending pass fades out (`BALANCE.musicLoop`:
Night Town a 250 ms crossfade, Sacred Shrine a full-level start 2.5 s before
the end, under a tail already at -38 dB). The element's native loop stays
the fallback when a timer comes late. The files are not edited.

The rest of the library has the same trouble for another reason (player
report, 2026-12-24): its files are soundtrack rips. Blue Rescue Team's and
Explorers of Sky's play the loop twice and then fade out, and Rescue Team
DX's play it once and stop just into the next pass, so a whole-file loop died
away and began again from the intro, or jumped back into it mid-phrase. Each
file therefore holds the same music in two places, one loop apart.
`loopPoint` names a pair of such places for every track that has one, and
`LoopJoin` (`core/services/music/loop-join.ts`) goes round between them: a
second element plays from the top of the file, muted, so that it reaches the
earlier place just as the playing one reaches the later, and the two
crossfade over 120 ms. It is never sought there, because these MP3s have no
seek table. Pieces that end instead start over under their own quiet tail,
through `loopSeam`. The title theme alone still loops whole: the title film
is cut to its length.

The places are measured, not picked by ear: `pnpm run measure:music-loops`
finds them and writes `music-loops.generated.ts` and
[the report](../audit/music-loops.md), and `-- --clips` cuts a before and an
after clip of every seam. Run it after a track is added or its file is
replaced; `music-catalog.spec.ts` fails a track with neither a point nor a
seam.

**Adding another.** Its row goes in the listening pass with
`source: "original"`, its file in `ORIGINAL_TRACK_FILES`
(`music-registry.ts`, so the asset-reference check holds it to
`scripts/assets/cdn-keys.json`, refreshed by `pnpm run audit:asset-refs --
--write`), a `manual` row in `public/asset-attribution/audio.json`, and a
line in `THIRD_PARTY_NOTICES.md`'s "Generated music".

## Open items

- #5120 Scenes onto the picker: `pickTrack` has no caller in the game yet,
  so every scene still plays a fixed choice from `music-registry.ts` (The
  pieces).
- none (waits for the owner's listening pass) Two tracks the game plays
  have no description and no uses (`UNDESCRIBED_IN_GAME_WITHOUT_USES` in
  `music-catalog.spec.ts`: Rescue Team's 1-9 Happiness and 2-2 Training,
  unused 2), step 4 of "How to add or change a track".
- none (the owner's review on the Dev tools Music page) The six story points
  in `STORY_SCORE_OWNER_FLAGGED` whose music the owner called wrong or weak
  (The story score).
