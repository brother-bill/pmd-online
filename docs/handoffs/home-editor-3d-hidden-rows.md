# pmd-online: the docked 3D editor leaves out rows 3D cannot draw (#4720)

"A row that cannot be made right in 3D is hidden from the 3D editor rather
than drawn flat." This pass uses ticket 1's `hiddenIn3d(def)`
(`shared/config/flat-furniture-3d.config.ts`) in the DOCKED copy of
`HomeEditorComponent`, the 3D view's palette for both the room and the camp.
The 2D editor's copy is unchanged.

## What changed

| File | Change |
|---|---|
| `src/app/features/home/ui/home-editor/home-editor.component.ts` | `paletteRows`: the store's `catalogue()` rows, less every `hiddenIn3d` row when `docked()`. The Furniture tab's `appPmdCursorList`, `rowCount`, Enter / A (`activate`) and `showTab`'s landing row all read it, so the cursor list's window, its `aria-setsize` and the rail's counter follow the filtered list. `paletteLeftOut` shows one plain `<p class="palette-note">` above the list when an owned row was left out. With every owned row left out, the empty row ("No furniture yet") is not drawn, because the note covers that case. A docked-only `effect` calls `store.putBackHiddenIn3d()`. |
| `src/app/features/home/services/home-editor.store.ts` | `putBackHiddenIn3d()`: when the piece in hand is `hiddenIn3d`, it is put back the way `cancelHeld` does it. A palette piece goes into the Bag, which opens on its row, and a lifted piece goes onto its own cell with no write. The store then announces `story.home.editor.2d-only`. It does nothing while a save is in flight. |
| `public/i18n/{en,es,ja}.json`, `i18n/translation-state.json` | `story.home.editor.2d-only`: "Some pieces can only be placed in the 2D view." / "Algunas piezas solo se pueden colocar en la vista 2D." / "2Dビューでしか 置けない家具も あります。" State recorded with `pnpm run i18n:state`. |
| `…/home-editor.component.spec.ts` | Six specs. The docked copy omits a hidden row and keeps a flat one, and the 2D copy keeps both. The set size is 1, and "yes" takes the shown row. There is no line when nothing was left out. The line shows only in the docked copy and goes when the hidden piece's last copy leaves. With only hidden rows owned, the line shows and "No furniture yet" does not. A held hidden row is put back on the switch, and the docked live region (`role="status"`, polite) says why. A held flat row stays in hand. |
| `…/home-editor.store.spec.ts` | Four specs for `putBackHiddenIn3d`: a palette piece goes back into the Bag on its row, a flat or standing piece and empty hands are left alone, a lifted piece goes back to its cell with no write, and nothing happens during a save, then the put-back runs once it lands. |

## Behavior (decided)

- **The switch is the docked copy's first run.** The docked copy exists only
  while the 3D view is up, so its effect runs on the switch. The effect reads
  the hand and `saving()`, so it also runs again in two cases. One is a save
  that lands after the switch. The other is a hidden piece that reaches the
  hand inside 3D: a Sets row's "yes" can pick up a missing piece that is
  hidden, and that piece goes straight back with the same line. The Sets
  tab itself is not filtered (out of scope).
- **A lifted hidden piece** (one placed in 2D, then lifted) goes back to its
  cell, as `cancelHeld` does, and the Bag stays shut. 3D draws nothing for
  that piece, so it cannot be lifted inside 3D in the first place.
- **The line counts owned rows only.** The store's `catalogue()` holds only rows with
  `owned > 0` (a placed last copy leaves it), so the line goes when the last
  hidden copy is placed or sold.
- **The note is a plain paragraph inside the Furniture tab.** It has no role
  and is not a live region: the editor's footer line is the live region, and
  the put-back speaks there.

## Checks run (apps/pmd-online)

- `pnpm run test:dir src/app/features/home/ui/home-editor`: 164 passed.
- `pnpm run test:dir src/app/features/home/services`: 730 passed.
- `pnpm run lint`, `pnpm run typecheck`, `pnpm run validate:story-keys` and
  `pnpm run i18n:state -- --check` all passed.
- `pnpm run test` (full suite, AOT): 1635 files, 29,135 passed, 17 skipped.
- No e2e spec was added or changed.
