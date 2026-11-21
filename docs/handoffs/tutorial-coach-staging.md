# The Tiny Woods coach's tips are staged (act1.tutorial)

Row 7 of the cutscene staging audit's ranked list
(`docs/audit/2026-11-20-cutscene-staging.md`). The coach's tips are no longer
`dialogue-only`. Before each tip's box, the Partner (on stage as the tutorial
ally) turns to what the tip is about. It gives that tip's glyph while the
camera eases there, and once the box closes the camera eases back to the
leader. The audit now has the row as `light`, and its counts, its ranked row
and its reconciliation bullet say so.

## What changed

- **`lib/tutorial/tutorial-coach.ts`**: the pure `tipFocus(tip, snapshot)`
  returns `{ subject, tile, glyph }`. `TutorialSnapshot` gained only the
  tiles it needs: `nearestEnemy`, `stairs` and `lastPickupAt` (where each
  item key was last picked up). The pickup-to-tip table is shared with
  `pickedUp`, which works as before. The coach's rules (priority, one tip
  a turn, fired order) are untouched.
- **`scenes/tutorial-tip-staging.ts` (new)**: `TutorialTipStaging` plays
  `before` and `after` through ticket 2's executor (`floor-staging.ts`:
  `floorStagingHost`, `playStagingDirection`, `endStaging`), with the
  subject in the `keeper` slot. It also has `spotBody(tile)` (a floor tile
  as a body you can look at and pan to) and `tutorialTipDirections(focus)`.
- **`dungeon.scene.ts`, `pollTutorialCoach`**:
  - It builds the three tiles into the snapshot. The nearest enemy is
    measured by chebyshev distance, and between two at the same distance it
    takes one the leader is not facing.
  - It stages before the line is built. The device for `{{button}}` is
    still read as the box opens.
  - Once the box closes, it brings the camera back before the journal
    opens.
  - `ITEM_PICKED_UP` records the tile, and `clearTutorialCoach` resets it.
  - Staging comes from `floorEncounterStage()`, which already supplies the
    leader, the local Partner, a `CutsceneDirector`, Reduce motion and
    `followLeader`.
- **The story browser** (`story-script-catalog.ts`) has a stage line on
  `tutorial-floors` that describes the staging.

## Behavior (decided)

- **Glyphs**: `!` for enemy-near and facing, `?` for journal, `♪` for levels
  and coop, `…` for belly, as briefed. `turns`, `oran` and `reviver` have no
  glyph in the brief and get none: the Partner turns and the camera looks,
  with no glyph.
- **Subjects**: the nearest enemy for enemy-near and facing; the tile where
  that tip's own item was picked up for belly, oran and reviver (so an Oran
  picked up after the Apple does not steal the belly tip); the stairs for the
  journal; the leader for turns, levels and coop. A subject that is gone when
  the tip speaks (the enemy fainted, no stairs) falls back to the leader and
  keeps its glyph.
- **No pan for a leader tip.** The camera already follows the leader, so a
  leader-subject tip only turns the Partner and shows the glyph.
- **The glyph and the pan play at the same time**, after the turn, so a tip
  holds input for about one `panMs` (800ms) longer before its box, not two.
  Each is bounded at `cutsceneBeatDeadlineMs` by the executor.
- **The ease back** is a bounded `panTo` onto the point the follow frames
  (the leader less `followOffset`), then `followLeader`, so the follow takes
  over without a jump. Under Reduce motion both moves are cuts: the
  executor's `centerOn`, then `followLeader`.
- **No Partner** (`floorEncounterStage().partner()` is null, as in a party
  run): nothing is built and the tip is the bare box.
- **The skip**: with the terminal pending, skipped or claimed normal, nothing
  is staged. A visit that the skip (or a shutdown or rebuild) retires
  mid-tip does not bring the camera back. That camera belongs to the next
  visit, or to no one. Abort, `live()` and `ownsTip()` are the checks they
  always were.
- Tip text and keys are unchanged, so `e2e/tests/tutorial-rescue.spec.ts`'s
  journal English and fired order still hold. Each tip now holds input for
  up to about 1.6s longer (the pan and the pan back), and that e2e waits on
  state, not on time. A fleet job cannot run Playwright, so this has not been
  measured in a browser.

## Specs

- `tutorial-coach.spec.ts`: `tipFocus` for every tip id (one table keyed by
  `TutorialTipId`, checked against `TUTORIAL_TIPS`), the leader fallback for
  each, a pickup tip pointing at its own item, and a detached tile.
- `tutorial-floor-wiring.spec.ts`, "tutorial coach tips, staged before the
  box":
  - the face, glyph and pan all happen before the box, and the camera comes
    back (pan, then reframe) only after it closes;
  - a pickup tip pans to the pickup tile;
  - under Reduce motion both moves are cuts;
  - nothing is staged without an ally;
  - nothing is staged with a skip pending;
  - a skip taken during the box brings nothing back;
  - a director that never resolves (a starved loop) still opens the box at
    `cutsceneBeatDeadlineMs` and hands input back.

## Verification

From `apps/pmd-online/`: `pnpm run lint`, `pnpm run typecheck`, `pnpm run
test:dir src/app/features/dungeon` (332 files, 4341 tests) and `pnpm run
test` (1560 files, 28493 passed, 17 skipped) all passed. `pnpm run
lint:spelling` ran after this note was written. No Playwright (fleet job).
