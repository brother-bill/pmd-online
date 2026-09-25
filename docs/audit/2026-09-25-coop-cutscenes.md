# Co-op cutscene progression — 2026-09-25

## Observed failure

Every client ran the boss script locally and presence exposed only
`inCutscene: 0 | 1`.  Nothing identified the script or dialogue batch, and
nothing joined dismissals.  A fast reader could therefore close the last box,
start combat and regain the gameplay path while another party member was still
inside the blocking scene.

## Behavior (decided)

- A blocking boss intro/outro is identified by run seed, floor, phase,
  dungeon and the story mission selected in the authoritative mission plan.
  The floor host publishes the current dialogue-batch step and participant
  roster.  Only that host advances the step.
- A dialogue batch advances after every current participant dismisses it.
  The whole script has a second, final barrier; combat/control hand-off does
  not happen until every participant reaches it.  Receiving an active host
  state also pre-locks local turn input before that client's own entry/victory
  callback catches up; cancellation restores the exact lock value it displaced.
- Dialogue content remains local.  Each device resolves its own hero/partner
  cast, language, local choice and story-save writes.  In particular,
  Bidoof's savings choice is not copied between players.  The shared mission
  plan selects the one physical story objective, while completion credit still
  requires that player's own accepted mission document.
- A late joiner requests replayable cutscene state, joins the current barrier,
  skips dialogue batches the authority has already completed and must dismiss
  the current one before the party advances.
- A disconnect or local scene cancellation removes that peer from the barrier.
  Remaining peers are never held until an AFK timeout.  If the floor host
  disconnects, the lowest remaining participant resumes from the last
  broadcast state, including already-recorded dismissals.
- A fatal host-side script error cancels the shared barrier.  A guest-side
  error withdraws only that guest.  Both paths release pending waits and run
  the scene's existing `finally` cleanup, which clears `inCutscene`, the HUD
  cutscene lock, stand-ins and leader-switch lock.
- Incidental/local dialogue is unchanged.  Graypatch lines, town chatter and
  other owner-local scenes do not enter the shared barrier merely because a
  party exists.

## Regression model

`cutscene-barrier.spec.ts` drives two and three replicas through an in-memory,
synchronous transport.  It covers out-of-order reading speed, final control
release, a late join at step 1, host loss with a ready peer retained, local
cancellation, and malformed wire payloads.  The state machine is free of
Angular, Phaser, clocks and WebRTC, so the schedules are deterministic.

Real two-client rendering and transport timing remain the operator's
Playwright/live-device proof; the fleet job intentionally does not run it.

## Operator recovery review

Two added regressions reproduced host withdrawal failing to announce its
successor and a stale same-step state reopening a completed barrier. The host
now announces a local withdrawal even when its party connection remains open;
terminal phases cannot regress. A dismissal still in flight when the host is
lost is replayed to the successor. Completion remains replayable after the
scene-facing handle releases, so a later request receives a terminal answer.

Early announcements are scoped to the run/floor, retained state is bounded,
and floor/scene or party teardown releases waits and clears pending state.
The outro's portrait preload is inside the cleanup scope. The spar arena test
now supplies the new scene service dependency through its real provider.

Final operator verification: 7,553 unit tests, 63 Chromium browser tests,
ESLint, 25 custom rules and application/spec/editor typechecks passed. The
real two-browser boss probe passed every spawn/position/control check: A was
at 9,8 and B at 10,8, each mirror agreed, and neither player was displaced.
One client recovered host event history successfully during the transition.

The boss probe now waits for live boss entities and player prompt readiness.
Its previous condition accepted the requested-arena flag together with regular
enemies left in the old store, so it checked positions before the intro ran.
