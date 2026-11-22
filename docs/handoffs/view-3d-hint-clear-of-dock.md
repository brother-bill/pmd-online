# The 3D views' "return to 2D" hint, clear of the HUD dock

The issue: on the West Road at 2560x1440 (main 804ad5bd2), in 3D, the
one-time hint "Press J or choose “2D view” to return to 2D." sat at
`left: 1em; bottom: 1em`. On a desktop the chat's Quick Chat log docks
bottom-left (the dock's start lane, `chat-widget`'s `dockSide`), so the chat
bar covered all of the hint except its top ~10px, close button included.

## What changed

- `HudDockService.clearance` (new signal, `HudDockClearance`): how far the
  dock's parts reach in from the canvas box's bottom and top edges, in
  screen px. `app-hud-dock` publishes it beside its other reaches, from the
  end row (the host box) and the desktop start lane, through the pure
  `hudDockClearance(parts, box)` in `hud-dock.component.ts`. Each part
  counts toward the edge it is nearer.
- `View3dHintComponent` reads it through `view3dHintPlacement`:
  - a bottom corner docked (desktop): `bottom` = the taller corner's
    reach + 8px, so it stands above the chat log and above "2D view" /
    Decorate / Residents;
  - only the top docked (touch landscape): class `under-dock`, `top` = the
    row's reach + 8px, at the right inset, `max-width: min(35em, 55%)`, so
    it stays out of the camera buttons (top-left) and the deck's stick
    (bottom-left);
  - nothing docked in the box (portrait phone, dock under the strip): the
    stylesheet's 1em, as before.
- The hint keeps its ngx-ui parts (`libGameBtn` ghost close button,
  `lib-icon`). Nothing new is local: the placement comes from the one dock.

## Behavior (decided)

- The hint is NOT a dock item. In the dock it would widen the end row,
  which the hub clock's inline reach and the story box's placement read, so
  it stands clear of the dock by the dock's published clearance instead.
- In touch landscape it moves from the bottom-left (over the virtual stick)
  to under the top-right dock row.
- Gap from the dock: 8px real px (`VIEW_3D_HINT_DOCK_GAP_PX`).

## Proof

- `view-3d-hint.component.spec.ts`: the real `app-hud-dock` (chat and
  "2D view" items) and the real hint in one canvas box at 2560x1440,
  844x390 (touch landscape) and 390x844 (touch portrait). jsdom lays nothing
  out, so each case hands the dock the boxes its parts take there (the
  desktop's from the owner's screenshot). The dock publishes its clearance,
  and the hint's box (its anchored edge from its inline style, a generous
  height bound) must meet no dock part and stay in the canvas. The close
  button then closes it. With the placement reverted, the desktop case
  fails.
- `hud-dock.component.spec.ts`: `hudDockClearance` cases.

## Verification

- `pnpm run lint`: pass (and `eslint . --no-cache`, since exported types
  in `shared/` changed: 0 errors).
- `pnpm run typecheck`: the app project passed in the script. The cold
  spec project died at the script's 4 GiB heap (exit 134; CLAUDE.md's
  "~2.8 GiB" peak is out of date), so spec, editor, e2e and scripts were
  run by hand with `--max-old-space-size=6144`: all pass.
- `pnpm run test:dir src/app/features/home …overlays …ui-colours …ui-scale`:
  210 files, 6730 passed. Dock consumers (chat, touch controls, dungeon
  HUD, shell): 67 files, 694 passed.
- Not run: the full `pnpm run test` (8 GiB box), and no e2e
  (`FLEET_E2E_STATE_DIR` is unset here, so the fleet guard refuses
  Playwright). No in-browser look at the three viewports was taken.

## Follow-ups

- The camp's `.graphics-notice` (the Auto step-down notice,
  `camp-3d-view.component.ts`, `left/bottom: 0.65em`) sits in the same
  bottom-left corner and very likely has the same overlap with the chat
  log. It can stand clear the same way, from `HudDockService.clearance`.
- `pnpm run typecheck`'s 4 GiB heap is too small for a cold spec project.
