# One paging rule: page keys and LT/RT act on the visible active list (fleet job 2713)

PR description for the branch `fleet/job-2713`.

## What changed

Three rules used to decide who answered PgUp/PgDn (`DIALOG_PAGE_*`) and LT/RT
(`DialogPageInputService.turns()`):

1. `appPmdCursorList` and `appPmdIconGrid` paged on their HOST `keydown`, and
   took a trigger only while `host.contains(document.activeElement)`.
2. `appPmdPager` answered from anywhere in its dialog (`drivesInput`).
3. `DialogService` scroll-paged the pane from anywhere.

Every tabbed dialog opens with focus on its selected TAB, so the visible list
did not page until the player clicked into its host. Now there is one rule,
in `core/services/input/page-owner.service.ts`:

**a page input goes to the ACTIVE page owner of the pane input is driving.**

- **Pane**: `DialogService.inputPane()` (new, public: the top dialog's
  container or the newest claimed panel over it), else the newest LIVE overlay
  registered with `PageOwnerService.holdOverlay`.
- **Active**: the owner holding DOM focus (innermost); else the one its frame
  has selected (`PmdDialogLists.active()`); else the first in document order.
- **Owners**: cursor lists, icon grids and `appPmdPager` all `register()` with
  the one service. Each marks `data-pmd-page-owner` (`PMD_PAGE_OWNER_ATTR`), so
  `DialogService.scrollPage` stands down in that pane: one press, one action.
- The keyboard half listens on the document in the BUBBLE phase, skips a
  prevented event and typed text. So controls that give PgUp/PgDn their own
  meaning keep it: the storage/trade quantity spinbuttons' ±10 (untouched),
  and the Play Yard board.
- Doc 29 §3.2 holds: `pageBy` still lands on the page's first row (an icon
  grid's PgUp still backs into the previous page's last row, as before), and
  it moves DOM focus only when focus was already in the list.

Surfaces that now page without a click into the list: bulletin-board,
crafting, dojo, home-visit, trade-post (Stall / Vault / Import / Sell), the
storage, kecleon-shop and home-residents grids, `travelling-pokemon-pane`,
yard-prize-wall, pokemon-selector, the hub Tab menu's Bag, the home-editor
palettes and the world map.

## Behavior (decided)

- **No pane at all → only an owner holding focus answers.** The document is
  the pane then, and focus is the only thing that says which list is meant.
  This keeps the dungeon ground menu and the `?debug` asset gallery exactly as
  they were. The ground menu's workaround stays. It gained one guard: its page
  key branch returns on `event.defaultPrevented`, so the key pages once
  whichever document listener runs first.
- **Overlays use an overlay pane, not a claim** (`holdOverlay({ element,
  live })`). A claim would have switched DialogService's walk/A/B bridges on
  for surfaces that read their own input. Live predicates:
  - hub menu: open and no dialog;
  - home editor: open and `inputLive()`;
  - world map: `ownsInput()`.

  The hub Bag pages on PgUp/PgDn and LT/RT with focus left on the canvas.
- **Storage and trade quantity cards are pagers** (`appPmdPager` on `.panel`).
  Their old `turns()` subscriptions are gone. While focus is in the card, it is
  the active owner: a trigger steps the amount by ten and does not also turn
  the grid behind it. The keyboard ±10 is unchanged (the card's own handler
  stops the key first).
- **3D home view: the camera is a no-op page owner** (`cameraPages` in
  `home-3d-view.component.ts`, `selected: () => false`). The triggers are also
  the camera's analog zoom there.
  - Focus on the room (where the view puts it on open): the camera is the
    active owner, so a pull zooms and turns no palette page.
  - Focus anywhere else in the surface (a tab, the palette, `<body>`): a pull
    pages the palette and does not zoom.
  - The cursor pane has no list, so a pull there always zooms.
- **Ambiguity** (several owners in a pane, none focused, none frame-selected):
  the first in document order. The trade dialog (an icon grid and a cursor
  list, no shared frame group) pages the "mine" grid.
- Inactive tabs are not instantiated anywhere this touches (each dialog
  switches panes with `@if`/`@switch`). An inactive tab's list is never
  registered, so it never pages.

## Doc 29 / doc 59

Doc 29 is not edited here (another ticket owns it). The implementation
matches the rule as briefed. The one addition doc 59 should record is the
no-pane fallback above (focus decides).

## Specs

- New `shared/components/cursor-list/pmd-page-owner.spec.ts`, against a real
  CDK pane and the real `DialogService`:
  - a tabbed frame with focus on the tab: PgDn and LT/RT page the visible
    grid, and focus stays on the tab;
  - the other tab's grid is the one that pages after a switch;
  - a two-list frame pages only the active list;
  - with two dialogs stacked, only the top one pages;
  - the scroll region does not also scroll;
  - a text input keeps its keys;
  - an overlay pane pages while live and stops when it is not.

  Breaking the rule back to "focus only" fails 5 of its 7 tests.
- Flipped `pmd-cursor-list.spec.ts` (LT/RT turn the list of the pane being
  driven with focus anywhere in it; with no pane, only a focused list) and
  `pmd-dialog-lists.spec.ts` (focus on Close: the pad and PgUp page the
  frame's active list).
- `hub-menu.component.spec.ts`: the Bag pages on PgDn and RT/LT with focus on
  `<body>`, and stops once the menu is shut.
- Stubs gained `inputPane`: `dungeon-ground-menu-paging.spec.ts` and
  `trade-post-dialog.component.spec.ts`.

## Verification (from `apps/pmd-online`)

- `pnpm run lint`: green.
- `pnpm exec eslint . --no-cache`: green.
- `pnpm run typecheck`: green.
- `pnpm run test`: 805 files, 11,909 tests, all passed; 3 workers (cgroup
  quota 4).
- No e2e, per the brief.

🤖 Generated with [Claude Code](https://claude.com/claude-code)
