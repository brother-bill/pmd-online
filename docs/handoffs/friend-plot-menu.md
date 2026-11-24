# Friend plots: the three slot signs fold into the road sign's menu

Fleet job 6891, 2026-11-24. Owner decision of the same day: a camp shows one
signpost instead of four.

## What changed

- **No slot signposts on the camp.** `FRIEND_PLOT_SIGNS`, `friendPlotSigns`,
  `friendPlotKey` / `friendPlotSlotOf` (`config/friend-plots.ts`) are gone,
  and with them the `plot-<n>` walk-up anchors, their prompts and the 2D
  `drawPlotSigns` (`scenes/plot.scene.ts`). The 3D camp's slot posts, their
  blobs, their label chips and their click targets are gone too
  (`camp-3d-props.ts`, `camp-3d-scene.ts`, `camp-3d-view.component.ts`;
  `camp-3d-lot-signs.ts` deleted), and so are `PlotFacts.lotSigns` and
  `PlotFrame.lotSigns`. The 2D camp lost its signs on the same path: the
  anchors are the plot scene's, and both views walk up through them.
- **The road sign's menu gains "Friend plots"** (`PlotScene.openSign`,
  `openPlotList`). It is the story box's own choice list (the menu the road
  sign already used), so keyboard, pad and touch all work as they did, with
  the box's focus ring. The row lists the three slots by state ("For sale:
  plot n", or "Team X's plot") and Back. A row opens the existing
  `FriendPlotSignDialogComponent` with every action it had (Tour the show
  home, Look around, Buy deed, Give up deed, May decorate, Evict).
- **Keep-outs and reach specs.** The slot points left every keep-out list
  (wild flowers `campFlowerKeepOut`, `campStations`, `standingCampDressing`,
  `station-reach.ts`) and every spec that held something clear of them.
  `friend-plot-reach.spec.ts` is deleted: it only held the sign points.
- **Strings.** `story.camp.sign.plots`, `.plots-prompt` and `.back` are new
  in en/es/ja, and `.prompt` no longer says "two ways" ("The sign points down
  the road. Where to?"); es and ja were rewritten and marked current.
- **No server change.** Routes, limits and prices are untouched.
- Doc 22 §6.4 records the decision.

## Behavior (decided)

- **Host at home:** Friend Areas, Visit a friend's home, Friend plots, Stay
  here.
- **Visitor:** the road sign was a straight jump to the visit dialog. When
  the host's road can be read (an account visit, or a live host who sent
  theirs), it now asks first: Visit a friend's home, Friend plots, Stay here.
  A visit with no road behind it (a live host who sent none, a model home)
  still opens the visit dialog at once, since it has nothing else to offer.
- **Back and dismiss:** the list's Back returns to the road sign's question.
  A slot dialog closed with nothing done (its X, B or Escape) returns to the
  list, read again so a sale or an eviction shows. Any action (a deed line
  said, a walk into the slot) ends the menu.
- **Where the walker stands:** out of a slot's view, and on arrival from
  Friends → My deeds → Visit, the walker stands below the road sign (it used
  to stand below that slot's sign).

## Captures (High preset, Forest, 1600×900, SwiftShader)

`scripts/capture-friend-plot-menu.cjs` (new) boots the e2e build with the
High preset and the camp in 3D, stands the leader below the road sign and
shoots, then opens the road sign and its Friend plots list.

- Before: `friend-plot-menu/before-forest-camp.png`: the road sign plus the
  slot signposts ("For sale: plot 2" over the one behind Sudowoodo's stall).
- After: `friend-plot-menu/after-forest-camp.png` (one signpost),
  `friend-plot-menu/after-forest-plots-menu.png` (the slot list) and
  `friend-plot-menu/after-forest-plot-sign.png` (a slot's dialog opened from
  it).

## Verification

- `pnpm run typecheck`, `pnpm run lint` (with spelling): clean.
- `pnpm run test:dir src/app/features/home`: 214 files, 6953 tests passed.
- `pnpm run test:dir src/app/shared/config/camp src/app/i18n-keys.spec.ts
  src/testing`: passed.
- `pnpm run test` (the full suite): 1660 of 1662 files passed. The two
  failures were `ui-scale.config.spec.ts` (heading line box) and
  `colosseum-sim.spec.ts` (mirror match), which ran 15s and 7s while the
  SwiftShader capture was loading the box; both pass alone (217 and 23
  tests), and neither touches this change.
- e2e (fleet allowance, one worker): `camp-3d-default.spec.ts --grep "show
  home"` passed in 28s. It now reaches the slot through the road sign's menu
  by keyboard (walk-up key, Friend plots, For sale: plot 1, Tour the show
  home). `base-terrain.spec.ts --grep "pick the forest"` passed in 23s and
  asserts no slot walk-ups.
