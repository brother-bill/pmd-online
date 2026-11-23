# 3D camp: Sudowoodo behind his stall, a compact touch panel, no "Press J" hint

Owner, 2026-11-23, looking at the `docs/review/sudowoodo-stall/` shots.

## What changed

1. **Sudowoodo stands behind the counter in 3D.** A billboard is drawn at one
   depth: an upright plane through its feet, moved 0.35 world units
   (11.2 px) toward the camera (`PMD_BILLBOARD_DEPTH_NUDGE`). His feet were
   only 4.5 px behind the stand model's back edge, so that plane stood 6.7 px
   inside the 13 px counter. The counter's back half then drew behind him and
   its front half over him. The camp's frame now puts him 12 px back
   (`WARES_KEEPER_3D_OFFSET`, `waresKeeper3dPoint`, `PlotScene.waresKeeperFrames`).
   His feet are 16.5 px behind the back edge, which leaves 5.3 px of clear
   space past the nudge, and he is still inside the stall's solid box. The 2D
   keeper, the collider, the walk-up spot, the prompt and the stand model
   all stay where they were. I measured the model's depth from the CDN file
   (desktop tier: z ±0.1257 of a 1.0-wide file) and recorded it as
   `WARES_STALL_MODEL_HALF_DEPTH`.
2. **Touch panel.** Walking the 3D camp on a touch device
   (`TouchDeviceService.isTouchDevice`), the camera strip becomes one compact
   panel with seven icon-only ngx-ui buttons: rotate left, rotate right, zoom
   in, zoom out, recenter, Decorate (`edit` icon) and 2D view (`2d` icon).
   It is a two-column grid at the top left (`VIEW_3D_TOUCH_PANEL`,
   `View3dCameraToolsComponent.panel`). No key text is drawn: each key goes
   in `aria-keyshortcuts` and the title. While the panel stands, the HUD dock
   leaves out its own "[J] 2D view" and "[F] Decorate"
   (`View3dHudPanelService`). A refused Decorate (a tent, a frozen lot) stays
   in the panel with `aria-disabled` and a description of why, and a press
   still docks the reason line.
3. **The "Press J or choose 2D view to return to 2D" hint is gone**
   everywhere: `View3dHintComponent`, `Home3dWalkHintService`, their specs,
   and the three `walk-hint-*` keys in en, es and ja (translation state
   regenerated).

## Behavior (decided)

- Button size: 28x28 CSS px boxes, 4 px apart, 3 px frame padding. The glyph
  keeps its 1.2em (about 19 px on a phone), so the padding is about 4 px a
  side, down from 7 px (32 px strip) and 13 px (44 px strip). That is over
  2.5.8's 24 px. Every button keeps its name and the global gold focus ring.
- Recenter: icon only on touch. On desktop it keeps its words, because a wide
  screen has room. A narrow desktop window that is not a touch device keeps
  the desktop strip.
- Two columns down the left edge rather than one row along the top, because
  a top row ran into the prompt chip over the stall at 390 px. Measured in
  the e2e build: the panel spans x 10-70 and y 10-138 at both 390x844 (the
  canvas strip is 390x180) and 844x390.
- The camp's touch strip no longer folds while walking: the panel holds
  "2D view", which must stay reachable. Editing on touch keeps the two turns
  behind their fold toggle, as before. The lake keeps its turns-only
  folding strip (`camp3dCameraTools({ turnsOnly })`).
- "Four camera turns": the camp has three stops (-0.4, 0, 0.4). The spec
  checks every stop and every twentieth of the way between them. The stage
  set's ±π/4 bound is not a camp turn, and at the closest zoom it still
  overlaps by a hair.
- Scope: the camp only. The house room's 3D walk (`Home3dWalkHostComponent`)
  keeps its dock "2D view" and Decorate on touch. Its hint is gone.
- `HudDockService.clearance` has no reader now that the hint is gone. It is
  left in place.

## Tests

- `view-3d/camp/wares-stall-3d.spec.ts`: on every camp, the ground point is
  behind the counter by the nudge plus 3 px and inside the stall box. Through
  the real camp camera at every turn and three zooms, every card point the
  counter covers sorts behind it (the shader's CPU twin). The old 2D point
  fails the same check.
- `view-3d-camera-tools.component.spec.ts`: the panel is icon-only, named,
  titled, with keys only in `aria-keyshortcuts`; refused buttons are
  `aria-disabled` and described; Enter and Space work; sizes come from
  `VIEW_3D_TOUCH_PANEL`; the fit at 390x844 and 844x390.
- `camp-3d-view.component.spec.ts`: the panel's seven commands, presses
  routed to the camera, Decorate and 2D, a refused or hidden Decorate, and
  the dock getting its buttons back on destroy.
- `camp-3d-walk-host`, `home-3d-walk-host` and `home-editor` specs: the dock
  drops and restores "2D view" and Decorate, the refused press's line still
  docks, and no hint appears.

Run: `pnpm run typecheck` and `pnpm run lint` passed, and so did
`pnpm run test:dir src/app/features/home` (204 files, 6212 tests) plus the
ui-scale, fishing, i18n-keys, chat, shell and overlay specs. In the full
`pnpm run test` (ng test, AOT), 1626 of 1627 files and 28907 tests passed.
The one failure was `ui-colours.config.spec.ts`, which read the camera
strip's source for a one-line `host:` and expected the walk hosts to draw
`<app-view-3d-hint`. Both checks are updated: the regex now allows a
multi-line host block, and the spec asserts the hint is absent. That file
passes under `test:dir`, but the full suite was not run again after the fix. No e2e spec was touched, so none was
run. The screenshots come from `scripts/capture-wares-stall.cjs`, which has a
new `TOUCH=1` mode, run against the e2e build.
