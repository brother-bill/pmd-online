# Kangaskhan Storage in the Kecleon shop's layout — handoff

Fleet job 6583, 2026-11-21. Owner playtest 2026-11-20: storage should look
like the Kecleon shop. PR 1595 gave both dialogs the same item tile. At
2560x1440 (operator, 2026-11-21) they still looked different: the shop showed
three columns of tiles with a detail pane on the right, while storage drew one
tile across the whole dialog, put the description in a footer line and opened
a separate menu for Deposit and Withdraw.

## What changed

- **One shared layout, `PmdItemShelfComponent`**
  (`src/app/shared/components/item-icon/item-shelf.component.ts`). It holds
  the shelf (the dialog's own `appPmdIconGrid` + `appPmdItemTileFit` grid and
  rail, projected) and the detail pane: a large icon (`[pmdShelfArt]`), the
  name, the facts, the description, then the dialog's buttons
  (`[pmdShelfActions]`) and the key hint ("F on the shelf: …"). The pane is
  on the right, goes under the shelf on a tall, narrow screen
  (`portraitDetail`), and is compact on a short one (`shortScreen`). Escape
  or B in the pane emits `back`. The shop's markup and styles were lifted
  into it unchanged, and the shop now uses it.
- **The column rule** (`item-tile-fit.ts`). The columns are what the box
  fits, never capped at the item count. A lone pile used to be "one wide
  tile", and that is the stretched row the operator saw. Every list that
  shares the layout now gets the same columns and tile width for the same
  box.
- **Storage's Your bag and In storage tabs** use the shared shelf. The pane
  shows the cursor's pile, with the quantity picker (owner, 2026-09-27) and
  the moves: Deposit / Deposit ×N / Deposit all ×M, and the same three for
  Withdraw. A pile with one movable copy shows "Deposit" (accessible name
  "Deposit one …"). Pressing a cell moves focus onto the first move, and
  Escape or B comes back to the cell. F / Y still moves one copy straight
  from a focused cell. The footer's info line, the portrait info line, the
  hover card and the menu over the grid are gone. The footer keeps "Deposit
  whole bag" and the notice. Traveling Pokémon is unchanged, since it does
  not use this list.
- **Specs.** There is a new `item-shelf.component.spec.ts`. Storage's spec is
  rewritten for the pane: the details follow the cursor, focus moves on a
  press, Escape comes back to the cell, there is no hover card, and the pane
  stacks in portrait. The picker and move tests are kept. `item-tile-fit.spec.ts`
  pins the new column rule. `item-tile.component.spec.ts` asserts that both
  dialogs use `<app-pmd-item-shelf` and keep no pane styles of their own.
- **e2e** (`e2e/tests/hub.spec.ts`). At 1280x720 and at 390x844 it opens the
  shop, reads its settled column count and tile width, then opens storage
  with a one-pile bag and asserts the same columns, a tile width within 1px,
  and the pile's name and "Deposit one Oran Berry" in the pane. The deposit,
  withdraw and Persian Bank checks are kept.

## Behavior (decided)

| Decision | Alternative, and why not |
|---|---|
| The shared layout is a pmd component in `shared/components/item-icon/` (an existing `LIB_DIRS` folder), not ngx-ui. | ngx-ui: the layout composes pmd-only parts (the item tile, the icon grid, the scroll shell, the pointer-media service), so it is not a generic primitive. No new local control folder was added. |
| The quantity picker stays, inside the pane before the moves. | Dropping it for plain one/all buttons would undo an owner request (2026-09-27, "a lot of button presses … especially multiples"). |
| Columns come from the box, so a short list leaves the rest of its row empty. This applies to the shop's short shelves too. | Keeping the count cap: one pile would stay a full-width tile, which is the defect. |
| The pane's hint reuses `story.shop.grid.shortcut` ("{{key}} on the shelf: {{action}}"). | A new storage key would need es and ja translations for the same sentence. |
| The pane's moves sit in a `display: contents` wrapper that is a page owner (`appPmdPager`), so the triggers step the picker while focus is in the pane and never turn the grid behind it. | No pager: a trigger pressed on a move button would page the grid, which moves the cursor and changes the pane under the player. |

## Not done here

- **The e2e spec was not run, and no screenshots were taken.** Fleet jobs
  cannot run Playwright: `config/fleet-e2e-guard.mjs` stops it at config
  load (the container's pid limit). `hub.spec.ts` needs a run in CI (the
  `ci` label, or the nightly). The 2560x1440 and 390x844 side-by-side
  screenshots of storage and the shop need a run outside a fleet job, for
  example `scripts/capture-*.cjs` against `pnpm run e2e:serve`, with
  `__pmdTestApi.openHubStation('shop' | 'storage')`.
