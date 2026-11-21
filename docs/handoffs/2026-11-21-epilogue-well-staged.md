# pmd-online: Ho-Oh staged at the Old Well, `epilogue.well` (2026-11-21)

A4-7d (`playWell` in `act4-square-cutscenes.ts`) was a dusk tint and a pan to
the Old Well, with Ho-Oh off stage (audit row 20, `tint-only`). It is staged
now. The signature is the same, and `hub-world.scene.ts`,
`story-script-catalog.ts`, the audit and every string are unchanged.

## What plays

1. The dusk grade comes up, and the scene loads its cast with
   `stage.ensureLoaded(act4WellAnimations(script))`: Ho-Oh gets Idle and Walk
   (it flies), and the pair get Idle (they only stand).
2. The hero and the Partner spawn on the cobbles in front of the well, facing
   up at it (`WELL_STAGING.hero` / `.partner`: 12px either side of the well,
   30px below its center). The walker hides.
3. The camera pans to the well (700ms, or a cut under reduced motion).
4. Ho-Oh spawns in the air above the camera's frame and flies down to hover
   over the cracked bell (`WELL_STAGING.hover`: the bell's x, its feet just
   above the bell). It looks down at the bell for the open line.
5. It turns to the pair (the midpoint between them) for its own line.
6. A sparkle on the bell, then Ho-Oh faces up, flies off the top of the
   frame and is removed.
7. The close line ("Ho-Oh flies home. The bell never rings.") is said over
   the bell alone. Then `finally` runs: the cast is removed, the walker is
   shown again, the grade lifts and the camera is restored.

Under reduced motion Ho-Oh spawns on its hover mark with no flight, and it
is removed at once where the flight out would be. If Ho-Oh's sprite will not
load (`spawn` gives back null), no body is drawn for it and there is no
sparkle, but all three lines still play.

"Above the frame" is `aboveFrameY(camera, well, spriteHeight)`. It takes the
higher of two frame tops: the camera's live `worldView` and a view centered
on the well at the camera's zoom. A pan stopped short by the map's bounds
shows more above the well, never less. The row sits past that top by the
sprite's whole drawn height plus the off-view margin (`offViewClearancePx`).
Ho-Oh spawns on that row using the floor height, then is placed again once
its sprite has a real `displayHeight`.

## Specs

`square-old-well.spec.ts`. `act4-square-cutscenes.ts` gained the
`// stage-audit: features/town/scenes/hub-world/square-old-well.spec.ts`
marker, so `hub-cutscene-ground.spec.ts` accepts its spawns.

- A4-7d on the fake stage: `ensureLoaded` runs before the first spawn and
  declares the right sets; the grade and the pan stay; the pair stand on
  their marks, facing up, as walkers, in their coats, below the art's foot;
  Ho-Oh is `air`, starts wholly above the frame and flies to the hover, all
  before the open line; it faces down for the open line and turns toward the
  pair's midpoint for its own; then comes the order line → sparkle → flight
  out (wholly above the frame) → removal → close line → `destroyAll`;
  reduced motion; no Ho-Oh sprite; cleanup when the box throws (the cast
  removed, the walker shown last, every grade layer destroyed, the camera
  restored); and `aboveFrameY` on its own (centered, clamped view, sprite
  height floor).
- On both squares (`SQUARE_CASES`), from every arrival: `squareSceneFaults`
  is `[]`; the pair spawn exactly on their marks (the stage did not have to
  move them) on ground the walker can reach, and never walk; Ho-Oh flies one
  leg in to the hover and one leg out to the row it came from. Under reduced
  motion nobody moves.

A planted fault (Ho-Oh never removed, no flight out) failed six of the new
tests.

## Behavior (decided)

- **The close line comes after Ho-Oh has gone.** The brief puts the flight
  out "before the fade". The narration says "Ho-Oh flies home. The bell
  never rings.", and saying it over the bell alone keeps the order
  deterministic and testable. Starting the flight from the line's `onShow`
  would have left Ho-Oh on stage if the box closed early.
- **The walker hides only when the hero's sprite spawned** (as in Two seats
  and the walk), so a hero that fails to load does not leave an empty square.
- **The sparkle plays under reduced motion too**, as in Two seats. It is a
  short burst in place, not a movement across the screen.
- **The pair face the well throughout.** Nothing turns them toward Ho-Oh.
  Ho-Oh hovers almost straight above them, and the brief asked only that they
  face the well.
- Ho-Oh flies at 120 px a second (`WELL_STAGING.flightPxPerSec`), comes in
  48px east of the hover and leaves 64px west of it, both on the row above
  the frame. It is drawn at depth 42, the depth Starly flies at in Two seats.

## Checks (from `apps/pmd-online/`)

- `pnpm run lint`: pass (the warnings are in files this change did not touch)
- `pnpm run typecheck`: pass
- `pnpm run test:dir src/app/features/town/scenes/hub-world`: 45 files, 673
  tests passed
- `pnpm run test`: 1554 files, 28335 passed, 17 skipped
- `pnpm run lint:spelling`: run after this note was written
