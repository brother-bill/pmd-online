# The Long Walk, staged at the Skyreach waystation (act3.long-walk)

A3-2b was `tint-only`: a dusk or night grade over the square while the
narrator put the pair at the Skyreach waystation. It is now told at the
waystation itself, on the existing walkable set (`SkyreachStepsScene`,
`SKYREACH_MAP`). No new art and no new text.

## What changed

- **The square hands it off.** `hub-world.scene.ts`, `case 'act3.long-walk'`
  reads `faraway-ember` and the night (`isNightAt` on the story clock) as
  before. It then calls `handOffLongWalk`, which locks the walker, fades the
  square out and calls `transitionToLazy(Scenes.RegionSkyreach, …)`. The
  data is `{ from: 'gate', longWalk: { beat, night, tookEmber } }`, built by
  `region/long-walk-handoff.ts`, a small file so the square does not pull the
  staging into the main bundle. The square records nothing.
- **The waystation plays it and records it.** `SkyreachStepsScene.onInit`
  reads the data (`readLongWalkHandOff`, which rejects any other shape), and
  `onRegionCreate` starts `tellLongWalk`. That runs the scene inside
  `runStoryScene` on the district stage and director, then calls
  `storyDirector.playedBeat(beat)`. It records only when the play function
  returned `true` (told to its last line) and the visit is still current. A
  throw is reported (`skyreach/long-walk`) and records nothing. So does a
  shutdown or a missing cast. The beat stays due, and the next square entry
  hands off again. An ordinary visit (the gate's Visit) plays nothing.
- **The staging** (`region/skyreach-long-walk-cutscene.ts`, `playLongWalk`):
  - First, `stage.ensureLoaded(longWalkAnimations(...))` inside the play
    code: the walk set for everyone, Chime's `Swing` with `Nod` as fallback,
    and Noctowl only at night. Then the grade (dusk or night) goes on and the
    walker is hidden.
  - The pair spawn at the stair's foot (`spawn`), the Partner a step ahead.
    They walk halfway up with the camera panning. The evening bell rings
    (`BELL_RING_SFX`) and they stop, the Partner facing up the stair through
    "(not looking at you)". The Partner turns to the hero for the last
    `count` line.
  - They walk on up to the waystation. Chime has been beside Bronzong at
    the bell since the start. It tends the bell (a `playOneShot` with
    fallback, then ♪) and turns to the pair for its lines.
  - On `hand`, the Partner steps up to Chime, and Chime chimes twice: a ring
    and a ♪ each, before Chime's and Bronzong's lines.
  - Noctowl perches on the lookout only at night. For its line it turns to
    Chime and the camera takes in both of them.
  - The scene fades out. In `finally` the cast is removed and the grade
    destroyed. The walker is stood where the hero stood, facing down the
    stair, and shown. The camera is restored, and it fades back in only if
    it faded out.
  - Under reduced motion nobody walks and nothing pans. The pair spawn on
    the halfway marks and are `stage.place`d onto each later mark, and the
    camera cuts (`centerOn`).
  - A speaker whose sprite does not load gets no body. Its lines still play,
    and so do the rings.
- **Lines.** They stay in `ACT3_SQUARE_LINES.longWalk`, where the Script tab
  reads them. Three narrator lines only described what is now on screen
  (`open.1`, `chime.0`, `hand.1`), so they are out of the table. `open` is
  now an empty block, which keeps the catalog compiling, and an empty block
  opens no box. Their en/es/ja rows are untouched, for the last ticket to
  remove. `playLongWalk` left `act3-square-cutscenes.ts`.
- **Doc comments** that said "told over the square" are fixed in
  `act3-square-cutscenes.ts` and `act3.campaign.ts`. The dev story catalog
  (`story-dev-catalog.ts`, not the Script tab's catalog) now says the square
  hands off. `story-script-catalog.ts` and the audit are untouched, as asked.

## Behavior (decided)

- **Marks** (`LONG_WALK_MARKS`, offsets from the map's `spawn`, `bell` and
  `lookout` points): Chime is at bell + (-6, 22), on the stair's top just
  below the bell. Bronzong is the waystation's own townsfolk spot (bell +
  (30, 48), read off the POI row). Noctowl perches at lookout + (0, -4).
  Bronzong and Noctowl are `post` footing; the pair and Chime are `ground`.
  The stage Bronzong stands in for the POI Bronzong, which `runStoryScene`
  already hides with the other townsfolk.
- **The night line** pans to the midpoint of Chime and Noctowl. At zoom 3
  the lookout is outside the waystation's frame, and Noctowl is a speaker.
- **The end**: a fade out, then the walker stands where the hero ended
  (beside Chime's spot after the hand-off), so the walk home starts at the
  waystation and goes down the stair to the `square` exit.
- **The fade before the hand-off** is 500ms, even under reduced motion. A
  fade is not motion, and the lazy-scene curtain covers it straight after.
- **A party:** the hand-off happens for whoever entered the square, as the
  old square scene did. It has no company gate.

## Tests

`region/skyreach-long-walk-cutscene.spec.ts` (34 tests) is named by the
file's `// stage-audit:` marker and value-imports it:

- **Ground:** the real `CutsceneStage` over the shipped
  `region-skyreach.json`, through the new `src/testing/region-stage-cases.ts`
  (`regionCase`, `regionSceneFaults`, `playOnRegion`, `regionGrid`). It runs
  every arrival, all four night/ember variants, with and without reduced
  motion, and expects no faults. Each run must stage the pair, Chime and
  Bronzong, and Noctowl only at night. Every walker mark is on reachable
  ground. Bronzong is on ground, and Noctowl's perch is within the walk-up
  radius of ground. A mutation check (the `hand` mark moved 54px into the
  cliff) failed the marks test.
- **Staging,** on a recording stage: line order per variant with the three
  narrations absent; `ensureLoaded` first; the spawn points; the walk, then
  the ring, then the first line; the tend one-shot (fallback), ♪, the turn,
  then Chime's line; on `hand` the Partner's walk to the hand mark and
  exactly two rings and two ♪; the lookout pan at night; reduced motion (no
  walk, no pan, places and cuts, every line and ring kept); a missing
  sprite; and cleanup in `finally`, both on success and on a throw (which
  rejects and does not fade in).
- **Hand-off:** the real `maybePlayStoryCutscenes` on a stand-in fades, then
  hands off with the right key and data. It locks the walker and records
  nothing. The night follows `isNightAt`. Leaving during the fade means no
  hand-off.
- **Record:** `tellLongWalk` calls `playedBeat` once on success. A throw
  (reported), a left visit, an unowned run, no cast, and a shutdown during
  the telling each record nothing. Only a hand-off arrival tells it, and
  only once per arrival. One end-to-end stand-in runs the real
  `playLongWalk` through `longWalkContext` on the map's anchors: the
  walker's body is reset to the hero's spot, and the scene's sfx plays three
  times.

## Verification (from apps/pmd-online)

- `pnpm run lint`: exit 0 (only warnings that predate this change).
- `pnpm run typecheck`: exit 0.
- `pnpm run test:dir src/app/features/town/scenes`: 98 files, 1539 tests,
  all passed.
- `pnpm run validate:story-keys`: 7442 keys validated.
- `pnpm run test`: on the first full run 1554 of 1555 files passed. The one
  failure was `core/scenes/scene-loading-paths.spec.ts`, whose `HANDOFFS`
  list has to name every `transitionToLazy`. The square's row now counts
  two and names the Long Walk hand-off, and that spec passes (23 tests).
  The suite was then run again in full (result in the job's final message).
- `pnpm run lint:spelling`: run after this note.

No e2e was run: a fleet job cannot run Playwright (`fleet-e2e-guard`).
