# Cutscene staging audit — 2026-11-20

A point-in-time audit of how every story scene is staged: one row per scene, a
verdict, and a ranked count of the scenes that are only dialogue, or dialogue
under a tint. It describes the code at `226a82e40`, not the design docs. Where a
doc comment promises staging the code doesn't do, that is listed separately.

**Reconciled twice on 2026-11-21.** First against `5ce282ae9`, for the ten
scenes the audit filed (CS-1 to CS-10). Then against `1d6b64f0e`, for the
seventeen scenes that were still `dialogue-only` or `tint-only` after that
(#4576: PRs #1658 to #1661 and #1663 to #1668). Nothing on the story path is
`dialogue-only` or `tint-only` now. The two "Reconciled" sections near the
end give the scene-by-scene reading. The count, the ranked list and those 27
rows say so, and so do three Act 3 Keeper rows that #1602 staged after the
audit. Every other row is still the `226a82e40` reading.

Paths are relative to `apps/pmd-online/src/app/features/` unless they start
with `src/`.

## Method

- **The scene list** is the story browser's Script tab,
  `dev-tools/lib/story-script/story-script-catalog.ts` (`STORY_SCRIPT`, 237
  scenes in 9 sections). Every row below is a catalog scene. Line and speaker
  counts were computed from the catalog itself, by a throwaway vitest spec that
  walked `STORY_SCRIPT` (not committed), so they are the reader's own
  numbers, not hand counts.
- **Lines on the longest path** count every box a save can hear on its
  longest route through the scene:
  - A choice counts as one box (the prompt) plus its longest reply.
  - A conditional counts its longer branch.
  - A Keeper's reward line counts. Stage directions don't.
  - Where the shortest path is much shorter, the text says so.
- **Distinct speakers** counts every speaker who has a box, with the hero and
  the Partner included and the narrator left out.
- **Talks off stage** names the speakers with lines but no sprite on screen
  while they speak. Four rules decide it:
  - **Town:** the Partner has no sprite in the square, the districts or the
    plot unless a scene spawns one. Town has no follower; every district and
    square scene runs through `DistrictScene.runStoryScene`. The hero is the
    live player sprite.
  - **Dungeons:** the Partner walks in as a team ally and is on stage.
  - **Station NPCs** (the two Kecleon, Kangaskhan, Chansey, Persian, Chime or
    Zangoose at the party post, Ampharos at the guild desk, Sudowoodo) count as
    on stage in the square. Pelipper, Manaphy and Whiscash count as on stage at
    the Landing, Spinda and Munchlax at the Guild Grounds.
  - **Painting scenes:** a scene told over a painting covers the live map, so
    every speaker in it is off stage unless a sprite is pinned on the painting.
- **Verdicts.** Each one says what happens while the boxes are up:
  - `dialogue-only`: boxes only. At most the camera is restored after.
  - `tint-only`: a grade over the live map (dawn, dusk, night), with or without
    its music, rain or floating lanterns, and at most a pan to a fixed point.
    No actor is placed, moved or emoted.
  - `backdrop`: told over a painting (`overBackdrop`). Flares, props or still
    sprites may sit on it, but nobody moves on it.
  - `light`: the live map reacts a little, and nobody walks. That means an emote
    over a standing NPC, a pan, a shake, a flash, an sfx, a sprite placed or
    swapped, or a Keeper arriving by its mood.
  - `staged`: actors are spawned and walk, fly or move on a painting, with the
    camera working around them.
- **Story** is `main (key)` when the catalog calls it a key scene, `main
  (trimmable)` when doc 70 or doc 71 calls it trimmable, `optional` for an
  optional dungeon or a conditional scene, and `notice` for a board notice. A
  notice is listed for completeness and left out of every count.
- **Filed** names the child ticket proposed below (`CS-1` to `CS-10`) and,
  once a scene was staged, the PR that did it (`#1613`). `next` marks a scene
  on the follow-up list, and `—` means no ticket.

## The count

Today, at `1d6b64f0e` (the second reconciliation, 2026-11-21):

| area | scenes | `dialogue-only` | `tint-only` | `backdrop` | `light` | `staged` |
|---|---|---|---|---|---|---|
| the square | 47 (+4 board notices) | 0 | 0 | 15 | 8 | 24 |
| the districts and the Skyreach Steps | 11 | 0 | 0 | 2 | 3 | 6 |
| home | 2 | 0 | 0 | 0 | 0 | 2 |
| the beach | 3 | 0 | 0 | 0 | 1 | 2 |
| dungeons, bespoke | 13 | 0 | 0 | 0 | 10 | 3 |
| Keeper scenes on a story beat | 44 | 0 | 0 | 0 | 34 | 10 |
| **total** | **120** | **0** | **0** | **17** | **56** | **47** |

What moved since the audit:

- **The ten filed scenes** (CS-1 to CS-10, the first reconciliation). In the
  square the walk to the gate, Two seats and the worst oath went from
  `dialogue-only` to `staged`, and Charizard goes, the old well, the grief
  talk and Hold it from `tint-only` to `staged`. Both Lantern Festivals went
  from `tint-only` to `staged`. The Trade Post intro went from
  `dialogue-only` to `light`: a pan, an sfx and an emote over Pelipper, who
  already stood at the counter.
- **The seventeen after them** (#4576, the second reconciliation). In the
  square:
  - the plea with a party in town, the letter, the charter and the well are
    `staged`;
  - the Quick Chat badge and the two re-asks are `light`.

  The Long Walk is `staged`, and it moved from the square's row to the
  second row: the square hands it off and it plays on the Skyreach Steps
  map. So the square counts 47 scenes and that row 11. In the dungeons the
  tutorial coach and the three story guests' joins went from
  `dialogue-only` to `light`. Among the Keeper scenes, the three mochi-bound
  went from `dialogue-only` to `staged`, and the mouth and the Lost and
  Found to `light`.
- **Outside both batches,** #1602 gave three Act 3 Keepers the runner's
  staging directions. Darkrai and Arceus went from `light` to `staged`,
  because a Keeper walks on a line. Dialga gained turns, emotes, a flash and
  a held pause, and stays `light`.

At the audit, `226a82e40` (2026-11-20):

| area | scenes | `dialogue-only` | `tint-only` | `backdrop` | `light` | `staged` |
|---|---|---|---|---|---|---|
| the square | 48 (+4 board notices) | 9 | 6 | 15 | 5 | 13 |
| the districts | 10 | 1 | 2 | 2 | 2 | 3 |
| home | 2 | 0 | 0 | 0 | 0 | 2 |
| the beach | 3 | 0 | 0 | 0 | 1 | 2 |
| dungeons, bespoke | 13 | 4 | 0 | 0 | 6 | 3 |
| Keeper scenes on a story beat | 44 | 5 | 0 | 0 | 34 | 5 |
| **total** | **120** | **19** | **8** | **17** | **48** | **28** |

The 120 are every catalog scene a player meets on a story beat:

- **Not counted here.** The 75 Keeper revisits, the 31 off-story ("wild")
  firsts and the four beatless optional Keepers are summarized under "The
  Keeper family" below.
- **Planned and not built.** The Act 2 epilogue's Mewtwo scene (A2-5e) is
  `status: 'planned'` in the catalog. It has no row.
- **Inside Pecharunt's row.** `act4.unbinding` and `act4.farewell` are catalog
  entries played inside Pecharunt's scene, so they are counted in its 81 lines.

No scene is `dialogue-only` or `tint-only` today. There were twenty-seven at
the audit: the ten filed scenes and the seventeen in the second batch.

## Dialogue-only and tint-only scenes, ranked

The ranking is by length on the longest path. A long scene that is
prominent (a key scene, the act's spine) and unstaged is where staging buys the
most.

The list is the audit's, kept as it was ranked, with its lines and speakers
as measured then. Every row has been staged since:

- rows 1 to 6 and 8 to 12 by CS-1 to CS-10 (the first reconciliation);
- the other eleven by #4576's tickets (the second).

The verdict column shows the old verdict struck through and today's after
it, and the filed column names the PR. Where a scene's box count changed,
the lines column says so. The scene-by-scene reading is in the two
"Reconciled" sections near the end.

- **The top three are town-wide crowd scenes** where almost nobody who speaks
  is on the map:
  - the two Lantern Festivals: 29 lines and 17 speakers, and 34 lines and 8
    speakers;
  - the walk to the gate: 19 lines and 13 speakers.
- **Rows 4 to 11, apart from the tutorial coach at 7, are the act's spine in
  the square.** At the audit they were played over the live map with nobody
  placed, mostly the Partner and one or two others: the Long Walk, Charizard
  goes, Two seats, the old well, the worst oath, the grief talk and Hold it.
- **Below row 12 the scenes are short.** These are one-line hand-offs and
  choice re-asks, where staging would add little.

| # | beat id | scene | area | story | lines | speakers | verdict | filed |
|---|---|---|---|---|---|---|---|---|
| 1 | `act4.festival` | Lantern Festival #2 | district | main (key) | 34 | 8 | ~~`tint-only`~~ `staged` | CS-9, done (#1610, #1623) |
| 2 | `act2.jirachi-day-4` | The Lantern Festival (Jirachi, day 4) | district | main (key) | 29 | 17 | ~~`tint-only`~~ `staged` | CS-8, done (#1605, #1618) |
| 3 | `act4.walk` | The walk to the gate | square | main (trimmable) | 19 | 13 | ~~`dialogue-only`~~ `staged` | CS-1, done (#1613) |
| 4 | `act3.long-walk` | The Long Walk | square (the Skyreach Steps since #1661) | main (key) | 15 (12 since #1661) | 5 | ~~`tint-only`~~ `staged` | done (#1661) |
| 5 | `act3.charizard-goes` | Charizard goes | square | main (key) | 15 | 3 | ~~`tint-only`~~ `staged` | CS-2, done (#1612, #1622) |
| 6 | `act4.two-seats` | Two seats | square | main (key) | 13 | 4 | ~~`dialogue-only`~~ `staged` | CS-3, done (#1616) |
| 7 | `act1.tutorial` | Tiny Woods: the Partner coaches | dungeon | main | 11 | 1 | ~~`dialogue-only`~~ `light` | done (#1665) |
| 8 | `act2.old-well` | The old well | square | main (key) | 11 | 1 | ~~`tint-only`~~ `staged` | CS-4, done (#1614) |
| 9 | `act3.worst-oath` | The worst oath | square | main (trimmable) | 11 | 5 | ~~`dialogue-only`~~ `staged` | CS-5, done (#1627) |
| 10 | `act3.grief-talk` | The grief talk | square | main (key) | 11 | 2 | ~~`tint-only`~~ `staged` | CS-6, done (#1612) |
| 11 | `act4.hold-it` | Hold it for me | square | main (key) | 9 | 2 | ~~`tint-only`~~ `staged` | CS-7, done (#1616) |
| 12 | `square.post-intro` | Pelipper's post station | district | main | 6 | 1 | ~~`dialogue-only`~~ `light` | CS-10, done (#1626) |
| 13 | — (northern-range floor 1) | Chime comes along | dungeon | main | 5 | 2 | ~~`dialogue-only`~~ `light` | done (#1668) |
| 14 | — (wish-cave floor 1) | Walk me home (Jirachi, day 7) | dungeon | main | 5 | 2 | ~~`dialogue-only`~~ `light` | done (#1668) |
| 15 | `act3.epilogue.charizard-letter` | Epilogue: Charizard's letter | square | main | 5 | 0 | ~~`dialogue-only`~~ `staged` | done (#1658) |
| 16 | `act3.epilogue.charter` | Epilogue: the OVERDUE charter | square | main | 5 | 2 | ~~`dialogue-only`~~ `staged` | done (#1658) |
| 17 | — (sky-tower floor 1) | Chime comes along again | dungeon | main | 4 | 3 | ~~`dialogue-only`~~ `light` | done (#1668) |
| 18 | `act2.rascal-chase` | After Team Rascal | square | main | 3 (2 in the catalog today) | 1 | ~~`dialogue-only`~~ `light` | done (#1666) |
| 19 | `act3.chime` | Up to the waystation | square | main | 3 (2 in the catalog today) | 1 | ~~`dialogue-only`~~ `light` | done (#1666) |
| 20 | `epilogue.well` | The well | square | optional | 3 | 1 | ~~`tint-only`~~ `staged` | done (#1659) |
| 21 | — | The plea, with a party in town | square | main | 1 | 1 | ~~`dialogue-only`~~ `staged` | done (#1667) |
| 22 | `square.chat-intro` | The Quick Chat badge | square | main | 1 | 1 | ~~`dialogue-only`~~ `light` | done (#1667) |

### Near misses (`light`, but nearly unstaged)

These are not in the count, but they play close to it:

- **`epilogue.post`** (17 lines): one station swap, Zangoose to Chime, between
  two boxes.
- **`act2.epilogue.kecleon-dinner`** (11 lines): a dusk tint, one pan and two
  emotes over the station NPCs. There is no table and no meal.
- **`act3.soul-dew`** (7 lines): a pan and a sparkle. All four speakers are off
  stage, because the Landing and café context has no `stage`.
- **`act2.two-weathers`** (8 lines): one "!" over the Kecleon shop.
- **The lone-Keeper family** (below): the Keeper is placed by its mood, then
  nothing moves for up to 20 lines.

## The table

### The square (47 scenes and 4 board notices)

48 at the audit. The Long Walk's row stays here as a pointer, and its
reading is in the next table.

| beat id | `file:function` | what it is for | where, when | story | lines | speakers | staging used | talks off stage | verdict | filed |
|---|---|---|---|---|---|---|---|---|---|---|
| — | `town/scenes/hub-world/tutorial-party-plea-cutscene.ts:playTutorialPartyPlea` | Tells a party player the tutorial is solo. | Square entry, tutorial owed, in a party | main | 1 | 1 | inside `runStoryScene` now (walker held); Smeargle walks in from the gate road to the walker, the two turn to each other, "…" over Smeargle; it walks back out and is struck (set down beside the walker under reduced motion) | none | `staged` (2026-11-21; `dialogue-only` at the audit) | done (#1667) |
| `act1.alakazam-sighting` | `town/scenes/hub-world/team-alakazam-cutscene.ts:playTeamAlakazamIntro` | Team Alakazam appear at the gate: the town's heroes, and the rivalry. | Square, first entry after Tiny Woods | main | 12 | 5 | flash; spawns Alakazam, Charizard, Tyranitar at the gate; pan; "!" over station NPCs; Team Charm sting; walks; leave on a double flash | Partner | `staged` | — |
| `act1.guild-induction` | `town/scenes/hub-world/guild-induction-cutscene.ts:playGuildInduction` | The team joins the guild: rank, badge, Ampharos. | Guild desk [E] in the square | main | 19 | 4 | fade; the guild-hall painting with zoom; spawns Sentret, the hero, the Partner and Ampharos on it; flash; "!"; guild theme; badge sfx | none | `backdrop` | — |
| `square.charter` | `town/scenes/hub-world/charter-cutscene.ts:playCharterScene` | Ampharos opens the Team Log (the charter). | Square, first entry after the induction | main | 7 | 2 | pan; an Ampharos twin walks to the storage counter and back (the station NPC hidden); "!"; money sfx | none | `staged` | — |
| `square.plot` | `town/scenes/hub-world/plot-cutscene.ts:playPlotGrant` | Persian grants the plot, then the walk there. | Square, at the bank | main | 7 | 2 | pan to the bank; "!" over Persian; money sfx; "…" over the player | Partner | `light` | — |
| `square.chat-intro` | `town/scenes/hub-world/chat-intro-cutscene.ts:playChatIntro` | Ampharos hands over the chat badge. | Guild desk, once after the induction | main | 1 | 1 | inside `runStoryScene` now (walker held); camera pans to Ampharos at the desk, the hero turns to him, the badge sfx and "!" over him, then pans home (cuts under reduced motion) | none (Ampharos is the desk NPC) | `light` (2026-11-21; `dialogue-only` at the audit) | done (#1667) |
| `act1.vignette-bell` | `town/scenes/hub-world/vignette-bell-cutscene.ts:playVignetteBell` | Evening on the hill: the bell, and bell-response. | Square, first entry after Mt. Blaze | main | 8 | 1 | fade; evening rectangles (own copy of the dusk tint); reframe; spawns the hero and the Partner; bell prop; the hero walks closer on "sit-closer"; End of Day theme | none | `staged` | — |
| `act1.wrongness-posted` | `board notice (bulletin-board-dialog)` | A note pinned among the jobs. | Job board | notice | 1 | 0 | a board notice, not a scene | - | `dialogue-only` | — |
| `act1.wrongness-1` | `board notice (bulletin-board-dialog)` | The same note, canceled, with a talk button. | Job board, a later visit | notice | 3 | 1 | a board notice, not a scene | - | `dialogue-only` | — |
| `act2.team-alakazam` | `town/scenes/hub-world/act2-square-cutscenes.ts:playTeamAlakazamAgain` | Team Alakazam send the team to Mt. Faraway and the Spine of the Sky. | Square, first entry after Act 1 | main (key) | 13 | 3 | spawns Alakazam, Charizard, Tyranitar at the gate; pan to gate; all three walk in, face the hero, Alakazam turns away and back; walk out, fade; Team Charm sting | none | `staged` | — |
| `act2.jirachi-day-1` | `town/scenes/hub-world/jirachi-week-cutscene.ts:playDay1` | A star lands on the crossroads stone: Jirachi, asleep. | Square at night, first entry after Act 1 | main (key) | 6 | 2 | fade; night tint (own copy); End of Day theme; spawns the hero and the Partner; walks; a star glyph falls; sparkle; Jirachi fades in; emotes | none | `staged` | — |
| `act2.rascal-heist` | `town/scenes/hub-world/act2-square-cutscenes.ts:playRascalHeist` | Team Rascal cross the square with the Soul Dew; Chime saw it; the chase choice. | Square, first entry after Pitfall Valley | main (key) | 16 | 6 | night tint + rain; night theme; spawns Sableye, Zangoose, Nib; walk in; Nib "…" emote, Sableye "!"; walk to gate, fade; "!" over Chime at the post | Partner | `staged` | — |
| `act2.rascal-chase` | `town/scenes/hub-world/act2-square-cutscenes.ts:playRascalChaseOffer` | Re-asks the chase after a "later". | Square, every entry after a "later" | main | 2 (3 at the audit) | 1 | through `playSquareReask` now: the Partner spawned beside the walker, the two turned to each other; on `go` both face the gate, the Partner takes one 16px step toward it (none under reduced motion) and gets an "!"; on `later` a "…"; in a party the company line replaces the ask; the camera stays on the walker | none | `light` (2026-11-21; `dialogue-only` at the audit) | done (#1666) |
| `act2.two-weathers` | `town/scenes/hub-world/act2-shore-cutscenes.ts:playTwoWeathers` | Opens Movement 3: the town complains about the alternating weather; a note from Saltlight. | Square, first entry once Movement 1 or 2 is done | main | 8 | 4 | one "!" over the Kecleon shop (the weather itself is the square's own, mounted on entry) | Partner | `light` | — |
| `act2.clash` | `town/scenes/hub-world/act2-shore-cutscenes.ts:playClash` | Kyogre and Groudon fight at the Sealed Coast until Rayquaza comes down. | Square, first entry after Kyogre and Groudon | main (key) | 17 | 5 | sealed-coast-clash painting; Kyogre, Groudon, Rayquaza sprites pinned on it and moved (Rayquaza descends, Kyogre sinks, Groudon walks off); rain/sun/sky flares; camera shake; night theme | Partner (painting scene) | `staged` | — |
| `act2.jirachi-day-2` | `town/scenes/hub-world/jirachi-week-cutscene.ts:playDay2` | Green Kecleon sits with Jirachi. | Square, next game day | main (key) | 9 | 2 | fade; a Kecleon twin walks to the stone and back; emotes | none | `staged` | — |
| `act2.jirachi-day-3` | `town/scenes/hub-world/jirachi-week-cutscene.ts:playDay3` | Chime visits; Jirachi pulls a face. | Square, next game day | main (key) | 6 | 3 | fade; a Chimecho twin walks there and back; "💢"; sleep | none | `staged` | — |
| `act2.jirachi-day-5` | `town/scenes/hub-world/jirachi-week-cutscene.ts:playDay5` | Whiscash comes up from the Landing. | Square, the day after the festival | main (key) | 7 | 2 | fade; Whiscash walks up the south road; sparkle | none | `staged` | — |
| `act2.jirachi-day-6` | `town/scenes/hub-world/jirachi-week-cutscene.ts:playDay6` | The Partner alone with Jirachi at dusk. | Square at dusk, next game day | main (key) | 8 | 2 | fade; dusk tint (own copy); End of Day theme; the Partner set on the rim; Jirachi drifts to it | none | `staged` | — |
| `act2.old-well` | `town/scenes/hub-world/act2-well-cutscene.ts:playOldWell` | Act 2 finale: the Partner on the well rim, the thesis, the well-reply choice; then the act card. | Square at night, first entry after the three lakes | main (key) | 11 | 1 | night grade; night theme; the Partner spawned sitting on the well rim and the hero beside it, turned to the Partner; camera pans to the well; the Partner looks up on the bell lines and turns to the hero for the reply; `sit` walks the hero onto the rim (set down under reduced motion); both look up at the close; the 1.4s hold on the bell kept | none | `staged` (2026-11-21; `tint-only` at the audit) | CS-4, done (#1614) |
| `act2.epilogue.kecleon-dinner` | `town/scenes/hub-world/act2-kecleon-dinner.ts:playKecleonDinner` | Act 2 epilogue: the Kecleon brothers share one table at dusk. | Square at dusk, first entry after the act card | main | 11 | 3 | dusk tint (lifted for the "next morning" lines); pan to the shop; "♪" over the green shop, "!" over the purple one | Partner (Kecleon and Persian are their station NPCs; no table, nobody moves) | `light` | next |
| `act3.square-skips` | `town/scenes/hub-world/act3-square-cutscenes.ts:playSquareSkips` | Act 3 cold open: the light stutters and the two Kecleon stand side by side. | Square, first entry after the Kecleon dinner | main (trimmable) | 10 | 2 | scripted dusk/dawn/night flicker; two camera shakes; pan to the shop; "?" and "!" over the two Kecleon stations | none (the brothers are station NPCs; they do not move "side by side") | `light` | — |
| `act3.briefing` | `town/scenes/hub-world/act3-square-cutscenes.ts:playRefrain` | Team Alakazam name the Refrain and the blank corner of the map. | Square, the entry after the stutter | main (key) | 15 | 4 | as A2-0b: spawn the three at the gate, pan, walk in, "?" over Alakazam, walk out, fade; Team Charm sting | Partner | `staged` | — |
| — | `board-notices.ts` | Corsola missing. | Board, from the Refrain until Palkia | notice | 1 | 0 | a board notice, not a scene | - | `dialogue-only` | — |
| `act3.halfturn` | `town/scenes/hub-world/act3-square-cutscenes.ts:playHalfturn` | The ferry village of Halfturn, where time turns back half a step. | Square, the entry after the Refrain | main (trimmable) | 7 | 4 | halfturn painting, lifted at the end | Lapras, Hoothoot, Slowpoke, Partner (painting scene) | `backdrop` | — |
| `act3.offer` | `town/scenes/hub-world/act3-square-cutscenes.ts:playHourBefore` | Dialga and Palkia offer the door of dusk; the refusal, in the Partner's words. | Square, the entry after both Movement 1 Keepers | main (key) | 32 | 4 | door-of-dusk painting; one amber flare; a 4s silence | Dialga, Palkia, Partner (painting scene, no sprites pinned) | `backdrop` | next |
| `act3.long-walk` | moved: see the next table | The bell is handed to Chime at the Skyreach waystation. | The square hands it off since #1661 | main (key) | — | — | — | — | moved | #1661 |
| `act3.empty-post` | `town/scenes/hub-world/act3-square-cutscenes.ts:playEmptyPost` | Chime is gone; Zangoose keeps the party post from here and Nib arrives. | Square, the morning after the Long Walk | main (key) | 11 | 5 | hides Chime's post NPC; pan to the post; spawns Zangoose at the post and Nib on the roof; Nib floats down and faces the hero; "!" over Zangoose; restages the post | Pachirisu (townsfolk POI only), Magnemite, Partner | `staged` | — |
| `act3.stash` | `town/scenes/hub-world/act3-square-cutscenes.ts:playStash` | Team Rascal's hideout: the labeled stash, and why they took the bell. | Square, after the empty post | main (key) | 31 | 6 | hideout painting, lifted at the end | Sableye, Zangoose, Nib, Magnemite, Partner (painting scene) | `backdrop` | — |
| `act3.chime` | `town/scenes/hub-world/act3-square-cutscenes.ts:playChimeClimbOffer` | Asks whether to climb to Chime tonight. | Square, every entry after the stash until the climb | main | 2 (3 at the audit) | 1 | as `act2.rascal-chase` (`playSquareReask`), the way out the north road's landing | none | `light` (2026-11-21; `dialogue-only` at the audit) | done (#1666) |
| `act3.nib` | `town/scenes/hub-world/act3-square-cutscenes.ts:playNib` | Nib has lost its name; the nib-nickname choice. | Square, the morning after Chime | main (key) | 14 | 3 | hideout painting; one gray flare; no music | Sableye, Nib, Zangoose (painting scene) | `backdrop` | — |
| `act3.return-to-sender` | `town/scenes/hub-world/act3-north-cutscenes.ts:playReturnToSender` | The stash goes home, a montage. | Square, the entry after A3-4a | main (trimmable) | 5 | 2 | pond-morning painting, lifted | Whiscash, Nib (painting scene) | `backdrop` | — |
| `act3.worst-oath` | `town/scenes/hub-world/act3-north-cutscenes.ts:playWorstOath` | Team Rascal swear their worst oath at the guild desk. | Guild desk, any visit after A3-4a (openGuildStation) | main (trimmable) | 11 | 5 | Zangoose, Sableye, Nib (air) and, when `rascal-report` was answered, Magnemite spawned in a row before the guild desk, each turned to Ampharos; the post's Zangoose hidden and restored; camera pans to the desk; a glyph opens each block (♪ over Sableye, ! over Ampharos on `words`, ! over Magnemite on `report`) | none | `staged` (2026-11-21; `dialogue-only` at the audit) | CS-5, done (#1627) |
| `act3.grief-talk` | `town/scenes/hub-world/act3-north-cutscenes.ts:playGriefTalk` | The hero and the Partner talk about grief; reads yveltal-question. | Square at night, the entry after Giratina | main (key) | 11 | 2 | fade to the square's hill under a night grade; the walker hidden; the pair spawned side by side facing up, backs to the camera; camera cut to them and held; the Partner turns to the hero on the ask; ? over the Partner on a deny, … over the hero on a silence (`yveltal-question`); the Partner faces the night again before the fade | none | `staged` (2026-11-21; `tint-only` at the audit) | CS-6, done (#1612) |
| — | `board-notices.ts, square-pois.ts` | The freed mochi-bound come home. | Board and square after each is freed | notice | 5 | 0 | board notices; Pachirisu stands as a townsfolk POI | - | `dialogue-only` | — |
| `act3.the-road-north` | `town/scenes/hub-world/act3-north-cutscenes.ts:playObservatory` | Team Alakazam's camp in the snow; opens the two dragon doors. | Square, after Arceus | main (key) | 15 | 4 | observatory painting; one cold white flare | Alakazam, Charizard, Tyranitar, Cubchoo (painting scene) | `backdrop` | — |
| `act3.charizard-goes` | `town/scenes/hub-world/act3-north-cutscenes.ts:playCharizardGoes` | Charizard reads the dragon the team met, and leaves the team. | Square, after the first dragon door | main (key) | 15 | 3 | told over the `observatory` painting (the camp) with a dawn flare, none under reduced motion; Tyranitar, Alakazam and Charizard pinned on the snow; Alakazam looks away, Charizard turns to the hero, then on `gone` rises over the fire and leaves off the top of the frame | none (all three pinned on the painting) | `staged` (2026-11-21; `tint-only` at the audit) | CS-2, done (#1612, #1622) |
| `act3.map` | `town/scenes/hub-world/act3-north-cutscenes.ts:playMap` | Act 3 finale: Alakazam is Silenced mid-sentence; then the act card. | Square, the entry after Kyurem with eight dungeons cleared | main (key) | 15 | 4 | sky-of-wells painting; two gray flares | Alakazam, Tyranitar, Partner (painting scene) | `backdrop` | — |
| `act3.epilogue.charizard-letter` | `town/scenes/hub-world/act3-north-cutscenes.ts:playCharizardLetter` | Charizard's letter, read at the board. | Square, the entry after the card, at the board | main | 5 | 0 | the walker hidden; the hero and the Partner spawned side by side in front of the job board, turned to it (`CHARIZARD_LETTER_STAGING`); camera pans to the board (cuts under reduced motion); before the P.S. the Partner turns back to the hero with a "…"; nobody walks | none (narrated) | `staged` (2026-11-21; `dialogue-only` at the audit; `light` on the strict wording, see "Reconciled") | done (#1658) |
| `act3.epilogue.charter` | `town/scenes/hub-world/act3-north-cutscenes.ts:playCharter` | The OVERDUE charter, settled (or not) at Persian's bank. | Square, at the bank after the letter | main | 5 | 2 | the walker hidden; the pair spawned on the walker's spot walk to the street in front of the counter (`CHARTER_STAGING`; set down there under reduced motion) and turn to Persian, the camera panning with them; "!" over Persian as she names the fee; "…" over the Partner when the team is short; on a payment the money sfx and a "♪" over her | none (Persian is the bank NPC) | `staged` (2026-11-21; `dialogue-only` at the audit) | done (#1658) |
| `act4.two-seats` | `town/scenes/hub-world/act4-square-cutscenes.ts:playTwoSeats` | Act 4 opens: Tyranitar alone on the crossroads stone, Starly, the map's margin note. | Square, after the letter and the charter | main (key) | 13 | 4 | Tyranitar spawned on the crossroads stone (a post); the walker hidden and the pair spawned below it, facing up; Ampharos steps out of his rim post; camera pans to the stone; Starly flies in, perches on Tyranitar's head for its line and lifts off; a sparkle on Tyranitar and then the Partner as the map passes on "Good. Read."; … over the Partner on the margin note; camera pans to the gate for the road | none | `staged` (2026-11-21; `dialogue-only` at the audit) | CS-3, done (#1616) |
| `act4.harrowfield` | `town/scenes/hub-world/act4-square-cutscenes.ts:playHarrowfield` | Harrowfield village and its shrine carrot. | Square, the entry after Two seats | main (trimmable) | 10 | 4 | harrowfield painting, lifted | Miltank, Skwovet, Applin, Partner (painting scene) | `backdrop` | — |
| `act4.hold-it` | `town/scenes/hub-world/act4-square-cutscenes.ts:playHoldIt` | "Hold it for me": the Partner hands the hero something to keep. | Square at night, the entry after Calyrex | main (key) | 9 | 2 | fade to the square's hill under a night grade and the night theme ("At the End of the Day"); the walker hidden; the pair spawned sitting side by side, backs to the camera; camera centered on them; the Partner turns to the hero on "Hold it for me"; ♪ over the Partner; fade back to the square | none | `staged` (2026-11-21; `tint-only` at the audit) | CS-7, done (#1616) |
| `act4.lastlight` | `town/scenes/hub-world/act4-square-cutscenes.ts:playLastlight` | Lastlight and Kirlia's board. | Square, the entry after Hold it | main (trimmable) | 9 | 3 | lastlight painting, lifted | Lampent, Kirlia, Spiritomb (painting scene) | `backdrop` | — |
| `act4.masks` | `town/scenes/hub-world/act4-square-cutscenes.ts:playMasks` | Kirlia and the three masks laid on the road. | Square, the entry after the third Path | main (trimmable) | 3 | 1 | lastlight painting; the board and three mask props fade in on it | Kirlia (painting scene) | `backdrop` | — |
| `act4.walk` | `town/scenes/hub-world/act4-square-cutscenes.ts:playWalk` | The town walks the team to the gate, a line each. | Square, the game day after the festival | main (trimmable) | 19 | 13 | the walker hidden; the hero and the Partner spawned and walk the route, the camera following; at the Old Well Whiscash walks to the rim (the camera on the well for his line), and with `faraway-ember` the Partner walks to the rope post to hang the cracked bell; on the road each station keeper turns to the pair and emotes as their line plays, and the rest of the town is spawned along the road, each turning and emoting as the pair passes; the pair steps into the gate and the screen fades | none | `staged` (2026-11-21; `dialogue-only` at the audit) | CS-1, done (#1613) |
| `act4.three-seats` | `town/scenes/hub-world/act4-square-cutscenes.ts:playThreeSeats` | Mid-credits: Alakazam and Tyranitar on the hill at dusk; alakazam-charter. | Square, first entry after the farewell | main (key) | 10 | 2 | hill-dusk painting, lifted | Alakazam, Tyranitar (painting scene) | `backdrop` | — |
| `act4.return` | `town/scenes/hub-world/act4-square-cutscenes.ts:playReturn` | The last scene of Act 4: the well's voices, the bell, the hill, Vow 3's echo; the act card. | Square, after Three seats | main (key) | 28 | 1 | dusk tint; bell sfx; "A Wish for Peace"; hill-dusk painting; tail-flame flare | Partner | `backdrop` | — |
| `epilogue.names` | `town/scenes/hub-world/act4-square-cutscenes.ts:playNames` | Everyone says Nib's name. | Square, first entry after the act card | main (key) | 8 | 4 | guild-hall painting, lifted | Ampharos, Nib, Sableye, Zangoose (painting scene) | `backdrop` | — |
| `epilogue.post` | `town/scenes/hub-world/act4-square-cutscenes.ts:playPost` | Chime's own bell; the post goes back to Chime; chime-post choice. | Square, after the names | main (key) | 17 | 4 | one station swap: the post NPC changes from Zangoose to Chime between two boxes (restagePost); no pan, no walk | Chime until the swap, Partner | `light` | next |
| `epilogue.evensong` | `town/scenes/hub-world/act4-square-cutscenes.ts:playEvensong` | The Partner's town at dusk; the last lantern. | Square, after the post | main (key) | 21 | 5 | partner-town-dusk painting; four lit-lantern props fade in down the lane; "Goodnight" | Slurpuff, Persian, someone small, Whiscash, Partner (painting scene) | `backdrop` | — |
| `epilogue.well` | `town/scenes/hub-world/act4-square-cutscenes.ts:playWell` | Ho-Oh at the Old Well, once. | Square at dusk, only when faraway-ember = take | optional | 3 | 1 | dusk grade; the walker hidden; the pair spawned on the cobbles before the well, facing it (`WELL_STAGING`); camera pans to the well; Ho-Oh flies down from above the frame to hover over the cracked bell and looks at it, turns to the pair for its line, sparkles the bell and flies off the top of the frame before the close line (set on its mark and struck under reduced motion) | none | `staged` (2026-11-21; `tint-only` at the audit) | done (#1659) |

### The districts and the Skyreach Steps (11)

The Landing, the Guild Grounds and the Skyreach waystation. The Long Walk
joined this table in the second reconciliation: the square hands it off and
it plays on the Skyreach Steps map (#1661). At the audit it was a square
row.

| beat id | `file:function` | what it is for | where, when | story | lines | speakers | staging used | talks off stage | verdict | filed |
|---|---|---|---|---|---|---|---|---|---|---|
| `square.pond` | `town/scenes/hub-world/pond-cutscene.ts:playPondUnlock (played by town/scenes/district/landing.scene.ts)` | Whiscash gives the rod; the pond remembers its color. | The Landing, after Frosty Forest | main | 6 | 1 | sfx; white flash; spawns Whiscash on his post (the station NPC stays visible: two Whiscash); pan; "…", "💢", "!"; the gray pond heals over 3s | none | `staged` | — |
| `square.yard` | `town/scenes/hub-world/yard-opening-cutscene.ts:playYardOpening (played by town/scenes/district/guild-grounds.scene.ts)` | The Play Yard opens: Munchlax, Bidoof and Alakazam at the tables. | Guild Grounds, the yard notice [E] | main | 5 | 3 | pan to the gummi table; spawns Munchlax, Bidoof, Alakazam on their seats (the Munchlax station NPC stays visible); sfx; "!"; turns | none | `staged` | — |
| `square.post-intro` | `town/scenes/district/landing.scene.ts:openTradePost` | Pelipper introduces the Trade Post. | The Landing, first [E] at the Trade Post counter | main | 6 | 1 | inside `runStoryScene` now (`post-intro-cutscene.ts`: walker held); camera pans to Pelipper at the counter, a mail sfx and ! over him, then pans home before the Trade Post dialog opens | none (Pelipper is the counter NPC) | `light` (2026-11-21; `dialogue-only` at the audit) | CS-10, done (#1626) |
| `act2.sea-sound` | `town/scenes/district/act2-landing-cutscenes.ts:playSeaSound` | Act 2 opens: the sea makes a sound at dawn. | The Landing at dawn, first visit after Lugia | main | 8 | 3 | dawn tint; "♪" over the pond NPC, "!" over the spring NPC | Partner | `light` | — |
| `act2.saltlight` | `town/scenes/district/act2-landing-cutscenes.ts:playSaltlight` | Lanturn lights the Saltlight lamp; the first toll. | The Landing, the visit after the sea sound | main | 12 | 5 | saltlight-dusk painting; two gold flares | Lanturn, Wingull, Corsola, Partner (painting scene) | `backdrop` | — |
| `act2.cafe-visitor` | `town/scenes/district/act2-cafe-cutscene.ts:playCafeVisitor` | Latias sits at Spinda's café in plain sight. | Guild Grounds, on arrival with the beat due | main | 13 | 4 | spawns Latias at the café table; pan; she turns to the door; "♪"; rises and fades | Partner | `staged` | — |
| `act2.jirachi-day-4` | `town/scenes/district/act2-festival-cutscene.ts:playLanternFestival` | The Lantern Festival: the town floats lanterns; blank-lantern. | The Landing, the evening of day 4, on arrival | main (key) | 29 | 17 | a dip to black and the set at the pier: the hero and the Partner on the pier, Jirachi over its end, fourteen townsfolk spawned along the bank; Whiscash and Manaphy turned and emoted over; each speaker reacts (a glyph, three hop) as they speak; lanterns light on the water below their owners, Jirachi's and the Partner's last; Celebi at the far edge when met. Ten crowd lines are overhead bubbles now and four narrator lines were cut (#1605), so the box count is lower than 29 | none | `staged` (2026-11-21; `tint-only` at the audit) | CS-8, done (#1605, #1618) |
| `act2.epilogue.saltlight` | `town/scenes/district/act2-saltlight-epilogue.ts:playSaltlightEpilogue` | Act 2 epilogue: Ampharos at Saltlight; the light holds. | The Landing, on arrival after the act card | main | 12 | 3 | saltlight-dusk painting; two flares; lifted, last lines on the bare map | Ampharos, Lanturn, Partner | `backdrop` | — |
| `act3.soul-dew` | `town/scenes/district/act3-soul-dew-cutscene.ts:playSoulDew` | The Soul Dew goes home to the café; latias-home. | Guild Grounds, on arrival after the stash | main (trimmable) | 7 | 4 | pan to the café door; a sparkle; the context has no stage, so no actor | Latias, Latios, Chansey, Partner (every speaker) | `light` | — |
| `act3.long-walk` | `town/scenes/region/skyreach-long-walk-cutscene.ts:playLongWalk` (handed off from the square by `town/scenes/region/long-walk-handoff.ts`) | The bell is handed to Chime at the Skyreach waystation (the betrayal's clue). | The Skyreach waystation (`SkyreachStepsScene`). At the square's first entry at or after the next dusk the square fades and hands off; the waystation plays it on arrival and records the beat | main (key) | 12 (15 at the audit) | 5 | dusk grade (night after 21:00) on the Steps; the walker hidden; the pair spawned at the stair's foot walk up halfway with the camera; the evening bell rings and stops them, the Partner listening up the stair and turning to the hero on the last count line; on up to the waystation, where Chime stands beside Bronzong at the bell, tends it (a one-shot, then ♪) and turns to the pair; on `hand` the Partner steps up and Chime chimes twice (a ring and a ♪ each); Noctowl on the lookout at night only, the camera taking in Chime and Noctowl for its line; a fade out, the walker stood where the hero ended. Under reduced motion everyone is placed and the camera cuts | none | `staged` (2026-11-21; `tint-only` at the audit) | done (#1661) |
| `act4.festival` | `town/scenes/district/act4-festival-cutscene.ts:playAct4Festival` | The second festival, the Lamp oath before the Chasm. | The Landing, evening, on arrival | main (key) | 34 | 8 | on A2-4b's set: a dip to black, the pair on the pier, and the bank holding whoever the save remembers (Bidoof with the gang, Tyranitar, the Kecleon, Latias and Latios, Ogerpon, Ampharos); each lantern set on the water below its owner as its line plays; a glyph as each speaker's block opens, Hop for Bidoof and Ogerpon; Celebi shows at the far edge and fades; the cast turns to the pond for the Lamp oath | none | `staged` (2026-11-21; `tint-only` at the audit) | CS-9, done (#1610, #1623) |

### Home (the plot) (2)

| beat id | `file:function` | what it is for | where, when | story | lines | speakers | staging used | talks off stage | verdict | filed |
|---|---|---|---|---|---|---|---|---|---|---|
| `act1.tutorial` | `home/scenes/tutorial-thanks-cutscene.ts:playTutorialThanks (story/lib/reward-scene.ts:playHandout)` | Smeargle and its child thank the team; the tutorial rewards. | Plot, first arrival after the child is found | main | 11 | 2 | spawns Smeargle, the child and the Partner; pan; emotes; the child runs to its parent; five rewards with jingles and sparkles; white flash; the family walks off and fades | none | `staged` | — |
| `home.arrival` | `story/lib/home-arrival-cutscene.ts:playHomeArrival` | The tent is up; the Partner points to the east road. | Plot, once the tent stands | main | 5 | 2 | spawns the Partner; walks to the east road; pan; "!" | none | `staged` | — |

### The beach (3)

| beat id | `file:function` | what it is for | where, when | story | lines | speakers | staging used | talks off stage | verdict | filed |
|---|---|---|---|---|---|---|---|---|---|---|
| `act1.awakening` | `story/scenes/beach-intro/beach-intro-cutscene.ts:playBeachIntro` | The cold open: sounds and subtitles over black before the beach is seen. | Beach, a new save after the quiz | main | 5 | 0 | black cover; music stopped; surf, wind, song and metronome sfx, one subtitle each | none (narrator) | `light` | — |
| `act1.awakening` | `story/scenes/beach-intro/beach-intro-cutscene.ts:playBeachIntro (beachIntroConversation)` | The Partner finds the hero on the sand; names. | Beach, straight after the cold open | main | 20 | 2 | beach painting set at a dusk grade; dusk theme; cover fades; spawns the hero asleep and the Partner off-view; the Partner walks in; "!" over both; the hero wakes and turns to the sea; "?" | none | `staged` | — |
| `act1.tutorial` | `story/scenes/beach-intro/beach-plea-cutscene.ts:playBeachPlea + leaveBeach` | Smeargle begs the pair to find its child in Tiny Woods. | Beach, after the names | main | 12 | 2 | spawns Smeargle off-view, runs in; the pair turn; on "go" all three run out on staggered lanes, else the pair walk off and fade; cover fade | none | `staged` | — |

### Dungeons (bespoke scenes, guests, floor encounters) (13)

| beat id | `file:function` | what it is for | where, when | story | lines | speakers | staging used | talks off stage | verdict | filed |
|---|---|---|---|---|---|---|---|---|---|---|
| `act1.tutorial` | `dungeon/lib/tutorial/tutorial-coach.ts (shown by dungeon.scene.ts)` | One Partner tip the first time each tutorial moment comes up. | Tiny Woods tutorial run, at most one tip a turn | main | 11 | 1 | before each box the Partner turns to the tip's subject and gives its glyph while the camera pans there; it pans back after (`tutorial-tip-staging.ts`, 2026-11-21); the journal tip can open the journal | none (the Partner is the tutorial ally) | ~~`dialogue-only`~~ `light` | done (#1665) |
| `act1.tutorial` | `dungeon/scenes/tutorial-memory-room.ts:TutorialMemoryRoom.update` | The child found in a gray circle on the last tutorial floor. | Tutorial last floor, the leader steps on the approach tile | main | 7 | 3 | spawns the child (Smeargle) walking a one-tile loop; it stops and faces the team; gray wash 0.55 while inside, healed over 2s on the last line | none (the parent is not there and does not speak) | `staged` | — |
| `act1.bidoof` | `dungeon/scenes/boss-cutscene.ts:playBossIntro / playBossOutro (BIDOOF_FIRST)` | The first guardian; the bidoof-savings choice. | Tiny Woods boss floor, first win | main | 20 | 2 | the guardian template (walk-in, flash, Bidoof placed, roar, stripes; outro chest and the hero's walk to it) plus a "…" and a flash on "refuse" | none | `light` | — |
| (frosty-forest boss) | `dungeon/scenes/articuno-encounter.ts:playArticunoIntro` | Articuno leads the team on, no fight; the route line. | Frosty Forest boss floor, first visit | main | 9 | 3 | walk-in; Articuno placed; "!"; Articuno walks to the top edge with the camera and the party following; "♪"; flash; stripes; floor passed | none | `staged` | — |
| `act1.first-graypatch` | `dungeon/scenes/graypatch-room.ts:GraypatchRoom.enter/exit` | The first gray room; the Partner notices. | Mt. Thunder floor 3, once a profile | main | 1 | 1 | music cut; gray wash 0.9; "…" over the Partner; on leaving the wash heals, 2s of silence, music back | none | `light` | — |
| (mt-blaze boss) | `dungeon/scenes/moltres-encounter.ts:playMoltresIntro / playMoltresOutro` | Moltres and Zapdos quarrel; the party votes a side (mt-blaze-quarrel). | Mt. Blaze boss floor, first visit | main | 9 | 3 | walk-in; Moltres and Zapdos placed side by side; vote; shake + flash, Zapdos removed under it (it does not fly off); fight music; stripes | none | `light` | — |
| `act1.mewtwo` | `dungeon/scenes/mewtwo-cutscene.ts:playMewtwoIntro / playMewtwoOutro` | Mewtwo's examination; foreshadows Lugia and Uxie. | Western Cave boss floor, first visit | main | 12 | 3 | walk-in; music dies; fade-white arrival; purple light column; a 1.2s wait; stripes; outro respawn, money | Partner (its after-line plays once Mewtwo is gone; on stage only as the ally) | `light` | — |
| (buried-relic boss) | `dungeon/scenes/mew-encounter.ts:playMewIntro` | Mew's offer and its quiz (up to three questions), or a fight. | Buried Relic boss floor, first visit | main | 29 | 1 | walk-in; fade-white arrival; the hero faces up; then nothing through the vote and the quiz; floor passed or stripes | none | `light` | next |
| `act1.lugia` | `dungeon/scenes/lugia-cutscene.ts:playLugiaIntro / playLugiaOutro` | Act 1 finale: Lugia over a gray sea. | Surrounded Sea boss floor, first visit | main | 12 | 2 | music cut; full gray wash; walk-in; camera pan up; Lugia placed; light column; "Farther Away"; two "♪"; "!" and a turn; roar; "Defy Legends"; stripes; outro flash and the wash heals over 3s | none | `staged` | — |
| — | `dungeon/scenes/boss-cutscene.ts:playBossIntro / playBossOutro` | Every guardian without its own scene; raids and the pit. | Any boss floor without a scene | optional | 19 | 2 | walk-in; flash; "!"; the hero looks left, right, up; guardian placed; roar; stripes; outro chest and the hero's walk to it | none | `light` | — |
| — (northern-range floor 1) | `dungeon/scenes/story-guests.ts (CHIME_GUEST, dungeon.scene.ts)` | Chime joins as a guest ally. | Northern Range floor 1, solo, Latios due | main | 5 | 2 | Chime spawned as a real ally; join lines 700ms later, staged (2026-11-21, `story-guest-staging.ts`): the camera pans to Chime, "♪" over it, the Partner turns to it with "!", and Chime turns to the hero on its last line; a cut under Reduce motion | none | ~~`dialogue-only`~~ `light` | done (#1668) |
| — (sky-tower floor 1) | `dungeon/scenes/story-guests.ts (CHIME_SKY_TOWER_GUEST)` | Chime's second guest run. | Sky Tower floor 1, solo, Rayquaza due | main | 4 | 3 | as above, and the hero turns to Chime to answer | none | ~~`dialogue-only`~~ `light` | done (#1668) |
| — (wish-cave floor 1) | `dungeon/scenes/story-guests.ts (JIRACHI_GUEST)` | Jirachi walks home with the team and heals once a floor. | Wish Cave floor 1, solo, day 7 due | main | 5 | 2 | Jirachi spawned as an ally; the camera pans to it and it plays Sleep (Idle where the sheet has none) before its first line and after its "Zzz…"; the Partner turns to it. The heal is HP and a log line, and the first one plays Wake and a gold sparkle before its line (2026-11-21, `story-guest-staging.ts`) | none | ~~`dialogue-only`~~ `light` | done (#1668) |

## The Keeper family

Every legendary and boss floor with lines of its own is a `KeeperSceneSpec`.
The specs live in `dungeon/scenes/keeper-scenes.act1.ts` to `.act4.ts`. They
are played by `dungeon/scenes/keeper-scene.ts` (`playKeeperIntro` and
`playKeeperOutro`), or by `floor-encounter.ts` for a floor encounter.

There are **154 specs**, and **131 of them are flat**: lines and at most one
choice, with no cast, directions, wash or pass. There were 134 at the audit.
Since then #1602 gave Dialga, Darkrai and Arceus the runner's staging
directions.

| group | specs | lines (longest path) | staging |
|---|---|---|---|
| story-beat firsts (table below) | 44 | 4 to 81 | 21 flat, 23 outliers (24 and 20 at the audit) |
| revisits (`*_REVISIT`) | 75 | 4 to 8 | all flat |
| off-story firsts (`*_WILD_FIRST`) | 31 | 7 to 10 | all flat |
| beatless optional firsts (Regirock, Regice, Registeel, Deoxys) | 4 | 10 to 12 | all flat |

The moods across all 154 specs are calm 42, loud 33, playful 33, solemn 30,
swift 12 and unseen 4.

### What a flat Keeper scene looks like

Every flat spec plays the same way, whatever its mood:

1. The fight music's `depths` cue plays, except for `solemn` and `unseen`.
2. The party walks in to `walkInTarget`.
3. The Keeper is placed by its mood, in `arrive()`:
   - `loud`: a shake, a double flash, a white cut, an "!" over the hero and a
     roar.
   - `swift`: a white cut, a shake and an "!".
   - `solemn`: the music dies, a held white cut.
   - `playful`: a white cut and a "♪" over the Keeper.
   - `unseen`: a sparkle and a fade-in.
   - `calm`: it is simply there.
4. The hero faces up.
5. Then every line plays with nobody moving.
6. The stripes, the fight, a white cut back to the Keeper for the outro, the
   money line and the witness line.

`BossSceneCamera` frames the cast for the whole scene (`boss-floor.ts:1222`,
`:1431`). The lone-Keeper family is therefore `light` by this audit's rule.
Its arrival is staged, but the lines are not.

The 21 flat story-beat firsts are below. Arceus, Darkrai and Dialga were
flat at the audit and are outliers since #1602.

- 20 lines: Zapdos, Kyogre, Groudon.
- 16 or 17 lines: Mesprit, Raikou, Entei.
- 12 to 15 lines: Latias, Uxie, Celebi, Suicune.
- 11 lines or fewer: Azelf, Enamorus, Palkia, Phione, Regigigas, Kyurem,
  Shaymin, Reshiram, Cresselia, Zekrom, Mew after the fight.

Kyogre's and Groudon's 20 lines include `shore-side`, which only the first of
the two asks. Their shortest paths are 11 and 9.

### What the Keeper runner can stage

These are the `KeeperDirection` union and the spec fields, in
`keeper-scene.ts`:

- **Six arrival moods** (`arrive()`, `:728`), and an `entranceSfx`.
- **Cast:**
  - A cast member can stand on stage from the start (`present`).
  - `{ enter }` brings one in. It dashes in 48px from its side over 260ms, with
    a small shake and an "!" over the hero (`KeeperStage.enter`, `:417`).
  - `{ leave }` takes one off with a 300ms fade. `{ leave: 'keeper' }` takes
    off the Keeper itself.
- **Black and paintings:**
  - `{ black }` cuts the room to black.
  - `{ black: true, backdrop }` shows a story painting in the black.
  - `{ cameo }` pins a species' sprite on that painting, with an optional glide
    to `to`.
  - `{ prop }` lays a prop on the painting, a step in front of the Keeper, or
    over the hero's head (the Stellar Lamp). It stays until the block ends.
- **White:** `{ white }` fades the room to white and back. This is Pecharunt's
  bright fade.
- **Music and sound:** `{ music }` crossfades a track or fades it out, and
  `{ sfx }` plays one sound.
- **Timing and choices:** `{ pause }` holds a silence with no box. `{ prompt }`
  asks a one-option prompt. A spec has one `choice` and one `outroChoice`, and
  a choice can be `local` and `skipWhen`.
- **Graypatch:** `wash: 'graypatch'` turns the whole arena gray from the
  arrival, and it heals in the outro.
- **Staging on a line** (since #1593, the day after the audit; the
  `KeeperStagingDirection` union in `floor-staging.ts`): `{ walk }` walks a
  body to a tile, `{ face }` turns it, `{ emote }` pops a glyph over it,
  `{ pan }` eases the camera onto it, `{ shake }` and `{ flash }` move the
  screen, and `{ anim }` plays one animation (`Nod`, `Hop`, `Pose`, `Sleep`)
  with a fallback. Each is bounded and local to this client.
- **No fight:** `pass` plays the outro inside the intro and passes the floor
  without a fight.

### What it cannot stage

At the audit the runner could not move, turn or pose anybody on a line, and
had no camera direction at all. #1593 added those, so the first four limits
the audit listed are gone:

- ~~Nobody moves during the lines.~~ `{ walk }` moves a body on a line
  (Arceus steps forward, Darkrai drifts at the Partner, a freed mochi-bound
  walks home). There is still no fly direction: a flier walks.
- ~~No emote or turn on a line.~~ `{ emote }` and `{ face }`.
- ~~No pose.~~ `{ anim }` plays one animation (the sleepwalking Wingull's
  Sleep, Darkrai's Pose at the mouth). Jirachi "sleeping" and Ogerpon
  "hiding" are still narrated in their Keeper scenes: neither spec stages
  them yet.
- ~~No camera direction.~~ `{ pan }` and `{ shake }`. There is still no zoom.

What it still cannot do:

- **No light on the room.** There is no tint, no `lightScene`, no rain and no
  lanterns. The only change to the arena's look is the graypatch wash, which
  is all or nothing for the whole scene.
- **No flare on a painting.** `HeldBlack.flare` exists but is not a direction,
  so a Keeper's painting cannot flare the way the square's paintings do.
- **One painting per block.** A prop lives only until its block ends.
- **A floor encounter plays only part of the kit.** `floor-encounter.ts`
  plays the mochi-bound, the star dreaming, the mouth and the Lost and Found,
  and it voices any cast member as the Keeper's species.
  - At the audit it dropped every direction (`blockLines`).
  - Since #1660 it plays the staging directions above and `{ sfx }`, through
    the boss floor's executor (`floor-staging.ts`, `floorEncounterBeats`).
    The floor is live, so a walk moves only a display-only actor: the
    sleeper, the scene's body, or a freed mini-boss's stand-in.
  - It still drops black, backdrop, prop, cameo, music, white, prompt, pause,
    enter and leave.
  - So the dark, the lamps and the shelves of the mouth and the Lost and
    Found are still told, not shown: a floor has no tint or prop.
  - Five of its six specs carry directions now. The mochi-bound were staged
    in #1664, the mouth and the Lost and Found in #1663, and their rows below
    say what plays. The star dreaming carries none: the floor cuts its music
    and waits for a wave itself.

### Outliers

These are the 23 story-beat specs that use something beyond the flat runner
(20 at the audit):

- **The real staging:**
  - **Pecharunt** (81 lines, 9 speakers): six cast members entering nine times,
    five music cues, black, a painting, white, the bell, a pause and a prompt.
    It is the act's finale and the one Keeper scene that uses most of the
    kit.
  - **Ho-Oh** (28 lines): Raikou bursts in and leaves. Then the faraway-sea
    painting with Lugia as a cameo.
  - **Latios** (17 lines): a graypatch arena, and Latias entering twice.
  - **Rayquaza** (30 lines): Swablu present and leaving.
  - **Team Rascal's chase** (20 lines): the gang present, leaving by smoke.
- **Calyrex: long, but barely staged.** It has 59 lines (47 on its shortest
  path), with Glastrier and Spectrier present, one prop, a black cut and a
  four-second pause. Only Pecharunt's is longer, yet nobody moves through any
  of Calyrex's lines, so it is `light` and on the next list.
- **One prop and nothing else:**
  - the three Paths (Okidogi, Munkidori, Fezandipiti), each leaving its mask;
  - Ogerpon's bush;
  - Terapagos's lamp over the hero.
- **One painting:** Giratina, the inverted world.
- **A `leave` only:**
  - Chime's bell (22 lines);
  - Jirachi's bed (`pass`, no fight).
- **Played by `floor-encounter.ts`:** the three mochi-bound, the star dreaming,
  the mouth and the Lost and Found. The mini-boss or sleeper stands near the
  stairs. At the audit the lines played over it and nothing more, except at
  the star dreaming, which cuts the music, waits for a wave and gives a "👋"
  over the Partner. Since #1660 their blocks carry staging directions that
  play between the boxes, and five of the six use them (#1663, #1664).
- **Staging directions on a boss floor** (#1602, on #1593's directions):
  - **Arceus** steps two tiles forward to ask the Second Vow.
  - **Darkrai** drifts at the Partner, and the hero steps between them.
  - **Dialga's** tower clock is a flash and a held second with no box, and
    it turns east on "toward HIM".
  - In all three the pair face the Keeper, a glyph opens their lines, and
    the Keeper turns to whoever it answers.
- **Inside Pecharunt's row:** `act4.unbinding` and `act4.farewell` are catalog
  scenes of their own, but they play inside Pecharunt's scene.

| beat id | `file:spec` | what it is for | where, when | story | lines | speakers | staging (mood, then anything beyond the flat runner) | talks off stage | verdict | filed |
|---|---|---|---|---|---|---|---|---|---|---|
| (mt-thunder boss) | `keeper-scenes.act1.ts:ZAPDOS_FIRST` | Zapdos at Mt. Thunder | Mt. Thunder boss floor, first visit (ZAPDOS_FIRST) | main | 20 | 3 | loud | none | `light` | next |
| (lightning-field boss) | `keeper-scenes.act1.ts:RAIKOU_FIRST` | Raikou at Lightning Field | Lightning Field boss floor, first visit (RAIKOU_FIRST) | main | 16 | 2 | swift | none | `light` | — |
| (deep-dark-crater boss) | `keeper-scenes.act1.ts:ENTEI_FIRST` | Entei at Deep Dark Crater | Deep Dark Crater boss floor, first visit (ENTEI_FIRST) | main | 16 | 2 | solemn | none | `light` | — |
| (northwind-field boss) | `keeper-scenes.act1.ts:SUICUNE_FIRST` | Suicune at Northwind Field | Northwind Field boss floor, first visit (SUICUNE_FIRST) | main | 13 | 2 | calm | none | `light` | — |
| (buried-relic boss) | `keeper-scenes.act1.ts:MEW_FIGHT_OUTRO` | Mew, after the fight | Buried Relic boss floor, when the party fought (MEW_FIGHT_OUTRO) | main | 4 | 1 | playful | none | `light` | — |
| `act2.ho-oh` | `keeper-scenes.act2.ts:HO_OH_FIRST` | Ho-Oh on the burned tower | Mt. Faraway boss floor, when Act 2 hands it its beat (A2-1b, key scene) | main (key) | 28 | 4 | solemn; cast Raikou; enter, leave, backdrop, cameo, black | none | `staged` | — |
| `act2.celebi` | `keeper-scenes.act2.ts:CELEBI_FIRST` | Celebi | Purity Forest boss floor, when Act 2 hands it its beat (A2-1c, optional) | optional | 14 | 2 | playful | none | `light` | — |
| `act2.latias` | `keeper-scenes.act2.ts:LATIAS_FIRST` | Latias | Pitfall Valley boss floor, when Act 2 hands it its beat (A2-2b) | main | 15 | 3 | calm | none | `light` | — |
| (rascal-chase boss) | `keeper-scenes.act2.ts:TEAM_RASCAL_CHASE` | The back-lanes chase | The Back Lanes, a three-floor story run in the rain, its boss floor (story-runs.config.ts) | main | 20 | 4 | calm; cast Zangoose*, Nib*; leave×3 | none | `staged` | — |
| `act2.latios` | `keeper-scenes.act2.ts:LATIOS_FIRST` | Latios | Northern Range boss floor, when Act 2 hands it its beat (A2-2d) | main | 17 | 4 | solemn; cast Latias; graypatch wash; enter×2, leave | none | `staged` | — |
| `act2.kyogre` | `keeper-scenes.act2.ts:KYOGRE_FIRST` | Kyogre | Stormy Sea boss floor, when Act 2 hands it its beat (A2-3b) | main | 20 | 2 | calm | none | `light` | — |
| `act2.groudon` | `keeper-scenes.act2.ts:GROUDON_FIRST` | Groudon | Magma Cavern boss floor, when Act 2 hands it its beat (A2-3c) | main | 20 | 3 | loud | none | `light` | — |
| `act2.rayquaza` | `keeper-scenes.act2.ts:RAYQUAZA_FIRST` | Rayquaza | Sky Tower boss floor, when Act 2 hands it its beat (A2-3e, key scene) | main (key) | 30 | 5 | loud; cast Swablu*, Chime; leave | Chime (cast, never entered: on the map only as the Sky Tower guest ally when it came) | `staged` | — |
| `act2.jirachi-day-7` | `keeper-scenes.act2.ts:JIRACHI_WISH_CAVE` | Jirachi's bed (Jirachi, day 7) | Wish Cave boss floor, the day after day 6 and after Sky Tower (A2-4c, key scene) | main (key) | 15 | 2 | calm; no fight (pass); leave | none | `light` | — |
| `act2.uxie` | `keeper-scenes.act2.ts:UXIE_FIRST` | Uxie, knowledge | Foggy Forest boss floor, once Movements 2 to 4 are done (A2-5a, key scene) | main (key) | 15 | 3 | calm | none | `light` | — |
| `act2.mesprit` | `keeper-scenes.act2.ts:MESPRIT_FIRST` | Mesprit, emotion | Quicksand Cave boss floor, once Movements 2 to 4 are done (A2-5b, key scene) | main (key) | 17 | 2 | playful | none | `light` | next |
| `act2.azelf` | `keeper-scenes.act2.ts:AZELF_FIRST` | Azelf, willpower | Crystal Crossing boss floor, last of the three lakes (A2-5c, key scene) | main (key) | 11 | 1 | swift | none | `light` | — |
| `act3.dialga` | `keeper-scenes.act3.ts:DIALGA_FIRST` | Dialga | Temporal Tower boss floor, when Act 3 hands it its beat (A3-1b, key scene) | main (key) | 12 | 2 | loud. Since #1602: the pair face Dialga, a glyph opens their lines, a flash and a held second with no box for the tower clock, and it turns east on "toward HIM" | none | `light` | — |
| `act3.corsola-bound` | `keeper-scenes.act3.ts:CORSOLA_BOUND` | Corsola, mochi-bound | Spacial Rift floor 12, a mid-run mini-boss in the stairs' room (doc 70 §8.1, trimmable; floor-encounter.ts) | main (trimmable) | 5 | 1 | calm; played by floor-encounter.ts: the leads face it, '…' over it, a light shake, '!' over the Partner; the freed stand-in wakes (a one-shot and a glyph), faces the hero and walks off | none | ~~`dialogue-only`~~ `staged` | done (#1664) |
| `act3.palkia` | `keeper-scenes.act3.ts:PALKIA_FIRST` | Palkia | Spacial Rift boss floor, when Act 3 hands it its beat (A3-1c, key scene) | main (key) | 9 | 2 | loud | none | `light` | — |
| `act3.phione` | `keeper-scenes.act3.ts:PHIONE_FIRST` | Phione | Miracle Sea boss floor, when Act 3 hands it its beat (optional, comedy) | optional | 9 | 3 | playful | none | `light` | — |
| (skyreach-bell boss) | `keeper-scenes.act3.ts:CHIME_BELL` | Under the waystation bell | Skyreach Steps at night, a one-floor story run, its boss floor (A3-3d, key scene; story-runs.config.ts) | main (key) | 22 | 3 | solemn; leave | none | `light` | — |
| `act3.giratina` | `keeper-scenes.act3.ts:GIRATINA_FIRST` | Giratina | World Abyss boss floor (A3-4d, key scene; yveltal-question) | main (key) | 21 | 2 | solemn; backdrop | none | `light` | — |
| `act3.regigigas` | `keeper-scenes.act3.ts:REGIGIGAS_FIRST` | Regigigas | Concealed Ruins boss floor (optional; the cipher payoff) | optional | 9 | 2 | loud | none | `light` | — |
| `act3.star-dreaming` | `keeper-scenes.act3.ts:JIRACHI_DREAMING` | A star, dreaming | The Nightmare floor 6, a sleeper in the stairs' room (A3-5c, trimmable, nothing reads it; floor-encounter.ts) | main (trimmable) | 5 | 1 | calm; no fight (pass); played by floor-encounter.ts, which cuts the music and waits for a wave ("👋" over the Partner). The spec carries no staging direction | none | `light` | — |
| `act3.wingull-bound` | `keeper-scenes.act3.ts:WINGULL_BOUND` | A Wingull twin, mochi-bound | The Nightmare floor 9, a mid-run mini-boss, sleepwalking (doc 70 §8.1, trimmable; floor-encounter.ts) | main (trimmable) | 5 | 1 | calm; played by floor-encounter.ts: the leads face it, '…' over it, a light shake, '!' over the Partner; the freed stand-in wakes (a one-shot and a glyph), faces the hero and walks off | none | ~~`dialogue-only`~~ `staged` | done (#1664) |
| `act3.cresselia` | `keeper-scenes.act3.ts:CRESSELIA_FIRST` | Cresselia | The Nightmare boss floor (A3-5a) | main | 7 | 1 | calm | none | `light` | — |
| `act3.pachirisu-bound` | `keeper-scenes.act3.ts:PACHIRISU_BOUND` | Pachirisu, mochi-bound | Dark Crater floor 14, a mid-run mini-boss (doc 70 §8.1, trimmable; floor-encounter.ts) | main (trimmable) | 5 | 1 | calm; played by floor-encounter.ts: the leads face it, '…' over it, a light shake, '!' over the Partner; the freed stand-in wakes (a one-shot and a glyph), faces the hero and walks off | none | ~~`dialogue-only`~~ `staged` | done (#1664) |
| `act3.darkrai` | `keeper-scenes.act3.ts:DARKRAI_FIRST` | Darkrai | Dark Crater boss floor (A3-5b, key scene; darkrai-verdict) | main (key) | 14 | 3 | solemn. Since #1602: the pair face Darkrai and a glyph opens their lines; Darkrai drifts at the Partner on its threat, the hero steps between them, and it looks away on the town in the hills | none | ~~`light`~~ `staged` | #1602 |
| `act3.arceus` | `keeper-scenes.act3.ts:ARCEUS_FIRST` | Arceus | Hidden Land boss floor (A3-6a, key scene; Vow 2) | main (key) | 17 | 3 | calm. Since #1602: the pair face Arceus and a glyph opens their lines; Arceus steps two tiles forward to ask the Second Vow and turns to the Partner on "There." | none | ~~`light`~~ `staged` | #1602 |
| `act3.shaymin` | `keeper-scenes.act3.ts:SHAYMIN_FIRST` | Shaymin | Sky Peak Summit boss floor (optional) | optional | 8 | 2 | playful | none | `light` | — |
| `act3.reshiram` | `keeper-scenes.act3.ts:RESHIRAM_FIRST` | Reshiram | Wyvern Hill boss floor, if it is the first door taken (A3-7b) | main | 8 | 1 | solemn | none | `light` | — |
| `act3.zekrom` | `keeper-scenes.act3.ts:ZEKROM_FIRST` | Zekrom | Far Amp Plains boss floor, if it is the first door taken (A3-7b) | main | 6 | 1 | loud | none | `light` | — |
| `act3.kyurem` | `keeper-scenes.act3.ts:KYUREM_FIRST` | Kyurem | Vast Ice Mountain boss floor (A3-7d, key scene) | main (key) | 9 | 1 | solemn | none | `light` | — |
| `act4.calyrex` | `keeper-scenes.act4.ts:CALYREX_FIRST` | Calyrex: the steeds, the meal, the crossing | Apple Woods boss floor, when Act 4 hands it its beat (A4-1b, key scene, personal) | main (key) | 59 | 5 | calm; cast Glastrier*, Spectrier*; prop, prompt, black×2, pause | none | `light` | next |
| `act4.enamorus` | `keeper-scenes.act4.ts:ENAMORUS_FIRST` | Enamorus | Tiny Meadow boss floor, when Act 4 hands it its beat (A4-1d, optional) | optional | 10 | 2 | playful | none | `light` | — |
| `act4.okidogi` | `keeper-scenes.act4.ts:OKIDOGI_FIRST` | Okidogi | Rock Path boss floor (A4-2b, key scene) | main (key) | 18 | 3 | loud; prop | none | `light` | — |
| `act4.munkidori` | `keeper-scenes.act4.ts:MUNKIDORI_FIRST` | Munkidori | Side Path boss floor (A4-2c, key scene) | main (key) | 16 | 3 | swift; prop | none | `light` | — |
| `act4.fezandipiti` | `keeper-scenes.act4.ts:FEZANDIPITI_FIRST` | Fezandipiti | Forest Path boss floor (A4-2d, key scene) | main (key) | 14 | 2 | playful; prop | none | `light` | — |
| `act4.ogerpon` | `keeper-scenes.act4.ts:OGERPON_FIRST` | Ogerpon | Uproar Forest boss floor (A4-3a, key scene) | main (key) | 18 | 3 | unseen; prop | none | `light` | — |
| `act4.terapagos` | `keeper-scenes.act4.ts:TERAPAGOS_FIRST` | Terapagos | Crystal Cave Depths boss floor (A4-3b, optional) | optional | 8 | 1 | calm; prop | none | `light` | — |
| `act4.mouth` | `keeper-scenes.act4.ts:DARKRAI_MOUTH` | The mouth | Silent Chasm B1F, a story floor encounter (A4-5a, key scene) | main (key) | 4 | 1 | calm; played by floor-encounter.ts. Since 2026-11-21: the leads face Darkrai, it turns to the hero, a Pose and a '…' (concede) or a light shake and the Partner's '…' (condemn) | none | ~~`dialogue-only`~~ `light` | done (#1663) |
| `act4.lost-and-found` | `keeper-scenes.act4.ts:CHIME_LOST_AND_FOUND` | The Lost and Found | Silent Chasm B20F, the descent's halfway floor, a story floor encounter (A4-5b, trimmable) | main (trimmable) | 6 | 2 | calm; played by floor-encounter.ts. Since 2026-11-21: Chime counts facing away (two '…' and a Nod), the Partner turns to it with '!', Chime turns to the Partner for its last line | none | ~~`dialogue-only`~~ `light` | done (#1663) |
| `act4.pecharunt` | `keeper-scenes.act4.ts:PECHARUNT_FIRST` | Pecharunt: the hoard, the unbinding, the farewell, the credits | Silent Chasm B40F, the descent's Keeper (A4-5c to A4-6a, key scenes) | main (key) | 81 | 9 | playful; cast Okidogi, Munkidori, Fezandipiti, Uxie, Mesprit, Azelf; enter×9, music×5, black×2, prompt, white, sfx, pause, backdrop | none | `staged` | — |

## Doc comments that promise staging the code doesn't do

The four this audit was asked to check:

- **Two seats** (`act4.two-seats`):
  - **The promise:** `town/scenes/hub-world/act4-square-cutscenes.ts:348` says
    "A4-0a: Tyranitar on the stone, the map, the margin note, the road on the
    Gate", and the file header (`:14`) says "Tyranitar on the crossroads stone".
  - **The code:** `playTwoSeats` (`:349`) says five blocks and restores the
    camera. Nothing is placed on the stone (`SQUARE_JIRACHI_STONE`), and
    Tyranitar speaks with no sprite.
  - The header does admit that "the stone has no staged Tyranitar yet", but the
    function's own comment does not.
  - **Since #1616 (CS-3)** Tyranitar sits on the stone.
- **The grief talk** (`act3.grief-talk`):
  - **The promise:** `town/scenes/hub-world/act3-north-cutscenes.ts:226` says
    "A3-4e: two sitting, backs to the camera, at night".
  - **The code:** `playGriefTalk` lays a night tint and says the lines. Nobody
    is spawned, nobody sits, and the camera does not move.
  - **Since #1612 (CS-6)** the pair sit on the hill with their backs to the
    camera.
- **Charizard goes** (`act3.charizard-goes`):
  - **The promise:** `act3-north-cutscenes.ts:261` says "A3-7c: dawn at the
    camp. Charizard reads the dragon in one line, and goes."
  - **The code:** `playCharizardGoes` lays a dawn tint over the square, not the
    camp. There is no Observatory painting (A3-7a has one), and Charizard
    never appears or leaves. Charizard, Alakazam and Tyranitar all speak off
    stage.
  - **Since #1612 and #1622 (CS-2)** it is told over the observatory painting,
    with the three pinned on it and Charizard flying off.
- **The Long Walk** (`act3.long-walk`):
  - **The promise:** `town/scenes/hub-world/act3-square-cutscenes.ts:504` says
    "the next dusk, up the pilgrims' stair to the Skyreach waystation, told over
    the square in an evening grade".
  - **The code:** the grade is there, but there is no stair, no waystation
    painting, and no Chime, Bronzong or Noctowl on the map. "Chime chimes twice
    taking the bell (the clue on screen at the betrayal)" is a line, not
    something on screen.
  - **Since #1661** the square hands the scene off to the Skyreach Steps map,
    where the pair climb the real stair and Chime chimes twice on screen. The
    "told over the square" comments are gone from `act3-square-cutscenes.ts`
    and `act3.campaign.ts`. The three narrations that described it are out
    of the scene, and their rows are out of the packs.

Others found on the way:

- **The Lantern Festival (A2-4b)** (`town/scenes/district/act2-festival-cutscene.ts:9-16`):
  - The comment says "Jirachi floats a blank one", but no Jirachi is on the
    pond.
  - It says "Celebi, if met, watches from the edge of the pond", but Celebi's
    block is narration.
  - It says "the crowd on the pier says one line each", but there is no crowd
    on the pier: 14 of the 17 speakers have no sprite on the Landing.
- **The Soul Dew** (`town/scenes/district/act3-soul-dew-cutscene.ts:5-10`): the
  comment says "Latias is at her table … Latios in the chair … the siblings
  arrive together". The code pans to the café door and sparkles. The context
  has no `stage`.
- **The Saltlight epilogue** (`town/scenes/district/act2-saltlight-epilogue.ts:16-17`,
  `:69`): the comment says "this time it stays up while the painting lifts".
  The second flare fades out fully before the next line, so it has gone before
  the lift.
- **The bell vignette** (`town/scenes/hub-world/vignette-bell-cutscene.ts:134`):
  the comment says "Seated pair, facing down toward town, backs mostly to
  camera". The pair are standing Idle/Walk sprites facing down, which is toward
  the camera.
- **Jirachi's Week, day 6** (`town/scenes/hub-world/jirachi-week-cutscene.ts:75`,
  `:570`): the comment says the Partner "sits on the stone's rim". The sprite
  is moved there with no sit pose.
- **The pond** (`town/scenes/hub-world/pond-cutscene.ts:66`): the comment says
  "surface, three exchanges, settle back into the mud". Whiscash appears under a
  flash and is removed at once. The pond keeper also stays visible beside the
  staged twin, the same as Munchlax at the yard (`yard-opening-cutscene.ts:132`).
- **The yard** (`yard-opening-cutscene.ts:95`): the comment says "Bidoof is
  already mid-game". He is placed and given a "!".
- **The plot grant** (`town/scenes/hub-world/plot-cutscene.ts:32`): the comment
  says "pan, one exchange, pan back". There is no pan back: `restoreCamera`
  snaps to follow.
- **Mewtwo** (`dungeon/scenes/mewtwo-cutscene.ts:16-17`): the comment says "the
  camera holds a breath too long in silence". It is a 1.2s `director.wait`, and
  the camera does not move.
- **Jirachi as a guest** (`dungeon/scenes/story-guests.ts:19-21`): the comment
  says "a sleepy guest that wakes once a floor to heal". The heal is HP and a
  log line, with no sleep or wake. Since 2026-11-21 it sleeps through its
  joining and the first heal wakes it with a sparkle; later heals are still
  HP and a log line.
- **The mochi-bound** (`dungeon/scenes/keeper-scenes.act3.ts:490`): the comment
  said "a faint chain, a fight, a heal, home". There was no chain and no heal
  effect. Fixed 2026-11-21: the scenes are staged and the comment says what
  is (the chain and the berry stay the narrator's words).
- **The mouth and the Lost and Found** (`keeper-scenes.act4.ts:586`, `:606`):
  see above. `floor-encounter.ts` could not stage either. Corrected
  2026-11-21: both are staged, and their doc comments now say what plays
  (the dark, the lamps and the shelves are still told, since a floor shows
  no tint or prop).

## Filed: the child tickets

The audit proposes one ticket for each long or prominent `dialogue-only` or
`tint-only` scene that the existing staging kits can carry. Each ticket uses
the square's `CutsceneStage` and `CutsceneDirector` through
`Act2SquareContext`, or the Landing's context once it has a `stage`. None needs
new art.

The tickets are filed as `FLEET_TICKET` blocks in this audit job's final
message. They are repeated here so the audit stays the record. `depends_on`
numbers refer to the order below. Tickets that edit the same scene file are
chained so that two runs never edit it at once.

All ten have landed (reconciled 2026-11-21; the PRs are in the table under
"Reconciled 2026-11-21: the ten filed scenes" below). The seventeen scenes
left after them were filed later, as #4576's tickets, and landed too (see
"Reconciled 2026-11-21: the seventeen after them").

| ticket | scene | lines | what to stage | depends on |
|---|---|---|---|---|
| CS-1 | `act4.walk`, the walk to the gate | 19 | The townsfolk who speak lined along the route, the hero and the Partner walking to the gate, and a stop at the Old Well for the ember line | — |
| CS-2 | `act3.charizard-goes` | 15 | The camp at dawn: the observatory painting with Team Alakazam pinned on it and Charizard flown off it | — |
| CS-3 | `act4.two-seats` | 13 | Tyranitar on the crossroads stone, Starly (a square townsfolk) turned to it, and the Partner spawned beside the hero | CS-1 |
| CS-4 | `act2.old-well` | 11 | The Partner placed on the well rim, the hero walking to it, and the camera holding on the bell | — |
| CS-5 | `act3.worst-oath` | 11 | Team Rascal (Sableye, Zangoose, Nib, Magnemite) spawned at the guild desk in front of Ampharos | CS-2 |
| CS-6 | `act3.grief-talk` | 11 | The hero and the Partner placed facing up (backs to the camera), seated where the sprite has a sit or laying pose | CS-5 |
| CS-7 | `act4.hold-it` | 9 | The Partner spawned beside the hero, with a hand-off beat | CS-3 |
| CS-8 | `act2.jirachi-day-4`, the Lantern Festival | 29 | A `stage` on the Landing's context, the crowd stood along the pier, Jirachi and the Partner floating their lanterns, and Celebi at the pond's edge when met | — |
| CS-9 | `act4.festival`, the second festival | 34 | The same crowd staging for its cast (Bidoof, Sableye, Ogerpon, Celebi, Ampharos, the Partner) | CS-8 |
| CS-10 | `square.post-intro`, the Trade Post | 6 | Played through `runStoryScene` (input lock, camera), a pan to Pelipper and one emote | CS-9 |

```
FLEET_TICKET_BEGIN
CS-1 Stage the walk to the gate (act4.walk)
touches: apps/pmd-online/src/app/features/town/scenes/hub-world/act4-square-cutscenes.ts, apps/pmd-online/src/app/features/town/scenes/hub-world/act4-square-cutscenes.spec.ts, apps/pmd-online/src/app/features/town/scenes/hub-world/hub-world.scene.ts
apps: pmd-online
A4-4b plays 19 lines from 13 speakers with nothing on the map (`playWalk`, docs/audit/2026-11-20-cutscene-staging.md). Stage it with the square's `CutsceneStage`/`CutsceneDirector` (`Act2SquareContext`): spawn the Partner beside the hero; spawn each speaker with no sprite in the square (Whiscash, Magnemite, Munchlax, Pelipper, Manaphy, Wobbuffet, and Sentret and Smeargle when their townsfolk spots are empty) along the route to the gate, the station NPCs reacting where they stand; walk the hero and the Partner to the gate block by block, past the Old Well for the `ember` block (`OLD_WELL_POINT`). Under reduced motion, place them without walks. Declare animations through `CUTSCENE_WALK_ANIMATIONS` and pass the new dex numbers to `playAct2Square`. A new spec drives `playWalk` with a fake stage and asserts the spawns, the walk order and that `stage.destroyAll` runs in `finally`. Acceptance: pmd-online lint, typecheck, test:dir src/app/features/town/scenes/hub-world, the full unit suite.
FLEET_TICKET_END
```

```
FLEET_TICKET_BEGIN
CS-2 Stage Charizard goes at the camp (act3.charizard-goes)
touches: apps/pmd-online/src/app/features/town/scenes/hub-world/act3-north-cutscenes.ts, apps/pmd-online/src/app/features/town/scenes/hub-world/act3-north-cutscenes.spec.ts
apps: pmd-online
`playCharizardGoes` promises "dawn at the camp" (act3-north-cutscenes.ts:261) and plays 15 lines under a dawn tint over the square, with Charizard, Alakazam and Tyranitar off stage (docs/audit/2026-11-20-cutscene-staging.md). Tell it over the `observatory` painting (A3-7a's camp) with a dawn flare. Pin Alakazam, Charizard and Tyranitar on it with `placeStoryActor`, as `playClash` does. On the `gone` block, move Charizard off the top of the painting (`HeldBlack.moveTo`). Under reduced motion, no flare and no move. A spec asserts the backdrop key, the three placements, Charizard's exit on `gone` and the lift. Acceptance: pmd-online lint, typecheck, test:dir src/app/features/town/scenes/hub-world, the full unit suite.
FLEET_TICKET_END
```

```
FLEET_TICKET_BEGIN
CS-3 Stage Two seats on the crossroads stone (act4.two-seats)
touches: apps/pmd-online/src/app/features/town/scenes/hub-world/act4-square-cutscenes.ts, apps/pmd-online/src/app/features/town/scenes/hub-world/act4-square-cutscenes.spec.ts, apps/pmd-online/src/app/features/town/scenes/hub-world/hub-world.scene.ts
apps: pmd-online
depends_on: 1
`playTwoSeats` promises "Tyranitar on the stone" (act4-square-cutscenes.ts:348) and says 13 lines with nothing placed (docs/audit/2026-11-20-cutscene-staging.md). Pan to `SQUARE_JIRACHI_STONE`. Spawn Tyranitar seated on it, using the stone point Jirachi's Week uses. Spawn the Partner beside the hero and walk the pair to the stone. Turn Tyranitar to the hero on the `map` block, and away on `margin`. Keep the doc 71 §3 trim: Tyranitar stays on the stone at the end. Update the file header's "no staged Tyranitar yet". A spec asserts the spawns at the stone, the pan and the cleanup. Acceptance: pmd-online lint, typecheck, test:dir src/app/features/town/scenes/hub-world, the full unit suite.
FLEET_TICKET_END
```

```
FLEET_TICKET_BEGIN
CS-4 Stage the old well: the Partner on the rim (act2.old-well)
touches: apps/pmd-online/src/app/features/town/scenes/hub-world/act2-well-cutscene.ts, apps/pmd-online/src/app/features/town/scenes/hub-world/square-old-well.spec.ts
apps: pmd-online
Act 2's finale (`playOldWell`, 11 lines) pans to the well under a night tint and stages nobody; the narrator puts the Partner on the rim (docs/audit/2026-11-20-cutscene-staging.md). Spawn the Partner on the well's rim at `OLD_WELL_POINT`, seated where the sprite has a Sit or Laying pose (the sprite-animation-sets fallbacks), and walk the hero to it before the `open` block. Give the Partner a turn toward the hero on the `well-reply` choice. Keep the 1.4s hold on the bell. Under reduced motion, place them without walks. Extend square-old-well.spec.ts to assert the spawn, the walk and the cleanup. Acceptance: pmd-online lint, typecheck, test:dir src/app/features/town/scenes/hub-world, the full unit suite.
FLEET_TICKET_END
```

```
FLEET_TICKET_BEGIN
CS-5 Stage Team Rascal at the guild desk (act3.worst-oath)
touches: apps/pmd-online/src/app/features/town/scenes/hub-world/act3-north-cutscenes.ts, apps/pmd-online/src/app/features/town/scenes/hub-world/act3-north-cutscenes.spec.ts, apps/pmd-online/src/app/features/town/scenes/hub-world/hub-world.scene.ts
apps: pmd-online
depends_on: 2
`playWorstOath` (11 lines) is boxes only, and Sableye, Nib and Magnemite speak with no sprite. Zangoose is at the party post, not the desk (docs/audit/2026-11-20-cutscene-staging.md). Spawn Sableye, Zangoose, Nib (air footing) and Magnemite in front of the guild desk (`stationNpcAt('guild')`) facing Ampharos. Hide the post's Zangoose station NPC for the scene and restore it in `finally`, as `playEmptyPost` does. Add one emote per block, and an "!" over Ampharos on `words`. The guild station plays it through `openGuildStation`, so pass the animations and dex numbers there. A spec asserts the spawns, the post NPC hidden and restored, and the cleanup. Acceptance: pmd-online lint, typecheck, test:dir src/app/features/town/scenes/hub-world, the full unit suite.
FLEET_TICKET_END
```

```
FLEET_TICKET_BEGIN
CS-6 Stage the grief talk: two sitting, backs to the camera (act3.grief-talk)
touches: apps/pmd-online/src/app/features/town/scenes/hub-world/act3-north-cutscenes.ts, apps/pmd-online/src/app/features/town/scenes/hub-world/act3-north-cutscenes.spec.ts
apps: pmd-online
depends_on: 5
`playGriefTalk` promises "two sitting, backs to the camera, at night" (act3-north-cutscenes.ts:226) and lays only a night tint (docs/audit/2026-11-20-cutscene-staging.md). Hide the player sprite and spawn the hero and the Partner side by side facing up (away from the camera) at a quiet square point such as the plaza's edge by the Old Well. Use a Sit or Laying pose where the species has one, else Idle. Hold the camera on them and play the night theme. Under reduced motion, nothing moves. Restore the player sprite in `finally`. A spec asserts the facing, the hidden and restored player, and the cleanup. Acceptance: pmd-online lint, typecheck, test:dir src/app/features/town/scenes/hub-world, the full unit suite.
FLEET_TICKET_END
```

```
FLEET_TICKET_BEGIN
CS-7 Stage Hold it for me (act4.hold-it)
touches: apps/pmd-online/src/app/features/town/scenes/hub-world/act4-square-cutscenes.ts, apps/pmd-online/src/app/features/town/scenes/hub-world/act4-square-cutscenes.spec.ts
apps: pmd-online
depends_on: 3
`playHoldIt` (9 lines, a key scene) is a night tint and the night theme with the Partner off stage (docs/audit/2026-11-20-cutscene-staging.md). Spawn the Partner beside the hero. Turn the pair to each other on `talk`, and have the Partner step to the hero for the hand-off, with a "…" before it and a "♪" after. Under reduced motion, place it without the step. A spec asserts the spawn, the facing and the cleanup. Acceptance: pmd-online lint, typecheck, test:dir src/app/features/town/scenes/hub-world, the full unit suite.
FLEET_TICKET_END
```

```
FLEET_TICKET_BEGIN
CS-8 Stage the Lantern Festival's crowd on the pier (act2.jirachi-day-4)
touches: apps/pmd-online/src/app/features/town/scenes/district/act2-festival-cutscene.ts, apps/pmd-online/src/app/features/town/scenes/district/act2-landing-cutscenes.ts, apps/pmd-online/src/app/features/town/scenes/district/landing.scene.ts, apps/pmd-online/src/app/features/town/scenes/district/act2-festival-cutscene.spec.ts
apps: pmd-online
A2-4b, a key scene, plays 29 lines from 17 speakers under a night tint with lanterns, and 14 of the speakers have no sprite on the Landing (docs/audit/2026-11-20-cutscene-staging.md). Add `stage` and `director` to `Act2LandingContext`. The district host's `runStoryScene` already builds both, so this is wiring. Stand the crowd along the pond pier, by a fixed lattice (no Math.random), before the `crowd` block, each speaker facing the water. Spawn Jirachi and the Partner at the pier's end for their lanterns, floated from their own positions (`floatLanterns`). When Celebi has been met, put it at the pond's edge, fading out before the last block. Keep the doc comment true (act2-festival-cutscene.ts:9-16). A spec drives `playLanternFestival` with a fake stage and asserts the spawns, the lantern origins and the cleanup. Acceptance: pmd-online lint, typecheck, test:dir src/app/features/town/scenes/district, the full unit suite.
FLEET_TICKET_END
```

```
FLEET_TICKET_BEGIN
CS-9 Stage the second Lantern Festival (act4.festival)
touches: apps/pmd-online/src/app/features/town/scenes/district/act4-festival-cutscene.ts, apps/pmd-online/src/app/features/town/scenes/district/landing.scene.ts, apps/pmd-online/src/app/features/town/scenes/district/act4-festival-cutscene.spec.ts
apps: pmd-online
depends_on: 8
A4-4a, a key scene, plays 34 lines under a night tint and 14 lanterns, with Bidoof, Sableye, Ogerpon, Celebi, Ampharos and the Partner off stage (docs/audit/2026-11-20-cutscene-staging.md). On CS-8's `stage` on the Landing's context, stand that cast on the pier by the same lattice. Float the hero's and the Partner's lanterns from their own positions. Give each speaker one emote where its block opens. A spec asserts the spawns and the cleanup. Acceptance: pmd-online lint, typecheck, test:dir src/app/features/town/scenes/district, the full unit suite.
FLEET_TICKET_END
```

```
FLEET_TICKET_BEGIN
CS-10 Play the Trade Post intro as a scene (square.post-intro)
touches: apps/pmd-online/src/app/features/town/scenes/district/landing.scene.ts, apps/pmd-online/src/app/features/town/scenes/district/district-story-moments.spec.ts
apps: pmd-online
depends_on: 9
`LandingScene.openTradePost` says Pelipper's 6-line introduction outside `runStoryScene`, so the input is not locked and the camera does not move (docs/audit/2026-11-20-cutscene-staging.md). Play it through `runStoryScene`. Pan to Pelipper's counter, give an "!" over Pelipper and a mail sfx, and restore the camera before the Trade Post dialog opens. The beat (`square.post-intro`) is still recorded where it is now. Extend district-story-moments.spec.ts to assert the scene runs inside `runStoryScene` and records its beat once. Acceptance: pmd-online lint, typecheck, test:dir src/app/features/town/scenes/district, the full unit suite.
FLEET_TICKET_END
```

## Next

These scenes are worth staging next. Each is held back from this batch for the
reason given:

- **`act2.epilogue.kecleon-dinner`** (11 lines, `light`). It is the Act 2
  epilogue's first scene, and the brothers' shared table is the point of it.
  It needs a table prop and both Kecleon walking to it. The dinner promises a
  meal that the code doesn't show.
- **`epilogue.post`** (17 lines, `light`). Chime's return to the post is
  currently a station swap between two boxes. It needs Chime flying in and
  Zangoose stepping aside. It edits `act4-square-cutscenes.ts`, so it should
  come after CS-7 (which landed in #1616).
- **`act4.calyrex`** (59 lines, 47 shortest, `light`). It is the second-longest
  Keeper scene; the planning run counted 51. The runner work it waited for
  landed in #1593, and a cast member can walk, turn, emote and pose on a line
  now. So the steeds and the meal need only directions in the spec, as #1602
  wrote for Arceus and Darkrai.
- **`ZAPDOS_FIRST`** (20 lines, 17 shortest) and **`MESPRIT_FIRST`** (17 lines,
  16 shortest). These are the longest flat lone-Keeper scenes on the main path.
  Kyogre and Groudon are as long only on the path where they ask
  `shore-side`. Like Calyrex, they now need only directions in the spec.
- **The two square re-asks** (`act2.rascal-chase`, `act3.chime`, `light`).
  They are two lines each, and the Partner is placed and turns. The camera
  never moves and the walk is a single 16px step, which is enough for a
  choice box. They are listed only so that nobody counts them as unstaged.
- **The Mew quiz** (`mew-encounter.ts:playMewIntro`, 29 lines, `light`). Up to
  three questions are asked with Mew standing still. Mew's emote on a right or
  wrong answer, and a hop, are the obvious adds.
- **`act3.offer`, the Hour Before** (32 lines, `backdrop`). This is the longest
  square scene, told over the door-of-dusk painting with no sprite on it. Dialga
  and Palkia pinned on the painting (`placeStoryActor`, as the Clash does) would
  put the scene's two speakers on screen.

## Reconciled 2026-11-21: the ten filed scenes

The bar a scene had to meet: every speaker who has a box is on stage, they
move or emote on cue, and the camera works around them (a pan, a cut or a
fade to the set). A tint alone does not count. That is `staged` above, read
with one allowance. Three scenes are people standing or sitting: the worst
oath, the grief talk and Hold it. They count as staged without a walk,
because their whole speaking cast is spawned and turns or emotes on cue. On
the original wording (the actors walk, fly or move on a painting) those
three would be `light`, and the square would read 17 `staged` and 8 `light`.

Each scene was read in its play function. Its `// stage-audit:` marker names
the spec that holds the cast to every square's (or the Landing's) ground and
asserts the staging. The four specs for the brief's five scenes were run on
this tree: 62 tests, all green.

| ticket | scene | at the audit | today | landed in | spec (`stage-audit`) |
|---|---|---|---|---|---|
| CS-1 | `act4.walk`, the walk to the gate | `dialogue-only` | `staged` | #1613 | `act4-walk-cutscene.spec.ts` |
| CS-2 | `act3.charizard-goes` | `tint-only` | `staged` | #1612, #1622 | `charizard-goes-cutscene.spec.ts` |
| CS-3 | `act4.two-seats` | `dialogue-only` | `staged` | #1616 | `act4-stone-hill-cutscene.spec.ts` |
| CS-4 | `act2.old-well` | `tint-only` | `staged` | #1614 | `square-old-well.spec.ts` |
| CS-5 | `act3.worst-oath` | `dialogue-only` | `staged` | #1627 | `worst-oath-cutscene.spec.ts` |
| CS-6 | `act3.grief-talk` | `tint-only` | `staged` | #1612 | `grief-talk-cutscene.spec.ts` |
| CS-7 | `act4.hold-it` | `tint-only` | `staged` | #1616 | `act4-stone-hill-cutscene.spec.ts` |
| CS-8 | `act2.jirachi-day-4` | `tint-only` | `staged` | #1605, #1618 | `act2-festival-cutscene.spec.ts`, `landing-cutscene-ground.spec.ts` |
| CS-9 | `act4.festival` | `tint-only` | `staged` | #1610, #1623 | `act4-festival-cutscene.spec.ts`, `landing-cutscene-ground.spec.ts` |
| CS-10 | `square.post-intro` | `dialogue-only` | `light` | #1626 | `district-story-moments.spec.ts` |

- **Hold it for me** (`act4.hold-it`) is staged in code, not only in a PR
  title. `playHoldIt` fades to the hill under the night grade, spawns the
  pair sitting with their backs to the camera, turns the Partner to the hero
  on "Hold it for me", ends on a ♪ and fades back. It is not the hand-off
  CS-7 sketched (the Partner stepping to the hero, a "…" before), but it puts
  both speakers on stage with a turn, an emote and its own camera, which is
  the bar.
- **The text was not cut** in any of the brief's five scenes; each PR says
  "no text changes". A2-4b is the one whose boxes changed (#1605).
- **Still unstaged from the old top twelve:** `act3.long-walk` (`tint-only`,
  on the Next list: it wants a Skyreach-stair painting). The tutorial coach,
  `dialogue-only` here, was staged right after this reconciliation (`light`,
  `tutorial-tip-staging.ts`). Both are staged now: see the next section.

## Reconciled 2026-11-21: the seventeen after them

#4576 staged the seventeen scenes the first reconciliation left `dialogue-only`
or `tint-only`, one PR each. Its tickets 1 and 3 to 10 were the scenes.
Ticket 2 (#1660) was the floor-encounter runner, which the five Keeper specs
needed first. Read against `1d6b64f0e`: no story scene is `dialogue-only` or
`tint-only` now.

Each scene was read in its play function or spec. The line and speaker
counts are the walker's (see "Re-measuring"), run on this tree. Every count
is the audit's except three:

- the Long Walk, 12 boxes where it had 15;
- the two re-asks, 2 where they had 3. In a party the company line takes the
  ask's place, and the catalog now says so.

The stage-audit specs of the seventeen, with the floor executor's and the
square's story-moment specs, were run here: 14 files, 320 tests, all green.

| scene | at the audit | today | landed in | spec |
|---|---|---|---|---|
| `act3.long-walk`, the Long Walk | `tint-only` | `staged` | #1661 | `region/skyreach-long-walk-cutscene.spec.ts` |
| `act3.epilogue.charizard-letter` | `dialogue-only` | `staged` | #1658 | `act3-epilogue-cutscene.spec.ts` |
| `act3.epilogue.charter` | `dialogue-only` | `staged` | #1658 | `act3-epilogue-cutscene.spec.ts` |
| `epilogue.well` | `tint-only` | `staged` | #1659 | `square-old-well.spec.ts` |
| `act4.mouth` | `dialogue-only` | `light` | #1663 | `keeper-scenes.act4.spec.ts` |
| `act4.lost-and-found` | `dialogue-only` | `light` | #1663 | `keeper-scenes.act4.spec.ts` |
| `act3.corsola-bound`, `act3.wingull-bound`, `act3.pachirisu-bound` | `dialogue-only` | `staged` | #1664 | `keeper-scenes.act3.spec.ts`, `floor-encounter.spec.ts` |
| `act1.tutorial`, the coach's tips | `dialogue-only` | `light` | #1665 | `tutorial-coach.spec.ts`, `tutorial-floor-wiring.spec.ts` |
| `act2.rascal-chase`, `act3.chime`, the re-asks | `dialogue-only` | `light` | #1666 | `square-reask-cutscene.spec.ts` |
| `square.chat-intro`, the Quick Chat badge | `dialogue-only` | `light` | #1667 | `chat-intro-cutscene.spec.ts` |
| the plea, with a party in town | `dialogue-only` | `staged` | #1667 | `tutorial-party-plea-cutscene.spec.ts` |
| the three story guests' joins (Chime twice, Jirachi) | `dialogue-only` | `light` | #1668 | `story-guests.spec.ts` |

The runner ticket, #1660, staged nothing by itself: it let a floor
encounter play the runner's staging directions (`floor-staging.ts`).

- **The Long Walk plays on the Skyreach Steps map now.** The square no longer
  tells it. At the first entry at or after the dusk it fades and hands off to
  `SkyreachStepsScene` (`long-walk-handoff.ts`). The waystation plays the
  scene on the real stair and records the beat only when it was told to the
  end. That is why its row moved from the square's table to the second one,
  and why the doc comment's promise ("up the pilgrims' stair to the Skyreach
  waystation") is kept. The audit's "honest fix" was a stair painting, which
  would have been new art. The walkable set already existed, so no painting
  was needed. Three narrator lines only said what is now on screen. They
  left the scene in #1661, and their en.json rows left in this
  reconciliation: `story.act3.long-walk.open.1`, `.chime.0` and `.hand.1`.
- **Why the chat intro is `light`.** Nobody is spawned and nobody walks.
  Ampharos is the desk's own keeper, standing where the station puts him.
  The scene pans to him, turns the hero to him, plays the badge sound and
  pops an "!" over him, then pans home. By the Method's rule that is a pan,
  an sfx and an emote over a standing NPC, which is `light`. It is the same
  as CS-10's Pelipper at the Trade Post. Spawning a second Ampharos to walk
  him would have been the two-Whiscash fault the audit found at the pond. A
  one-line hand-off needs nothing more.
- **The re-asks are `light` too.** The Partner is spawned beside the walker,
  the two turn to each other, and a glyph follows the answer. A "go" adds one
  16px step, and the camera stays on the walker. That is a placed sprite and
  an emote, not a scene the camera works around.
- **The letter counts as `staged` under the allowance** the first
  reconciliation made for people standing or sitting. Its pair stand at the
  board, the camera pans to it, and the Partner turns to the hero with a "…"
  before the P.S. It has no speaking cast (the narrator reads the letter),
  and nobody walks. So on the original wording it is `light`, as the worst
  oath, the grief talk and Hold it would be. On that wording the square
  reads 20 `staged` and 12 `light`.
- **The guests and the Keeper scenes render on their own** in the Script
  tab. Their stage directions are converted from the specs and the guest
  definitions (`keeperSceneEntries`, the guest beats), so a direction
  #1663, #1664 or #1668 added shows up there without a hand-written note.
  The catalog's hand-written notes and `where` text for the eight town
  scenes were rewritten here to say what plays: the Long Walk at the
  waystation, the letter, the charter, both re-asks, the well, the chat
  intro and the plea.
- **Lines shortened where the staging shows them.** Three English lines
  told what the scene now shows, so the shown part was cut:
  - `story.act3.long-walk.1` loses "(not looking at you)". The Partner faces
    up the stair until its last count line.
  - `story.act4.well.open.1` loses "Dusk." and "Ho-Oh lands on the rim and
    looks at it". The grade is up, and Ho-Oh hovers over the bell looking
    at it. The line said it landed, which it does not.
  - `story.act4.well.close.1` loses "Ho-Oh flies home". Ho-Oh has flown off
    the top of the frame before the line.

  The es and ja packs carry no Act 3 or Act 4 story rows, so nothing went
  stale there, and the translation manifest only lost the three removed
  keys. The narrator lines of the letter and the charter were kept. Each one
  says something the staging does not show: the claw-writing, the OVERDUE
  stamp, the 1,000 Poké the team lacks. No tutorial tip was touched.
- **Outside the seventeen.** #1602, on 2026-11-20 and so before the first
  reconciliation but not read by it, staged Arceus, Darkrai and Dialga with
  the runner's directions. Their rows and the flat counts are updated above:
  Arceus and Darkrai are `staged`, and Dialga stays `light`.

## Figures re-verified against the planning run

| figure | planning run | measured here |
|---|---|---|
| square scenes | 45 | 48, plus 4 board notices. This counts Act 1's square scenes and Jirachi's Week days 1, 2, 3, 5 and 6 with Acts 2 to 4 |
| square `dialogue-only` or `tint-only` | ~15 | 15 (9 `dialogue-only`, 6 `tint-only`) |
| `act4.walk` | 19 | 19 |
| `act3.long-walk` | 15 | 15 |
| `act3.charizard-goes` | 14 | 15 |
| `act4.two-seats` | 13 | 13 |
| `epilogue.post` | 13 | 17 (the `chime-post` prompt and its longest reply). It is `light`, not `dialogue-only`: the post swaps keepers mid-scene |
| `act2.old-well` | 11 | 11 |
| `act3.worst-oath` | 11 | 11 |
| `act3.grief-talk` | 10 | 11 (the `yveltal-question` deny or silent line) |
| `act4.hold-it` | 9 | 9 |
| A2-4b festival | 29 lines, 19 speakers, tint-only | 29 lines, 17 speakers (18 with the narrator). Night tint, the night theme and 10 lanterns; no actor |
| A4-4a festival | 30 lines, tint-only | 34 lines, 8 speakers. Night tint, the night theme and 14 lanterns; no actor |
| Trade Post intro | dialogue-only | `dialogue-only`, 6 lines, and outside `runStoryScene` |
| lone-Keeper family | flat | flat: 24 story-beat firsts and every revisit and off-story spec (134 of 154) |
| Zapdos | 18 | 20 (17 shortest) |
| Arceus | 16 | 17 |
| Mesprit | 16 | 17 (16 shortest) |
| Kyogre | 16 | 20 (11 shortest: `shore-side` is asked only by the first of the pair) |
| Groudon | 16 | 20 (9 shortest) |
| Calyrex | 51 | 59 (47 shortest) |

## Re-measuring

The line and speaker counts come straight from `STORY_SCRIPT`. A spec that
imports it, walks each scene's entries with the rules in "Method", and prints
the result reproduces every number here. Run it with `pnpm run test:dir <the
spec>`, which takes about ten seconds.

The staging columns are read from the play functions named in each row. When
a scene's staging changes, its row here goes stale. This file is a record of
2026-11-20, not a living list. It was reconciled twice on 2026-11-21: once for
the ten filed scenes, and once for the seventeen after them, along with the
three Act 3 Keepers #1602 staged.

The walker for the second reconciliation was the same throwaway spec, beside
the catalog, deleted after the run. For each catalog scene it printed the
section, the scene id, the beat, the box count on the longest path (a choice
is its prompt plus its longest reply, a conditional its longer branch) and
the speakers with a box (a choice's asker included, the narrator left out).
A second pass over `ACT1_KEEPER_SCENES` to `ACT4_KEEPER_SCENES` listed every
spec carrying a staging direction (`isKeeperStagingDirection`). That pass is
where the three #1602 rows and the flat count of 131 come from.
