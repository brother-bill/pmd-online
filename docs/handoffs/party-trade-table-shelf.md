# Party trade table: item shelf, ngx-ui stepper, give/get summary

The live player-to-player trade (doc 54 §6.3, `TradeDialogComponent`) and its
request prompt (`TradeRequestDialogComponent`), redrawn. No protocol, machine,
ledger or session change: `TradeDialogData` / `TradeDialogActions` are as
they were, and `trade-prompt.service.ts` did not need to change.

## What changed

- `features/multiplayer/ui/dialog/trade-dialog/trade-dialog.component.ts`:
  - `app-pmd-trade-summary` above both sides: give (my offer), get (theirs),
    with (the partner's name), status.
  - My side is `app-pmd-item-shelf` over `button[appPmdItemTile]` cells in
    an `appPmdIconGrid` + `appPmdItemTileFit` grid. Each tile has the name,
    a count badge, and "n on the table" or a short blocked note under the
    name. A blocked stack is `tone="blocked"`, with 🔒 and its reason in the
    label. A 📦 glyph stands in for missing art, never "?".
  - The pane shows the cursor's stack: its facts, its description,
    `lib-game-stepper` (bounds from `pickerMax`, `appPmdPager` for the big
    step), Put on the table / Change the amount, and Remove.
  - The hand-made spinbutton, the card over the grid, the info line, the
    separate "your offer" list and the footer state line are gone.
  - Their side is a read-only cursor list of `li[appPmdItemTile]` rows.
  - Ready has `aria-describedby`, which says the whole trade in one sentence.
- `shared/components/item-icon/item-tile.component.ts`: the selector also
  takes `li[appPmdItemTile]` (a read-only row: no hover, default cursor).
  Its spec has a row case, and the shared-tile guard now covers the trade
  dialog too.
- `trade-request-dialog.component.ts`: three lines before the buttons:
  who (`request.body`), what Look leads to (`request.next`, new), and the
  clock (`request.timeout`, reworded). Look and No thanks are unchanged
  `libGameBtn`s.
- `eslint-rules/lib-allowlist.mjs`: both trade-dialog entries deleted (0
  left).
- Doc 54 §6.2 and §6.3 rewritten to describe the new table.

## Behavior (decided)

- **Focus:** pressing a tile moves focus onto the stepper's number, or onto
  the first move when there is only one copy to choose. A blocked stack, a
  full table or a locked side keeps focus on the tile, and the pane says
  why. Put, Remove and Escape all return focus to the tile.
- **The amount** starts at what is on the table (else 1). It resets only
  when the cursor's stack, its amount on the table or its ceiling changes,
  so the partner editing their side never resets a number mid-choice.
- **The stepper** shows only when there is more than one copy to choose
  (storage's rule). Enter on the number puts it on the table, and
  Left/Right walk the dialog.
- **Status** while open: "Not ready", "‹name› is ready. Press Ready when
  you are" (an extra state the brief did not list, so the player knows the
  partner is waiting on them), "You're ready, waiting for ‹name›", and
  "Both ready, handing over". While asking it reads the old "Waiting for
  ‹name› to answer…". Settled: "Done", or the result line in the refused
  tone.
- **Focus parking:** the footer state line is gone (the summary says the
  same). When Ready and Cancel disappear mid-hand-over with focus on them,
  focus goes to the summary host (`tabindex="-1"`,
  `data-lib-focus-target`).
- **My offer list removed:** the summary's give cell lists it, and each
  stack's own pane has Remove. A row whose stack has left the bag still
  gets a tile (count 0, Remove only), so it can always be taken back off.
- **Phone (390x844):** the existing `orientation: portrait` rule stacks the
  sides, the shelf's pane goes under its grid (`portraitDetail`), and the
  summary's container query makes it 2x2.
- **Strings:** new `story.trade.*` keys (`mine.tile.*`, `pane.*`,
  `summary.*`, `readyLine.*`, `request.next`) in en only, as the summary
  shipped. Unused keys (`mine.hint`, `mine.offer`, `mine.offerEmpty`,
  `pick.label`, `pick.back`) are removed from all three packs, and
  `pnpm run i18n:state` was run (19 changes). The es and ja
  `request.timeout` lines are now stale against the reworded English,
  which is expected, and still accurate.

## Not covered

- **No two-player e2e.** The table needs two paired boots, the one
  two-player spec (`dojo-seal`) is the Dojo's, and a fleet job cannot run
  Playwright anyway. The layout (the shelf's tile fit, the 2x2 summary on a
  phone) has not been seen in a browser: jsdom has no layout and no
  container queries.

## Verification

- `pnpm run test:dir src/app/features/multiplayer`: 118 files, 2258 passed.
- `NODE_OPTIONS=--max-old-space-size=6144 pnpm exec ng test --watch=false
  --include='src/app/features/multiplayer/**/*.spec.ts'`: 118 files, 2258
  passed.
- `pnpm run test` (once): 1575 files, 29195 passed, 17 skipped.
- `pnpm exec eslint . --no-cache` (with a 6 GiB heap, because the bare
  command ran out of memory): 0 errors. `pnpm run lint`: passes.
- `pnpm run typecheck`, `pnpm run validate:story-keys` and
  `pnpm run i18n:state -- --check`: pass.
- `pnpm run lint:spelling`, run after this note was written: passes.
