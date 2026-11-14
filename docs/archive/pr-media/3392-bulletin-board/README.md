# #3392 step 4: the bulletin board's two stacked sections

PR evidence for "Bulletin board: notices and job list each keep a floor, the
overflowing one scrolls, footer Close removed". The e2e build was driven
headlessly through `__pmdTestApi` on 2026-11-03. The square was arranged the
way `board-wrongness.spec.ts` does it, with the feature beats spent before
Play and their `board-notice-*` seen flags cleared between the two visits.
So the daily tab carries the Trade Post notice, the wrongness cancellation
and its talk button, and seven feature notices.

- `before-*-open.png`: main at 0016b114. The notes run past the frame body
  (720px tall on the phone, 1931px on the desktop) and the list's `<ul>` is
  0px tall, so no job row shows at either size. The footer Close is still
  there.
- `after-*-open.png`: the notes stop at half the panel and scroll, with
  their bar in the panel. The list shows one row and its pager on the phone
  and two rows on the desktop. There is no footer.
- `after-*-talk-focused.png`: Tab from the Daily tab goes to the talk button
  first, and the notes scroll it into view. The Tab order is talk button,
  notes scrollbar ("Announcements"), the cursor row's Accept, the pager,
  then the frame's X.
- `after-*-notes-scrolled.png`: the notes' scrollbar is focused and then
  ArrowDown ×2 and End are pressed. scrollTop goes 0 → 43 → 430 (the max) on
  the desktop and 0 → 28 → 479 (the max) on the phone. The frame body's
  scrollLeft stays 0.
