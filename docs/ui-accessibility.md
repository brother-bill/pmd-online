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

## Dialogs on a phone: a fixed title and footer, or one column

_Since 2026-12-29 (owner: "header and footer span the full width; when the
dialog fills the screen the footer is at the bottom of the screen and the body
takes the space between; when the content is taller, the body scrolls between
a fixed header and footer")._

On a phone every dialog fills the safe area, and `PmdDialogFrameComponent`
lays it out. A dialog does nothing for it:

- **The title and the footer are the full width.** The scrollbar stands
  between them, not beside them.
- **The footer is at the foot of the screen**, under a short body too, and
  stays there while the body scrolls.
- **Except on a short screen**, 500px of height or less, a phone held
  sideways (`UI_SHORT_SCREEN_QUERY`; owner, 2027-01-01). The title row, the
  filters, the content and the footer are one scrolling column there, and only
  the X stays put. No dialog opts in or out: until then it hung on how much the
  title and the footer took, and slimmer footers had quietly fixed them again.
  A windowed list keeps a screenful of rows and its pager. An editor or a
  place that is the whole screen (`size="screen"`, `size="place"`) keeps its
  rows, and so does a reader that is one scroller already (the handbook, the
  credits roll).
- **Held upright, where the title and the footer would take over half the
  height** (`PINNED_MAX_SHARE`, the largest text), the footer scrolls with the
  content too. `pinFooter` keeps it fixed even there, for a dialog whose
  footer is its next step (Spinda's Café).
- **Focus stops clear of both.** The scroll region's `scroll-padding` is their
  two measured heights; whatever scrolls by hand reads it with `pinnedInsets`
  and `visibleHeight` (`pmd-dialog-scroll.directive.ts`).
- **A turned phone keeps what has focus in view**, either way up, in the
  content or the footer, if it was in view before the turn. One the player had
  scrolled off is left alone (`trackPinned`).

Put the closing buttons in `[pmdDialogFooter]`. Buttons that must stay in the
body (a form's Save, answers under a table's columns) go in one last row with
`appPmdDialogFootRow`: on a phone it is drawn as the footer, elsewhere it
changes nothing, and Tab order is the same everywhere.

**What holds it:**

- `pmd-dialog-frame-fill.spec.ts`: when the footer is fixed, the foot row, and
  that every dialog using one imports it.
- `e2e/tests/dialog-phone-fill.spec.ts`: at three phone shapes under a notch,
  the title and the footer are the frame's full width, the footer is at its
  foot, and every last control is reached by touch.

## Text fields on a touch screen

_Since 2026-12-10 (Discord #bugs, an iPhone 16 in Brave and Chrome)._

iOS zooms the page onto a focused text field, textarea or select whose font
is under 16px, and the game's canvas and overlays block the pinch that would
zoom it back out: tapping the Report box or the Storage filter left only part
of the game on screen until a new tab. So on any coarse pointer every such
field's font is at least `UI_FIELD_FONT_MIN_PX` (16), declared once in
`src/styles.scss` ("Text fields never zoom the page"), `!important` over a
component's own size. It is 16 both as the computed size and as drawn under a
pane's zoom, since WebKit's check could read either. The viewport meta keeps
pinch-zoom allowed; for a field that zooms anyway, `provideFocusZoomReset`
(`shared/providers/focus-zoom-reset.provider.ts`) puts the page back at scale
1 when the field loses focus, and only for a zoom that field made.

**What holds it:**

- `src/app/shared/config/ui-scale.config.spec.ts`, "UI text fields": the rule,
  its type list (`typed-text.ts`'s `NON_TEXT_INPUT_TYPES`) and the arithmetic
  at every phone zoom and text size.
- `e2e/tests/ui-scale-probe.spec.ts`, "small phone, 360x640, every station":
  `helpers/phone-floors.ts` reports a field under 16px in every station,
  every Settings tab and the issue report.

## The HUD's tab order

_Since 2026-12-10 (owner, 2026-12-09: "I can't tab through the HUD UI on my
keyboard. Can't reach the friends button in the bottom right or the
dungeon/chat log or buttons inside.")._

Every HUD control is a tab stop, by Tab and Shift+Tab alone, with the app's
one focus ring on it. A **list** or a **toolbar** is ONE stop: Tab lands on
its current item, and the arrows (Home and End too) move within it, as a
roving tabindex. That is ngx-ui's `libRovingToolbar` (horizontal, or
`orientation="vertical"` with `[wrap]="false"` for a column) or CDK's
`FocusKeyManager`, never a hand-written walk.

The order is the DOM's, in three parts, because the game host mounts them
in that order (`phaser-game.component.html`): the scene's HUD
(`app-ui-overlay`), then the dock (`app-hud-dock`), then the chat panel
(`app-chat-widget`). Past the chat the browser's own toolbar takes focus,
and the next Tab comes back in at the start.

**On a floor** (`DungeonHudOverlayComponent`):

1. The party panel, ONE stop (doc 86 §6 row 1): Up and Down walk Status
   (and Co-op in a party), the leader's card, each teammate's card and a
   peer's mute toggle, and the panel's collapse tab.
2. The minimap's button (Enter opts in to its cursor, doc 86 §2.3), then
   the requests.
3. The bottom bar, left to right: the view toolbar (one stop), the move
   cards (one stop, the button for the moves out of sight with them), the
   handle that sizes the bar (the arrows size it; on a pad, Down from a move
   card reaches it and A grabs it), the quick items (one stop), then Bag and
   Menu (one stop, Left and Right between them).
4. The chat panel (below).

**In town**, the scene draws no HUD of its own, so it starts at the dock:
the bottom-right row, corner first (the Friends button when requests are
waiting; the quick mute when the game is muted), then the chat panel.

**At Whiscash Pond**, inside its focus trap: the bar, the scene, the camera
row, the result card's buttons, Cast, then the chat panel. The chat comes
after Cast so that Shift+Tab from Cast still reaches Keep and Let it go.

**The chat panel**, in all three: the head (the channel button, when there is a
choice and always on a floor, where its menu also picks what the log shows; the
move handle, the fold arrow, the resize handle), the log (ONE stop, a scrollable
`role="log"`: while composing, Up and Down walk its rows' mute toggles and
Reports, Home and End go to the oldest and the newest), Quick Chat, the field
(its focus opens the composer, as a click does), the on-screen keyboard and
Send. A log made too narrow for the field has one button there instead, which
opens the composer.

**The game keeps its keys.** Focus on the canvas or the page is the game's:
the walker's arrows, Escape for the menu, the HUD's direct keys. Keyboard
focus arriving in the dungeon HUD (a Tab onto a move card, say) is F6 without
the F6: HUD focus mode starts, so the arrows are the toolbar's and not the
walker's. Escape, a click on the game, or Tab out of every group gives the
game its keys back. In the chat panel chat holds the keys while it has focus
(`ChatService.inputCaptured`); Escape there, or Tab or Shift+Tab out of it,
rests the composer and hands them back, with the draft kept.

**What holds it:**

- `e2e/tests/hud-keyboard-walk.spec.ts`: real Tab, Shift+Tab, arrows and
  Escape in a browser. In the square it walks the chat panel both ways and
  checks that Escape gives the game its keys back. On a floor (with a
  partner, so the team column is drawn) it walks the whole HUD in the order
  above, checks each list and toolbar is one stop, and checks that an arrow
  on the move cards is the toolbar's and the walker answers again after
  Escape. Every stop must show the ring on a visible box.
- `e2e/tests/home-friends.spec.ts`: the signed-in square, Tab from the game
  to the dock's Friends button, Enter opening the Friends list.
- Unit specs beside each piece: `chat-widget.component.spec.ts` ("the HUD
  tab order"), `dungeon-hud-overlay.component.spec.ts` (HUD focus mode from
  a Tab), `party-sidebar.component.spec.ts` (the team column), `hud-input-standard.spec.ts` (doc 86 §6, the party panel, Bag and Menu and the minimap by key and pad), and ngx-ui's
  `lib-roving-toolbar.directive.spec.ts` (orientation and wrap).

A new HUD control goes in this order where its DOM position puts it, and in
the walk spec's `STOP_NAMES`; a new list or toolbar in the HUD is one stop.

## A held confirm stays on its control

_Since 2026-12-31 (a held Enter at the shop sold one item after another)._

A held Enter repeats as keydown and a held A as another press, each on
whatever has focus by then. So `DialogService` keeps to one rule for every
dialog and every panel that claims the pad (`ConfirmHold`,
`src/app/shared/lib/input/confirm-hold.ts`):

- **A confirm that is held activates only the control it was pressed on.**
  Once a repeat meets another control the press is spent until it is let go,
  and with focus on nothing (the row went, and its button with it) a held A no
  longer walks to the next control.
- **One button that serves many rows says which row it is on**:
  `data-pmd-hold-subject` on it or around it. A detail pane's Sell is the same
  button for every item, and `lib-game-menu` draws every page on the same
  buttons, so the element alone cannot tell. `app-pmd-item-shelf` sets it from
  its detail (`rowKey`, else `itemId`, else `label`): give a `rowKey` where two
  rows can be of one item.
- **A press that sells, pays or uses something up counts once.** Copies of one
  thing go on while a button is held only where they can be put back
  (Deposit). Everywhere else the action calls
  `DialogService.ignoreHeldConfirm`, and several at once is a button of its
  own that asks first (`docs/audit/bulk-actions.md`).
- **Reading on is the exception**: the story box's button carries
  `data-pmd-hold-reads-on`, so a held press reads line after line, and stops at
  a choice and at whatever comes after the story.
- **F and Y are one press, one move**, and so is A in the town and dungeon
  menus: their pad actions do not repeat.

A new list needs nothing. A pane or a menu whose buttons are reused for another
row needs the subject. Press it in a spec with `holdKey` and `holdPad`
(`src/testing/hold-confirm.ts`).

## Item windows: focus and a held button

_Since 2026-12-29 (owner: "A must be released and pressed again before it
does anything in details it just opened")._

The windows on the shared item shelf (`app-pmd-item-shelf`: Kangaskhan
Storage and the home chest, the Kecleon shops and Sudowoodo's Wares, the five
Trade Post counters, the trade table, the juice bar and the Pit's restock)
follow one set of rules:

- **They open on a control that starts the visit**: the open tab, or the
  first item where there are no tabs.
- **A press on an item moves focus into its details**, on the main action or
  on How many. Escape or B goes back to that item.
- **The press that moved focus does nothing where it lands.** A held A, Enter
  or Space repeats, so it is dropped until it is let go
  (`DialogService.ignoreHeldConfirm`). The shelf calls it whenever focus
  crosses between the items and the details, either way, so a window on the
  shelf adds nothing. A fresh press held on Deposit goes on depositing, for
  copies of that item only (next section).
- **Focus never stays on a control that went or was disabled.** A window
  whose action can do that puts focus on the item, or on the "empty" line.
- **Tab goes tabs, filters, items, details, footer, X.** The X is last in
  every dialog.

`item-shelf.component.spec.ts` and `dialog-input-claim.spec.ts` hold the held
press, with the real pad service.
