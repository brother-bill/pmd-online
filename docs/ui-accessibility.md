# UI accessibility guidelines

How the game's own UI meets its accessibility floors, one section per rule,
each naming where the rule lives in code and what holds it there. The model
these rules sit on (one magnification, the dialog pane's `zoom`, design space
and the canvas siblings) is `src/app/shared/config/ui-scale.config.ts`; read
its header before changing any size.

## Phone floors, in a dialog pane

_Since 2026-11-07 (hub UI audit, 2026-11-06)._

A dialog pane is `zoom: var(--ui-magnification)`, and on a phone
`uiMagnificationFloor` holds that at 0.96 to 1.3, so a control or a label
sized for a cursor on a desktop stays a cursor's size under a finger. The
audit measured tabs 27px tall, an Accept button 43×26, the rail's chevron 26px
square and secondary text at 7.6 to 11.9px on a 360×640 phone. Two floors fix
it, both declared once in `src/styles.scss` ("Phone floors"), both in real CSS
px divided by the zoom (`--ui-real-px`), and both only in a pane and the full
view (`app-full-view`):

- **A finger's target.** On a coarse pointer, `--ui-target-min` is 44 real px
  (`UI_TOUCH_TARGET_PX`) instead of SC 2.5.8's 24. Every control that already
  floors at the token (tabs, the rail's chevrons, the dialog's X, casino chips,
  ngx-ui's info tip, icon-grid cells) is then a finger's size on a phone and
  unchanged under a mouse. ngx-ui's game button floors at
  `--lib-game-btn-touch-target` on a coarse pointer (`_game-button.scss`,
  "Touch"), which a pane sets to the same 44. The same block floors ngx-ui's
  range and its scroll strip's paging arrows (`--lib-game-scroll-strip-arrow-width`,
  since the strip sizes those itself), a `<summary>`, a checkbox's or radio's
  label, text fields and selects.
  The custom scrollbar's hit column stays at 24: at 44 it would reach over the
  list beside it, and a finger scrolls the region itself.
- **The smallest text.** On a phone-sized screen (`UI_PHONE_LAYOUT_QUERY`),
  `--ui-text-floor` is 12 real px (`UI_TEXT_FLOOR_PX`), and 0 everywhere else,
  so a desktop is untouched. A font size under 12 authored px in a pane's
  stylesheet floors against it:

  ```css
  font-size: max(var(--ui-text-floor, 0px), calc(10px * var(--ui-font-scale, 1)));
  ```

  It is a floor rather than a bigger zoom because the zoom is what
  `UI_REFLOW_WIDTH` already spends: a phone's pane has exactly 320 authored px
  to lay out in.

Both tokens are 0 in design space (the HUD) and on the canvas siblings, which
are sized to their own box. The HUD dock's chat has its own text floor,
`--pmd-hud-text-floor`.

The trade, noted by the owner in the audit: bigger targets and text mean more
scrolling in the dense dialogs.

**What holds it:**

- `src/app/shared/config/ui-scale.config.spec.ts`, "UI phone floors": the
  tokens and their queries, and a sweep of every pane stylesheet that fails a
  font size under 12px written without the floor.
- `e2e/tests/ui-scale-probe.spec.ts`, "small phone, 360x640, every station": a
  touch context that opens every station `openHubStation` knows and Settings,
  and fails on a control under 44px either way or visible text under 12px
  (`e2e/helpers/phone-floors.ts`). It is a cold boot; its header says why.
