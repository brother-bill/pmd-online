# 3D home and camp: every failure lands in a playable 2D view

Owner, 2026-11-19: "if base building doesn't work, we at least want the room
to load for players to go to the hub and not get locked out. 2D is fine there
as the last resort but only as such."

This audit covers each way the home room's 3D (walk mode and the docked
editor) and the camp's 3D can fail. Each one now ends in the 2D view with
Phaser drawing and stepping on its own loop, its canvas shown, the walker's
keys and the pad live, the door's curtain lifted, and one short notice
(`story.home.view3d.fallback`). After a failure that surface stays 2D for the
**session**. No door, new visit or editor open asks for 3D again until the
player's own toggle or a reload does. Nothing is stored, because a failure is
not a choice.

## The mechanism

- `Home3dWalkService.fail(reason)` / `Camp3dWalkService.fail(reason)`
  (`features/home/services/`). Each closes the view, sets `held` (the session
  hold) and puts up `interrupted` (the notice). A second report changes
  nothing. `held` is cleared only by the toggle (J / L3), the editor's
  "3D view" (`Home3dWalkService.retry`), the camp dock's "3D view (preview)"
  (`to3d`), or the walk chip's "2D view". Leaving the room or the plot takes
  the notice down, but the hold stays.
- The room's hold covers walk mode AND the docked editor: the editor's
  automatic 3D open checks `Home3dWalkService.held()`. The camp has its own
  hold. A room failure does not take the camp down, and a camp failure does
  not take the room down. Each surface is tried once and then stays 2D.
- `View3dMountDeadline` (`services/view-3d-fallback.ts`): armed when a view
  goes up and disarmed when the view reports `ready`. If it fires first, that
  is `fail('timeout')`. The limit is `HOME_3D_WALK.mountDeadlineMs` (30 s),
  provided through `VIEW_3D_MOUNT_DEADLINE_MS` so specs can shorten it.
  It schedules on `VIEW_3D_DEADLINE_TIMER` (`setTimeout` in the app); the
  specs hand it a `ManualTimer` (`src/testing/fakes/manual-timer.ts`) and
  run the time out with `advance(ms)`, so no case waits on the wall clock
  (a 20 ms real deadline fired late under a loaded full run, 2026-11-19).
- `View3dChunkFailedComponent`: what each host's `@defer` `@error` block
  renders. It emits once after render, and the host calls `fail('chunk')`.
  The old `@error` content was a "2D view" button that STORED 2D. It is gone.
- `View3dFallbackNoticeComponent`: the one notice, for both surfaces. It is
  not a dialog, takes no focus, sits at the top of the stage, and its button
  only dismisses it.

## Findings

