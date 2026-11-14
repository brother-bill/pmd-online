# pmd-online: the Zosma café's UI (#4189, doc 75 §6.2)

client-cafe-ui, the second client ticket of doc 75, on top of
client-cafe-state (`zosma-cafe-client-state.md`). The counter, the offer and
"still cooking?" prompts, the head chef's panel, the visitor's order board
and Report café name. Nothing is switched on: `BALANCE.worldCafe` is still
`false`, and with it off (or no `worldUrl`, or a relay that sends no café)
`ZosmaCafeService.cafe()` is `null` and none of this exists on screen.

## What changed

| File | Change |
|---|---|
| **new** `shared/components/dialog/zosma-cafe/zosma-cafe-dialog.component.ts` | The counter. The sign (the café's name as the title, "Run by …" / "… reconnecting" / "No head chef", Open or Closed in words, the theme's look), the hand-over line (claim countdown, who it is offered to, last orders, tenure), the waitlist ("You're #3 of 5 in line" and every name in order), Volunteer / Leave the line / Accept / Decline, Ask to cook / Leave the crew, then by role: the head chef's panel and order book, a cook's order book, or a visitor's order board. Report café name (after a confirm that defaults to Cancel). One polite live region |
| **new** `…/zosma-cafe-chef-panel.component.ts` | Open / Closed (a pressed toggle, sent at once; refuses to open on a menu a service cannot cook), the name through the existing `RestaurantSignFieldComponent`, the menu (Angular Aria listbox, multiple, 3–5 dishes from `unlockedDishes`), the theme (Angular Aria listbox, owned themes only), "Put up this menu", the crew (Take on who asked, Remove a cook) |
| **new** `…/zosma-cafe-order-board.component.ts` | The visitor's board: menu listbox (selection follows the cursor), "Order Steak", one order at a time with its state in words, Cancel while placed |
| **new** `…/zosma-cafe-orders.component.ts` | The crew's order book: each open order in words, a button per next state, each named "Mark Steak for Bea as cooking" |
| **new** `…/zosma-cafe-prompt-dialog.component.ts` | The offer (15 s, assertive) and "Still cooking?" (polite) alert dialogs, with the seconds left in words |
| **new** `…/listbox-pad-bridge.ts` | The pad on an Angular Aria listbox: the d-pad already arrives as arrows; this lets it walk out at either end and makes A (a click with `detail === 0`) toggle a menu dish |
| **new** `core/services/restaurant/zosma-cafe-prompts.service.ts` | Opens and closes the two prompts with the relay's deadlines (Escape on an offer declines it), puts the new head chef's preset up as they take the café, and announces news politely: the claim window opening, a new head chef, the visitor's own order moving on |
| **new** `shared/lib/kitchen/zosma-cafe-view.ts` | Pure: every line the UI says as `{ key, params }`, the countdown and when it is spoken, owned themes, the preset's menu and settings |
| **new** `shared/config/zosma-cafe.config.ts` | `ZOSMA_CAFE_THEMES`: `classic` (the contract's default, Spinda's), `check`, `mint`, `navy`, each an awning and cloth from `CAFE_COSMETICS` plus a default name and a look line |
| `shared/lib/economy/restaurant-records.ts`, `core/services/restaurant/restaurant-records.service.ts` | `zosmaMenu` / `zosmaTheme` read defensively, `setZosmaPreset`, `saveZosmaPreset`. The name stays `cafeName`. No schema bump (`restaurant` is opaque) |
| `core/scenes/restaurant/restaurant-map.ts` | `LOBBY_ANCHORS[*].zosmaCounter`, `RestaurantLayout.zosmaCounter`, `ZOSMA_COUNTER_KEY` |
| `core/scenes/restaurant/restaurant.scene.ts` | The counter as an extra walk-up only while a café exists and no service runs; a small board and a readable "Name: open" line over it; pad presses reach the idle heartbeat (`noteActivity`); builds `ZosmaCafePromptsService` |
| `shared/lib/kitchen/zosma-cafe.ts` | `cafeMyOrder` no longer uses `Array.at`: the app project's lib is older than ES2022, and nothing in the app reached this file before |
| `public/i18n/{en,es,ja}.json`, `i18n/translation-state.json` | `story.zosma.cafe.*`, 111 keys, all literal (no template families) |
| `src/testing/fake-zosma-cafe.ts` | A stand-in café service for UI specs |
| Specs | `zosma-cafe-view.spec.ts`, `zosma-cafe.config.spec.ts`, `zosma-cafe-prompts.service.spec.ts`, the four component specs, `restaurant-map.spec.ts` (the counter on reachable floor in all four rooms) and `restaurant-records.spec.ts` (the preset) |

## Behavior (decided)

