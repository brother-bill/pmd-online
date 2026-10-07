# Home editor: 3D by default, controls behind one button (2026-10-07)

Owner playtest of #716: "the 3D view should be the DEFAULT view", and the
controls explanations "should be in an options menu and not clog up the
space for the UI — the home editor is already overwhelming".

Scene-level captures of the real game (canvas and UI), from
`scripts/capture-home-editor.cjs` against the e2e build, before (`502f50fd`)
and after. Tier-2 house, two pieces placed, a player who never chose a view.
Desktop is 1600×900, phone is a landscape 844×390.

| | before | after |
|---|---|---|
| Desktop, 3D | `before-desktop-3d.png` (5 palette rows) | `after-desktop-3d.png` (8 rows) |
| Desktop, 2D | `before-desktop-2d.png` (6 rows) | `after-desktop-2d.png` (7 rows) |
| Phone, 3D | `before-phone-3d.png` (2 rows) | `after-phone-3d.png` (5 rows) |
| Phone, 2D | `before-phone-2d.png` (3 rows) | `after-phone-2d.png` (6 rows) |
| First visit, the one-line tip | — | `after-{desktop,phone}-first-visit.png` |
| `?` from 3D: Controls at "Home in 3D" | — | `after-{desktop,phone}-controls-3d.png` |
| `?` from 2D: Controls at "Home editor" | — | `after-{desktop,phone}-controls-2d.png` |

Before, a player who had never chosen opened in 2D. After, they open in 3D.

## What moved, and where to

Nothing was removed as a function. Only where it lives changed.

| Was on the editor's surface | Now |
|---|---|
| The key legend in the footer (`↑↓ Choose`, `Enter Take`, …), both views | The Controls dialog (one row per action, remappable). A screen reader still gets the state-following legend, as the Controls button's description (a `hidden` list named by `aria-describedby`). |
| The touch hint ("Tap a square…, then use the buttons below") | The Controls dialog, "Home editor" section intro |
| "Pick a piece from Furniture, move the cursor…" (`.how`), under the tabs | The Controls dialog, "Home editor" section intro |
| The long controls sentence under the 3D canvas | Its pointer and touch gestures are the "Home in 3D" section intro, and its keys are that section's rows. The canvas keeps a SHORT description (`story.home.view3d.controls-short`, hidden and read through `aria-describedby`) and `aria-keyshortcuts` built from the bindings. |
| "Decorate your room in 3D. Everything you place here is in the 2D view too." in the 3D bar | The 3D surface's accessible description (`FullViewComponent.describedBy`), off screen |
| "Main Room · 2 of 40 spaces used" under the title | The Cursor pane, where placing happens. The room name duplicated the room buttons. |

Added: one "Controls" button in the editor header (`?` / START, a 24 CSS px
target), and a one-line, dismissible "Press ? for controls." shown once per
device (`pmd:home-editor-controls-hint`).

Kept on screen on purpose: the camera buttons (each is a gesture's button
twin, WCAG 2.5.7), the action bar, the rooms, the tab strip and its Q/E cue,
the palette's pager, the announcement line, and the disabled-3D reason.