| # | Case | Before | Where it is handled now | Spec |
|---|------|--------|-------------------------|------|
| 1 | Lazy 3D chunk fails to download (offline, stale deploy, 404): room walk | `@error` showed "could not load" and a "2D view" button. Walk stayed "open" until pressed, and the press stored 2D for good | `Home3dWalkHostComponent` `@error` → `View3dChunkFailedComponent` → `Home3dWalkService.fail('chunk')` | `services/view-3d-fallback.spec.ts` › room › "the lazy 3D chunk does not download"; `ui/home-3d/home-3d-walk-host.component.spec.ts` › "does not consume the hint…" |
| 2 | Same, camp | Same: alert plus a button that stored 2D | `Camp3dWalkHostComponent` `@error` → `Camp3dWalkService.fail('chunk')` | `view-3d-fallback.spec.ts` › camp › "the lazy 3D chunk does not download"; `camp-3d-walk-host.component.spec.ts` › "…falls back to 2D by itself…" |
| 3 | Same, docked editor | `@error` text inside the full view. The player had to press Escape or "2D view", and every editor open retried | `Home3dOverlayComponent.failed('chunk')` → room hold, surface closed onto the 2D editor | `ui/home-3d/home-3d-overlay.component.spec.ts` › "a chunk that will not download falls back by itself" |
| 4 | Chunk never arrives (hangs) | Endless "Building the room/camp." (the 2D view stayed live underneath, but nothing ever ended it) | `View3dMountDeadline` in both walk services and the overlay → `fail('timeout')` | `view-3d-fallback.spec.ts` › room and camp › "the lazy 3D chunk never arrives"; overlay spec › "…at the mount deadline"; `View3dMountDeadline` block |
| 5 | three.js renderer creation throws / no WebGL context (three throws `Error creating WebGL context.`) | Handled (`lostContext`), but the hold lasted one visit, so every door retried | `Home3dViewComponent.mount` / `Camp3dViewComponent.mount` catch → `lostContext` → `fail('context-lost')`, session hold | `view-3d-fallback.spec.ts` › room "three.js cannot create the renderer", camp "the renderer cannot be created" |
| 6 | `webglcontextlost` during play, never restored | Closed with an alert. The next visit retried | `ThreeStage.contextLost` (default prevented, no restore awaited) → view `interrupt` → `fail` | `view-3d-fallback.spec.ts` › room and camp › "the context is lost during play and never restored" |
| 7 | Scene build throws AFTER the renderer exists (cursor, sizing, `start()`) | **Stuck**: those steps ran outside the `try`, after Phaser was parked and its canvas hidden. A throw left a frozen room or camp behind a 3D canvas that never drew | Room: the steps moved inside the `try`, before the Phaser handoff, with a guard that never hands Phaser to a scene that already failed. Camp: `startScene` inside a `try` (`camp-3d/build` crash report) | `view-3d-fallback.spec.ts` › room "the scene's build throws once the renderer exists", camp "the scene's start throws once Phaser is handed over" |
| 8 | Frame loop throws | Handled (`ThreeStage` catches, `onFrameError`), but one visit only | → `interrupt` → `fail`, session hold | `view-3d-fallback.spec.ts` › room and camp › "the frame loop throws"; view specs' "a throwing frame…" |
| 9 | Frame or context failure inside the docked editor | Alert panel inside the full view. The player had to press its button, and the next editor open retried | `Home3dViewComponent` now emits `lostContext` in editor mode too → `Home3dOverlayComponent.failed` | overlay spec › "a view that cannot draw…"; `home-3d-view.component.spec.ts` › "a throwing frame… (editor)" |
| 10 | Camp heightmap rejects | Handled (`interrupt`), one visit only | → `fail`, session hold | `view-3d-fallback.spec.ts` › camp › "the heightmap will not load" |
| 11 | Camp heightmap hangs | Endless "Building the camp." | Mount deadline → `fail('timeout')`. Phaser is not handed over until the camp is built, so the 2D camp stays live meanwhile | `view-3d-fallback.spec.ts` › camp › "the heightmap never answers…" |
| 12 | A model or texture rejects or hangs | Confirmed already fine: room furniture keeps its flat picture (`Home3dRoom.askModel` swallows a rejection, and a hang leaves the picture up), yard supports have their own deadline, the camp's first-frame hold is bounded (`firstFrameSettleMs`) | No change. The view mounts and meets its deadline | `view-3d-fallback.spec.ts` › room "models and pictures that reject/hang…", camp "models that never land…", and "furniture whose model is missing, rejects or hangs…" (rows picked from the registry at run time) |
| 13 | Walk view with no room to draw | Showed a full-stage panel whose "2D view" stored 2D | `mount` → `interrupt` → `lostContext` → `fail` | `home-3d-view.component.spec.ts` › "does not offer a hint without a room, and tells the host…" |
| 14 | Stored "prefer 3D" on a device that can no longer draw it | Already 2D: `HOME_3D_DEVICE` (`webgl2Capable`) is asked at each `enterRoom` / `attachSource`, the toggle is inert, the editor shows the reason | No change. No notice, because this is the device gate and not a failure, and the stored choice is kept | `view-3d-fallback.spec.ts` › room and camp › "a stored 3D choice on a device that can no longer draw it" |
| 15 | Gate passes but the real renderer then fails | Retried at every door | Case 5, plus the session hold | `view-3d-fallback.spec.ts` › `expectRoomHeldUntilToggle` / `expectCampHeldUntilToggle` (run by every failure case) |

## Behavior (decided)

- **Session hold, per surface.** A failure keeps that surface (room, which
  includes its editor, or camp) in 2D until the player's own toggle or a
  reload. This replaces doc 56 §4's "until the player leaves the room": the
  brief asks for no automatic retry loop, and a lost context on a phone tab
  in the background now also holds for the session. That tab is one J press
  from 3D again, and nothing is stored.
- **Separate holds** for the room and the camp. Their chunks differ, and a
  bug in one scene's frame loop should not cost the other its 3D (3D is the
  primary view). A device that cannot draw at all fails each surface once,
  with one notice each.
- **Mount deadline of 30 s** from the view going up to its `ready`. It is
  generous because the 2D view is live underneath while the chunk loads. It
  covers a hung chunk, a hung heightmap and a room whose required ground art
  never settles.
- **One notice key**, `story.home.view3d.fallback` ("The 3D view stopped
  working, so you are in the 2D view."), with `fallback-dismiss` ("OK"). Both
  are in en.json only. The two keys the notice replaces
  (`story.home.view3d.load-failed`, `story.home.view3d.interrupted`) were
  removed from all three packs and from `i18n/translation-state.json`.
- **Reasons are logged, not reported**: `console.warn` per failure. A failed
  chunk or a lost context is the network's or the device's problem and
  would flood Sentry. Frame and build throws are reported as before
  (`home-3d/frame`, `camp-3d/frame`, `camp-3d/build`). The room's build
  throw goes through the renderer catch's `console.error`, which keeps the
  room chunk under its gzip budget (`home-3d-chunk.spec.ts`).

## Not covered here

- A browser test. The fleet cannot run Playwright, and every case above is
  forced at the seam in jsdom with the real services, hosts and views.
- The pond's lake and the Colosseum 3D views. They are optional views on
  their own hosts (`threeViewAvailable`), not part of this brief.
