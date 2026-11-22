# pmd-online: the decorating HUD's Done and 2D view (owner playtest 2026-11-21)

Owner: "The done button should be bigger when decorating. The 2D view
button should be moved/tinier." This is the 3D decorating surface
(`Home3dOverlayComponent` with the docked `HomeEditorComponent`). The 2D
editor is unchanged.

## What changed

| File | Change |
|---|---|
| `features/home/ui/home-3d/home-3d-overlay.component.ts` | Done is the surface bar's filled `libGameBtn` (the default primary variant) at the bar's right end: the bar title's size on screen (14px x `--ui-magnification` through the zoom), at least 48 real px tall, with a keycap for the key that leaves the editor in front of the word "Done" (its accessible name). It calls `HomeEditorStore.close()` and is disabled while the editor saves. The quick-actions row and its `app-view-3d-toggle` are gone. The J / L3 key still goes back to 2D |
| `features/home/ui/home-editor/home-editor.component.ts` | Docked, the header row has no Done. It leads with a small "2D view" icon button (ngx-ui `lib-icon` `2d`, `aria-label` "2D view", `aria-keyshortcuts` J) with ngx-ui's `libTooltip` "[J] 2D view". `DONE_ICON` and `keyShortcuts` are exported for the overlay |
| `src/styles.scss` | `.pmd-hud-tooltip lib-tooltip-content`: the lib tooltip's CDK pane is unscaled screen space, so its 12px drew a third of the row's size at 1440p. It is now 9px x `--ui-magnification`, at least 12px, in the game font |
| `libs/ngx-ui` (superproject commit) | The `2d` Material Symbol added to `icon-names.json`, and the sprite regenerated |
| `i18n/translation-state.json` | Its own commit. The manifest had no record for #1704's 23 Sudowoodo Wares keys, so `i18n-keys.spec.ts` failed on `main`. Fixed with `pnpm run i18n:state` |
| Specs | `home-3d-overlay.component.spec.ts` (Done: on the bar, primary, its name and keycap, outside `.room`, the 48px rule, close and the saving hold), `home-editor.component.spec.ts` (the docked icon button and its tooltip, no Done in the docked row, Done kept in 2D), `ui-scale.config.spec.ts` (Done sized through the zoom; `app-view-3d-toggle` now only in the two walk hosts) |
| e2e | `home-3d.spec.ts`: a new test at 2560x1440, 1280x720, 390x844 and 844x390, with a piece in hand at the room's top-right cell. It checks that Done is at least 48px, is the bigger target, never overlaps the piece toolbar and stays above it, and that "2D view" is an icon of at least 24px, far from Done, whose tooltip shows "[J] 2D view" at the magnified size. Then the real Done closes the editor. It also updates the yard test's Done locator, and `decorate-entry.spec.ts`'s Done (page-wide, exact name) |
| `docs/review/decorating-hud-done/` | Screenshots from the e2e build, live CDN: all four shapes with a piece in hand, the open Bag at 2560x1440 and 390x844, and the tooltip |

## Behavior (decided)

- **Done goes in the surface's title bar, not a corner of the room.** The
  piece toolbar is clamped inside `.room`. The bar sits above the room, so
  the two cannot overlap at any size or piece position, and nothing has to
  be measured or reserved. Top right is also where a modal editor's Done
  usually goes.
- **Done's keycap is F**: HOME_DONE's own binding if a player set one
  (none ships), otherwise the editor's open/close key (HOME_EDITOR, F). F
  already leaves the editor from 3D (checked in the browser). On a pad the
  keycap is HOME_DONE's button, and none ships: every pad button is taken,
  and B from the open Bag leads to the 2D editor. Adding a Done pad button
  is a separate decision. On touch there is no keycap.
- **"2D view" leads the docked header row** (before the room switch, the
  Bag and Controls), so it is the farthest of those from Done. At 2560x1440
  it is 58x53 px and about 1240 px from Done. On phones it is 24.5 px, the
  row's 2.5.8 size. The lib's coarse-pointer floor still applies on a real
  touch device.
- **The tooltip shows the key** ("[J] 2D view"), so the description a
  screen reader hears adds the key to the name.
- The Done and Bag art (`icon/Editor_Done.None.png`, `Editor_Bag.None.png`)
  returns 404 on the CDN today. Both fall back to words, as before. No
  placeholder art is drawn.
- The 2D editor keeps its small header-row Done. The ticket is about 3D,
  which is primary.

## Verification

- `pnpm run lint`, `pnpm run typecheck`: clean.
- `pnpm run test:dir src/app/features/home src/app/shared/config src/app/i18n-keys.spec.ts`:
  7614 passed, with the manifest fix in.
- The full `pnpm run test`: see the job's final message.
- Playwright: this runner sets no `FLEET_E2E_STATE_DIR`, so the fleet
  guard refuses `playwright test` here, and the new e2e test has NOT been
  run under the test runner. A one-browser probe script (the
  `scripts/probe-*.cjs` pattern, not committed) ran the same steps and
  assertions against `pnpm run e2e:build` with the live CDN. Everything
  passed, including F and the Done click closing the editor. The
  screenshots above are from that run.

## Follow-ups

- The piece toolbar's own tooltips (`libGameActionBarItem`) still use the
  lib's flat 12px. They could take `.pmd-hud-tooltip` if ngx-ui's item
  directive exposes `libTooltipClass`.