- **The menu is 3 to 5 dishes, not up to 6.** The brief said ≤ 6 (the
  contract's `CAFE_LIMITS.menuMax`). A service cooks 3 to 5
  (`BALANCE.restaurantLobby`), client-cafe-state already reads a longer menu
  as none (doc 75 §5.1), and `cafeSettingsProblem` refuses one, so the picker
  stops at 5.
- **The UI lives where doc 75 §6.5 puts it**, not in `features/zosma-cafe`:
  `shared/components/dialog/zosma-cafe/`, the service in
  `core/services/restaurant/`, the pure reads in `shared/lib/kitchen/`.
  The touches the brief guessed narrowed to `restaurant.scene.ts` and
  `restaurant-map.ts` in the scene folder, and the three locale files plus
  the translation state.
- **One counter, not two stations.** Doc 75 sketched a counter and a separate
  menu board. One walk-up whose body follows the player's role is one prompt
  to find and one dialog to learn. The board is the counter's visitor
  section.
- **The counter is an extra prompt target, not a map station.** It exists
  only while a café does, so it is not in `restaurantStations` (always
  mounted) or on the generated map. One floor cell per room
  (`zosmaCounter`), 64 px or more from every walk-up, out of reach of the
  arrival, off the customers' path; `restaurant-map.spec.ts` proves all four.
- **Angular Aria has no dialog primitive** (21.2 ships accordion, combobox,
  grid, listbox, menu, tabs, toolbar, tree). The dialogs are the CDK dialogs
  every game dialog uses (`DialogService`, `PmdDialogFrameComponent`, `role:
  'alertdialog'` with `ariaDescribedBy` for the two prompts). The listboxes
  are `@angular/aria/listbox`.
- **Countdowns are spoken at marks, never every second**: when it starts
  (the prompts only; on the counter it is already on screen), then each
  whole minute, 30, 10 and 5 seconds (`cafeCountdownSpoken`). The seconds are
  always printed in words too.
- **Escape or the X on the offer declines it**, so the next in line is not
  kept waiting the full 15 s. On the idle prompt it answers nothing.
- **Focus starts on Accept** on the offer (they volunteered; `prompt: true`
  keeps a press already held from answering) and on "Still cooking".
- **Open / Closed goes up at once; menu and theme together** with "Put up
  this menu", which also saves them as the preset. The name goes up when it
  is hung, and is saved as the player's one café name. An empty name puts up
  the theme's translated default, since the contract has no empty name.
- **The preset on taking the café** keeps `open` as the café has it (the
  relay resets a vacant café to closed), so a new head chef opens when ready.
- **The chef's menu draft survives unrelated frames.** Every relay frame is
  a whole new state object, so the panel re-reads its drafts only when the
  café's menu, theme or the unlocked dishes change by value; an order
  arriving mid-pick keeps the pick.
- **Ask to cook is remembered on this client** ("Asked to cook", disabled)
  until the player's role or the head chef changes: the relay tells only the
  head chef who asked.
- **Who may cook** (Volunteer, Ask to cook): the café's Charter row
  remembered and Spinda's tutorial done, read when the counter opens. Anyone
  may order. A player who may not cook is told why.
- **Type in rem in these panes**, not px, so the player's own font size
  scales them (the lint's `ngx-ui/no-fixed-type`); the pane's zoom still
  applies.

## Keyboard, pad and screen reader paths (verified by spec, not in a browser)

- **Keyboard.** Walk up to the counter, E opens it. Tab walks every button,
  the name field and each listbox (one stop each). In a listbox the arrows
  move, Home and End jump, typing a dish's first letters jumps; on the menu
  Space or Enter toggles a dish, on the theme and the visitor's menu the
  choice follows the cursor. Enter or Space presses every button. Escape
  closes. The offer and idle prompts open on their own with focus on the
  first answer.
- **Pad.** X opens the counter. The d-pad walks the dialog's controls
  (`DialogService`) and is forwarded into a listbox as arrows; at either end
  of a list it walks on (`bridgeListboxPad`). A presses the focused button
  and toggles a menu dish. B closes. Any pad press counts as the head chef
  being here.
- **Touch and mouse.** Every control is a native button or a listbox option
  a tap selects.
- **Screen reader.** The dialog is named "<café name>: café counter". The
  sign is a labeled section; Open or Closed is a word, never a color. The
  waitlist is an ordered list with "(you)" on the player's row. Each
  listbox is labeled by its heading and described by its count line, the
  menu's options say `aria-selected`, a full menu soft-disables the rest
  (still read, with the reason in the count line). Every mark, Remove and
  Take on button names its order or person. One polite live region says
  what a press did ("Order placed.", "That didn't go through. Try again.")
  and a countdown at its marks. The offer is an `alertdialog` with an
  assertive countdown; the idle question's is polite. The prompts service
  announces, politely and wherever the player stands in the room, the claim
  window opening, a new head chef, and the visitor's own order moving on.
- **Not verified by hand**: a real screen reader (NVDA/VoiceOver) and a real
  pad. A fleet job cannot run Playwright or a browser.

## Left for other tickets

- **Joining the crew's party** (`crewCode` → "You'll leave your party" →
  `joinParty`). Nothing cooks over that party until client-kitchen's locked
  Zosma card and crew-only sit rule exist, so joining it now would only pull
  a cook out of their friend party. It belongs with client-kitchen.
- **The theme in the room art** (`room/room-art.ts`'s awning and cloth from
  the theme). The theme is chosen, sent, shown in words, and saved; the room
  still draws each viewer's own café look.
- Price, the meal, the wage (client-dishes).
- `__pmdTestApi.cafeState()` and the e2e journey in `zosma-party.spec.ts`
  (one player takes the café, the other orders and is served). A fleet job
  cannot run Playwright.

## Verification

- `pnpm run typecheck`: all five projects, exit 0.
- `pnpm run lint`: exit 0, 0 errors, the 143 warnings already on main (a
  cold cache in this worktree, so every file was linted).
- `pnpm run validate:story-keys`: no warning for any `story.zosma.cafe.*` key.
- `pnpm run i18n:state -- --check`: reconciled.
- `pnpm run test:dir` over the café's folders, the restaurant scene,
  `shared/components/dialog`, `i18n-keys`, `ui-scale.config` and
  `world-contract`: 167 files, 2711 tests, green.
- `pnpm run test`: exit 0, 1418 files, 25463 tests passed (17 skipped), on the
  first commit. The chef panel's draft fix after it (below) re-ran
  `test:dir` over `zosma-cafe/` (35 tests), lint and typecheck.
- E2E skipped: a fleet job cannot run Playwright.
