# Item-tile shelves re-count their page after a resize, both ways

The operator ran `e2e/tests/trade-post.spec.ts` on main b9dcb072c. The
keyboard journey failed at about line 323. They opened the Market at
1920x1080 (four listings, one page) and shrank the window to 1280x720 with
the dialog open. The Market then showed two listings and "Page 1 / 2", with
a second row's worth of room under them, for ten seconds or more. A Market
OPENED at 1280x720 shows all four.

## What I found

I found this by reading the code, not in a browser: a fleet job cannot
launch Chromium (`config/fleet-e2e-guard.mjs`).

- `FrameHeightSmoother` snapped the frame's held height inside the `resize`
  event. The HUD overlay republishes the UI scale (`--ui-magnification`,
  `--ui-dialog-zoom-inv`) from its ResizeObserver later in that frame, and
  the media-query signals apply the short window's folds on Angular's next
  render. So the snap used the new dvh over the OLD zoom: 220.8 authored px
  for a frame that is 331.2 at both sizes.
- `PmdIconGridDirective` and `PmdItemTileFitDirective` counted their page
  only in ResizeObserver callbacks and on render. Those callbacks read the
  live layout, which can be a box the page is only passing through, and
  nothing guaranteed a count once the box was final.

I could not pin down which exact event the browser drops. So the fix makes
the count independent of that: every shelf counts again from the settled
layout.

## What changed

- `shared/components/dialog/pmd-dialog-frame/layout-settled.ts`,
  `remeasureWhenLayoutSettles(measure)`. The shelf measures again two
  animation frames after each window `resize`, and whenever the enclosing
  frame comes to rest (`PmdDialogFrameMotion.settled`, a new counter). Both
  directives call it, so every shelf with them gets it: the five Trade Post
  counters, the Kecleon shop, storage, the party trade dialog.
- `FrameHeightSmoother`: snaps again two frames after a resize, and counts
  each rest (a snap, the end of an ease, a settle that found nothing to
  move). The constructor now takes the `PmdDialogFrameMotion` itself.
- Your stall at 1080p: the ~95 CSS px empty band under the shelf was the
  footer. New frame input `quietFooter`: when it is set, the footer band is
  not drawn. The Trade Post sets it while there is no notice and no
  saved-copy line. The live region stays in the DOM, at zero height. A
  notice brings the band back, and the shelves re-window to what is left.

## Behavior (decided)

- The empty footer now gives its height to the shelf and the pane. This
  reverses #1767's "the empty footer stays". The operator asked for that
  band, and the old worry (a growing footer re-windows the grid under the
  cursor) is now handled: the grid re-counts correctly and keeps the
  cursor's cell on its page. While a notice is up, the price form may
  scroll again.
- I did not add an arithmetic proof that How many and Asking price fit
  without a scroll at 1080p. The form's height depends on the stepper and
  the fee line, and I did not model those. Check it in the e2e or a
  screenshot.

## Verification

- New `src/app/shared/components/item-icon/item-tile-fit-resize.spec.ts`
  uses a fake layout and a fake ResizeObserver. It checks the count
  shrinking and growing, in height and in width. It also checks the case
  where the box settles with no observer report, after a resize and after a
  frame rest. Those four tests fail with the directive changes stashed.
- `frame-height-smoother.spec.ts`: the second snap, and the rest counter.
- `trade-post-dialog.component.spec.ts`: the quiet footer and its live
  region. The DOM golden is regenerated; the diff is only the
  `quiet-foot` / `quiet` classes.
- `pnpm run typecheck`, `pnpm run lint`, and `eslint --no-cache` over
  `shared/components` and `features/town/ui/dialog` all pass.
  `test:dir src/app/features/town` passed 3944 tests and
  `test:dir src/app/shared/components` passed 1320.
- NOT run: Playwright (fleet jobs cannot), and the full `pnpm run test`.
  The operator should run `e2e/tests/trade-post.spec.ts` with both resize
  blocks in place (about lines 320-323 and 380-383).
