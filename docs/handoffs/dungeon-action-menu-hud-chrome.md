# Dungeon Action menu on the HUD's panel chrome

Owner, 2026-11-23: "the Action dialog menu background color is not matching
the UI of the rest of the dungeon HUD which is this more dark blue navy feel
with a slightly separate header color."

NOT auto-land: the operator screenshots the menu next to the HUD on desktop
and on a phone before merging.

## Why it differed

`DungeonGroundMenuComponent` (every page: main, bag/throw, party, member,
tactics, quick, take, link moves, paging) draws its panel from the shared
Tab-menu sheet `shared/components/overlays/pmd-menu-panel.scss`, which the
hub's Tab menu also wears. That sheet paints its own surface:

| part | Action menu (before) | dungeon HUD family |
|---|---|---|
| fill | `--pmd-menu-panel-bg`, translucent `rgba(16, 24, 48, 0.9)` | `--dhud-panel-top` → `--dhud-panel-bg` gradient, opaque |
| frame | `--hud-panel-border`, 2px white at 0.28 | 1px `--dhud-frame-soft` (soft blue) |
| radius / drop | 8px, none | 12px, the family's drop |
| title | plain row, white, white hairline under it | `chrome.header-strip`: gold on the `--dhud-header-bg` wash |

So the cause was the shared sheet's own colors, not a missing ngx-ui variant
or a missing class. The rows are ngx-ui's `lib-game-menu` and `libGameBtn`
(ghost), themed through tokens, and they needed no ngx-ui change.

## What changed

- `dungeon-ground-menu.component.ts`: the panel gets a `dhud-surface` class.
  `.ground-menu.dhud-surface` includes `chrome.panel-frame`, and its title
  includes `chrome.header-strip(16px, top)`, flush with the top edge
  (`padding-top: 0` on the panel; the title keeps the shared
  `--pmd-menu-inset` on its left). The info line's divider is
  `--dhud-frame-soft`. The selector uses a doubled class so it wins over the
  shared sheet whatever order the compiler emits the two in (AOT puts
  `styleUrls` first, JIT puts them last).
- The hub's Tab menu is unchanged: it does not carry `dhud-surface`.
- Geometry, inset, row heights, the gold focus ring (global, plus
  `.lib-game-focus-strong`), the blinking cursor and the touch layout are
  unchanged. The dungeon menu has no band-sheet layout (only the hub menu
  uses `.sheet`).
- Two new tokens in `src/styles.scss`, beside the other `--dhud-*` tokens:
  `--dhud-pp-out` (`#ffb8b8`, a spent move) and `--dhud-ally-armed`
  (`#ffb59c`, the bold "hits allies" when someone is in the blast). On the
  new surface the old `#ffabab` dropped to 4.45:1 on the cursor row's wash
  at the gradient's light end, and the old `#ff8a65` was 3.5:1 there (it
  was already short on the old panel too).

## Sibling dungeon overlays checked

- **Move wheel** (`dungeon-move-wheel.component.ts`): same mismatch. The
  spokes were black `--hud-panel-bg` with an info-blue frame. Fixed: each
  spoke includes `chrome.panel-frame`, with the frame, corner and drop
  restated in em (`1em / 14` is one design px there, since the wheel is
  screen space). Its spent move (`#f44336`, 3.4:1 on the panel) and armed
  warning use the two new tokens.
- **Quick items** (`dungeon-quick-items.component.ts`): already on the
  `--dhud-*` tokens inside the bottom bar's panel. No change.
- **Result overlay** (`dungeon-result-overlay.component.ts`): has no markup
  of its own. Defeat opens `DungeonDefeatDialogComponent` through
  `DialogService` (the dialog frame, like every dialog). No change.
- **Floor card** (`dungeon-floor-card.component.ts`): has no markup of its
  own. It announces into the log, and the card is the shared loading
  curtain. No change.
- **Friendly-fire confirm** (`friendly-fire-confirm.ts`): a
  `DialogService.confirm()`, the dialog frame. No change.

## Behavior (decided)

- The Action menu takes the HUD chrome through the existing mixins rather
  than a new token set on the shared sheet, because the hub's Tab menu
  shares that sheet and was not part of the request.
- The cursor row's 0.15 white wash stays. The two text colors that fell
  under AA on it moved to new tokens instead.
- The move wheel's spoke frame is the family's soft blue rather than the
  info blue. An empty spoke still dims and reads "—".

## Specs

- `menu-panel.layout.spec.ts`: the border width in the fit arithmetic now
  comes from `_dungeon-hud-chrome.scss`'s `$frame-width`. The no-padding
  rule allows exactly the header strip's padding, on the shared inset. The
  contrast block is split in two: the shared translucent fill (the hub's) and
  the Action menu on the HUD panel (both gradient ends, the header wash, and
  both cursor washes). The Action menu block also asserts that the menu
  includes the mixins and has no literal fill or text color.
- `ui-colours.config.spec.ts`: both new tokens at 4.5:1 on both gradient ends
  and on the wash. The move wheel's spokes include `chrome.panel-frame` and
  use the tokens.

## Baselines

No e2e spec takes a screenshot (`toHaveScreenshot` / `toMatchSnapshot` appear
nowhere under `e2e/`), so no VRT baseline needs regenerating. The e2e specs
that open the menu (`dungeon-run`, `activation-keys`) and the wheel
(`move-wheel`) assert behavior and geometry, not color. They were not run in
this job.
