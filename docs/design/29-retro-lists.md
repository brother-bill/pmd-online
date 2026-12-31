# 29 — Retro lists: cursor-driven windows, chevrons, and no scrollbars

_Provenance: **written by an automated job as a proposal**, not by the owner — PR #52, 2026-09-12, opened by the job runner for automated job #518 / ticket #150. Written from the owner's complaint of the same day, and its §6 prototype SHIPPED with the doc, so this one is a proposal that became code — verify against `libs/ngx-ui` before treating any section as unbuilt_

_Status: first pass, 2026-09-12, from the owner's complaint of the same
day; the prototype in §6 ships with it. Builds on the scroll-ownership
contract the double-scrollbar fix established in
`pmd-dialog-frame.component.ts` — this document adds a third mode to that
contract rather than opening a second one. Binds nothing else yet: the
migration in §7 is written as tickets, not as a sweep, and §8 fences the
surfaces that must keep free scrolling._

_Revised 2026-09-14 (adopter #2, from three more playtest reports): rows
with SEVERAL controls are an `@angular/aria` grid, not a cursor list. §6b is
the register's migration, §7a is the rule the remaining ones follow, and
there are exactly two roving models — never a third._

_Revised again 2026-09-14 (**the sweep**, §7b): §7a's rule applied to every
remaining chooser in §1's inventory — twelve surfaces, one commit each. The
table above is a record rather than a plan now, and each row says which
pattern it took and why. Two of them turned out to be §7a's THIRD row
(nothing on the Team Log's Charter page can be pressed; neither can a Belts &
Prizes row), which is an answer this rule is allowed to give and had not been
asked for before. One row is outstanding on purpose — the Trade Post's
Parcels desk, which is the grid case — and §7b says what closing it takes._

_Amended 2026-10-12 by [doc 59](59-menus-and-entry-points.md): page turns no
longer filter by focus (§3.3), the pad pages with LT/RT rather than L1/R1,
and the arrow's target size is doc 59 §3.6's 24px rule wherever this doc
still says 44px._

_Amended 2026-11-22: the sweep's one outstanding row is closed. The Trade
Post's Parcels counter took §7b's second answer: Accept, Decline and Take
back moved into the shop shelf's detail pane, so a parcel tile holds one
control and the counter windows like the other four (§1's row, and the note
in §7b)._

_Amended 2026-12-23 (owner, 2026-12-22, on the Guild Roll): the rail is the
one pager, in every dialog, and stands in the footer where there is room for
it ("One pager, in the footer where there is room", below)._

### One pager, in the footer where there is room (2026-12-23)

The Guild Roll drew its own "Previous page" and "Next page", and on an upright
phone they stacked. The owner: "just use centered arrow icons. If other
menus/dialogs have this issue, we need to fix that there too", and "if there
is a lot of empty space, that the page buttons move to the footer (without
adding any need to scroll)". So:

- **`app-pmd-cursor-rail` is THE pager.** Icons on every screen, on one
  centered line that cannot wrap, their words kept as the accessible names. A
  dialog never draws its own. `prevLabel` / `nextLabel` name the arrows where
  the pages are called something else (the run log's Older and Newer, the
  credits roll's Previous and Next), and projected content stands in for the
  page count.
- **44 CSS px in every dialog**, whatever points at them (`--pmd-rail-target`,
  `src/styles.scss`). The menus drawn in design space keep doc 59 §3.6's 24px
  minimum, and 44 on a coarse pointer.
- **The frame stands it in the footer** (`foot-pager.ts`): the rail's own
  element moves into the footer while the dialog has one rail with
  pages to turn, a footer that is always drawn, and room under the footer's
  cap for both. The row leaves the body as it enters the footer, so no list
  gets shorter and nothing new scrolls. When one of those stops holding it goes
  back under its list. It stays with its list in a footer that comes and goes
  with a notice (`quietFooter`: the Trade Post, Kangaskhan Storage held
  sideways), in a frame that is not a dialog's (the home editor's palette), and on a phone's filled screen when the footer is a scroll below
  the list. `inPlace` keeps a rail where it is written.
- **One row, and only as tall as it** (owner, 2026-12-31: "the pagination
  footer takes up way too much height. should be slimmed down, perhaps the
  refresh button can be in the same row?"). The pager and the dialog's own
  buttons share a row, the pager centered in what the buttons leave, and wrap
  only where both do not fit. A line that comes and goes (a notice) is marked
  `data-pmd-foot-line` and has a row of its own under them, so it never moves
  a button. The Kecleon shop's footer went from 133 to 69 px at 1366x768, and
  from 105 to 54 on a phone held upright.
- **One page, no pager.** In a dialog a rail with one page is not drawn and
  keeps no room. The exception is a list that had pages and got shorter while
  the dialog was open (the last item of page 2 sold, a filter typed): it keeps
  "Page 1 / 1", because taking the row away would move the footer under the
  finger. A footer left with nothing in it draws no band.
- **On a phone's filled screen the title's and the footer's color go on to the
  screen's edges**, over the notch and the home bar, while their controls stay
  in the safe area (`PmdDialogFrameComponent`, "Filling a phone's screen").
- **A list that pages itself** hands the rail a `PmdCursorRailHost` (the Trade
  Post Market, the Guild Roll, the run log), and `appPmdPager` gives it LT/RT
  and PgUp/PgDn.

### Shared dialog foundation (2026-09-17)

`pageSize` now defaults to `"auto"`; the existing explicit numeric form is
still supported for independently bounded surfaces. Give the list a bounded
flex column and uniform rows. Its measured window follows resizing without
losing the focused cursor, and observes row sizes as well as the list box
so font loading can trigger a new measurement. A one-row window includes
its CSS spacing when measuring the next fit, preventing a one/two-row
oscillation in a box that fits two row heights but not their gap.

`PmdDialogFrameComponent` now coordinates all cursor lists projected into it.
When more than one exists, **Left/Right switches between lists and Up/Down
moves within the focused list**. Each list retains its cursor and its own
accessible page description. At the outer edges Left/Right returns to the
normal dialog focus walk, so the controller can reach the header and Close;
Tab remains native. Empty lists are focusable too. Removing a conditional
list unregisters it, and each frame has its own coordinator.

There is **one visible pager in the frame footer** for multiple lists. It
names the active list and pages only that list; the existing local rails
collapse automatically. A single list's own rail goes there too when the
footer has room (above). Consumers keep
using `appPmdCursorList` and `app-pmd-cursor-rail` without dialog-specific
paging glue. The frame's `consolidated` rail input is internal to this
composition, not an option each dialog needs to configure.

The shared arrows now have a 24px minimum authored target (scaled by
`--ui-font-scale` in design space), down from 44px (the rule now lives in
[doc 59 §3.6](59-menus-and-entry-points.md), and the 44px figures further
down are history), with explicit line boxes and the existing inset focus
ring. This preserves the WCAG 2.2 AA 24 CSS-pixel
minimum target through both supported mounting contexts. The rail retains a
stable height at page boundaries to avoid a resize/pagination feedback loop.

The historical inventory and measurements below describe the original sweep.
The storage and trade-post dialogs keep their own panel proportions and row
content (§7b); this foundation changes only the shared behavior and controls.

**The owner's words:**

> I realize that the browser scrollbars feel out of shape with the rest of
> the retro UI. Also, most menu UI back in the day couldn't be scrolled
> without moving selection to the end of a list. There were other ways of
> showing that a list isn't fully being shown.

Two complaints, and the second one is the real one. The first is cosmetic:
a Chrome scrollbar in a Pokémon-Mystery-Dungeon menu is an anachronism, and
the retro theme makes it loud — `libs/ngx-ui/src/lib/styles/themes/_retro.scss:90`
sets `--scrollbar-width: 16px` and styles it at `:328-349`, imported
app-wide at `src/styles.scss:9`.

The second is structural. In the games this imitates a list has **no scroll
position independent of the cursor**. You move the cursor; when it reaches
the edge, the window follows. The affordance for "there is more below" is a
▲/▼ chevron or a `1/3` page counter, never a drag handle. Today every
selectable list in the app is a native scroller whose position can drift
from what is focused — and `DialogService.moveFocus`
(`dialog.service.ts:253-271`) does not call `scrollIntoView`, so pad
navigation can walk focus into a clipped region and leave the player
looking at rows they are not on.

---

## §1 Inventory: every scrolling surface, classified

Three kinds, and they want three different answers. Lumping them together
is how a good idea becomes a bad one: a combat log genuinely does want free
scrolling, and paging it would be worse than the scrollbar.

- **Chooser** — a list of things you pick one of. The cursor is the point.
- **Transcript** — an append-only record you read. There is nothing to
  pick, the rows are wrapped prose of variable height, and it is usually a
  live region the AT already streams.
- **Prose** — one block of running text that happens to be too tall.

| Surface | Scroller | Kind | Answer |
|---|---|---|---|
| `set-out-dialog` | `.place-list` | chooser | **cursor list — shipped, §6** (the gate; the §6 prototype `dungeon-select-dialog` was retired 2026-11-03, doc 69) |
| `kecleon-shop-dialog` | `.grid` | chooser | **icon grid — shipped, §6c** (a cursor list first, §7b). A cell is the ware's icon with its PRICE as the badge; all three tabs still share ONE list, and the name, the stock and the shortfall follow its cursor into the label, and everything (the description included) into the Buy panel beside the grid, the one place it is drawn (§6g) |
| `hub-menu.component` | `.menu-scroll` | chooser | **cursor list — shipped, §7b.** Bag + Moves share one list; Bag measures its window, while the bounded four-move set renders together in a content-sized panel; the overlay keeps its own key/pad handling and the directive owns the cursor, so this is still ONE roving model |
| `rescue-reward-dialog` | body region | chooser | **cursor list — shipped, §7b.** One control a row; a small pick, so the definite box is the `.pane`'s and the panel stays content-sized |
| `dojo-dialog` | `.tab-panel` | chooser (two tabs of four) | **cursor list — shipped, §7b.** Mazes and Prizes are choosers; Spar and Belts have nothing pressable, so `[scroll]` is bound — `none` on the two lists, `body` on the reading tabs |
| `dojo-dialog` › `dojo-prize-wall` | the pane | chooser | **cursor list — shipped 2026-12-27.** The Prizes tab: a row is three lines and one Trade button, which keeps focus (`aria-disabled`) when it cannot buy |
| `team-log-dialog` | `.tab-panel` | **neither** — reference page + transcript | **§7a's third row, 2026-09-14.** Nothing on a Charter row can be pressed, eight fixed rows cannot overflow, and the Town page is a `role="log"` §8 fences. It hands the scroll back to the body instead of declaring one |
| `home-residents-dialog` | `.lists` | chooser ×2 | **icon grid + tabs — shipped, §6c** (was two cursor lists, §7b). The two stacked lists became two TABS, and each tab an `appPmdIconGrid`: measured 2 candidate rows on a 1080p desktop before, 36 icons after |
| `home-visit-dialog` | `.tab-panel` | chooser | **cursor list — shipped, §7b.** One button a card; the Directory's two lists became one with the live peers pinned first |
| `bulletin-board-dialog` | `.tab-panel` | chooser | **cursor list — shipped, §7b.** One control a row; the five tabs share one list, the action column moved beside the text to make the cards uniform, and the pinned notes stay prose OUTSIDE the list |
| `trade-post-dialog` › `stall-counter` | `.tab-panel` | chooser ×2 (Sell tab) | **icon grid — shipped, §6c (2026-11-22).** The Kecleon shop's shelf (`app-pmd-item-shelf`), one at a time behind two `aria-pressed` toggles: the stall's listings (status and expiry in words, Take down in the pane), or the listable vault goods, whose pane is the listing form (ngx-ui steppers, the fee and the proceeds). Was two cursor lists under one pager |
| `trade-post-dialog` › `vault-counter` | `.tab-panel` | chooser (Vault tab) | **icon grid — shipped, §6c (2026-11-22).** The Kecleon shop's shelf (`app-pmd-item-shelf`): the wallet as its own coin tile ("250 P"), then the items and the Pokémon; the pane says what the good is, How many (an ngx-ui stepper bounded by the stack, or the balance, and the wire's cap), where it lands, and Withdraw one / ×n / all. Was a cursor list with the wallet folded in as its first row |
| `trade-post-dialog` › `imports-counter` | `.tab-panel` | chooser ×2 (Imports tab) | **icon grid — shipped, §6c (2026-11-22).** The Kecleon shop's shelf (`app-pmd-item-shelf`), one at a time behind two `aria-pressed` toggles: Buy from the brothers (today's stock, the asking price in gold, how many are left as the badge, sold out a blocked tile in words) or Sell to the brothers (the vault's items with the buyback). The pane puts both prices side by side, How many (an ngx-ui stepper bounded by the stock or the stack, the wire's cap and, buying, the Post wallet), the total and one Buy or Sell. Was two cursor lists |
| `trade-post-dialog` › `market-counter` | `.tab-panel` | chooser (Market tab) | **icon grid — shipped, §6c (2026-11-22).** The Kecleon shop's shelf (`app-pmd-item-shelf`): item tiles over the keyset page in hand with their rail, the detail pane beside them, and the keyset pager under them, which a page input reaches past the grid's last window (`pageEdge`). Kind and sort are toggles in a `libRovingToolbar` (doc 24 §8), not a `<table>`'s headers |
| `trade-post-dialog` › `parcels-counter` | `.tab-panel` | chooser ×4 (Parcels tab) | **icon grid — shipped, §6c (2026-11-22).** The Kecleon shop's shelf (`app-pmd-item-shelf`), one at a time behind three `aria-pressed` toggles: Inbox and Sent (a tile per parcel named for the other team, its status and expiry in words; the pane shows the offer and the ask side by side through `app-pmd-trade-summary`, with Accept and Decline, or Take back, which each confirm), and Send a parcel in three steps (a vault good with a How many stepper, a friend or a typed Player ID, then a review in the step header). Was rows with Accept **and** Decline (§7a's grid case) that kept the body scroll; the answers moved into the pane, so a tile holds one control (§7b's second answer) |
| `team-management-dialog` | `.roster-list` | chooser, multi-control rows | **icon grid, external pages — shipped, §6f** (an Aria grid of rows first, §6b). A party strip over a box of `PokemonIconComponent` cells; the box's measured window is the store's page size, and a press opens the row menu (§7c) |
| `storage-dialog` | `.rows.bag` + `.rows.vault` | chooser ×2 | **icon grid — shipped, §6c** (was two cursor lists, §7b). One `appPmdIconGrid` per tab; the locked bin is still the vault grid's tail rather than a third rail, now a flag on a cell |
| ~~`pokemon-selector-dialog`~~ | — | — | Deleted 2026-11-14: folded into the sprite viewer (Dev tools → Pokémon), which is not a windowed chooser |
| `home-editor` palette | `.rows` | chooser ×2 | **cursor list — shipped, §7b.** Palette and swatches both; `arrowsOut="pass"` because there is no dialog walk to decline Left/Right to |
| `debug-asset-map` | `.map-body` | prose | leave; `?debug` only |
| `chat-widget` | `.chat-log` | **chat + dungeon transcript** | **keeps its scrollbar — §8** |
| `chat-widget` | `.quick-menu` | chooser | already a `LibGameMenuComponent` — §5 |
| `story-text-dialog` | frame body | **prose** | keeps it — §8 |
| every other dialog | `.frame-body` | mixed | `scroll="body"`, untouched |

Above all of them sits `src/styles.scss:231-240`: `html, body { overflow:
hidden }`. The app is a fixed-viewport game and the document never scrolls,
so every scrollbar in the inventory is an *inner* one. That is what makes
this feature tractable — there is no page scroll to fight.

---

## §2 The affordance

### 2.1 What the source games actually did

Three devices, used together, none of them a drag handle:

1. **▲ / ▼ chevrons** at the list edge, lit only when there is something
   that way. The Rescue Team / Explorers menus, the shop, the bag.
2. **A page counter** (`1/3`) when the list is long enough that "more
   below" is not specific enough to be useful.
3. **A partially-drawn next row** — the window cuts a row in half so the
   eye reads "continues". Beautiful, and the one we do not take: it needs
   sub-row pixel control inside a zoomed pane whose computed heights are
   fractional, which is the exact class of rounding that produced the
   double scrollbar this document builds on.

### 2.2 What we ship, per kind

| Kind | Affordance |
|---|---|
| Chooser | Chevrons **and** the counter, as one rail below the list or in the footer: `▲  Page 1 / 18  ▼` |
| Transcript | A real scrollbar — the retro one, unchanged |
| Prose | A real scrollbar |

**The rail goes below the list, not at its two edges.** One target row
instead of two (44px when this was written; the arrow's size is now
[doc 59 §3.6](59-menus-and-entry-points.md)'s rule, a 24px minimum); the
counter and the arrows stay adjacent so the whole thing reads as a single
control; and nothing floats over a clipped region. The
rejected alternative — a `▲` pinned above the first row and a `▼` below the
last — is prettier and costs a second target row, splits the affordance in
half, and puts an absolutely-positioned glyph on top of content inside a
container whose height is the thing we just took control of.

**We do not touch the retro theme's scrollbar.** It stays correct for the
surfaces in §8 that genuinely scroll. Cursor lists simply stop having one
to style, which is why "we removed the scrollbar" is structural here rather
than cosmetic: the list is `overflow: hidden` and so is the frame body
(§5.4), and no bar can appear at any zoom.

---

## §3 The interaction

### 3.1 Windowing: render the slice

The list renders one PAGE of `items` — `pageSize` rows starting at
`floor(cursor / pageSize) × pageSize` — and turns to the next page when the
cursor crosses its edge.

```ts
readonly window = computed<readonly PmdCursorSlot<T>[]>(() => {
    const offset = this.offset(), cursor = this.cursor();
    return this.items()
        .slice(offset, offset + this.pageSize())
        .map((item, i) => ({ item, index: offset + i, active: offset + i === cursor }));
});
```

`index` is **absolute**, into the whole list, because that is what every
ARIA attribute needs. Two things that are easy to get wrong:

- **The window is page-aligned, and the last page is not back-filled.**
  Until 2026-09-29 the window slid a row at a time and clamped its offset
  to `total − pageSize`, so the last page showed the last FULL window: six
  items at four a page put items 3–6 on page 2, and 3 and 4 were on both
  pages. The owner (playtest 2026-09-29): "confusing and hard to track. It
  should just show the 2 items on page 2, and leave empty spots." Now the
  offset is derived from the cursor and nothing else, so the counter, the
  chevrons and the rows agree by construction.
- **A short last page is padded, by the directive.** It appends one empty
  placeholder per missing row (`.pmd-cursor-placeholder`, after the
  consumer's rows), each sized from a real row's `offsetHeight` and
  margins, so the list — and the frame's height smoothing — sees no change
  in height when the page turns. Placeholders are `aria-hidden`, `inert`,
  `visibility: hidden` and not rows: not focusable, not in `aria-setsize`.
  A list that fits on one page gets none; there is no taller page to match.

`cursor` is a clamped computed over a raw signal and the offset is derived
from it, so a list that shrank under the cursor (an item bought, a Pokémon
set free) lands on a page that still has items — an emptied last page moves
back one — and a re-measured `pageSize="auto"` recomputes the page from the
cursor.

`pageSize` is **declared by default** — a PMD menu shows a fixed small
number of entries. It lives in `shared/config/balance.config.ts` as
`cursorListWindow: 6`, next to `rosterPageSize: 50`, per CLAUDE.md's "all
tuning numbers" rule. §3.5 says what that number is bounded by, and it was
the pattern's one honest limitation until R1 shipped `pageSize="auto"`
(2026-09-12) — see §3.6.

### 3.2 The contract

- **The cursor clamps; it never wraps.** `board-grid.component.ts:250-255`
  already made and documented this call (a wrap is disorienting for a
  sighted player and actively misleading for one navigating by
  announcement). Windowing adds a second reason: wrapping teleports the
  window with zero visual continuity, and it would make "▲ is hidden" and
  "Up goes to the bottom" true at the same time — the one thing the
  chevrons must never do. This diverges from `DialogService`'s wrapping
  walk on purpose, and the divergence is principled: that walk is a *cycle
  of heterogeneous controls* and a dialog has no top, whereas a list has a
  first item and a last item.
- **The window turns a page at the edge, never a row.** Down from a page's
  last row lands on the next page's first; Up from its first row lands on
  the previous page's last. Inside a page nothing moves, so the text under
  the cursor never churns.
- **Page jump** (PageUp/PageDown, LT/RT, a chevron tap) turns the page and
  lands the cursor on its first row.
- **At the ends: no move and no sound.** An edge blip on every repeat of a
  held key is audio spam.
- Cursor moves play `menuSelect` at `UI_SFX_VOLUME.menuNav` — the same blip
  the dialog walk and the game menus play, or movement inside the list
  would be silent relative to movement outside it.
- **`pointTo()` vs. an internal move**: `(focus)` and mouse hover move the
  cursor *without* pulling focus, since it is already there. Tabbing or
  clicking into the middle of the list keeps the cursor in sync; only
  key/pad moves request focus.
- **Focus follows the cursor only when focus was already inside the
  list.** A key press or a pad page-turn always satisfies that — the event
  reached the list from a focused row. A **chevron tap does not, and must
  not**: yanking focus off the ▼ the player just pressed means they cannot
  press it twice.
- **Focus moves in an `afterRenderEffect`**, gated on a request counter so
  first paint never steals focus. The roving tabindex makes the cursor row
  *the* tab stop, so a move that does not carry DOM focus is a move no
  screen reader hears about — and a move that shifts the window focuses a
  row that did not exist when the key was pressed, which is why it must be
  after render rather than synchronous.
- **Left/Right are declined** and handed back to the wrapping global walk.
  This is the easy part to get wrong: if the cursor clamps *and* the list
  eats all four arrows, a pad user can never reach the tab strip or the
  Leave button — a 2.1.1 keyboard trap a directive-only spec would not
  surface.
- **Disabled rows stay focusable** — `aria-disabled`, never `disabled`,
  with activation guarded in the handler. With a cursor list, index *n*
  maps to row *n*; a non-focusable row either breaks that invariant or
  needs a skip-list that desynchronizes `aria-posinset`. And a locked
  dungeon's level range is precisely what a planning player wants to read;
  `[disabled]` hides it from exactly them.

### 3.3 Both input worlds

A pointer-only affordance is the defect the UI-chrome audit filed against
the home editor (`records/audit/2026-09-11-ui-chrome.md:653-660`). Concretely:

**Angular UI world (`LibGamepadService`) — keyboard and pad are ONE code
path.** `DialogService` matches the list's `data-pmd-arrow-owner`
attribute, stops consuming the arrows, and `forwardToArrowOwner`
(`dialog.service.ts:288-294`) re-dispatches the gamepad d-pad as a **real
`keydown`** on the focused row. That event bubbles from the row button to
the list container, so one `onKeydown` serves both: a pad binding can never
drift from its key, and the d-pad needs no separate registration.

**Page turning** is PageUp/PageDown plus the pad's LT/RT. _Corrected
2026-10-12: this paragraph used to say L1/R1, registered per list as
`pmdCursorPagePrev` / `pmdCursorPageNext`. Neither is true now. The code
binds `DIALOG_PAGE_PREV` / `NEXT` (PageUp/PageDown, LT/RT by default,
`input-bindings.config.ts:197-198`), and `DialogPageInputService` is the one
source of pad page turns for every list, grid and scroll region. The two
bullets below are kept as the original design's record._ Two things the
implementation had to handle, both of which bite silently:

- **Refcount the registration.** `registerAction` overwrites by name on a
  root singleton, so two cursor lists alive at once (a tabbed dialog,
  later) must not let the first teardown unregister the survivor's binding.
  The count is keyed on the *service* via a `WeakMap`, for the same reason
  the sprite refcount is keyed on the texture registry rather than the
  process.
- **Filter by focus.** Pad actions are global; the subscription acts only
  when the host contains `document.activeElement`, or every list in the app
  pages at once. This also means `team-management-dialog` must drop its own
  `pmdRosterPagePrev/Next` registrations when it migrates, or L1 pages
  twice.
  > **Superseded by [doc 59 §3.5](59-menus-and-entry-points.md)
  > (2026-10-12).** A page turn goes to the active paged list of the pane
  > currently driving input (`DialogService.drivesInput`), with no focus
  > needed: the focused list, else the frame's selected list
  > (`PmdDialogLists`), else the only one. Hidden tabs are not instantiated,
  > so they never page, and that is what stops "every list in the app"
  > paging at once.

**Phaser gameplay world (`shared/lib/input/gamepad-poll.ts`) stays
separate.** A cursor list only ever runs in the Angular UI world, and the
Phaser poll is gated by `DialogService.hasOpenDialogs()` (in use at
`hub-world.scene.ts:581,617,712` and `plot.scene.ts:265,518,846,…`), so
gameplay never reads the press that moved the cursor. An overlay-mounted
cursor list (hub-menu, later) additionally gates on its own open state, as
`hub-menu.component.ts:240-280` already does. Stated here so a future
migration of the dungeon ground menu does not collapse the two worlds.

### 3.4 Touch

Touch is where a strict no-free-scrolling rule fights the platform, so it
is defined **positively** rather than as a suppression. With the slice
rendered there is nothing off-window to momentum-scroll in the first place.

1. **Tap a row** = put the cursor there and activate. Rows are already
   buttons, so this is the browser's. `(pointerenter)` → cursor is gated to
   `pointerType === 'mouse'`, so a tap does not fire a phantom
   hover-preview before the activation.
2. **▲/▼ are real named `<button>`s**, a 24px minimum box
   ([doc 59 §3.6](59-menus-and-entry-points.md); 44px when this was
   written), one page per tap,
   glyph in an `aria-hidden` span. `disabled` + `visibility: hidden` at the
   ends, so the row does not reflow between pages.
3. **A sideways swipe turns one page** (R2, #6475, built 2026-12-14). A
   touch or pen swipe over a cursor list or an icon grid that travels
   `BALANCE.listDragPageMinPx` (24 CSS px) sideways, and further sideways
   than up or down, turns ONE page on the lift: to the left the next page,
   to the right the previous one, mirrored right to left
   (`shared/lib/input/drag-page.ts`, bound on the host of
   `PmdCursorListDirective` and `PmdIconGridDirective`, so every consumer
   has it). The host carries `touch-action: pan-y` as a host style binding.
   A swipe turns the page the way a ▲/▼ tap does: focus follows only when
   it was already in the list (§3.2), and the click its lift may send is
   swallowed on the host, so it presses no row, no Buy and no cell's
   actions (§6d). A mouse drag does nothing.

   **The axis changed from this section's first design** (operator's call,
   2026-12-14; the owner may overrule). It was a VERTICAL drag with
   `touch-action: pan-x`. Since 2026-12-01 a phone dialog is in fill mode
   (`PmdDialogFrameComponent`): the whole column scrolls vertically, and a
   cursor list's body is the screen above the footer, so a vertical page
   drag there would take that scroll away and hide Leave and Buy under the
   list (`e2e/tests/dialog-phone-fill.spec.ts` drags from the middle of the
   column, often on a list, to reach the last control). Sideways also
   matches the dungeon quick-item strip (doc 86 §4). Of three options, A
   (sideways everywhere) was chosen over vertical outside fill mode only
   and vertical everywhere. The threshold was the design, so the browser
   test is in that spec: a real CDP swipe past it turns exactly one page, a
   short one turns none, a tap still presses, and the column's vertical
   reach checks stay green.

### 3.4b The mouse wheel (2026-12-19)

Players asked to turn the bag's pages "by scrolling instead of clicking or
pgup/pgdn" (Discord QoL request, 2026-12-18; owner 2026-12-19: build as
recommended). A wheel over a cursor list or an icon grid now turns ONE page
per gesture (`shared/lib/input/wheel-page.ts`, bound on the host of
`PmdCursorListDirective` and `PmdIconGridDirective`, so every consumer has
it: both bags, storage, the shops, the Register's box). The dungeon quick
item strip had the same gesture first (doc 86 §4), and its copy is now this
helper.

**Behavior (decided):**

- Down or right is the next page, up or left the previous one; the larger
  delta decides. A wheel event less than `BALANCE.listWheelGapMs` (180 ms)
  after the last one is the same gesture and turns nothing, so a trackpad's
  inertia turns one page, not ten.
- A list with a declared count inside a column that scrolls (the make-room
  panel's storage, 2026-12-27) leaves the wheel to the column: its page can be
  taller than the column shows.
- A list of ONE page leaves the wheel alone, so a column that scrolls still
  scrolls under a short list. A list with more pages cancels the scroll for
  the whole gesture, at an end too: no free scrolling inside a list (§8),
  and a gesture that ran off the last page does not start scrolling the
  pane under the cursor half way through.
- Ctrl+wheel is the browser's zoom (and a trackpad's pinch): never a page.
- An icon grid's wheel stays inside its own pages. A swipe or PgDn past the
  end raises `pageEdge` (which a two-list dialog uses to move to the next
  list); a wheel never does, so a long flick cannot carry the cursor out of
  the list it is over.
- Focus follows the turn only when it was already in the list, as for a
  swipe (§3.2).

### 3.5 Behavior across the 0.75×–2× player scale range

Dialogs are **screen space** (a CDK pane: `zoom: --ui-magnification`,
`--ui-font-scale` is 1, viewport units multiply by `--ui-dialog-zoom-inv`).
Read `shared/config/ui-scale.config.ts` before sizing anything here. Four
consequences:

- **The line-box trap bites this feature specifically.** `line-height:
  normal` is re-resolved *and re-rounded to whole device pixels* at every
  used font size, so screen-space text must state an explicit unitless
  line-height. But `UI_FONT_LINE_HEIGHT` (0.625, `:250`) is the **game
  font's own** box — and **▲/▼ are glyphs `Pokemon-MD` does not have**, so
  they are laid out by the taller fallback face and 0.625 would collapse
  them. Therefore: chevron glyph spans get `line-height: 1` and the button
  is sized by an explicit min box; the `Page 1 / 18` counter is all
  game-font text and gets `0.625`.
- **Target size.** _Superseded: the arrow's box is now
  [doc 59 §3.6](59-menus-and-entry-points.md)'s rule, a 24px minimum with the glyph filling it. The 44px reasoning below
  is the original design's record._ Chevrons are authored at 44px
  min-width/height, the same box `board-grid.component.ts:110-113` already
  uses inside a zoomed pane.
  That renders at 44 × magnification device px. The floor is
  `uiMagnificationFloor(containerWidth)`, not a flat `MIN_UI_MAGNIFICATION`
  — on a phone it is capped by the screen's layout budget
  (`UI_LAYOUT_WIDTH`), bottoming out at 0.768 on the narrowest supported
  320px container — so the worst case is 33.8 device px, still clear of SC
  2.5.8's 24, and it is ≥57 from a 542px-wide container upward.
- **The `pageSize` ceiling — the honest limitation.** The frame caps at
  `92dvh × --ui-dialog-zoom-inv` (dungeon-select asks for 70dvh), so at the
  top of the scale range or on a short viewport a too-large `pageSize`
  clips rows **with no scroll to recover them** — `overflow: hidden` is the
  whole point. Six full-height dungeon rows plus the pinned pit/raid rows
  and the rail fit a 900px-tall viewport at the floor; eight do not, which
  is why `cursorListWindow` is 6 and not the 8 a plain menu row would
  allow. **A landscape phone (≈390px tall → ≈210 authored px of frame) is
  still short of even six**, and there the design is a regression against
  the scrollbar it replaces. That case is what makes the measured
  `pageSize="auto"` in §11 a real ticket rather than a nicety, and it is
  the one thing a reviewer should push on.
- **Row sizing** keeps the `calc(13px * var(--ui-font-scale, 1))` idiom,
  the documented way a component renders identically at either mount point.
  Never reference `--ui-scale` and never use `vh`/`vw` inside a pane
  without the `--ui-dialog-zoom-inv` factor.

### 3.6 `pageSize="auto"` — the measured window (R1, shipped 2026-09-12)

§3.5's ceiling was not only a landscape-phone problem. Measured on the
built app, the gate rendered its six rows and **showed two** on a 1080p
desktop: six rows at 46px plus the rail did not fit the 70dvh panel, and
with `overflow: hidden` the other four were simply gone — including,
sometimes, the row the cursor was on. `pageSize="auto"` makes the window
`floor(box / row stride)`.

Three things it has to get right, each of which produced a visible bug
before it was:

- **One coordinate space.** A pane is `zoom: --ui-magnification`, and
  `getBoundingClientRect()` reports real screen px while
  `clientHeight`/`offsetHeight` report layout px. Dividing one by the other
  is off by the magnification — at zoom 3 the measurement said one row fit
  a box holding five. Everything is `offsetHeight`/`offsetTop`.
- **Stride, not row height**, with the last row's trailing margin credited
  back, and one pixel held in reserve: pane heights are fractional, and a
  list that rounds a hair taller than the body it sits in loses the bottom
  row to a two-device-pixel clip.
- **A container bounded by something other than the list.** This is the
  consumer's half of the bargain and the one that bites: a content-sized
  panel makes "how many rows fit" circular (fewer rows → shorter panel →
  fewer rows), and it settles wherever the first paint happened to land,
  which in practice was one row. `dungeon-select` therefore states a
  *definite* 92dvh panel height in list mode. The directive fails safe
  rather than silently: the list grows into its container (`flex: 1 1 0`),
  so an unbounded one gives a zero box, which declines the measurement and
  leaves the declared `cursorListWindow` standing.

The cost is up to one row of slack between the last row and the rail, since
the list's box is the space it was given rather than the rows it drew. A
shrink-wrapped list measured through its parent avoids that and reopens the
ratchet; the slack is the cheaper of the two.

---

## §4 Accessibility (WCAG 2.2 AA)

Hiding a real scrollbar is only acceptable if what replaces it is at least
as usable, including for someone navigating by screen reader. The scrollbar
we removed was never announced as a position; `aria-posinset` is.

| | |
|---|---|
| Container | `role="list"` (set by the directive, not left to the consumer's `<ul>`: `list-style: none` drops list semantics in Safari) + `aria-label` + `aria-describedby` → a visually-hidden `Page 1 of 18, 104 entries` |
| Row | `<li>` with `aria-posinset` = absolute index + 1 and `aria-setsize` = the whole list — both valid on `listitem`, neither valid on `button`, and set by the row directive so a consumer cannot forget them |
| Cursor | `aria-current` on the row's button (`aria-selected` is not valid on `button`) |
| Disabled | `aria-disabled` + the state in visible words ("Locked"), never color alone (1.4.1) |
| Tab order | one stop per list, via roving tabindex — `board-grid`'s pattern |
| Chevrons | real named `<button>`s, 24px minimum box with the glyph filling it ([doc 59 §3.6](59-menus-and-entry-points.md)), glyph `aria-hidden`, `line-height: 1` |
| Counter | `aria-hidden` decoration plus a `role="status" aria-live="polite"` line written **only on page change** |
| Focus | `:focus-visible` outline *in addition to* the cursor highlight, never instead of it |

**2.1.1 Keyboard.** The cursor spans `0..total-1` and the window is derived
from it, so no item can be visually stranded: reaching an item is exactly
moving the cursor to it. Home/End reach the extremes in one press,
PageUp/PageDown one page per press, Left/Right and Tab exit the list. There
is no trap, because the decline path (§5.3) is the documented way out — and
that is fenced by a spec, not by a convention.

**1.3.1 Info and Relationships.** List/listitem relationships and set
position live in the roles and in `aria-posinset`/`aria-setsize` — *not* in
the ▲/▼ glyphs or the `1/18` text, both of which are `aria-hidden`
decoration with named-button and `describedby` equivalents. Strip every
style from the page and the structure is still in the markup.

**4.1.3 Status messages.** The page counter changes are announced once per
page, politely. Cursor moves announce nothing: position is already carried
by `aria-posinset`, and a live region on every arrow press is a torrent.

---

## §5 How it becomes shared

### 5.1 Reuse review (what already exists)

- **`LibGameMenuComponent`** (`libs/ngx-ui/.../lib-game-menu.component.ts:118`)
  is already `@angular/aria` `Listbox`/`Option` with roving tabindex,
  arrows, Home/End, typeahead, pad and SFX. **Keep it for short,
  fully-rendered menus** (`menu-overlay`, the chat widget's Quick Chat). It
  cannot be the long-list answer: the Aria listbox pattern's invariant is
  "the rendered options *are* the list", so with a window `Home`/`End`/
  typeahead would silently mean first/last **visible** — wrong in a way
  nobody notices until a player complains.
- **`@angular/aria`** is a declared dependency (`package.json:34`) with zero
  direct app imports at the time of writing, for the same reason — its
  *listbox* cannot window. **Its `grid` can, and as of 2026-09-14 the
  register is the first app consumer** (§6b): a grid's invariant is
  rows-and-cells, not "the rendered options are the list", so a page of rows
  carrying absolute `aria-rowindex` is exactly what the pattern is for. That
  is the split §7a records. Roles elsewhere stay hand-authored, as
  `board-grid` does.
- **`roster-query.ts:109-117`** — `pageCountFor` / `clampPage` are pure and
  Angular-free. Imported, not re-derived.
- **`RosterQueryStore`** pages the *data* (async, RxDB
  `.find().sort().skip().limit()`, 1000 entries that cannot be in memory,
  server-paged tabs later). The retro list windows the *viewport* (all rows
  in hand, synchronous, counter derived rather than input). Same principle,
  deliberately different machinery; the convergence point is data paging
  underneath and cursor windowing on top, with one page counter, which is
  why the list's inputs are shaped so `team-management` can adopt it with
  `pageSize === BALANCE.rosterPageSize`.
- **`LibIconRailComponent`**'s `overflowing()/atStart()/atEnd()` signals are
  the precedent for the edge-detection API shape (horizontal only, so not
  directly reusable).

### 5.2 A directive family, not a component

`src/app/shared/components/cursor-list/` — deliberately **outside**
`shared/components/dialog/`, so the ownership audit's `readdirSync` walk
does not sweep up a rail component that has no scroller.

| File | Owns |
|---|---|
| `pmd-cursor-list.directive.ts` | `[appPmdCursorList]`, `exportAs: 'appPmdCursorList'` — items, cursor, window offset, page math, container ARIA, keydown, pad paging, SFX, focus. Three members exist for consumers that drive it from OUTSIDE (the two non-dialog adopters in §7b): `arrowsOut="pass"` leaves Left/Right entirely alone where there is no dialog walk to decline them to, `holdsFocus()`/`focusCursor()` let a document-level key handler ENTER the list at the cursor instead of stepping past it, and `moveTo(i)` jumps the cursor AND the window (`pointTo` moves only the cursor and is for `(focus)`/hover) |
| `pmd-cursor-row.directive.ts` | `[appPmdCursorRow]` — `aria-posinset`/`aria-setsize`, cursor class, self-registration, `focus()` |
| `pmd-cursor-rail.component.ts` | `<app-pmd-cursor-rail [list]="…">` — ▲ / `Page 1 / 18` / ▼, the live region, the `describedby` text |

Why a directive family and not a component: the ~14 chooser lists in §1
render heterogeneous rows — dungeon-select is one big button with three
stacked spans, kecleon is a name + price + Buy button, bulletin-board is a
multi-line card. A component that *owned* row markup needs a per-dialog
config object and becomes a 400-line `RowConfig`. A component that
*projects* rows cannot render a slice at all, because the consumer's `@for`
is what produces the nodes. A directive leaves the markup alone and still
owns every ARIA attribute that must not drift from the window.

`overflow: hidden` is a **host binding**, not a stylesheet rule, so the
literal string `overflow-y: auto` never appears in a consumer's source and
the ownership audit's regex stays honest.

An input on `PmdDialogFrameComponent` was rejected: the frame is a *panel*
(its docblock insists), a dialog can hold two lists (kecleon's tabs), and a
frame input would not help the non-dialog cursor lists (`hub-menu`, the
dungeon ground menu) that will want this later.

### 5.3 The `DialogService` seam — opt-in only

`DialogService` listens in the **capture** phase and `stopPropagation()`s
before any component handler runs, so a cursor list cannot receive arrows
until `arrowOwner` matches it. Two edits, both small:

```ts
const ARROW_OWNER_SELECTOR = '[role="grid"], [data-pmd-arrow-owner]';

/** Escape valve for an arrow owner that DECLINES a direction. */
walkFocus(direction: 1 | -1): void { this.moveFocus(direction); }
```

> **⚠ The dangerous version of this change is widening it to
> `[role="listbox"]`.** `partner-select-dialog.component.ts:40` and
> `story-text-dialog.component.ts:111` already declare that role with **no
> arrow handling at all** — they depend entirely on the global walk.
> Matching listbox would make `DialogService` bail, nothing else would
> handle the keys, and every partner card would become keyboard-
> unreachable: a 2.1.1 failure on character creation. Permanently fenced by
> a spec in §9.

Risk to existing dialogs is zero: nothing carries the attribute until it
opts in.

### 5.4 `scroll="none"` — the third frame mode

`PmdDialogFrameComponent` takes `'body' | 'child' | 'none'`, host-binds
`.scroll-none`, and gets a **separate** CSS rule pinning the body to
`overflow-y: hidden`. Separate, not grouped with `.scroll-child`: the
ownership spec asserts each mode with a per-selector regex, and a grouped
selector would satisfy both for the wrong reason.

The consumer audit needs a third branch, placed **first**, because
`DECLARES_CHILD_SCROLL` matches the *bound* form `[scroll]=` too: once
dungeon-select loses its `overflow-y: auto`, the "no scroller ⇒ must not
declare" branch would fire on its surviving binding. The new branch asserts
the honest thing instead — a cursor-list dialog must have no scroller *and*
must declare `scroll="none"`.

---

## §6 The prototype: `dungeon-select-dialog`

**Why this one.** `DUNGEON_REGISTRY` is **104 entries**, always, on every
save — at six visible rows that is 18 pages and a scrollbar thumb ~6%
tall, so the pattern is unambiguously *better* rather than merely
different. One focusable per row. The list is the dialog's only scroller.
Its array is a pure `computed` over a frozen registry, so it is the only
candidate that **cannot mutate while open** — v1 need not answer "what does
the cursor do when a row vanishes under it". And the pinned pit/raid rows
above the list, plus the second confirm mode, prove the mechanism is a
*widget* and not a dialog layout, so it composes into the tabbed dialogs
later without a second design.

What changed:

- `<ul class="dungeon-list">` gains `[appPmdCursorList]="rows()"`,
  `#list="appPmdCursorList"`, `[ariaLabel]`; the `@for` iterates
  `list.window()` and the `<li>` takes `[appPmdCursorRow]="slot"`.
- The button keeps its markup and gains `[attr.tabindex]="slot.active ? 0 :
  -1"`, `[attr.aria-current]` and `(focus)="list.pointTo(slot.index)"`.
  That tabindex line is the one piece of consumer boilerplate, and it is
  exactly the line `home-editor.component.ts:123` already writes.
- `[disabled]="!row.unlocked"` → `[attr.aria-disabled]`. `choose()` already
  guarded, and the visible `Locked` span already carried the state in words.
- `.dungeon-list` loses `flex/min-height/overflow-y`; `.dungeon-list
  .dungeon-row` gains a fixed height so the window cannot jitter between a
  page of unlocked rows (three stacked meta lines) and a page of locked
  ones (one span). **Revised 2026-09-14** — see §6.1: uniform, yes, but a
  *fixed* height with `overflow: hidden` is a clip waiting for a row whose
  content does not fit, and it found one.
- `[scroll]="confirming() ? 'body' : 'child'"` → `… : 'none'`.
- `<app-pmd-cursor-rail [list]="list" />` under the list, **inside the same
  `@if` branch** — content projection only sees top-level nodes.

**The rows stay plain `<button>`s with no explicit ARIA role**, and that is
load-bearing rather than incidental: `e2e/tests/dungeon-run.spec.ts:50`
finds Tiny Woods with `getByRole('button', { name: /tiny woods/i })`, and
an explicit `role="option"` overrides the implicit button role and silently
stops that matching. `home-editor.component.ts:110-113` had already made
the same call for the other reason — an option may not own an interactive
descendant. `<ul role="list">` → `<li>` (carrying posinset/setsize) →
`<button>` gets correct semantics *and* keeps the selector.

**New i18n.** One family, `list_nav.*` (`page`, `page_announce`,
`description`, `prev_page`, `next_page`) plus `dungeon_select.list`, in
`public/i18n/{en,es,ja}.json` (English values in all three, per the launch
policy — the keys must exist everywhere). `validate-story-keys.ts` only
scans `story.*`, so the real guard is the specs' `en.json` shim, which
throws on a missing key.

### §6.1 Row height: uniform by arithmetic, not by clipping (2026-09-14)

The fixed `height` + `overflow: hidden` above bought uniformity with a
clip, and the clip came due. Reported by the owner: *"depending on contents
of the buttons for dungeons, like a star on it, the In Range row gets
clipped and overflows."*

The row was 40px holding a three-line `.meta` column, and the budget was
derived from Pokemon-MD's own tight `normal` line box — but `★ ⚠ ✓ 📋` are
**not in that font**. They fall back to a system face with a ~1.2
line-height, so a row carrying both a ★ and a readiness chip overshot and
the bottom line was eaten. `--ui-font-scale` made it worse rather than
better: `normal` is re-rounded to whole device pixels at each used size
(ui-scale.config.ts) while the 40px scaled linearly.

Three changes, and the order matters — the first is what makes the rest
fit:

1. **The readiness chip is gone** (doc 02 §3). Display-only, and the third
   line in a two-line row.
2. **Every line states its box.** `.label`/`.boss`/`.band`/`.level` and the
   marker glyphs each declare an explicit unitless `line-height`, and
   `.meta-row` a `min-height`, so a row's height is font-metric-free
   arithmetic: `max(name 13 + boss 10, meta-row 12 + level 11) = 23`,
   plus 14px of padding and 2px of border = **39 ≤ the 40px floor**. The
   marker glyphs take `line-height: 1` against their own size rather than
   `UI_FONT_LINE_HEIGHT`'s 0.625, for the same reason the rail's `▲`/`▼`
   do: 0.625 is the *game* font's box and would collapse a line rendered by
   a fallback face.
3. **`min-height`, not `height`, and nothing clips.** Uniformity now comes
   from that arithmetic plus `white-space: nowrap` + ellipsis on every line
   (a wrapped line is a taller row, and one taller row desynchronizes the
   measured window from the rows it measured). If the arithmetic is ever
   broken by a new line, rows grow — they do not silently lose content.

Stride is unchanged at 44px (40 + the 4px margin), so the measured window
still lands on #63's numbers: 5 rows on desktop, 3 on a landscape phone, 11
in portrait.

The same report also named the ring: *"the highlight border clips over some
of the letters."* The inset ring (PR #64) occupies the 3–5px band inside a
control's border edge, and the row left 2px of it. That is a rule now, not
a row fix — `--lib-game-ring-clearance` in `styles.scss`, applied at zero
specificity to every pane control and audited per-declaration by
`dialog-focus-indicator.spec.ts`. It flagged 50 rules across 26 components
on the first run.

**What the floor costs, measured** (`scripts/probe-dialog-rows.cjs`, same
build, rows VISIBLE inside the clip chain, before → after):

|                    | desktop | landscape 844×390 | portrait 390×844 |
|--------------------|---------|-------------------|------------------|
| dungeon gate       | 5 → 5   | 3 → 3             | 11 → 11          |
| gate, pit+raid open| 3 → 3   | 1 → 1             | 9 → 9            |
| Kangaskhan bag     | 2 → **1** | 2 → **1**       | 4 → **3**        |
| Kangaskhan vault   | 4 → **3** | 2 → **1**       | 6 → 6            |
| Kecleon stock      | 6 → **5** | 4 → **3**       | 6 → 6            |
| team roster        | 4 → **3** | 3 → 3           | 5 → 5            |

The gate is unaffected — its rows hold no buttons, and the row arithmetic
above kept the 44px stride. Every other list pays ~6 authored px per row,
because its rows *contain* a control and a control now reserves 5px on
each side for the cursor. That is the trade the fix is: a row you can read
with the cursor on it, against a row of list. It is worth saying out loud
that Kangaskhan's bag is back to one visible row on a desktop, which is the
symptom #63 was filed for.

The lever, if that has to be bought back, is NOT the clearance: it is that
these action buttons still leave `line-height: normal` to a font size that
`zoom` varies (see CLAUDE.md, "Line boxes in screen space"), which costs
each of them 2-3px of line box for nothing. Stating those boxes is a
separate ticket over ~20 dialogs, with the fallback-glyph caveat in
`UI_FONT_LINE_HEIGHT`'s doc comment attached to it.

---

## §6b The second adopter: `team-management-dialog` (2026-09-14)

> **Superseded 2026-10-12 by §6f** — the register is a box of icons now,
> and `PmdGridWindowDirective` was retired with its rows. This section is
> the record of why the rows became a grid at all, and its three playtest
> reports are still fenced, against the box.

**Why this one, and why it could not be a cursor list.** The owner filed
three reports against the Team & Guild Register on 2026-09-14 and they are
one defect — *the list is not a list to the keyboard or the pad*:

> "the pagination doesn't work because it says Page 1/1 no matter how long
> the list is because the scrollbar is there allowing us to scroll"
> "the arrow keys stop moving along the grid list when it hits a checkbox"
> "we have to tab through every list item to get past the list and to the
> footer … we should be able to tab past the list by maintaining a roving
> selection index"

Each has a different root cause and the same shape — nothing owned the
cursor, the tab order, or the window:

1. **"Page 1/1"** was honest about the DATA page and silent about the
   SCREEN. `RosterQueryStore` pages at `BALANCE.rosterPageSize` (50) and the
   dialog never called `setPageSize`, so every roster under fifty was one
   page, rendered whole into the frame's native scroller. The page size now
   comes from `(rowFit)` — what the frame can actually show — so one data
   page is one window and the counter describes the screen.
2. **The arrows stopping at a checkbox** was a *global* `DialogService` bug,
   not this dialog's: `onKeydown` declined the arrows by TAG NAME
   (`/^(INPUT|SELECT|TEXTAREA)$/`), and a checkbox has no native arrow
   behavior, so the key it declined was handled by nobody. Fixed and fenced
   in `dialog.service.spec.ts`; every dialog with a checkbox had it.
3. **~300 tab stops** between the list and the footer: fifty rows × a
   checkbox and five buttons, all natively tabbable, with no `tabindex`
   management anywhere in the component.

A cursor list answers (3) for a list whose rows hold ONE control. These rows
hold seven, and the cursor list's roving tabindex is one-dimensional by
construction — it can make the row a stop, but then Info/Give/Lead/Rest are
either unreachable or back to being six stops each. That is what §7a is for.

**What changed:**

- `<ul class="roster-list">` gains `ngGrid appPmdGridWindow
  focusMode="roving" rowWrap="nowrap" colWrap="loop"`, each `<li>`
  `ngGridRow [rowIndex]` (ABSOLUTE, so AT says "row 51 of 312"), and every
  control sits in its own `ngGridCell` as a single `ngGridCellWidget` — the
  arrangement that makes the CELL carry `tabindex="-1"` and hand its stop to
  the control inside it.
- **Uniform columns, always seven.** The Aria grid walks a column by index,
  so a row short of one silently skips to the next row that has it. The
  leader has no party action at all (it cannot promote or rest itself), so
  its placeholder cell states `colSpan="2"`.
- **The story anchors lose their disabled checkbox.** A natively disabled
  control cannot take focus, which would put a hole in column 0 — and
  `softDisabled` would then have the grid "focus" a cell that stays put.
  The anchor cell states the reason in words instead
  (`story.register.free.anchor_aria`), which is better than a dead control
  regardless (1.4.1).
- **Info and Give leave the row.** They expanded a details panel and an item
  picker INSIDE the row, and a measured window over rows that change height
  clips rows with nothing to scroll to. Both are now sub-panels over the
  list — the pattern the shop and storage already use for describe panes —
  which is what makes one measured stride speak for every row.
- **The row is uniform by arithmetic, per §6.1** — `min-height`, never a
  fixed `height` with a clip. This row is exactly §6.1's shape and would
  have reproduced its bug: it carries `✨ · ×`, which Pokemon-MD does not
  have, so a budget derived from `normal` would be a budget derived from
  the wrong font. Every line states its box and the sum is
  font-metric-free: `1.3 × (13 + 10 + 10) = 42.9`, plus the `.who` cell's
  own `--lib-game-ring-clearance` (12) and the row's border (2) = **58**.
  A gridcell IS a control here — it owns the roving tabindex — so the
  clearance is the cell's, and the row therefore states **no vertical
  padding of its own**: paying 6px at the cell and 6px again at the row is
  the same clearance twice for nothing the cursor needs. Measured at
  1440×900: the double payment showed TWO rows, once, and the single one
  shows three. §6.1's table warns that every windowed list pays ~6 authored
  px a row for the clearance; the register pays it once.
- The hand-rolled `◀ L1 / Page x/y / R1 ▶` pager is replaced by
  `app-pmd-cursor-rail`, **in the footer rather than under the list**: the
  grid is one tab stop, so the very next Tab out of a row must reach the
  footer, and the rail is the first thing in it. The dialog stopped
  announcing page turns itself — the rail's live region owns that, and two
  regions saying the same thing is one announcement too many.
- `[scroll]="panel() === 'list' ? 'none' : 'body'"`, and the frame states a
  DEFINITE height in list mode for §3.6's third trap (a content-sized panel
  makes the measurement circular).

**`PmdGridWindowDirective`** is the whole of the new machinery, and it is
deliberately small: a measured `(rowFit)`, and `(declined)` for the one
thing the Aria grid cannot tell anyone — that it clamped. Declination is
decided POSITIONALLY (is the cursor's row the first/last?) rather than by
watching focus, because the grid moves DOM focus in an `afterRenderEffect`
and a before/after comparison of `document.activeElement` reports "declined"
on every press. The alternative, reading the grid's `_pattern.activeCell`,
is reaching into an underscore-prefixed API for an answer the DOM already
has.

---

## §6c The third adopter: icon grids (`storage-dialog`, `home-residents-dialog`, `kecleon-shop-dialog`, 2026-09-20)

**Why this one, and why it is not a third roving model.** The owner's report:

> "the residents dialog in base building menus in pmd online has the same
> issue as other dialogs with two sections splitting it in half. the could
> move in list doesn't have enough space to show more than 1 or 2 pokemon in
> the list. Maybe we should make separate tabs for living here vs could move
> in. Or perhaps only have pokemon names in a grid or pokemon icons. that
> allows us to fit more space. same for pokemon and items in storage. instead
> of just being single row lists, they should be grid lists while still
> keeping pagination. grids with pokemon icons and hovering / selecting the
> icon shows the name/details. interacting with the grid item opens a menu
> like the lead/info/give/use buttons in the pokemon team register dialog
> for example."

Both halves of that are right and they are separate fixes.

**Tabs**, because two sections split the body in half and each half then
paid for its own heading and its own rail. `home-residents-dialog` stated
`min-height: 104px` per pane to stop either half collapsing — which on a
1080p desktop, where the pane zoom is 3 and the whole dialog therefore has
only ~306 authored px, was a floor the body could not afford twice. Measured
on the built app: the candidate list rendered **two rows** at 1920×1080.

**An icon grid**, because a one-control row is a whole line of dialog for one
Pokémon. A 44px cell holds the same entry in a twelfth of the width, and the
name it drops is not lost — it moves to the cursor (below).

Neither is a new roving model. §7a's rule is about the ROW, and a row of
icons is N controls, so this IS the grid case: `ngGrid` owns the arrows, the
roving tabindex and the single tab stop, exactly as in the register. What is
new is `PmdIconGridDirective`, which answers the three questions `ngGrid` has
no opinion about — how many cells fit, which page of the list they are, and
what to do with an arrow the grid clamped. `PmdGridWindowDirective` answers
the same three for a list whose DATA is paged elsewhere (the register's
`RosterQueryStore`); this one answers them for a list already in hand, and so
owns the cursor the way `PmdCursorListDirective` does.

**The counter, three days later.** The owner again, on the same shape:

> "The kecleon shop needs the grid layout system too like the storage."

`kecleon-shop-dialog` was the cleanest cursor list in the app and still the
wrong shape for what it holds: a name, a price and one Buy button is a whole
line of dialog per ware, and at the desktop pane zoom of 3 its 420px frame
showed five of them. Its three tabs already shared ONE list over ONE row
shape (§7b), so the conversion is mostly only the cell: the icon is the
cell, the PRICE is the badge where storage puts the quantity, and the tab
filter, the Haggler pricing, the Wares shelves and every buy/sell path are
untouched.

The one structural change is the tab strip, and it is forced. The old strip
was hand-rolled — `role="tablist"` over plain buttons, no tabpanel, no
`aria-controls` — and one grid survived every tab change. `ngGrid` owns its
own active cell and exposes no way to move it, so after a switch the
directive's cursor came home and the roving tabindex did not: the highlight
was on cell one and the next Tab landed on whatever cell the previous shelf
had left active. The only escape without a public API is to FOCUS a cell,
which steals focus from the tab the player just pressed (§3.2). So the strip
became `@angular/aria` tabs with `[preserveContent]="false"`, the same shape
storage and residents already had: one shelf's grid is instantiated at a
time, a fresh one starts at cell one, and "the cursor comes home" stops being
something the dialog has to arrange. The strip gained a real tabpanel per
shelf on the way, which the hand-rolled one had been claiming and not
implementing.

The one thing a shop cell has that a bag cell does not is a reason it cannot
be pressed, and the three are not alike:

| state | the control | where the reason is said |
|---|---|---|
| sold out / every copy stuck | disabled | the cell's `aria-label`, the info line, the menu's subtitle |
| not enough Poké | **live** | the same three, plus Kecleon's own refusal in the notice when you press it |

A control that is dead for a reason nobody stated is what the info line
exists to prevent, so "you can't afford this" never disables anything: the ⚠
marker and the words say it before the press, and the press says it again.

### What it measures, and the one new pixel trap

Rows come from the shared `measureRowFit` (§3.6's traps, unchanged).
**Columns are the same arithmetic sideways** — `floor((box + gap) / (cell +
gap))` — and that is only honest under one condition the consumer owes it:

- **Cells are a FIXED size in a row that does not wrap.** A cell sized
  `1fr` makes the measurement circular (its width depends on how many cells
  were rendered, which is what is being computed). A row that WRAPS is worse:
  it is a row of a different height, and one of those desynchronizes the
  measured window from what it measured — §6.1's bug, in the other axis. The
  three adopters all use a flex row of `flex: 0 0 auto` cells under the
  grid's own `overflow: hidden`, so a cell too many clips instead of
  reflowing.

The window is **page-ALIGNED**, as the cursor list's has been since
2026-09-29 (§3.1). Here it had to be from the start: an offset starting
mid-row would put the same row number on two screen rows and make
`aria-rowindex` a lie. So `pageIndex` is derived from the cursor, the offset is always a whole
number of rows, and the counter and the rendered rows agree by construction.

`colWrap="continuous"` is the other half of the shape: Right at the end of a
row lands on the NEXT row's first cell, so the grid reads in text order and a
player sweeping Right walks the whole page. `rowWrap="nowrap"` keeps Up/Down
clamping, and the clamp is what becomes a page turn — positionally detected
off the rendered cells, which also answers the partial-last-row case the
register never had (Down out of a gap has nowhere to go either, and the grid
consumes that key too).

### The name is not hover

"Hovering shows the name" is unusable by keyboard and by touch, so the name
comes from three places that all follow the CURSOR rather than the pointer:

| | reaches |
|---|---|
| every cell's `aria-label` (name, count/level, locked/sticky in words) | screen readers, announced on focus |
| the info line under the grid, written by `(focus)` as well as by a mouse `pointerenter` | keyboard, gamepad, mouse |
| the action panel a cell opens | everyone, including touch |

Hover is the only one of the three a keyboard cannot reach, which is exactly
why it is the only one that is not load-bearing. The info line is
`role="note"`, NOT a live region: position is already carried by the focused
cell's own label, and a region that spoke on every arrow press would be the
torrent §4 rules out.

### Pressing a cell opens the actions

The owner's model is the register's Info/Lead/Give/Feed row, and the
register's own lesson (§6b) is that those belong in a sub-panel over the list
rather than inside the row: a measured window over cells that change height
clips cells with nothing to scroll to. So a cell is ONE control that opens a
panel; the panel is prose (`scroll="body"`) and the grid is untouched
underneath. The panel takes focus on its first action when it opens — a
destroyed control takes DOM focus to `<body>` with it, measured — and hands
it back to the cell it was opened from when it closes, not to cell one.

Storage's panel is where "Deposit all" appeared. It is not a new power:
`depositToStorage`/`withdrawFromStorage` were always all-or-nothing on a
quantity, and a row that could only ever move one copy was the only reason
the button did not exist.

### `size="full"`: the measurement's other half

A grid of icons is a WORKSPACE in `pmd-dialog-frame`'s sense, and here that
is not a nicety. Measured at 1920×1080, where the pane zoom is 3: a 440px
frame at 85dvh left the body **127 authored px** — eight icons, in one row.
`size="full"` gives it 96dvw × 92dvh and trims the frame padding, and the
same body holds three rows of twelve. Unconditionally, and NOT bound per
state the way `table-dialog` binds it: the action menu is a card OVER the
grid rather than a second state of the dialog (see the playtest fixes below), so
the dialog only ever has one size and there is no `:not(.size-full)` rule to
keep in step with the modifier.

The footer went from three stacked blocks to one row (the preview line and
Close side by side) for the same reason: at zoom 3 every authored pixel of
chrome is a pixel of grid, and that row alone was worth another row of icons.

### Three fixes from the same playtest

All three were reported against the first cut of the grid, and each one is a
rule rather than a tweak.

**The tabpanel must not keep focus.** *"Everytime I click on a list like the
grid list in kangaskhan storage, I see a yellow border highlight around the
whole grid instead of it selecting the roving index of the grid item."*
`@angular/aria` gives a VISIBLE tabpanel `tabindex="0"`
(`_tabs-chunk.mjs`: `tabIndex = hidden() ? -1 : 0`), and this app's one focus
ring is inset on `:focus` — so a panel holding focus paints a gold border
around everything inside it, which reads as "the grid is selected". It is not
a bad ring; it is the wrong element holding focus. A tabpanel whose content
is focusable does not need to be a stop, so the panel forwards: `(focus)` on
the panel, guarded on `event.target === event.currentTarget` so a focus
bubbling up from a cell is left alone, hands straight on to the roving
cursor. The ring is then always on exactly one cell. Removing the
`tabindex` would be the other fix and is not available — it is a host binding
of the Aria directive — and silencing the ring with `outline: none` is
forbidden by `dialog-focus-indicator.spec.ts`, correctly.

**The action menu is a card OVER the grid, not a page you come back from.**
*"when clicking an item, it should open a panel instead of showing a new page
we back from. The menu panel can be closed. This makes it quicker to navigate
between item menus."* The first cut swapped the grid out for the panel, which
is what the register does (§6b) — but the register's panel is a details page
and this one is a three-button menu you open once per item while browsing.
So the grid stays mounted and the card is `position: absolute` along the
body's lower edge. Both halves matter: mounted means closing is a focus move
rather than a re-measure and the cursor is still where it was, and absolute
means opening the menu does not shrink the box the window was measured
against and re-page the grid underneath. It still cannot live inside a CELL —
that would make the cell's height depend on its state, which is §6.1's bug.
It closes three ways: the `×` in its corner, Escape (stopped as well as
prevented, or the CDK overlay closes the whole dialog), and choosing an
action.

**A kind filter, because base furniture is not a dungeon item.** *"the
storage has way too many duplicate item pictures for items like furniture,
bookshelf … we need a filter dropdown for storage so we can separate out the
furniture from the items you can use in a dungeon"*, and then *"base
furniture and plants/items like that are separate from dungeon items. so they
should follow different storage rules."* An icon grid is what made this
urgent rather than what caused it: furniture wears placeholder `item/` art
(`furniture-registry.ts`'s `itemTexture`), so dozens of rows that used to be
distinguishable BY NAME became dozens of identical icons. The filter splits
by KIND — everything / dungeon / held / base — deliberately coarser than the
ten registry categories, because the question being asked is "hide the
furniture", not "show me only orbs". It is a native `<select>`
(`DialogService` declines the arrows to it by tag name, so it keeps its own
keyboard behavior everywhere) and it shares the tab strip's header row:
stacked on its own row it cost a whole row of icons at the desktop pane zoom
of 3, measured 12×3 before and 12×2 after.

### Measured, before and after

Built and driven with Playwright against the same seeded save (80 roster
members in storage slots, 40 distinct bag items), counting what the dialog
actually rendered:

| surface | viewport | before | after |
|---|---|---|---|
| residents · "could move in" | 1920×1080 | **2** rows (page 1/40) | **36** icons, 12×3 (page 1/3) |
| residents · "could move in" | 390×844 | **5** rows (page 1/16) | **45** icons, 5×9 (page 1/2) |
| storage · bag | 1920×1080 | **3** rows (page 1/14) | **36** icons, 12×3 (page 1/2) |
| storage · bag | 390×844 | **10** rows (page 1/4) | **45**-icon window, all 40 shown (page 1/1) |

No element inside the pane has `overflow: auto|scroll` with content past its
box at either viewport, and the frame stays inside the viewport at both —
which is the `scroll="none"` contract §2.2 makes structural, re-checked here
because a grid is a new way to overflow one.

---

## §6d The hover popout: the pane, at the cell (2026-09-22)

> Where the card is placed moved the same day — §6e. This section is the
> behavior; that one is the geometry.

The owner, after playing §6c:

> "When hovering items in grid menus like the Kangaskhan storage, it should
> just automatically pop out the panel that appears when clicking on them, so
> a player can hover through items and see the panel pop up near the cursor.
> That is easier than looking at the bottom of the screen to read the item
> info before clicking. Mobile stays the same as best it can — it is very odd
> on low-width, tall screens because the dialog footer is far away in
> portrait."

Two complaints, one about distance: a 44px icon and the words describing it
are at opposite ends of a `size="full"` dialog, which on a 1080p desktop is
roughly 900 real px apart and on a portrait phone is most of the screen.
Both are answered by moving the WORDS, never by changing what the words are.

### One directive, not per-dialog code

`shared/components/hover-detail/` — `PmdHoverDetailDirective` on the grid's
HOST, a `PmdHoverDetail` (title / subtitle / body / icon) derived from the
same cursor the info pane reads, and `PmdPointerMediaService` for the two
media facts both halves turn on.

```html
<ul ngGrid #grid="appPmdIconGrid" [appPmdIconGrid]="cells()"
    [appPmdHoverDetail]="hoverDetail()"
    [hoverDetailDisabled]="panelCell() !== null">
```

The listeners are DELEGATED (`pointerover` and `focusin` bubble; `closest()`
finds the cell), so an adopter adds an attribute and a computed, not a
handler per cell. It is a CDK overlay through `createLibOverlay` for the
reason `PmdRowMenuComponent` documents: `@angular/cdk` 21 renders every
overlay as `popover="manual"`, so a dialog is in the browser TOP LAYER where
no z-index reaches it, and the only thing that paints above one is a later
overlay.

### It is a second RENDERING of the cursor, never a second source

The popout is `aria-hidden` and holds nothing focusable. §6c's table is
unchanged: the cell's `aria-label`, the info pane and the action panel are
still the three surfaces that carry the name, and they still follow the
cursor. That is what lets the popout be driven by FOCUS as well as by hover
without anything being announced twice — and it is why the controller
requirement costs nothing, since the d-pad reaches a grid as real keydowns
and the grid already moves DOM focus.

Which also means "the popout says what the pane says" is true by
construction: both read `cells()[cursor()]`.

### 1.4.13 Content on Hover or Focus

| obligation | how |
|---|---|
| Dismissible | Escape closes the popout — and is consumed ONLY while one is up, so Escape still closes the dialog the rest of the time |
| Hoverable | the card is out of the cells entirely (§6e), so the trip onto it crosses a real gap: leaving the grid starts a `BALANCE.hoverDetailDismissGraceMs` grace the card cancels on arrival, and leaving the CARD starts the same grace, which a cell cancels on arrival |
| Persistent | nothing times it out; it ends on pointer-leave, focus-leave, scroll, a press, or Escape |

`BALANCE.hoverDetailOpenDelayMs` (150ms) is paid by the FIRST cell only —
crossing a grid on the way to Close opens nothing, and moving cell to cell
re-anchors in the same task, so a sweep is one card following the pointer
rather than N of them flickering. The grace on the way OUT of the card is
the other half of that: without it, the card closed the moment the pointer
left it and the next cell paid the open delay again, so every change of
direction stuttered once.

### Coarse pointers: nothing, and a pane that moved

Gated on `(hover: hover) and (pointer: fine)`. A phone reports hover on a
TAP, so an ungated popout would open under the finger already activating the
cell — §3.4's double-fire, one layer up. Touch keeps tap-to-open.

What changes on `(orientation: portrait) and (max-width: 900px)` is WHERE the
pane is: out of the footer, into the pane above the grid, same content and
same `role="note"`, and exactly one of them at a time (two would be two
things to read). `flex: 0 0 auto` keeps it out of the grid's measurement, so
§6.1 still holds. The width bound is real viewport px — a media query is
evaluated against the viewport, so it is the one length in this app that
does NOT take the `--ui-dialog-zoom-inv` correction.

### Where the detail lives, everywhere else

The sweep that produced the adopter list:

| surface | mechanism | done |
|---|---|---|
| Kangaskhan storage (`storage-dialog`, bag + vault) | icon grid → footer `.info` pane | ✅ popout + portrait pane |
| Kecleon counter (`kecleon-shop-dialog`, all shelves) | icon grid → Buy panel beside it (under it in portrait) | ✅ no popout and no info pane since 2026-11-13: the panel IS the detail (§6g); F / Y kept |
| Home residents (`home-residents-dialog`) | icon grid → footer `.info` pane | ✅ popout + portrait pane |
| Hub Tab menu Bag/Moves (`hub-menu`) | cursor list → `.menu-info` DIRECTLY under the list | n/a — already adjacent, and it is a Phaser-canvas overlay in DESIGN space that deliberately never moves DOM focus (§3.3) |
| Dungeon ground menu (`dungeon-ground-menu`) | cursor list → `.menu-info` directly under the list | n/a — same shape, same reason |
| Trade Post Market (`trade-post-dialog` › `market-counter`) | icon grid → detail pane beside it (under it in portrait) | ✅ the shop's shelf since 2026-11-22: the pane IS the detail, and its one button is Buy |
| Post Vault (`trade-post-dialog` › `vault-counter`) | icon grid → detail pane beside it (under it in portrait) | ✅ the shop's shelf since 2026-11-22: the pane IS the detail, with How many and the Withdraw buttons |
| Home editor catalog + swatches (`home-editor`) | cursor list, the row IS the label | none to show |
| Wardrobe (`wardrobe-dialog`) | cursor list, the row IS the label ("Hat: Straw Hat") | none to show |
| Move relearner (`move-relearner-dialog`) | `LibGameMenu`, `option.description` rendered by the menu itself | n/a — the menu keeps its description beside its rows |
| Guild register (`team-management-dialog`) | icon grid (external pages) → a detail pane beside it, under it in portrait | ✅ popout + portrait pane, since it became a box (§6f) |

So the pattern's home is the icon grid: three surfaces put an item's words in
a footer, and all three now put them next to the item as well.

---

## §6e Where the popout goes, and why not beside the cell (2026-09-22)

§6d shipped with the card BESIDE the hovered cell — right-of-cell first,
then left, then below — and the reasoning written into the position table
was that a player reading a grid sweeps ALONG a row, so a card under the
cell sits where the pointer is going next.

That is true of the ROW and exactly wrong about the GRID. Beside a cell is
where the next CELL is. Sweeping a row was a sweep straight into the card,
and because the card is deliberately hoverable (1.4.13) it took the pointer
events the cells wanted: reading three items in a row meant fighting the
panel that existed to make reading them easy.

There is no position adjacent to a cell that a browsing pointer does not run
into, because **every neighbor of a cell in a grid is another cell.** So
the card leaves the cells entirely.

### The rule

`shared/components/hover-detail/hover-detail-placement.ts`, a pure function
of measured rects:

| axis | anchored to | rule |
|---|---|---|
| y | the UNION of the grid's cell rects, clipped to the container | a `BALANCE.hoverDetailGapPx` gap BELOW it; above it when there is no room below; the side with more room when neither fits, clamped into the viewport |
| x | the hovered CELL's center | clamped into the grid CONTAINER, then into the viewport |

Three things about that table are the whole design:

- **The cells' union, not the container.** The container is the
  `flex: 1 1 0` box `PmdIconGridDirective` host-binds, so it owns the rest
  of the pane and its last row stops well short of its bottom edge.
  Anchoring to the cells puts the card in that empty space — under the last
  row, a row's height from the pointer — instead of down where the footer
  pane it stands in for already is. Measured on the built app at 1920x1080
  (`scripts/probe-hover-detail.cjs`): a 573px container holding 276px of
  rows, so the card lands 153px above the container's own bottom edge and
  250 above the footer.
- **Clamped to the container, not to the cells.** A half-full grid still
  lets the card travel the full width of the box, so it stays under the
  column being read rather than bunching up under the occupied corner.
- **x tracks and y does not.** Sweeping a row slides the card sideways and
  never moves it up or down, which is what makes a sweep read as one card
  following the pointer.

And nothing the pointer can reach by moving from one cell to another is ever
under the card — from any direction, not just along a row. That is what
lets the trip back off the card be a re-anchor (§6d's 1.4.13 table) rather
than a fight.

### How it reaches CDK

The function emits the two candidate `ConnectedPosition`s against the GRID
HOST, preferred side first, and the directive rewrites
`LibOverlayConfig.positions` in place before each open — the controller
reads that array inside `open()`, so there is no second positioning
mechanism and no change to `lib-overlay-controller.ts`.

Both sides are emitted because the card is re-pointed at a new cell BEFORE
the consumer's cursor has moved (§6d: `pointerover` beats `pointerenter`),
so the height the math measured is the previous item's. CDK re-measures the
real pane, takes the first position that completely fits, and
`LibOverlayController` re-runs that on the next animation frame — by which
time the new content has rendered. The function's side is the intent; CDK's
choice between the two is the correction. Its WIDTH needs no correction and
must not start needing one: the card states `20em` rather than growing to
its text, which is what makes measuring it one cursor move behind exact.

### What is measured, and where the numbers came from

`hover-detail-placement.spec.ts` checks the math against 4xN grids at the
three viewports §6.1 measures in, and **every rect in its fixture was measured
on the built app** by `scripts/probe-hover-detail.cjs` rather than invented
— a 660px card against 564px of cells, a container a third taller than its
rows. The exhaustive assertion is the one the ticket is about: from every
cell of a 4x3 grid, at every viewport, the card's rect intersects no cell's.

| viewport | magnification | grid container | last row ends | card top |
|---|---|---|---|---|
| 1920x1080 | 3 | 234–807 | 510 | 518 |
| 844x390 | 1.3 | 97–276 | 216 | 224 |
| 390x844 | 1.17 | 147–727 | 367 | 375 |

(Kangaskhan storage, 20 items; the Kecleon counter measures the same way on
its own shelf. `cellsCovered` is 0 in all six.)

`above` is rare in these dialogs and that is a property of the layout rather
than an oversight — a grid starts just under its dialog's header, so the
room above the cells is a header's worth while the room below them is the
rest of the pane. It is rare enough that it was checked by FORCING it
(`hoverDetailPositions` returning `[above, below]` for one build) rather
than left to the first player who found it: card bottoms landed at 226, 89
and 139 against cell tops of 234, 97 and 147 — the gap exactly, on all
three. That is the one thing worth confirming in a browser here, because
`overlayY: 'bottom'` pins an edge CDK computes as
`originPoint.y - height + offsetY`, and getting that convention backwards
would misplace the card by its own height with nothing else to notice.

The case that actually bites is *neither* side: a full grid on a short
viewport, where the card is clamped into the viewport and `placement.fits`
is false. The overlap is then exactly the deficit, which is what CDK's own
`withPush` would have done anyway.

---

## §6f The fourth adopter: the Register's box (`team-management-dialog`, 2026-10-12)

**Why this one.** The owner's 2026-09-20 request (§6c) named "pokemon and
items in storage". Items, residents and the shop became icon grids that
week; the Pokémon storage did not, because it is not `storage-dialog` at all
— Pokémon left that dialog on 2026-07-21 — but the Guild Register at
Chansey's desk, the one roster surface in the game with a thousand rows
behind it. Each was a two-column grid row (a Set-free checkbox, then a wide
button with portrait, slot chip, species, Lv, held item, seal and a stat
line), and at 48 authored px a row the 1080p desktop showed about three of
them.

**What it is now — mainline box storage:**

- **A party strip over a box.** The strip is the party (leader first, then
  each party slot), the box everyone resting (`partySlot === -1`). Both are
  rows of the same cell: `PokemonIconComponent`
  (`shared/components/pokemon-icon/`), a portrait with an `Lv` badge and a
  glyph for each fact a mainline box shows on the icon — ✨ shiny, the held
  item's own picture (a gem when it will not load, and the bag's 🔒 over it
  when a Sticky Trap glued it on), the guild
  seal's rosette, a `LEAD` / `P1` word chip — and, in select mode, a ✓ and a
  dashed frame for a marked cell or an ⚓ for a story anchor. Every one is a
  shape or a word (1.4.1), and the face is `aria-hidden`, because the cell's
  own name already says it: *"Pikachu, level 12, shiny, registered, holding
  Oran Berry"*.
- **Details only for the cursor's Pokémon.** One pane — name, Lv, slot,
  types, ability, held item, the seal with its origin and date, the stat
  line — BESIDE the box on a wide screen and UNDER it on a portrait phone
  (`PmdPointerMediaService.portraitDetail`, storage's rule), plus the §6d
  hover card off the same cursor. Before anyone has been pointed at, the
  pane describes the leader: a blank pane on open is a pane that has to be
  explained.
- **A press opens the row menu it always opened** (§7c): Info / Lead /
  Join or Rest / Give or Take / Feed, anchored to the CELL, focus back on
  the cell when it closes. Info still swaps the box for the details
  sub-panel, and Back focuses the cell it came from — found by id, because
  the box was re-created under the panel. The Wardrobe is a menu action
  beside Info since 2026-12-23 (owner: it was a button inside Info).
- **Info's stats are six tiles** (owner, 2026-12-23): HP and the five stats,
  the name over the number, all one size, in one row where six fit and
  three over three on a phone. It is the Status sheet's `full` part, so the
  Status panel draws the same. At 1920x1080 they are on Info's first screen,
  which is what its row and section gaps are sized for.
- **Info says the gender in words** (owner, 2026-12-24), under the
  name, after the species of a nicknamed one: Male, Female, or None for a
  species that has none. A Pokémon saved before genders were kept reads "Not
  recorded", unless its species can only be one. It is not a fact row,
  because one more row pushes the stats off the first screen at 1920x1080.
- **Held upright on a phone, the tabs are their own row** (owner,
  2026-12-23). The title line is `data-pmd-frame-split`
  (`PmdDialogFrameComponent`): the title pins beside the X, and the strip
  under it has the full width, three tabs over two, or one a line where the
  text is too large for three. A desktop and a phone on its side keep the
  title and the tabs on one line. No other window needs the marker: every
  other tab strip is a row of its own already (`pmd-dialog-frame-fill.spec.ts`
  fails one that joins its title's line without it).
- `size="full"`, as every icon grid is (§6c), and a 48px cell rather than
  residents' 44: four corner markers on 44 left the portrait 26px wide.

**Paging stays in the database — the icon grid's external mode.** The box
cannot be `appPmdIconGrid` as §6c built it: that directive slices a list it
holds, and the register holds one page of `RosterQueryStore` at a time
(doc 28 §7, one store shape). So the directive grew a second mode, bound as
`[appPmdIconGridPages]`:

- `items` IS the current page. The directive still measures columns × rows
  and still owns the cursor inside the page; the measured fit goes OUT as
  `(windowFit)` to `RosterQueryStore.setPageSize`, so one data page is one
  screen of icons and "Page 3 / 20" describes what is on it.
- Every page turn comes back IN through the consumer's `pageBy`: PgUp/PgDn
  and LT/RT through `PageOwnerService` (the grid is the pane's page owner,
  so the box pages with focus on the tab, a filter or Close — no focus
  step), the rail's chevrons (routed through the grid so they are the same
  code path), and an arrow pushed past the page's edge, which lands on the
  new page's edge row in the column it was traveling in.
- **Only a MEASURED fit is emitted, never the `BALANCE.iconGrid*`
  fallback.** The box is re-created on every tab switch and every Info/Give
  return, and a fallback emit would reset the store to page one each time;
  a measured one re-measures the same box and `setPageSize` no-ops on an
  unchanged number, so the page survives.
- "Was focus in the grid?" is read BEFORE the turn. The new page's cells
  replace the old ones, so by the time the data is back the focused cell is
  gone and asking then always says no.

`PmdGridWindowDirective` lost its only consumer with this and was
**retired** (§6b's `(rowFit)` / `(declined)` seam). The icon grid is now the
one grid window helper, in two modes; §7a's rule did not change, because
"never a third" was always about who owns the cursor.

**The strip is a one-row `ngGrid`, deliberately NOT a second icon grid.** An
icon grid registers as a page owner, and `PageOwnerService` falls back to the
FIRST owner in document order — the strip, which has nothing to page — so
LT/RT would have stopped paging the box. It is a plain `ngGrid` (one tab
stop) whose clamped arrows go to `DialogService.walkFocus`: Down walks on to
the box, Up to the header, Left/Right off either end onward — never a dead
press on a pad, which has no Tab.

**Set free: a select mode.** The checkbox column went with the rows. The
footer's **Select** toggle (`aria-pressed`) makes a press mark a cell
instead of opening its menu — the cell becomes a toggle button with
`aria-pressed`, a ✓ and a dashed frame, and "selected to set free" in its
name — and **Set free (n)** releases every mark after the one confirmation
doc 28 §6 requires (sealed count included). Marks survive page turns, which
is the point of marking in a box; leaving select mode clears them. The hero
and the partner cannot be marked: in select mode their cells are
`aria-disabled` with an ⚓, their name says why, and a press says it again in
the notice line.

*Revised 2026-12-06 (owner):* players could not find release behind Select,
so one Pokémon is now set free from its cell's menu (the sixth action), and
**Set free (n)** shows only in select mode. Both paths ask through one
confirmation that names each Pokémon and its held item, which goes to storage
(doc 28 §6).

**Unchanged:** the filters (the store's base is now `shelf: 'storage'`, which
"Clear filters" returns to and the filter count does not count), the sort,
the Team/Register tabs, the rail in the footer, every action and every save
call (`moveToParty` / `moveToStorage` / `setLeader` / `removeFromRoster`).
**No schema change** — named boxes would need a field and a migration, and
this is not that ticket.

**Left after it.** Three older Pokémon faces were hand-rolled subsets of
`PokemonIconComponent`: `home-residents-dialog` (`.icon` + `.level`),
`travelling-pokemon-pane` and `partner-select-dialog`. They adopted it on
2026-12-13 (#6474): the residents' cell is the icon with its `Lv` badge
(the localized `common_units.level_compact` where it drew a bare number),
the partner card is the icon with no badge (no candidate has a level yet),
and the traveling row is the icon with its ✨ for a shiny, where a ★ after
the name used to say it (on the icon ★ is a favorite). That row keeps its
level as a column of its own, because the level carries the cap ("Lv 100
(Lv 150 in brobot)"). A large detail-pane portrait (the residents' action
panel, the register's detail pane) is not an icon and keeps its `<img>`.
`scripts/probe-register-keys.cjs` walks the row markup and is stale; its
checks live in the unit spec now.

---

## §6g The Kecleon counter: one Buy panel, no popout (2026-11-13)

The owner, playtesting the counter:

> "the item description appears and when hovering the option, the
> description also appears. not sure if the description is available on
> mobile (i think the panel should open up when tapped so it can buy on
> mobile), but we shouldn't repeat the item details twice. we should keep
> the details in the Buy panel."

Reproduced at 1920x1080: one hovered ware was described FOUR times at once:
its tile's description line (the tile fit of 2026-11-04), this section's
popout with its own Buy button, the footer's info line, and the action menu
a click opened over the grid. On a phone the tap did open the menu, but the
info line repeated it above the shelf (portrait) or in the footer
(landscape), and in landscape the menu covered the whole shelf with its top
cut off.

So the counter dropped three of them. The Buy panel stands BESIDE the grid
(under it on a portrait screen), always showing the cursor's ware: the
arrows, the d-pad and Tab fill it through `(focus)`, and a click, a tap,
Enter or A selects the cell and puts focus on the panel's button. Escape or
B comes back to the cell. A pointer passing over a cell moves nothing, so
the mouse can travel to Buy without the panel changing on the way. A tile
keeps its name and price but no description. The popout directive stays on
the grid with `hoverDetailPreview` false, which keeps F / Y (buy the focused
ware without leaving the shelf) and draws no card. The panel prints the
shortcut beside its button, since the card used to. Storage and the
residents keep the popout and the pane: their owner asks were about those
grids, and nobody has asked for this there.

The panel is the windowed dialog's one kept prose region (§8): a
description longer than a sideways phone's panel scrolls in an
`app-pmd-scroll-shell`, marked `appPmdDialogScroll`.

## §7a Which pattern a dialog picks

One rule, and it is about the ROW, not about the list:

| The row holds | Pattern | Who owns the arrows |
|---|---|---|
| exactly one control | `appPmdCursorList` + `appPmdCursorRow` | the directive (`data-pmd-arrow-owner`) |
| two or more controls | `@angular/aria` `ngGrid` (+ a window helper; `appPmdGridWindow` did it until 2026-10-12) | the Aria grid (`role="grid"`) |
| a row of ICON cells (the same grid case, N controls) | `@angular/aria` `ngGrid` + `appPmdIconGrid` (§6c; `[appPmdIconGridPages]` when the data is paged elsewhere, §6f) | the Aria grid (`role="grid"`) |
| MANY actions, or any at phone width (§7c) | the row is one control; the actions are a `app-pmd-row-menu` | the menu (`data-pmd-arrow-owner`) |
| nothing interactive (a transcript, prose) | neither — it keeps its scrollbar (§8) | nobody |

The fourth row is not a fifth roving model — it is a way of MOVING a row
from the second row of this table to the first. See §7c.

**There is no third roving model, and adding one is the failure mode this
table exists to prevent.** The table's grid rows are ONE model. It had two
window helpers — `appPmdGridWindow` reported a fit to a consumer whose data
is paged elsewhere, `appPmdIconGrid` owned the window itself — and since
2026-10-12 it has one, the icon grid in two modes (§6f): it owns the window
for a list in hand and reports it for a list paged elsewhere. That
distinction was always about who counts the rows, never about who owns the
cursor.
All the patterns share the same two seams:

- `DialogService.arrowOwner` matches `[role="grid"], [data-pmd-arrow-owner]`
  and stops consuming the arrows for either. The Aria grid sets
  `role="grid"` on its host itself, so it needed no new selector — which is
  also why `ARROW_OWNER_SELECTOR` must never be widened to `[role="listbox"]`
  (§5.3's fence: two dialogs declare that role with no arrow handling at all).
- Both hand a DECLINED direction back to `DialogService.walkFocus`. The
  cursor list declines Left/Right (it is one-dimensional); the grid declines
  Up on the first row and Down on the last (it clamps). Either way the pad,
  which has no Tab, can always leave the list. A widget that clamps *and*
  eats all four arrows is a 2.1.1 keyboard trap, and a directive-only spec
  will not surface it.

The remaining migrations in §7 pick their side from the table: `kecleon-shop`
(name + price + Buy), `storage` (name + qty + Withdraw), `bulletin-board`,
`trade-post`, `dojo`, `team-log`, `home-residents`, `home-visit`,
`pokemon-selector` and the `home-editor` palette are grid candidates wherever
their rows carry more than one control, and `hub-menu` / `rescue-reward` stay
cursor lists. **Those were the sweep's (§7b), not this ticket's.**

---

## §7c A row's actions belong in a menu once there are more than two

_Added 2026-09-21, from the register._

> "On mobile, the team register dialog is completely unusable. It's a bad
> experience on desktop too having 5 buttons per row. Should just be a menu
> that opens with all 5 options for a pokemon. Maybe we can reduce the
> height a little too for the rows since the buttons are gone."

§7a's table says which pattern a row of N controls takes. It does not say
that N should be five, and at the register it was: Info / Lead / Join-Rest /
Take-Give / Feed, on every one of up to fifty rows. The grid made all of
them *reachable* — one tab stop, arrows in two dimensions — and reachable is
not the same as usable. At 390x844 the five buttons wrapped or shrank under
the 24px target floor (2.5.8), and on a desktop they took the width the
roster line wanted.

**The move.** The row becomes ONE control with the row's whole summary as
its accessible name; activating it (click, tap, Enter, Space, pad A) opens
`app-pmd-row-menu` anchored to it. `COLUMN_COUNT` went 7 → 2 — the checkbox
and the row — which also retired the leader's `colSpan="2"` placeholder,
because with the actions in a menu there is nothing left for a row to be
short of.

**Why the menu is a CDK overlay and not a positioned div.** Two clips and a
stack, and a `position: absolute` panel loses all three:

1. The list windows its rows (`overflow: hidden`, §6.1) and the frame body
   clips as well, so a panel anchored inside a row is cut off at the row.
2. **The dialog is in the browser TOP LAYER.** `@angular/cdk` 21 renders
   every overlay as `popover="manual"` unless `OVERLAY_DEFAULT_CONFIG` says
   otherwise, and this app never provides it — so `cdk-dialog-container` is
   a popover, and no z-index reaches above one. The only thing that does is
   a LATER popover, which is what a second CDK overlay is.
3. Escape then lands where it should on its own: CDK's keyboard dispatcher
   delivers to the topmost overlay only, so Escape closes the menu and
   cannot reach the dialog underneath it.

`createLibOverlay` (ngx-ui) is the app's one floating-panel primitive and
gives all three plus flip/push positioning, outside-pointer dismissal and
focus restore to the trigger. The panel element stays in the owning
component's template and is lifted by a `DomPortal`, so its bindings keep
working while it is up.

**The pad needs a seam that the keyboard does not.** A key event carries a
target, so a widget claims the arrows in the DOM (`data-pmd-arrow-owner`)
and `DialogService`'s capture-phase walk stands down — §7a's first seam,
unchanged. A gamepad button carries nothing: it arrives as a named action on
an observable every subscriber sees, and the portaled panel is not inside
the dialog's pane any more. So `DialogService.claimInput()` is new. While a
panel holds the claim, B closes the PANEL rather than the dialog, and the
walk, the A button and the forwarded d-pad scope to the panel's own items.
It is a stack, so a menu over a menu releases in order.

**And the rows get shorter, which is the point the owner made last.** The
actions leaving is what paid for it: the move list is one of the things the
menu's Info opens, so the row went from three text lines beside a 36px
portrait to two beside a 32px one. 58px → 48px, measured against the same
list box on the built app:

| viewport | rows visible before | after |
|---|---|---|
| 1920x1080 | 2 | 3 |
| 1440x900 | 3 | 4 |
| 390x844 (portrait phone, at the 1.3 floor) | 6 | 8 |

**Sizing a panel that is portaled out of the pane.** It never sees
`.pmd-dialog-pane`'s `zoom: var(--ui-magnification)`, so it is authored the
way every screen-space sibling is (`shared/config/ui-scale.config.ts`): ONE
magnified font size (`calc(13px * var(--ui-magnification, 3))`, which is
what a 13px dialog length renders at inside a pane), every other length in
`em` off it, and an explicit `line-height` — out here `normal` is
re-resolved and re-rounded per used size.

**When to reach for this.** Three or more actions on a row, or two that do
not both fit at 390px. Two that fit stay inline: a menu costs a gesture, and
Withdraw on a storage row is not worth one.

---

## §7 Migration: the remaining scrollers

Not a sweep. Each of these is a ticket, and several of them are also
claimed by the UI-chrome audit's serialized block
(`records/audit/2026-09-11-ui-chrome.md:788-806`) — running both concurrently
recreates, file for file, the conflict that produced that audit.

**Tier 1, mechanical.** ~~`kecleon-shop`~~ (**SHIPPED 2026-09-14, §7b** — it
did retire the `hovered` signal and the `(mouseenter)`/`(focus)` pair
repeated on six controls across three tabs, in favor of the list's own
cursor, and it took the three tabs' three `<ul>`s down to one list over one
row shape while it was there), ~~`hub-menu`~~ (**SHIPPED 2026-09-14, §7b** — the first non-dialog one),
~~`dojo`~~ (**SHIPPED 2026-09-14, §7b** — and it is where "only the chooser
tabs" got written down), ~~`home-visit`~~ (**SHIPPED 2026-09-14, §7b**),
~~`home-editor`'s palette~~ (**SHIPPED 2026-09-14, §7b**), and ~~`rescue-reward`~~ (**SHIPPED
2026-09-14, §7b** — the first small chooser, and the one that established
the bounded-`.pane` idiom the rest of the small ones use).
~~`team-log`~~ — **ANSWERED 2026-09-14, §7b, and the answer was "no".**
The prediction here was that its full-row-count spec would have to be
rewritten, "not relaxed". It did not have to be: §7a's rule is about what a
row lets you DO, and nothing on a Charter row can be pressed. Windowing
eight fixed rows of 210-character prose would have added a rail to a list
that fits and clamped text no page could reach. It went to §7a's third row
instead, and the spec gained an assertion rather than losing one.

**Tier 2, needs a decision first.**

- ~~`storage-dialog`~~ — **SHIPPED 2026-09-14, §7b.** Two cursors, not the
  two-panel redesign: the rows hold one control each, so both halves are
  plain cursor lists. The L1/R1 question §3.3 asked was already answered by
  the directive (refcounted registration + a focus filter); storage is simply
  the first dialog that needed BOTH at once, and its spec is what fences
  them. The ratio between the two lists moved up a level — the directive
  host-binds `flex: 1 1 0` on the list itself, so a `.pane` wrapper carries
  "two parts vault to one part bag" or every list in a dialog gets an equal
  slice.
- ~~`home-residents`~~ — **SHIPPED 2026-09-14, §7b.** Two cursor lists, the
  storage shape. It is still §5.1's convergence case and the convergence did
  NOT have to happen to ship it: the list windows the viewport over an array
  already in hand, and a future `RosterQueryStore` underneath would change
  the rail's numbers and nothing else. That separability is the argument for
  keeping the two mechanisms apart rather than growing one into the other.
- ~~`team-management`~~ — **SHIPPED 2026-09-14, §6b.** It turned out to be
  the Aria-grid case rather than the cursor-list one (§7a), so it kept its
  own `pmdRosterPagePrev/Next` L1/R1 registrations: those are the dialog's,
  not `PmdCursorListDirective`'s, and there is no second registration to
  collide with. It is still the convergence §5.1 predicted — data paging
  underneath, a measured window on top, ONE page counter — just with the
  grid rather than the cursor list doing the windowing.
- ~~`bulletin-board`~~ — **SHIPPED 2026-09-14, §7b.** The warning was right
  and the answer was not a cleverer window: the cards STOPPED being
  variable-height. A posting is two stated, ellipsed lines against one
  button rather than three stacked blocks, which is uniform by arithmetic
  (§6.1) and ~40% shorter besides. The genuinely prose part — the pinned
  Trade Post / wrongness / town notices — is the one thing that did not go
  into the list: a wrapped note among windowed rows IS the variable-height
  row that makes one measured stride a lie. They sit above it, yield their
  space to it, and the list keeps a floor so a board full of announcements
  cannot squeeze the postings to nothing. Since 2026-11-03 (#3392 step 4)
  that is two stacked sections, hooks `stacked-section` and
  `stacked-section--floor`. The notes YIELD: a floor of one note line, a
  cap of half the panel, and past that they scroll as the one prose region
  a windowed dialog may mark (`appAutoScrollOverflow` on y, marked
  `appPmdDialogScroll`, in an `app-pmd-scroll-shell`), so the custom bar is
  the keyboard and pad stop and the talk button scrolls into view when
  focused. The list HOLDS: it grows into what the notes leave, and its
  floor is one `.mission` stride on the list's own box plus the rail. The
  frame stays `scroll="none"`, and `dialog-scroll-ownership.spec.ts` admits
  exactly that one marked region. The 2026-11-01 `libStackedSections`
  version never laid out here: ngx-ui emits its section rules under
  `html.look-retro`, a class this page never carries, so in a browser the
  notes ran past the frame and no job row was visible at all. The
  component doc has the measurements. The hooks go back to the lib once it
  emits that sheet at root scope and gives its section a pad stop.
- ~~`trade-post`~~ — **SHIPPED 2026-09-14, §7b, three tabs of five.** The
  `'▲'` collision this ticket was written around never fired: the assertion
  is scoped to `th[aria-sort]`, which the rail's chevrons are not, so the
  selector was already right. What the migration actually turned on was
  reading §7a per TAB. The Parcels desk was the remainder, closed
  2026-11-22 — see the note in §7b.

---

## §7b The sweep (job 584, from 2026-09-14)

§7a wrote the rule down against two adopters; this is the rule applied to
every chooser left in §1's table, one dialog per commit so a red one does not
hold the rest. Player traffic decides the order — storage, shop, board first.

Every entry below gets the same five things, and they are not negotiable per
dialog: `pageSize="auto"` (a declared count clips rows it cannot show, §3.6),
roving focus (ONE tab stop for the list), a rail with an honest window
counter, `scroll="none"` on the frame, and the mouse-only `pointerenter` gate
from §3.4 wherever the dialog previews a row on hover.

| Dialog | Pattern | Why |
|---|---|---|
| `storage-dialog` | cursor list ×2 | One control a row. First consumer of §3.3's two mechanisms *together*: the L1/R1 registration is refcounted (the bag's teardown must not unregister the vault's) and each pad subscription is filtered by `contains(activeElement)` (or one L1 turns both pages). The locked bin is a flag on a vault row, not a third list |
| `kecleon-shop-dialog` | icon grid ×1, three tabs (cursor list until 2026-09-20, §6c) | The three tabs share ONE list over one cell shape, which is what retires the `hovered` signal §7 named: the detail reads the list's CURSOR (the info line then, the Buy panel since §6g), so it finally moves for a keyboard player. Switching tabs sends the cursor home — a cursor left in a shorter shelf points at nothing, and the grid's page is derived from it |
| `rescue-reward-dialog` | cursor list ×1 | One control a row. The dialog where a 92dvh panel would have been wrong: it is a three-item pick interrupting a run. `pageSize="auto"` needs a box that is not derived from its own rows, and *definite* is the whole requirement — so the `.pane` states the height and the panel stays content-sized around it. That idiom is the one for every small chooser in this sweep |
| `team-log-dialog` | **neither** | The one dialog in this sweep that §7a sends to its THIRD row, and the table above was wrong about it. A Charter row is a `<button>` with no click handler and `cursor: default` — it exists so the roving walk has somewhere to land while you read — so a cursor there would select nothing (§8's first reason). It also cannot overflow (eight fixed entries), so windowing would ADD a rail and a "Page 1 / 1" to a list that fits, and a 210-character hint cannot be made uniform without clamping text that no page could then reach. It stops declaring a scroller of its own; the body keeps it |
| `trade-post-dialog` | cursor list ×5 across three of five tabs | The dialog where §7a's table has to be read per TAB rather than per dialog. Stall, Vault and Imports are name + detail + one button, so they window. The Market counter is a sortable `<table>` with a keyset pager — it already answers this document's complaint, because its page is a place you are told you are on, and its aria-sorted headers are semantics a `role="list"` cannot carry. The Parcels desk has rows with Accept **and** Decline, which §7a sends to the Aria grid, not here. So `[scroll]` is bound, and the two that are not choosers keep the frame's body scroll. (Amended 2026-11-22: the Market is the Kecleon shop's shelf of tiles now, an icon grid over its keyset page with the detail pane beside it, and windows like the other three; doc 24 §8 had always asked for its sort as toolbar toggles rather than table headers.) The wallet folded into the Vault list's first row: a second 44px rail for one line of Poké is the trade §2 makes once. Since 2026-11-22 the dialog is a shell over five counter components, each setting the frame's scroll for itself, and `retro-list-sweep.spec.ts` audits the windowed ones (`stall-counter`, `vault-counter`, `imports-counter`, and `market-counter` since it became a shelf) as surfaces of their own. Parcels was the one outstanding row of this sweep until 2026-11-22, when it became the shop's shelf too, its answers in the pane (§7b's note below), and the sweep audits it as `parcels-counter`. |
| ~~`pokemon-selector-dialog`~~ | deleted 2026-11-14 | Folded into the sprite viewer (Dev tools → Pokémon); the chooser-beside-prose exception it carried is empty now |
| `home-editor` palette | cursor list ×2 (one live at a time) | The second non-dialog adopter, and the one that needed a new seam. It steers the PLACEMENT cursor with Left/Right, and the directive's default is to hand those to `DialogService.walkFocus` — outside a dialog that would take a control away rather than give one back. `arrowsOut="pass"` leaves the event entirely alone instead. Its roving index becomes the list's cursor, so the highlight, the window and the counter cannot disagree; the palette CLAMPS where it used to wrap |
| `hub-menu.component` | cursor list ×1, browse pages only | The first NON-dialog adopter, and the one that tests §7a's "no third roving model" rule from the awkward side. It sits over a Phaser canvas, not in a CDK pane, so it cannot hand DOM focus around and keeps its own `document:keydown` + pad handling (gated on `hasOpenDialogs()` and its own open state, exactly as §3.3 anticipated). The split is INPUT here, CURSOR in the directive: `navigate()` calls `moveCursor()` rather than keeping an index, so there is one cursor and one window. The five-entry main page is not windowed and still wraps; the browse pages clamp, because they have chevrons that would otherwise contradict themselves |
| `home-residents-dialog` | cursor list ×2 | One control a row, and the same two-list shape storage established (refcounted L1/R1 + a focus filter, §3.3). The candidate side is the roster-sized one §5.1 predicted would converge: what is windowed here is the VIEWPORT over an array already in hand, and paging the DATA underneath changes nothing about it — which is the whole point of keeping the two mechanisms apart. A full house switches the Move-in buttons to `aria-disabled` instead of `disabled`, so the rows stay in the cursor's walk and pressing one says WHY |
| `home-visit-dialog` | cursor list ×1, three tabs | One button a card. The Directory tab's two lists (live peers, public homes) became ONE with the live rows pinned first — two rails for a section that is empty unless a teammate happens to be on the road is a price storage pays because both of its lists always have contents. Rows are uniform WITHIN a tab, which is all a window needs, and `blurb` is `string | null` rather than optional so a tab cannot end up with one short row among tall ones |
| `dojo-dialog` | cursor list on ONE tab (two since 2026-12-27, with Prizes) | The first dialog where the answer is "not every tab". A bout row is three lines and one Fight button; a Belts row has nothing to press, and a cursor on a row that selects nothing is what §8 fences. `[scroll]` is bound per tab — the two-mode shape the gate and the register already use. A locked bout keeps a focusable `aria-disabled` button stating the belt it wants, instead of the inert `<span>` it was |
| `bulletin-board-dialog` | cursor list ×1, five tabs | One control a row — including the already-accepted rows, which used to be an inert `<span>` and are now an `aria-disabled` button, because a row that cannot take focus breaks "cursor index n is row n". The hard part was §7's warning about variable-height cards, and the fix is structural: the action column moved BESIDE the two text lines rather than under them, every line ellipses, and the pinned notes stay outside the list as the prose they are |

**How the sweep is fenced.** Three things, and the split between them is the
point: `retro-list-sweep.spec.ts` audits the SOURCE of every surface in §1's
table at once (a rail exists, every cursor list says `pageSize="auto"`, no
scroller was left behind, the rows are numbered absolutely) and additionally
reads this document's own inventory table and insists it agrees with the
code — a row claiming "shipped" for a dialog that windows nothing is a lie
neither a reader nor a source audit can catch alone. The per-dialog specs
cover behavior, in jsdom, where the mechanism is index arithmetic and every
observable is a DOM attribute. And `scripts/probe-list-keys.cjs` is the
register's keys-only walk generalized over the whole sweep: jsdom has no
layout, so the measured window, the clip chain, the real tab order and
§6.1's row-clips-its-own-content bug exist only there.

**Measured, 2026-09-14, 1440x900, on the built app** (`scripts/probe-list-keys.cjs`,
96/96): Kecleon's stock windows to 4 rows / "Page 1 / 2"; the board to 2 /
"Page 1 / 6"; the dojo ladder to 2 / "Page 1 / 4"; Kangaskhan's bag to 1 /
"Page 1 / 4". Every rendered row is inside its clip chain, every list is
pixel-uniform, no row clips its own content, nothing scrolls, and each list
is exactly one tab stop that Tab leaves in one press. The bag's single
visible row is the cost §6.1's table already priced — a row you can read with
the cursor on it, against a row of list — and the difference now is that the
other three are a page number away rather than gone.

The probe also found one real defect, which is the argument for running it:
the Trade Post's Stall counter put TWO railed lists and a heading inside a
52dvh panel, leaving about 40 authored px of list each. One row fits that; a
three-line "nothing listed yet" does not, and the probe reported a rendered
row with nothing visible. The panel is 70dvh now, a `.pane` states a floor
that holds one row AND its rail, and the `@empty` placeholder — which is not
a windowed row and nothing measures — wraps freely instead of being squeezed
into a box built for one line.

**Closed 2026-11-22: the Parcels desk.** It took the second answer below:
the Parcels counter is the Kecleon shop's shelf, Inbox, Sent and the send
flow's goods and recipients each an `appPmdIconGrid` of tiles, and Accept,
Decline and Take back are buttons in the detail pane, so a tile holds one
control and windows. The frame's scroll is `none` on every Trade Post tab
now. The note as it stood:

**Outstanding: the Parcels desk.** It is the one row in §1's table this
sweep did not settle, and it is left undone on purpose rather than by
running out of road. Its rows carry Accept **and** Decline, which §7a sends
to `ngGrid` + a window helper — and the one that existed then
(`appPmdGridWindow`, retired 2026-10-12, §6f) reported a `(rowFit)` for the
consumer to feed to a data pager, which is what the register had and the
Post's parcels (a plain in-memory array) do not. Closing it means either
a grid helper that windows an array of multi-control ROWS, or moving the
parcel actions into a sub-panel the way the register moved Info and Give
(§6b) so the row has one control and can be a cursor list. That is a design
decision with two real answers, which is exactly the shape §7 calls "Tier 2,
needs a decision first". Until then the tab keeps the frame's body scroll,
which is honest: it is the only surface in the dialog that still scrolls
freely, and `[scroll]` says so.

**The one thing this sweep must not do** is grow a third roving model. If a
dialog seems to want one, the answer is in §7a's table — and if its row
genuinely holds two controls, it is a grid, not a cursor list with an
exception.

---

## §8 What keeps free scrolling, and why that is the rule

`chat-widget`'s combined chat/dungeon `.chat-log` (`role="log" aria-live="off"`,
with peer chat announced separately through a polite status region),
`story-text-dialog`'s prose body, and the Town log **keep their scrollbars**.
The fishing overlay is retired. Four reasons,
any one of which would be enough:

1. A cursor list is a **chooser**. A log has nothing to act on, so a cursor
   on it would be a cursor that selects nothing.
2. Rows are variable-height wrapped prose; a fixed `pageSize` over them
   windows an arbitrary amount of text.
3. Screen readers can read their history continuously. Combat is quiet by
   default; peer chat uses a separate polite announcement. Paging would
   interrupt history reading.
4. They append asynchronously *while open*, which is exactly the case §3.1
   deliberately did not have to solve for v1.

**The chat widget is the rule already shipped, side by side.** Its Quick
Chat chooser is a cursor-style menu (`LibGameMenuComponent`, `:87-95`) and
the transcript beside it is a scroller. That is the chooser/transcript
split in one component, and it is written down here as policy so nobody
"finishes the migration" by converting the combat log.

### §8a The one chooser that scrolls: the crafting window

The owner, 2026-12-23, on the crafting window: "the previews and right
section can't be scrolled and things are overflowing." Its recipe list is a
chooser of up to about 90 rows beside a recipe that is prose, and it now
scrolls beside it, each side with a bar of its own.

- `pageSize="all"` renders every row inside the consumer's own
  `appPmdDialogScroll` region. The list still owns the cursor, the arrows and
  the absolute positions; the region owns the wheel, the finger's drag and
  the bar. The row under the cursor is always brought into that region's view,
  and a page turn moves the cursor by the rows in view.
- The list's scroll shell says `[barStop]="false"`: every row takes focus, so
  the bar would only be one more stop.
- The mouse chooses with a click, not by passing over a row. Rows that scroll
  under a resting pointer would otherwise be chosen one after another.
- Both shells are inside the panel, so the panel sets
  `--pmd-scroll-shell-bleed: 0px`. Inherited, it puts the bar where
  `scroll="none"` clips it.

`dialog-scroll-ownership.spec.ts` names the window (`SCROLLING_CHOOSER`), so
another one has to argue for itself. Every other chooser keeps its pages.

---

## §9 Tests

**`cursor-list/pmd-cursor-list.spec.ts`** — a host with 12 items and
`pageSize: 4`. This is testable in jsdom *because* the pattern renders a
slice: the mechanism is index arithmetic and its entire observable surface
is DOM attributes and node counts. No `offsetHeight`, no `scrollTop`, no
`scrollIntoView`, no `ResizeObserver` — all of which jsdom stubs to 0 or
does not implement, and all of which the rejected designs in §10 needed.

| Test | Fences |
|---|---|
| exactly `pageSize` rows, absolute `aria-posinset`/`aria-setsize` | a window that renumbers against the slice — AT saying "1 of 4" for row 9 |
| the window follows at the edge and **not before** | a "simplification" to centered scrolling |
| Up on row 0 clamps, does not wrap | a future edit importing `DialogService`'s wrap semantics |
| PageDown snaps to a boundary and lands on that page's first row | an unaligned offset, i.e. a counter that disagrees with the window |
| Home/End reach the extremes and pull the window | an offset that does not follow a jump |
| exactly one row in the tab order, and it is the cursor row | a broken roving tabindex — 104 tab stops |
| the cursor row is re-focused after the window shifts | focusing synchronously; the row does not exist yet |
| a locked row stays focusable, announces "Locked", does not activate | reverting to `[disabled]`, which desyncs cursor index from focus index |
| ▲ disabled at the top, ▼ at the bottom, both named | a glyph-named button (4.1.2) |
| a chevron tap turns the page and keeps its own focus | focus yanked into the list, so ▼ cannot be pressed twice |
| page changes announce politely; **cursor moves announce nothing** | a live-region torrent on every arrow press |

**`dialog.service.spec.ts`** (extending the existing `arrow-key ownership`
block): arrows left alone inside `[data-pmd-arrow-owner]`; **focus still
walked inside a plain `role="listbox"`** — the most important test in the
change, per §5.3; `walkFocus` is public.

**`dialog-scroll-ownership.spec.ts`**: `scroll="none"` sets `.scroll-none`
and its CSS rule exists *as its own selector*; the consumer audit's third
branch, whose regex matches EITHER windowing directive (`appPmdCursorList`
or `appPmdIconGrid`; `appPmdGridWindow` until it was retired, §6f) — a dialog that windows with the grid and is not
recognized falls into the "no scroller ⇒ must not declare `[scroll]`"
branch and fails for the wrong reason.

**`cursor-list/row-fit.spec.ts`** — the measurement as arithmetic, fed its
geometry directly because jsdom has no layout. Stride vs. row height, the
last row's trailing-margin credit, the one-pixel reserve, and the two cases
that must DECLINE (an unbounded container, a list with nothing rendered).

**`cursor-list/pmd-grid-window.spec.ts`** — the grid seam: one tab stop for
the whole list; `(declined)` on the first/last row and *nowhere else*;
Left/Right never declined (they wrap inside the row); `columnOf` and
`focusEdgeRow`, which are what let a page turn land where the cursor was
traveling.

**`team-management-dialog.component.spec.ts`** — one test per playtest
sentence. One tab stop over twelve rows; Tab from a row reaches the footer
in ONE press; Left/Right walk across a row *through* the checkbox; the
counter reads 1/3 over twelve entries in a four-row window (and 1/1 before
the window is measured, which is the reported bug); `aria-rowindex` numbered
against the whole roster across a page turn; the decline path calling
`walkFocus` when there is no page to turn; Info opening a sub-panel and
returning focus to the button it was opened from; and every row summing to
seven columns.

**`dungeon-select-dialog.component.spec.ts`**: the four existing tests
unchanged, plus one window of rows numbered against 104, the counter over
the whole registry, locked rows focusable, one tab stop.

Playwright is out of scope for the job that shipped this, but
`dungeon-run.spec.ts` is left *able* to pass — see §6's note on the button
role. It is unverified, not verified-green.

---

## Definition of done

- [x] `PmdDialogFrameComponent` takes `scroll="none"`, with its own CSS rule and spec half
- [x] `cursor-list/` directive family + rail, with `pmd-cursor-list.spec.ts`
- [x] `DialogService`: `data-pmd-arrow-owner` opt-in + public `walkFocus`, with the `role="listbox"` guard spec
- [x] `dungeon-select-dialog` retrofitted; four existing specs green unmodified
- [x] `BALANCE.cursorListWindow`; `list_nav.*` + `dungeon_select.list` in en/es/ja
- [x] `dialog-scroll-ownership.spec.ts` third branch
- [x] This document + the README index row
- [ ] Playwright `dungeon-run.spec.ts` re-run (out of scope for the automated job that shipped this)

### Adopter #2 — `team-management-dialog` (2026-09-14, §6b / §7a)

- [x] `DialogService` declines arrows by input TYPE, not tag name — a
      checkbox keeps walking (global fix, its own commit)
- [x] `FOCUSABLE_SELECTOR` excludes `tabindex="-1"` from every branch, so
      the pad walk agrees with Tab about a roving widget's non-cursor controls
- [x] `cursor-list/row-fit.ts` — the measurement, shared by both windowing
      directives, with its own spec
- [x] `cursor-list/pmd-grid-window.directive.ts` — `(rowFit)` + `(declined)`
      + `focusCellInRow`, with its own spec
- [x] The register's rows are an `ngGrid`; Info/Give are sub-panels; the rail
      replaces the hand-rolled pager; `scroll="none"` in list mode
- [x] §7a written down, so the remaining migrations have a rule to follow
- [x] `story.register.{list_label,panel.back,details.title,give.*,row.no_action}`
      in en/es/ja
- [x] `scripts/probe-register-keys.cjs` — a keys-only walk of the built app,
      24 checks, green (the 24th is §6.1's own bug: no row may clip its own
      content, which the clip-chain check does NOT catch — a row can be
      entirely visible and still eat its bottom line). Run it against `pnpm run build:pmd-online` served
      statically; it is the only place the MEASURED window is exercised at
      all, because jsdom has no layout. Measured 2026-09-14 at 1440×900:
      a 13-entry roster windows to **3 rows, "Page 1 / 5"**, every rendered
      row inside the clip, no row clipping its own content, rows uniform at
      131 device px (58 authored × the 2.25 pane zoom).
      Two things it taught, both now in its own header: never assert on a
      fixed sleep (a page turn is a round trip through RxDB, and 300ms
      reported a working feature as broken), and `markStoryBeat` the Act 1
      beats first — recruiting partners queues a `disableClose` story choice
      that opens over the register mid-walk, and answering it only advances
      the chain.
- [x] `e2e/tests/hub.spec.ts` green (6/6, `--workers=1`). Its team-management
      case asserted `getByText('Charmander')`, which now matches the anchor
      cell's "…anchors your story" sentence as well as the name; asserted by
      ROW instead. Run serially: four parallel browsers exhaust the box's
      threads and every case fails to launch, which looks nothing like a
      selector break and wastes a full run.

### Adopter #4 — the Register's box (2026-10-12, §6f)

- [x] `PmdIconGridDirective` external pages: `[appPmdIconGridPages]`,
      `(windowFit)` (measured only), page turns delegated, focus landing
      read before the turn; `pmd-icon-grid.spec.ts` (moved out of the
      retired grid-window spec, plus the external-mode cases)
- [x] `PmdGridWindowDirective` retired with its spec; `focusCellInRow` with it
- [x] `RosterQueryStore` base filters (`shelf: 'storage'`) and
      `activeFilterCount(filters, base)`
- [x] `PokemonIconComponent` (`shared/components/pokemon-icon/`), adopted
      only by the register; `RegisteredSealComponent` gains `glyphOnly`
- [x] Party strip + box, detail pane (beside / under in portrait), hover
      card, row menu on a cell, select mode for Set free
- [x] `story.register.{party,box,cell,detail}.*` and the select-mode
      `story.register.free.*` keys in en/es/ja; the row-only keys removed
- [x] `team-management-dialog.component.spec.ts` and
      `sticky-held-items.dialog.spec.ts` rewritten for the box;
      `checkbox-keyboard.spec.ts` follows the one checkbox left (the shiny
      filter); the sweep and scroll-ownership audits know one grid helper
- [x] `home-residents-dialog`, `travelling-pokemon-pane` and
      `partner-select-dialog` adopt `PokemonIconComponent` (2026-12-13,
      #6474); the stale `scripts/probe-register-keys.cjs` is not ported

### The sweep — twelve surfaces (2026-09-14, §7b)

- [x] `storage-dialog` — two cursor lists, the locked bin folded into the
      vault list's tail; first consumer of §3.3's refcount AND focus filter
      together
- [x] `kecleon-shop-dialog` — three tabs, ONE list; the `hovered` signal
      retired in favor of the list's cursor
- [x] `bulletin-board-dialog` — five tabs, ONE list; the cards stopped being
      variable-height (the action column moved beside the text), and the
      pinned notes stayed prose outside it, as the one scroll region beside
      the window (2026-11-03)
- [x] `rescue-reward-dialog` — the bounded-`.pane` idiom, so a small pick
      does not get a 92dvh panel
- [x] `dojo-dialog` — the ladder windows (and since 2026-12-27 Prizes), Belts keeps the body
      scroll; `[scroll]` bound per tab
- [x] `team-log-dialog` — §7a's THIRD row: not a chooser, hands the scroll
      back to the body
- [x] `home-visit-dialog` — three tabs, ONE list, live peers pinned first
- [x] `home-residents-dialog` — two cursor lists; §5.1's convergence case
      shipped WITHOUT the convergence, which is the argument for the split
- [x] `hub-menu` — the first non-dialog adopter: this overlay owns the input,
      the directive owns the cursor
- [x] `home-editor` palette + swatches — the second, and the one that needed
      `arrowsOut="pass"`, `holdsFocus()`/`focusCursor()` and `moveTo()`
- [x] `pokemon-selector-dialog` — a windowed chooser beside a kept prose pane
- [x] `trade-post-dialog` — all five counters (one counter component per
      tab since 2026-11-22, audited as `stall-counter`, `vault-counter`,
      `imports-counter`, `market-counter` and `parcels-counter`, each once
      it became the shop's shelf that day)
- [x] `retro-list-sweep.spec.ts` — the source audit over all of them, plus
      "doc 29 §1 agrees with the code"
- [x] `scripts/probe-list-keys.cjs` — the register's keys-only walk,
      generalized over the sweep
- [x] Gates green from `apps/pmd-online`: `pnpm exec eslint .`,
      `tsc --noEmit -p tsconfig.app.json`, `pnpm run test` (221 files,
      2743 tests), `pnpm run validate:story-keys` (1381 keys, 0 warnings)
- [x] `scripts/probe-list-keys.cjs` green against a real build at 1440x900
      — 96/96, and it found the Trade Post's unreadable empty state on the
      way (see §7b)
- [x] `e2e/tests/hub.spec.ts` green (6/6, `--workers=1`) — the one suite
      that drives the shop, storage and board dialogs end to end. Run
      serially: four parallel browsers exhaust the box's threads and every
      case fails to launch, which looks nothing like a selector break
- [x] **The Parcels desk** — §7a's grid case, and the sweep's one
      outstanding row until 2026-11-22: the answers moved into the shelf's
      pane (§7b's second answer), see the note in §7b.

## Ticket decomposition

**R1 — measured `pageSize="auto"`. SHIPPED 2026-09-12** (job 524, the
dialog-space-allocation ticket, which is where the clipping turned out to
be a desktop problem too). A `ResizeObserver` on the list plus a measured
row stride, so the window is what actually fits; `dungeon-select` adopts
it. §3.6 documents the three traps — the zoom coordinate mismatch, the
fractional-pixel clip, and the container that must not be sized by the
list. It did NOT touch `cursor-list/` only in the end: a consumer has to
bound the list's container, which is a line of the consumer's CSS.

**R2 — swipe-to-page touch gestures. SHIPPED 2026-12-14** (#6475). Designed
as a vertical pointer drag ≥24px with `touch-action: pan-x`; built SIDEWAYS
with `touch-action: pan-y` instead (the operator's choice, A over vertical
outside fill mode and vertical everywhere), because a phone dialog's
fill-mode column scrolls vertically and a vertical page drag would take
that scroll away (§3.4 item 3). Part 1 is the shared gesture,
`shared/lib/input/drag-page.ts`; part 2 binds it on the cursor list and
the icon grid and adds the browser test to `dialog-phone-fill.spec.ts`.

**R3 — `semantics="multi"`. ANSWERED 2026-09-14, and not by building it.**
The plan was to grow grid semantics INTO `PmdCursorListDirective` for rows
with several controls (kecleon's name + Buy). The register forced the
question against a real consumer, and the answer is that the app already
depends on `@angular/aria`, whose grid implements the whole pattern —
roving tabindex, two-dimensional arrows, cell widgets, `aria-rowindex` — and
implements it better than a `semantics` flag on a list ever would. So the
cursor list stays one-dimensional and unflagged, and multi-control rows get
`ngGrid` + a window helper instead (§7a — `PmdGridWindowDirective` then,
the icon grid's external mode since §6f). The shared piece the two
DO have in common turned out to be the measurement, which is now
`cursor-list/row-fit.ts` and belongs to neither.

**R4 — Tier 1 migration** (§7). Six mechanical adopters, one commit each.
`team-log`'s row-count spec is rewritten, not relaxed.

**R5 — Tier 2 migration** (§7). One ticket per dialog, each starting with
the decision named there. `trade-post`'s `'▲'` spec collision is part of
its ticket.

**R6 — `story-text-dialog.component.ts:331-336`, a bug found en route, not
fixed here.** It registers `@HostListener('document:keydown.arrowup')` — a
*bubble-phase* document listener — but `DialogService.onKeydown` is
capture-phase and calls `stopPropagation()`, so it never fires. The ▶
cursor sits on option 0 while real focus moves elsewhere, and Enter picks
the wrong reply if the player arrowed down first. Unrelated to this
document except that reading the seam is what found it.

Acceptance for each follows the house format (lint, `tsc -p
tsconfig.app.json`, `pnpm run test`, `validate:story-keys`; Playwright
where the session can run it; `git status --porcelain` in the handoff).

## Open items

Checked against the code on 2026-12-12. R1, R3, R4 and R5 (the sweep, §7b)
and the four adopters (§6–§6g) are built, and `story-text-dialog` no longer
listens for arrows on the document (R6). R2 was built on 2026-12-14. This is what the doc still leaves
undone.

- none (the probe is stale and its checks moved to
  `team-management-dialog.component.spec.ts`, §6f)
  **Port `scripts/probe-register-keys.cjs` to the register's box.** The
  probe's own header says every assertion has a unit-spec home; deleting it
  is the tidy end, porting it buys nothing.
- #6475 done **R2, swipe-to-page on touch** (§3.4 item 3). Built
  2026-12-14 as a SIDEWAYS swipe with `touch-action: pan-y`, not the
  vertical drag first designed: the operator chose it (A over vertical
  outside fill mode and vertical everywhere) so a phone dialog's
  fill-mode column keeps its vertical scroll. Browser test in
  `e2e/tests/dialog-phone-fill.spec.ts`.
