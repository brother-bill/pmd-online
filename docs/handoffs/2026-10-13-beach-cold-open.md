# Beach cold open (A1-1) — 2026-10-13

Owner brief 2026-10-13: replace the square's "Is your name Anthony?" cold open
with a black-screen cold open, a beach at dusk, and the Partner waking an
amnesiac hero. Doc 15 A1-1 now describes what is built; this note is the
review aid and the asks.

## What shipped

- **`BeachIntroScene`** (`src/app/core/scenes/beach-intro/`), a new scene key
  (`Scenes.BeachIntro`, `world: false` in the scene registry, so it gets no
  HUD, chat pill, Tab menu or presence). It is a one-screen stage: 640×360 world
  px at zoom 3, which fills the 1920×1080 canvas exactly, so the camera never moves.
- **The script**, `playBeachIntro` (`beach-intro-cutscene.ts`):
  1. Black, no music. A sound, then a narrator subtitle with no portrait, five
     times (`COLD_OPEN`): surf, wind, a distant cry, two clock ticks, a memory
     that is not there.
  2. The cover lifts on the beach at dusk, and "On the Beach at Dusk" plays.
     The hero lies on the sand in the Sleep pose.
  3. The Partner walks in along the wet sand, sees the hero ("!"), hurries over
     and wakes them. The banter: who the hero is (nobody knows), the Partner's
     name, and the hero gets one: the species the Partner is looking at
     (`{{player}}`).
  4. **The seam.** A comment marks where the parent's entrance goes, between
     the introductions and `leave.1`. That entrance is the next ticket. Then
     `leave.1`, both walk off west, the beach fades to black and the player
     lands in the square.
- **Lines**: `story.act1.intro.*`, en/es/ja: 5 subtitles and 21 lines. The
  Anthony keys (`story.act1.awakening.*`) are untouched.
- **Routing**: `introOwed()` (`intro-owed.ts`) is true when the beat has not
  played and a cast exists. Three places use it:
  - the quiz's first-run exit
  - the main menu's Play
  - the square on entry, as a fallback.
- **The beat** keeps its id, `act1.awakening`. Its home is now
  `{ kind: 'district', id: BeachIntroScene }` with `pushAt: []`. The scene
  records it through the director even if the scene throws, so a broken intro
  cannot loop.
- **Dusk**: `DistrictLighting` on a clock pinned to `BALANCE.beachIntro.duskHour`
  (18:00), using the same keyframes as the town. "Always daytime" is respected.
- **Water**: `mountPaintedWater` over the placeholder's own pixels. A new
  `pixels` option skips the CORS re-read for art painted at runtime.

## Behaviour (decided)

- **Team-name prompt stays in the square**, on the first entry after the beach.
  That entry has no beat of its own, so `maybeAskTeamName` runs as before.
  Reason: no team exists in the story yet. The two have only just met, and the
  rescue team forms in the tutorial rescue, which is the next ticket and the
  natural home for the prompt. Moving it there is that ticket's call.
- **The hero's name is `{{player}}`** (the cast name, which is the species
  display name). Every later story line uses the same param. The gag is that
  the Partner names the amnesiac after what they obviously are.
