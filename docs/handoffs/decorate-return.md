# The yard's Decorate gives the player back where they stood

Owner playtest 2026-11-21: "when i leave the 3d editor when outside, it puts
me back in my house even though i was never in there decorating."

## Cause

The editor has always decorated the yard from inside the house (doc 77
§2.1). The yard's Decorate (`decorate-entry.ts`, entry `walk-in`) therefore
walks the player in through the door (`PlotScene.decorateFromYard` →
`enterInterior`), and the room opens the editor on the Yard
(`decorateIfWalkedIn` → `HomeEditorStore.openOnYard`). Nothing walked them
back out. Done, the last Back and Escape all end in `HomeEditorStore.close()`,
which put the editor away and left the player standing in the room.

## Fix

- **The spot rides with the walk.** `decorateFromYard` records a `YardSpot`
  (`features/home/lib/decorate-return.ts`): the walker's plot-world x and y,
  its 8-way facing and free heading, and, when the camp is drawn in 3D, the
  camera's stop and distance (`Camp3dWalkService.framing()`). The spot goes
  into the room's scene data beside `decorate: 'yard'`
  (`{ decorate: 'yard', back }`), so it belongs to that one walk.
  `readDecorateWalkIn` / `parseYardSpot` read it back and drop anything
  malformed.
- **The player's close walks back out.** Once `openOnYard` has opened the
  editor, the room arms `HomeEditorStore.whenClosed(then, owner)`. `close()`
  runs `then` once, after the editor is put away. That covers every
  player-driven way out: Done, the last Back in 2D, and Escape down from the
  docked 3D editor to 2D and then out. Switching the Yard or room tabs does
  not close the editor, so the walk back still happens after any switch. A
  door shut under the editor (`setHouseDoor`), the room's teardown
  (`forgetWhenClosed(this)`) and the test API's reset (`forgetWhenClosed()`)
  drop it. When the editor fails to open after a walk in (a save in flight,
  a door shut on the way), the player is walked straight back out.
- **Under the curtain, always.** `leaveInterior({ back })` covers with the
  scene curtain in 2D as well as 3D. The docked editor's 3D view counts as a
  3D view now too (`home3d.isOpen()`). `updateRoomWalker` no longer swaps
  the Yard for the house's room while departing. Together these keep the
  inside of the house off screen in both views.
- **The camp stands them on the spot.** `onInit` reads `{ from: 'room', back }`
  into `returnSpot`. `onDistrictCreate` places the walker, faces it with the
  saved heading (`HubWorldPlayer.face(direction, heading)`), hands the camera
  framing to `Camp3dWalkService.resumeFraming`, and moves the editor back
  to the house's own room for the next walk in. The house door stays shut,
  with no open-then-close animation, because the player never came out of
  it.
- **A piece where they stood.** The first time the yard's solid boxes stand
  up (`refreshPropColliders` → `settleReturnSpot`), the walker is checked
  against them with `physics.overlap`. When the editor put a solid piece on
  the spot, the player comes out at the door instead, the one place
  `plotPropColliders` always keeps open.
- **The 3D camera's framing.** The camp's walk view now reports its
  `StageSetCamera` itself (`reportCamera(camera)`, which replaces
  `reportCameraYaw(az)`). The service reads the azimuth for `inputYaw` and
  the stop and distance for `framing()`. On a new view's first report it
  applies a kept framing at once with the camera's own `turn` / `zoomTo` /
  `step`, snapped with reduced motion on for that moment and then set back
  to the player's setting. All of this lives in the service (main chunk)
  because the camp 3D chunk sat 10 bytes under its 175 KB gzip cap. It now
  measures 179,181 B, 9 B less than before (`camp-3d-chunk.spec.ts`). The
  service writes the camera surface out (`WalkCamera`) rather than importing
  `StageSetCamera`, so `shared/lib/three` stays reachable only from lazy
  chunks (`lakeside-chunk.spec.ts`).

## Behavior (decided)

- Decorate pressed inside the house stays inside on close, as before. The
  spot exists only for the yard's walk in.
- The view coming back is the camp's own preference, because the camp view
  follows it. The editor's 2D/3D toggle stores the room's renderer, not the
  camp's, so toggling inside the editor never changes the camp you return
  to. The 3D-failure hold is per session, so a 2D fallback comes back as 2D.
- A spot taken over by a solid piece sends the player to the door rather
  than searching for the nearest free tile. The door is guaranteed open and
  needs no new geometry code.
- The walk back is not offered as a choice. Nobody asked to be in the
  house, so it happens on every player-driven close of a yard-opened
  editor.

## Tests

- `decorate-return.spec.ts`: the spot's parser and the walk-in data.
- `decorate-door.scene.spec.ts`: the spot recorded on the press and carried
  in the scene data. The editor's close walks back once, and an unopened
  editor walks back at once. In-house opens stay inside. The walk back is
  always under the curtain. The camp places, faces, resumes the framing and
  keeps the door shut, and a blocked spot goes to the door.
- `home-editor.store.spec.ts`: `whenClosed` runs once after the editor is
  put away, survives tab switches, and is dropped by a shut door, by its
  own scene's forget and by the reset. Another scene's forget leaves it.
- `camp-3d-walk.service.spec.ts`: the azimuth and the framing are read from
  the reported camera, a kept framing is snapped onto the next view's
  camera once, and it is dropped with the plot.
- `camp-3d-view.component.spec.ts`: the view reports its camera after each
  frame and null on its way out.
- `e2e/tests/decorate-entry.spec.ts`: the journey's last step now stands the
  walker off the door, presses the yard's Decorate, switches to the house's
  room tab in the editor, clicks Done, and asserts the camp scene, the exact
  position and the facing.

## Not done here

- **No browser run, no screenshots.** This fleet runner predates the
  named-spec e2e allowance: Playwright refuses at config load ("this fleet
  runner predates the named-spec allowance (FLEET_E2E_STATE_DIR is unset)").
  So the updated `decorate-entry.spec.ts` has not run in a browser, and
  `docs/review/` gets no screenshots from this job. The next run where the
  allowance exists (or the nightly) should run `decorate-entry.spec.ts` and
  capture 2560x1440 and 390x844 after Done, both in 3D (camp preference 3D)
  and in 2D.
- The e2e journey covers the 2D camp. The 3D camp and its camera framing
  are covered by unit specs only, because one more 3D mount in that journey
  would push it further past the 90s budget it already needs `test.slow()`
  for.
