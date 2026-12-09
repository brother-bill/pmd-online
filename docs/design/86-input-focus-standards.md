# 86. Input and focus standards: one stop per group, the same keys everywhere

_Provenance: **a standard the owner and the operator agreed** (2026-12-04,
from the owner's request to improve the dungeon HUD's quick item bar "and
write down the game's input and focus standards so every list and HUD group
behaves the same way on keyboard, gamepad, mouse and touch"). §2 is that
agreement, written down. §3 to §5 apply it, and the quick item strip (§4)
is the first surface built to it (fleet job 8048; no longer paged since
#6105, see §4). The choices that job
made are marked **Behavior (decided)**. §6 lists the surfaces that do not
conform yet. It is a list, not fixes._

The rules sit on top of the monorepo's WCAG 2.2 AA bar
(`guidelines/PROJECT.md`) and the app's "Accessibility and controls"
section in `apps/pmd-online/CLAUDE.md` (ngx-ui first, the focus ring is
ngx-ui's, Enter and Space press every button-like control). Those are not
repeated here.

## §1 Why a standard

Each surface had settled its own keys. The bag and the Team box page with
LT/RT, the hub's Tab menu with its own keys, the HUD's party panel is a run
of Tab stops, the minimap answers arrows as soon as it has focus, and the
quick bar had eight fixed slots with no way to reach a ninth stack. A
player who learns one surface should already know the next. A new surface
follows the rules below, and a surface that breaks one is a bug to file
(§6).

## §2 The standard

### 2.1 One stop per group

A composite widget (toolbar, listbox, grid, tab list, carousel) is ONE Tab
stop with a roving tabindex: the item that last held focus is `tabindex="0"`,
every other item is `-1`. Tab and Shift+Tab move between groups, never
through every item. In dungeon HUD focus mode, F6 or the pad's group switch
(`dhud.hud-focus`, R3 by default) moves between groups
(`HUD_FOCUS_GROUPS`, `hud-focus.ts`).

The patterns follow the WAI-ARIA APG and Angular Aria
(`guidelines/frontend/a11y/angular-aria/`: `toolbar.md`, `listbox.md`,
`grid.md`, `tabs.md`, `menu.md`). The game's building blocks are ngx-ui's
`libRovingToolbar`, `lib-game-menu` and the local `appPmdCursorList` /
`appPmdIconGrid`. A new composite widget is built from them, never from
hand-written tabindex juggling.

### 2.2 Inside a group

| Input | Keyboard | Pad | Pointer |
|---|---|---|---|
| Move | Arrows | D-pad, left stick | (hover does nothing on its own) |
| To the ends | Home / End | (none) | (none) |
| Activate | Enter / Space | A | Click / tap |
| Leave | Escape | B | Click elsewhere |

Escape or B leaves to the group (or closes the popup), and focus returns
to where it came from.

### 2.3 Opting in to a group that needs the arrows

Entering a group that needs its own arrow keys, where arrows would
otherwise also walk the player (a grid on the floor): focus lands on the
GROUP first, and Enter or A opts in to moving inside it. Escape or B opts
out, back to the group. A simple toolbar does not need the opt-in step: its
arrows only move between its buttons, and HUD focus mode already holds the
walker's keys (`isDungeonInputCaptured`).

### 2.4 Paging is the same everywhere

| What | Keyboard | Pad | Binding |
|---|---|---|---|
| Switch tab or category | Q / E | LB / RB | `DIALOG_TAB_PREV` / `NEXT` |
| Change page in one list | PageUp / PageDown | LT / RT | `DIALOG_PAGE_PREV` / `NEXT` |

These are the game's existing dialog bindings (`input-bindings.config.ts`).
A HUD or menu surface reuses them and does not invent new ones. The pad half
of the page pair is read off the triggers' analog travel by ONE service,
`DialogPageInputService`, and handed to ONE owner, `PageOwnerService`: the
active page owner of the pane that is driving input. Outside any pane (the
dungeon HUD) that means only the owner holding focus. A pager that is not a
cursor list or icon grid takes part through `appPmdPager`. Nothing
subscribes to the triggers on its own, or one pull turns two things.

### 2.5 Show that there is more

Every paged or scrollable surface shows that there is more: visible arrows,
a page count ("2/3"), or both. An edge fade or a hidden scrollbar is never
the only sign. An arrow at the end of the pages is DISABLED, not hidden, so
the layout does not jump and the player sees the end.

### 2.6 A pointer path and a keyboard / pad path for every action

Every action has a visible button for the pointer and a key and pad route.
Nothing is drag-only (WCAG 2.5.7): a swipe or a wheel may be a shortcut,
never the only way. Nothing is hover-only. A touch target is at least 24 CSS
px (2.5.8, `--ui-target-min` in design space), 44 where the deck's floor
applies.

### 2.7 Focus

Focus is always visible (WCAG 2.4.7, 2.4.11: ngx-ui's ring, `:focus`, never
removed). It is never moved without the player's input: a page turn moves
focus only if focus was already inside the list it turned (doc 29 §3.2,
`PageOwner.pageBy`), and a pointer press on a HUD control never takes focus
(its `mousedown` is canceled, so Space after a tap is still the walker's).
Focus is restored after a popup closes, to the control that opened it.

### 2.8 Rebinds and hints

Every new binding goes through `input-bindings.config.ts`, so Settings →
Controls can remap it, and every on-screen hint names the bound key and pad
button through `controls-labels.ts` (`keyName`, `padButtonName` with
`InputDeviceService.padFamily()`), so a DualSense shows L2/R2 and a Switch
pad ZL/ZR. A hint never hard-codes a glyph.

## §3 Keys inside a paged strip

A strip pages its items rather than scrolling them, and the keys of §2.2
carry across its pages:

- the arrows move inside the page, and off either end of it continue on the
  next or previous page (the first item there, or the last);
- off the very ends of the strip the arrows wrap round it, the way the
  roving toolbar wraps round one page;
- Home and End reach the first and last item of the WHOLE strip;
- PageUp / PageDown and LT / RT turn a page and keep the cell (or the last
  filled one on a short last page);
- Up and Down move a row where the page is a grid, and stay put off its
  edge.

**Behavior (decided):** the arrows wrap at the strip's ends while ‹ › and
PageUp / PageDown stop there. The arrows wrap because the toolbar they
extend wraps (one page in all behaves exactly as before), and page turns
stop because their buttons say where the end is (§2.5).

## §4 The dungeon HUD's quick item strip (built)

`DungeonQuickItemsComponent` (`features/dungeon/ui/hud/`), doc 69 §3 [I].

**2026-12-09 (#6105, doc 69 D13): the strip is no longer paged.** Its
slots are the player's own eight now, filled from the bag, so there is no
ninth stack for it to reach: the Bag key (`dhud.bag`, I by default) opens
the bag itself. The pages of 2026-12-04 (‹ ›, the "2/3" count, "Items page
2 of 3", PageUp / PageDown and LT / RT through `appPmdPager`, the wheel and
the swipe, and `BALANCE.quickBarWheelGapMs` / `quickBarSwipeMinPx`) are
gone. §3 still stands for any strip that does page.

- **Eight fixed cells.** Cell n is slot n, always, pressed by Shift+n
  (`DUNGEON_ITEM_ACTIONS`), and each name carries its key ("Oran Berry, 3,
  Shift + 1"). Every cell is a `libGameBtn`, the empty ones too ("Quick
  slot 3, empty, Shift + 3. Choose an item"), so a strip with nothing
  assigned is still a stop F6 reaches. A cell whose item has run out is
  `aria-disabled` ("Oran Berry, none left, Shift + 1"), and ngx-ui's roving
  toolbar steps over it; its click and its key still answer, with "No Oran
  Berry left." The phone keeps its own bar (doc 69 H10): the strip still
  folds away there.
- **One stop.** The cells are one `libRovingToolbar`: Left / Right, Home
  and End are its own, wrapping round all eight. F6 lands on its current
  cell and the next F6 leaves it.
- **Up / Down move a row** of the 4×2 grid, and stay put at its edge or
  over a spent cell. They are handled in a capture listener on the strip,
  which cancels the key's default only and never stops the event, so
  Phaser's window listener still sees it (`scope-phaser-keyboard.ts`).
- **Focus:** a cell pressed in HUD focus mode gets focus back when the
  player backs out of what it opened (its action list, or the bag in
  "choose for slot n" mode), and after choosing a slot's item. One button
  per cell whatever it holds, so the element focus returns to is the one
  that was pressed.
- **No double firing.** Checked on 2026-12-04: the floor's own pad polling
  (`dungeon-player.ts`) reads the stick, the d-pad and A, never the
  triggers or bumpers, and the whole floor stands down in focus mode
  (`isDungeonInputCaptured`). The A that pressed a cell in focus mode does
  not also press the ground menu's first row (`holdPadConfirmThisPress`).

Specs: `quick-items.spec.ts` (the cells, their names, every kind of press,
Up / Down, one Tab stop, a slot surviving its item running out),
`dungeon-quick-items-focus.spec.ts` (the real strip, ground menu and slot
store in the real overlay: F6 reaches an all-empty strip, Shift+n on all
three kinds of cell, focus back on the slot after Back by key and pad),
`dungeon-ground-menu-quick.spec.ts` (Quick slot… and the choose mode by
keyboard, pad and pointer).

**Lib follow-up (not done here, `libs/kit` is out of this ticket's
scope):** a grid mode (Up / Down a row) belongs in ngx-ui's
`LibRovingToolbarDirective`, which would let the strip drop its capture
listener.

## §5 Checklist for a new surface

1. Is each group ONE Tab stop (§2.1)? Is it in `HUD_FOCUS_GROUPS` if it
   is a dungeon HUD group?
2. Do arrows, Home/End, Enter/Space/A and Escape/B do §2.2's things?
3. Does a group whose arrows clash with walking need the opt-in (§2.3)?
4. Does it page with `DIALOG_PAGE_*` through `PageOwnerService` (or
   `appPmdPager`), and switch tabs with `DIALOG_TAB_*` (§2.4)?
5. Can the player SEE there is more (§2.5)?
6. Does every action have a button and a key / pad route (§2.6)?
7. Is focus visible, moved only by the player, and restored (§2.7)?
8. Are new keys in `input-bindings.config.ts` with hints from
   `controls-labels.ts` (§2.8)?

## §6 Surfaces that do not conform yet (a list, not fixes)

Found on 2026-12-04 by reading the code. Each is a ticket of its own.

1. **The party panel** (`party-sidebar`, HUD group `party`): its Status,
   Co-op, mute toggles and collapse tab are plain buttons, each its own Tab
   stop (§2.1). The pad reaches them only through `stepInHudGroup`'s
   fallback, which steps Tab order when nobody answers an arrow.
2. **Bag and Menu** (HUD group `system`): two buttons, two Tab stops
   (§2.1). A two-button roving toolbar would make it one.
3. **The minimap** (HUD group `map`): the arrows move its walk-to cursor as
   soon as it has focus, with no Enter / A opt-in (§2.3). It is safe today
   only because focus mode holds the walker's keys.
4. **The requests tracker** (HUD group `requests`): its list scrolls inside
   the card (`overflow: hidden auto`) with no arrows or count to say there
   is more (§2.5), and its only focusable control is the fold button, so a
   keyboard or pad cannot scroll the list (§2.6).
5. **The move wheel and a focused strip outside focus mode:** the wheel
   opens on a held LT or RT and refuses only in focus mode, the ground menu
   or a dialog. If a slot gets focus some other way (a screen reader moving
   focus, a Tab from the page), one pull would both page the strip and open
   the wheel (§2.4: one pull, one meaning).
6. **`libRovingToolbar` itself** (ngx-ui): no Up/Down for a toolbar laid
   out as a grid, and no paging (§4, lib follow-up).
7. **The battle log** (HUD group `log`, the chat widget): it scrolls with a
   thin game scrollbar as its only sign of more (§2.5). Thin is visible, so
   this is a judgment call for the owner, not a clear breach.