- **The beat id is kept, not migrated.** Every save that saw the Anthony scene
  carries `spine.act1.awakening`, so it never goes to the beach.
  `story-director.service.spec.ts` ("a save that saw the old square cold open
  is never sent to the beach") pins that exact save shape against the real
  `StoryStateService`. The menu routing spec pins Play → square for it.
- **A tab closed mid-scene replays the beach** on the next Play. The beat is
  only written when the scene ends.
- **The Anthony choice is no longer recorded.** `awakening-anthony` stays in
  `StoryStateService`'s act-1 choice list for the NPC ticket.
- **After the scene the player arrives in the square** at its default spawn,
  the same place the old cold open handed control back.

## Also fixed (found on the runtime pass)

`BaseScene.cleanupScene()` called `this.anims.pauseAll()`. `this.anims` is the
game-wide animation manager, so the first scene shutdown of a page load (the
main menu's) froze every animation that existed at that moment, permanently.
Nothing calls `resumeAll`, and the manager's `paused` latch turns every later
call into a no-op. A 0ms transition creates the incoming scene before the old
one shuts down, so the beach's shimmer was frozen on frame 0 whenever Play came
from the menu. The call is removed, and `base.scene.spec.ts` has a regression
test. A scene's own sprites still stop through `children.removeAll(true)`.

## Verification

- `pnpm run lint`, `pnpm run typecheck`, `eslint --no-cache` on every touched
  file, and `pnpm run validate:story-keys` (4344 keys, 0 warnings): all clean.
- `pnpm run test`: 830 files and 12,334 tests, all passing.
- **Runtime**: an `e2e` build, served statically and driven by one headless
  Chromium script (not the Playwright runner):
  - menu → beach → square, with every line read through Enter presses
  - `spine.act1.awakening` recorded at the end
  - a save carrying the old beat goes Play → square, and the beach never starts
  - the sea's pixels differ between frames 700ms apart, so the shimmer runs.
  Screenshots are in `docs/art/evidence/beach-cold-open-oct13/`.
- **Not run: the Playwright suite.** The fleet guard refuses it in agent jobs,
  and CI runs it. Changed specs:
  - `story-act1.spec.ts`: rewritten. It is now the cold-start test. Play with
    the intro owed lands on the beach, the test reads it through, checks the
    beat is recorded, reloads, and asserts the beach never starts. It has
    `test.slow()`, with the reason given in the spec and in CLAUDE.md's list.
  - `quiz.spec.ts`: the first run now ends on the beach, and after a reload
    Play goes back there.
  - `hub-cutscene.spec.ts`: unchanged. It has no Partner, so no cold open is
    owed.

## Operator safety follow-up

Portrait and declared-animation preloading now share the 40-second theater
deadline instead of blocking before it starts. A timed-out preload falls back
to dialog; late completion cannot spawn actors or record/transition twice.
Scene-level tests cover stalled portrait and animation loaders and late-stage
cleanup. The focused beach directory passes 26 tests across five files.
The combined integration candidate supplies the full typecheck/unit/browser
gates; they are not repeated for this follow-up.

## OPERATOR asks

**Art: the beach painting (PixelLab or imagegen).** The stage is a runtime
placeholder (`paintPlaceholderBeach`). Request:

> A top-down 3/4 pixel-art beach in the style of the town paintings
> (`feature/district/south.png`, `feature/hub-world/5327.png`), 640×360 px,
> painted in DAYLIGHT colours (the game applies the dusk grade itself). From top
> to bottom: sky with a sun sitting on the horizon (upper ~23%); open sea with
> bright horizontal glints, densest in a column under the sun (to ~49%); a wavy
> surf line with foam; wet sand, then dry sand with a few shells (lower half).
> Some rocks at the left (west) edge where the beach runs up toward town. No
> characters, no text, no UI. Keep the open-sea surface ONE flat blue under
> brighter glints: the shimmer breathes anything in the water's colour family
> that is not the surface colour, so a second sea tone would pulse as a grid.

Upload it to `feature/district/beach-dusk.png`. Then set
`BEACH_STAGE.backdrop = { kind: 'painting', url: 'feature/district/beach-dusk.png' }`,
re-read `hero`, `partnerEntry`, `partnerStop`, `exit` and `water.surface` /
`water.mask` off the painting, and keep the cast above world y ≈ 246 (the story
box covers the bottom quarter, and `beach-stage.spec.ts` checks it).
`beach-stage.spec.ts` holds the placeholder to those rules. A painting needs
the same checks run against a fixture crop.

**Audio: ambient one-shots or loops.** The asset set has no surf, wind,
heartbeat or clock sounds. `COLD_OPEN` uses the nearest `sound/battle/` rips,
picked by name and not yet heard in place:

| Cue | Sound used |
|---|---|
| surf | `DUN_Surf` |
| wind | `DUN_Ominous_Wind` |
| distant cry | `DUN_Sing` at 0.15 volume |
| clock | `DUN_Metronome` ×2 |

A listen in place, or real ambience files, would settle these. Swapping one is
a key change in that table.

## Follow-ups (next tickets)

- The tutorial rescue: the parent's entrance goes at the marked seam in
  `playBeachIntro`. The team-name prompt probably belongs there too.
- The Anthony gag as an NPC (its keys and choice id are still in place).
