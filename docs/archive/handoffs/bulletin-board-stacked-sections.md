# Bulletin board: two stacked sections, footer Close removed (#3392 step 4)

This is a child of #3392 (the frame's X close and the dialogs that follow it).

## What was found

I measured it in a browser first (the `verify` probe on the e2e build; daily
tab with the Trade Post notice, the wrongness cancellation and its talk
button, and seven feature notices; 2560x1440 and 844x390). The details are
in the component doc ("Two stacked sections") and in
`docs/archive/pr-media/3392-bulletin-board/`.

- **The #1239 shape did nothing in the game.** `libStackedSections` /
  `libStackedSection` are styled by ngx-ui's `components()` mixin, and the
  retro theme emits that mixin under `html.look-retro`. pmd-online never sets
  a look class. Both sections computed `min-height: 0px`, neither scrolled,
  the notes ran past the frame body, the `<ul>` was 0px tall, and no job row
  was visible at either size. The jsdom specs passed because the directives'
  JS still ran.
- Candidate 1 (the notes clipped the talk button): yes, in the pre-#1239
  shape. Candidate 2 (auto page size measured too early): no. The cursor
  list's ResizeObserver re-measures down. Candidate 3 (the 92px floor): it
  was about two strides and never counted the rail.

## What changed

- The notes are an `app-pmd-scroll-shell` (`stacked-section`) around
  `.notes`, which carries `appAutoScrollOverflow` (axis y) and
  `appPmdDialogScroll`, with `role="region"` named "Announcements". Their
  floor is one note line (30px by arithmetic), their cap is 50% of the
  panel, and the shell's bleed is 0.
- The list is `.pane` (`stacked-section stacked-section--floor`). It grows,
  and its `min-height: auto` covers `.window` (one `.mission` stride, 42px)
  plus the rail.
- The footer Close and its `.action.close` styles are gone.
- `dialog-scroll-ownership.spec.ts`: a windowed dialog may mark one prose
  region, with `appAutoScrollOverflow` on y inside a scroll shell. A second
  marked region fails, which I checked by planting one.
- Specs: `bulletin-board-dialog.component.spec.ts` covers the stack, the
  floors' arithmetic against the row's, the scrollbar stop and the absent
  footer. The two lib-section cases were replaced.
- Doc 29's bulletin paragraph and checklist line.
- `e2e/tests/board-wrongness.spec.ts` is unchanged. It finds the board by
  role and text and closes it with `closeDialog`, and none of that DOM moved.

## Behavior (decided)

- **I did not keep the lib sections.** The brief was written before #1239
  landed, and the design-system guideline that landed with it refuses "an
  app-level auto-scroll directive" for stacked regions. I still went with
  the brief's shape, for two reasons. The lib's CSS does not reach this page,
  so the lib's version is broken in production. And the lib section is a
  keyboard stop but not a pad stop, while in this app the pad only scrolls a
  region marked `appPmdDialogScroll`. Fixing the lib is an ngx-ui change in
  the superproject, outside this repo (ticket below). The hooks are named so
  the swap back is mechanical.
- **The notes' floor is one LINE of the first note, not the whole first
  note**, as the brief asked. At that floor the talk button can sit below
  the fold. Tab and the pad reach it, and focusing it scrolls it into view
  (screenshots).
- **The cap is 50% of the panel.** The brief asked for a cap without giving
  a number. At 50%, a full set of notices leaves the list one row on a
  landscape phone and two rows on a 1440p desktop.
- **The notes region always has `role="region"`**, not only while it
  overflows, so that its name stays "Announcements" and the scrollbar
  inherits that name. The alternative is the frame's name, "Bulletin board".
- **The cursor list is unchanged.** Candidate 2 did not reproduce, so
  `pmd-cursor-list.spec.ts` has no new case.

## For the next agent

- This branch needs ngx-ui's lib-game-menu row work (superproject commit
  22f1188d, only on `fleet/job-4783`). pmd-online main already imports it
  through #1261. I applied it uncommitted to build and test, and patched its
  `Array.at` (which pmd-online's lib target lacks) to an index. That patch
  is not in this branch.
- The ticket: ngx-ui should emit `stacked-sections-component-theme()` at
  root scope, as it already does for the game-* rules. It should also give
  its section a pad stop (`data-pmd-scroll-region`-style), or an equivalent
  hook. Then this board can move back onto `libStackedSection`.
