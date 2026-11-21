# Decorate after J never reached the 3D editor (decorate-entry first attempt)

`e2e/tests/decorate-entry.spec.ts:92` failed its first attempt in the
operator's full runs on 785e6a166 and 1d6b64f0e (2026-11-21). The editor
reported open, but "Your home in 3D" never appeared. Alone it passed.

## Cause

Load was not the cause, and neither was a slow 3D room. A renderer carried
in through a door outlived the visit it belonged to.

- `Home3dWalkService.renderer()` is the visit's carried choice
  (`carryThroughDoor`, set when the camp is walked in 3D) or else the stored
  preference. Only `leaveRoom(true)` dropped that carry, and only the door
  out (`leaveInterior`) called it.
- A room scene shut down any other way left the carry in place: the room
  scene's `onShutdown` called `leaveRoom()`, and so did the test API's
  reset. Players hit that path when a warp, a run or a summons takes them
  out of the room.
- `camp-3d-default.spec.ts:177` walks from the 3D camp into a friend
  plot's show home and ends there. On the same shared page, the next visit
  (`decorate-entry`, entering through the 2D camp's door with a stored 2D)
  opened the room in 3D anyway.
- J then read "3D is showing" and stored 2D. F opened the editor in 2D,
  which was correct for that press. The spec's walk-canvas check had caught
  the canvas just before it went, so the failure showed at the docked
  dialog. A retry gets a fresh worker and passes, which is why it was "first
  attempt only".

Reproduced deterministically: `camp-3d-default.spec.ts:177` followed by
`decorate-entry` on one worker failed 1 of 1. A probe showed the walk canvas
already up before J while the stored preference was `2d`.

The other question in the brief: a slow 3D room does not strand the player.
The docked surface mounts at once with its loading line. A view not ready
within `HOME_3D_WALK.mountDeadlineMs` (30s) falls back to the 2D editor with
one notice, by design (owner 2026-11-19). Ten repeats at two workers under
6x CPU throttling all reached the docked editor (10 of 10, 19-27s from start).

## Fix

- `PlotScene.onShutdown`: a room scene's shutdown ends the visit
  (`leaveRoom(true)`). Only the camp's door starts a room scene, and it
  carries afresh.
- `resetGame`: `leaveRoom(true)`, plus `Home3dWalkService.retry()` so a 3D
  failure's session hold does not leak into the next test either.
- The editor opens in the view the room is in: it reads
  `Home3dWalkService.renderer()` instead of the stored preference.
- The editor's own toggle (its "3D view", and the docked surface's "2D
  view") drops the carry through the new `Home3dWalkService.chose()`, as J
  already did. Walk mode after the editor and the next editor follow the
  player's press.

## Behavior (decided)

- The editor follows the visit's renderer. Someone walking the room in 3D
  because they came from the 3D camp gets the 3D editor from Decorate, even
  with a stored 2D for the room. Before, Decorate switched them to 2D, which
  is the owner's 2026-11-04 "it switches from 3d to 2d" complaint again.
  Without a carry, nothing changes.
- An editor toggle press is a choice made in the room and wins over the
  carry. Before, choosing 2D in the editor during a carried visit was undone
  when the editor closed, because walk mode came back in 3D.

## Verification

- Unit: new cases in `home-room.scene.spec.ts` (shutdown ends the visit),
  `home-3d-walk.service.spec.ts` (`chose`), `home-editor.component.spec.ts`
  (opens in the carried 3D; its toggle wins) and `reset-game.spec.ts` (the
  reset ends the visit, clears the hold). The scene and editor cases fail
  with the two product lines reverted.
- e2e (PMD_E2E_ASSETS=live, e2e build): the pair above passes 2 of 2 after
  the fix. `camp-3d-default` + `decorate-entry` with `--workers=2
  --repeat-each=10` passed 50 of 50 (decorate-entry 10 of 10). `home-3d` and
  `home-arrival` passed 14 of 14.
- The spec itself is unchanged: the product was wrong, the spec was right.
