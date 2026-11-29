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
| `src/app/shared/config/music-vibes.data.json` | The source. One row per library track (298): the owner's `tags` and `vibe` (**the owner's words: never rewrite them**), `favorite` (the 21 "nice song +1" tracks), `uses`, `usesNote` (why a hand change was made), `inGame`, `retired`. Specs and tools import it, and so does the Dev tools Music page, in its own lazy chunk (`music-page-chunk.spec.ts`). The game proper never does. |
| `scripts/generate-music-catalog.ts` | Writes `music-catalog.generated.ts` from the JSON: id, uses, two flags and an ambience kind where there is one, per track, about 20 KB raw, instead of the whole pass. Run `pnpm run generate:music-catalog` after any edit to the JSON. `music-catalog.spec.ts` fails when the two drift. |
| `src/app/shared/config/music-catalog.ts` | The API: `tracksFor(use)`, `pickTrack(use, { avoid, seed })`, `favoriteTracks()`, `ambienceTracks(kind?)`, `catalogTrack(id)`, `isRetiredTrack(id)`. |
| `src/app/shared/config/music-registry.ts` | Today's FIXED choices: one constant or table slot per scene. #5120 moves scenes onto the picker. |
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
spec fails otherwise). The thinnest today are `night` and `festival`, three
each.

## Ambience tracks

The owner's listening pass names fifteen tracks as ambience (2026-11-28, for
#5114: "ambient sound can use our new music data"). Each has the `ambience`
use and an `ambience` kind in the JSON, which the generated table carries as
a fourth field and `MusicTrack.ambience` exposes. `ambienceTracks(kind?)`
lists them.

| Kind | Tracks (the owner's words) |
|---|---|
| `sea` | 69 Southern Island ("water splashing on coast and wind ambience"), 73 Legendary Island ("piano, wind, and coast water splash ambience") |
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
place's generated noise loop under it. The track is a fixed choice and lives
in `music-registry.ts` (`AMBIENCE_BGM`), so the variety rules count it.
Today: the Landing once A2-0a has played (69) and Whiscash Pond while it is
up (75). Under any other music (a theme, a cutscene) the loop ducks to
`BALANCE.ambience.duckLevel` and comes back up when that music ends.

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
  the dungeon tables (`THEME_BGM`, `DUNGEON_BGM_OVERRIDES`), one per
  encounter file for the shared guardian score (`BOSS_CUTSCENE_BGM`), and
  one per story point for the story score's own tracks (`STORY_SCORE_BGM`,
  counted row by row in `story-score.config.ts`). The
  café's playlists are a jukebox, not a scene. Today's offenders are on
  `FIXED_CHOICE_ALLOWLIST` with their counts and reasons: thirteen theme-tag
  dungeon tracks (the forest's Apple Woods plays in 11 dungeons) and the
  three guardian cutscene tracks. The list only shrinks: a count may not
  grow, a lower count must be written down, and a track back under the
  limit must leave.
- **Every favorite has a scene.** Seventeen of the 21 had none on
  2026-11-28; the story score placed them all (R20, below).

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

## The café jukebox

Every favorite is on the head chef's song list in Spinda's Café: each new
run's playlist is the ten day tracks, the radio's shelf, then the favorites
not already on the dial, then the earned records. Records keep their
quests. A favorite that the 2026-11-26 shelf rework retired (the Blizzard
Island medley) is back. The run playlist's wire bound
(`BALANCE.restaurant.run.playlistMax`) went from 48 to 72 for it, so a
build from before cannot join a run a newer host starts until it updates.
