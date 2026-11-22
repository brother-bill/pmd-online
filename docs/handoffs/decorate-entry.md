# The Decorate entry in your own base — every state, one rule

Owner playtest 2026-11-20: in the base there was sometimes no Decorate at
all, and the operator could not make it happen by hand. This pass lists,
from the code, every condition that hid or disabled Decorate (the dock
button, F, the pad's Y), decides each one, and puts the decision in ONE
pure rule: `src/app/features/home/lib/decorate-entry.ts`.

- `houseDoor(facts)` is what a scene publishes once its ground is staged:
  where the player stands (`room` or `yard`) and whether the editor may open
  there (`open`, or blocked as `tent` / `frozen`), or null where the ground
  is not theirs.
- `decorateEntry(door, editorOpen)` is what the entry does: `hidden`,
  `open` (the room), `walk-in` (the yard) or `blocked` (with its reason).
  `HomeEditorStore.entry` holds it, and the dock and the key both read it.

## Every state, and what it does now

| State | Before | Now | Real bug? |
|---|---|---|---|
| My own yard (the camp outside my house) | no Decorate | **Decorate walks in through the door and opens the editor on the Yard** | yes: the owner standing in their base with control could not reach it |
| My tent (tier 0), in it or outside | nothing at all; F silent | Decorate shown, `aria-disabled`, the press says "a tent is a tent…" beside it | hidden on purpose, now says why |
| My own lot, "May decorate" off (frozen) | nothing | shown, `aria-disabled`, the press names the host | hidden on purpose, now says why |
| Pressed F, then walked out before the home read came back | the editor opened over the camp outside, with no room under it and the walker held | the open is dropped (`doorEpoch`) | yes, a race |
| A friend-plot walk in called off (failed handoff) | the show home's view stayed armed: the house's own door then led into the show home, with no Decorate | the view is cleared on the bail and on the house's own door | yes, narrow |
| A lot's target left standing (a `loadForView` refused while saving) | my own room could open the lot's editor and hide Residents | the room always sets its target (`lot ? lot.edit : null`) | defensive, not reproduced |
| A visited room or yard, a show home, another player's lot, a dev preview | hidden | hidden | right: not the player's to decorate |
| The editor itself up | hidden | hidden | right: Done is the way back |
| Renderer loading, models not settled, J, Escape to 2D, a 3D failure to the 2D fallback | unchanged door | unchanged door | not bugs: the scene keeps simulating behind every view and never re-publishes its door for one |
| Leaving and re-entering the house | the late-shutdown race was fixed in #1620 (`leaveHouse` owner) | kept, and the yard's door owns itself the same way | already fixed |
| The Plot / room overlay copy swap (pad as last device) | the outgoing copy's teardown unregisters the pad actions after the incoming copy registered them | unchanged: the incoming copy's registration effect runs after the teardown; now pinned by a spec | checked, not a bug |
| Phone layout | the button is a dock item on every layout | unchanged | not a bug |
| A cutscene or dialog holding input | the button stays drawn; F waits (`inputLive`) | unchanged | right: the walker is not the player's then |

## Behavior (decided)

- **The yard's Decorate walks in.** Doc 77 §2.1 kept the editor's entry in
  the house, and that stays true: the press walks the player through the
  house's door (the real `enterInterior`, door animation and curtain
  included) and the room opens the editor on the Yard. The wish rides in the
  room's scene data (`{ decorate: 'yard' }`), so it belongs to that one walk
  and cannot fire on a later entry. Since 2026-11-22 the editor's close walks
  the player back out to where they pressed it (`decorate-return.md`).
- **Blocked is `aria-disabled`, not `disabled`.** The button stays in the
  tab order, its reason is its description (`aria-describedby`), and a
  press (click, F, Y) shows the reason beside it in a `role="status"` line
  until the door changes. The reasons reuse existing, translated keys
  (`story.home.editor.no-room`, `story.home.plots.editor.frozen`), so no
  new i18n keys.
- **Visits stay hidden.** A disabled Decorate in every house visited would be
  the clutter #1620 and #1631 took away; the brief's subject is the player's
  own base.
- **A revoked lot keeps its entry, frozen** (it is still my lot), instead of
  losing it.

## Tests

- `features/home/lib/decorate-entry.spec.ts`: the rule, one row per state.
- `features/home/services/home-editor.store.spec.ts`: the door, the press,
  the blocked line, the revoke, the F-then-walk-out race (fails without the
  fix), `openOnYard`.
- `features/home/ui/home-editor/home-editor.component.spec.ts`: the dock in
  the yard, the tent and the frozen lot, by click, F and Y, and the overlay's
  Plot / room swap keeping Y.
- `features/home/scenes/decorate-door.scene.spec.ts`: each scene's door, the
  walk in and its scene data, the one open on arrival.
- `e2e/tests/decorate-entry.spec.ts`: one journey with real keys (yard, the
  door by walk-up and E, J, F into the 3D editor, Escape to 2D, F, J back,
  out by E, back in, and the yard's own Decorate opening on the Yard),
  asserting Decorate is in the dock and enabled after each. **Not run here:**
  a fleet job cannot run Playwright (`config/fleet-e2e-guard.mjs`); it
  typechecks (`tsc -p e2e/tsconfig.json`), and the nightly runs it.

Verification in this job: `pnpm run lint` (exit 0), `pnpm run typecheck`
(exit 0), `pnpm run test` (1557 files, 28,399 tests, all passing).
