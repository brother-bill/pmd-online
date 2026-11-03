# Footer sweep 1: Close-only footer buttons, appraisal through home-visit (#3392 step 2)

Step 1 (#1260) gave `PmdDialogFrameComponent` its header X, the one Close.
This step removes the footer button whose only job was closing, in the
first of three folders' worth of dialogs. Where nothing else remained, the
footer element and its dead styles went too, so the frame's footer region
collapses and the body gets that height back. Orphaned i18n rows
(`story.square.appraisal.close`, `story.casino.leave`, …) are left in the
packs on purpose: harmless, and the packs are not in this lane.

## Per dialog

| Dialog | Removed | Kept in the footer |
|---|---|---|
| appraisal | That is all | nothing (footer gone) |
| audio-settings | Done | nothing (footer gone) |
| casino | Leave | the table's command row (Deal, Hit/Stand/Double/Split, heads/tails); empty on the Daily Dig tab, where `.foot:empty` collapses it |
| controls | Done | Reset all, the status line |
| crafting | Close | the announce live region, now the footer itself |
| credits | Done | nothing (footer gone) |
| dojo-dialog | Leave the mat | nothing (footer gone) |
| dojo-results | Leave the mat | nothing (footer gone) |
| friend-areas | Close | the notice, the money line (shop mode) |
| friend-plot-sign | Close | Tour the show home / Look around |
| gifts | Close (and its `cdkFocusInitial`) | nothing (footer gone) |
| home-residents | Close (the foot-row's) | the preview line; in portrait it sits above the grid and the row goes |
| home-rooms | Done | nothing (footer gone) |
| home-visit | Back to the road | the visibility chips, the notice, Go home (while visiting) |

## Behaviour (decided)

- **Gifts opens on its title, not on the first gift.** The brief expected
  focus on the first gift row. A card is not focusable, so the CDK's
  first-tabbable lands on Accept, which is final with no confirm, and the
  dialog opens unasked (a held A from walking in). The component's own doc
  already says first focus is never a final action. So both openers (the
  hub and the gift prompt) go through `openGiftsDialog`, which opens with
  `autoFocus: 'first-heading'`, as Credits does. A or Enter on the heading
  does nothing; the first d-pad Down reaches Accept.
- **The friend plot sign still tells the scene what moved.** Its Close
  returned `{ changed }`; the X, B and Escape close with no result. The
  sign exposes a `changed` getter, and `PlotScene.openPlotSign` holds the
  instance and re-reads the slots when either says so, so a May-decorate
  toggle closed with the X still refreshes the road.
- **Controls: Reset all hands focus to the first row's Change.** It used
  to hand it to Done once it had disabled itself.

## Verified (the `verify` skill)

The e2e build in headless Chromium at 1600x900, each dialog opened over
the main menu (the hub-station ones through `openHubStation`, the rest
through a temporary uncommitted test hook). For every dialog: the X is
present, Tab reaches it last and wraps to the first control, it paints the
gold focus ring on focus (2px solid rgb(255, 215, 106)), and Escape closes
the dialog.

| Dialog | First focus → Tab order → X |
|---|---|
| appraisal (no boxes) | X (nothing else to focus) |
| audio-settings | 7 sliders, Change controls…, issue report, Credits…, scrollbar, X |
| casino | Blackjack tab, Table rules, X (Bet & deal disabled on a save with no Poké) |
| controls | 37 Change rows, scrollbar, X (Reset all disabled while nothing is customised) |
| crafting | Crafting Table tab, Plank, Next page, Craft, X |
| credits | heading, 41 links, X |
| dojo-dialog | Mazes tab, Open mat, Fight Marowak, Next page, X |
| dojo-results | X (nothing else to focus) |
| friend-areas | Beau Plains, Next page, X |
| friend-plot-sign | Tour the show home, X |
| gifts | heading, Accept, Decline, X |
| home-residents | Living here tab, the empty cell, X |
| home-rooms | Back Room, Leave, X |
| home-visit | Directory tab, the list, Shut/Friends/Open, X |

## Not done / for the next steps

- Steps 3 and 4 of #3392: the other two folders' dialogs.
- A dialog left with a single walkable control now treats a touch A press
  made while focus is outside the pane as that control's press, because the
  X is out of the walk (step 1's choice). The `ConfirmGrace` guard against
  held and too-early presses still applies. Gifts with one declined
  Pokémon (Accept only) is the case worth a look.
- No e2e change: no spec clicks a removed button (`dojo` closes with
  Escape, base-camps' register through `closeDialog`), and a fleet job
  cannot run Playwright.
- At the time of this step pmd-online `main` did not compile against the
  published ngx-ui (#1261's `LibGameMenuRowDirective`, fixed by job 4813),
  so `pnpm run typecheck` and `pnpm run test` were red on that file alone.
  With it set back locally, `ng test` passed 1,203 of 1,204 files; the
  one left (`ui-scale.config.spec.ts`, the lib menu stylesheet) is the
  same gap.
