# pmd-online: the green border off the Action menu and the main menu, and the Action menu aligned

Owner playtest 2026-11-22: "in the dungeon, the Action dialog, the menu items
don't align with the header title. It's odd looking. Also, we should get rid
of the outdated green border in this menu too (we can keep the blinking
arrow). Same thing with the main menu scene, get rid of the green tacky
looking old border." This reverses the earlier note that kept the main
menu's green border.

## What changed

| File | Change |
|---|---|
| `shared/components/overlays/pmd-menu-panel.scss` | The Tab menu panel (the hub menu and the dungeon's Action menu share it) wears the HUD panel's line (`--hud-panel-border`, 8px radius), not the green `MenuBorder` 9-slice. One left inset, `--pmd-menu-inset` (arrow offset 12px + one cursor box + 8px), for the title, `.menu-item` rows, the info line and `lib-game-menu`'s rows. The blinking arrow sits in the gutter it leaves |
| `features/dungeon/ui/hud/dungeon-ground-menu.component.ts` | One row height on every page: `--pmd-ground-row-h` (SC 2.5.8's 24 CSS px in design space) and the font's own 0.625 line box, on the list pages (through the new lib token) and the bag's rows. The dead `--lib-game-menu-item-padding: 6px 16px` (the panel's rule on `lib-game-menu` always beat it) is gone |
| `features/town/ui/hub-menu/hub-menu.component.ts` | Its border override is now the shared rule, so only the solid fill stays |
| `shared/components/menu/menu-overlay/menu-overlay.component.{scss,ts}` | The main menu's options box is the HUD panel its caption and the quiz already wear (0.8 black fill, 2px line, 18px band, 8px radius). That rule now lives on the base `.menu-overlay-menu`, so the quiz's copy is gone. The overlay no longer binds `--lib-game-menu-border-image` |
| `shared/components/overlays/main-menu-overlay/main-menu-overlay.component.ts` | Dead `borderStyle$` (the template never read it) and its subscription plumbing removed |
| `libs/ngx-ui/.../_game-menu.scss` (superproject) | New token `--lib-game-menu-item-line-height`, default `normal`, so nothing changes for other consumers |
| `shared/config/menu-border.config.ts`, the asset loader, `PmdDialogFrame` | Comments: no menu wears the 9-slice any more; the list of what still does |
| Specs | `menu-panel.layout.spec.ts` (the shared inset, one row height, the title-row fit with the new inset and a 2px line), `menu-overlay-description.spec.ts` (both Tab menus and the main menu off the 9-slice), `ui-scale.config.spec.ts` (the options box's frame read from the base rule) |
| `scripts/capture-menu-chrome.cjs` | Before/after captures, with each page's left edges and row heights logged |
| `docs/review/menu-chrome-2026-11-22/` | The screenshots, `before-*` and `after-*` |

Measured in the built app (e2e build, `capture-menu-chrome.cjs`). These are
the text's left edge from the panel's edge in CSS px, then the row heights:

| Page | Before (2560x1440) | After (2560x1440) | Before (390x844) | After (390x844) |
|---|---|---|---|---|
| Actions | title 39, labels 75; rows 45 ×5 and 59 (Rest's `&`) | title 57, labels 57; rows 44 ×6 | title 13, labels 25 | 19 / 19 |
| Moves | title 39, labels 75; rows 52, 52, 70 | 57 / 57; rows 44 ×3 | 13 / 25 | 19 / 19 |
| Items (bag) | title 39, labels 39; rows 90 | 57 / 57; rows 44 | 13 / 13; rows 30 | 19 / 19; rows 24 |
| Party | title 39, labels 75 | 57 / 57 | 13 / 25 | 19 / 19 |

The Others page the brief named is Options, which opens the audio settings
dialog (`PmdDialogFrame`, modern frame). Co-op opens the party status dialog.
Neither ever wore the 9-slice.

## Where the green border still is (not a menu)

| Where | What it is | Why it stays |
|---|---|---|
| `colosseum/ui/colosseum-hud.component.ts` `.panel` | The Colosseum's HUD bars | A HUD panel in the Colosseum's own look, not a menu |
| `colosseum/ui/placement/colosseum-placement.component.ts` | The placement side panel | Same |
| `colosseum/ui/army-picker/colosseum-army-picker.component.ts` | The draft screen: card grid of offers | A card picker, not a list menu |
| `rhythm/ui/rhythm-overlay.component.ts`, `rhythm-highway.component.ts` `.title-card` | The rhythm game's panel and song title card | Panels |
| `shared/components/move-details/move-preview.component.ts` | The move preview hover card | A tooltip card |
| `PmdDialogFrame` `variant="classic"` | Opt-in dialog frame | No caller today; could be deleted |
| `shell/scenes/preloader/preloader.scene.ts` (Phaser nine-slice, `MENU_BORDER_KEY`) | The loading bar's frame | A progress bar on the loading screen |
| `shared/lib/canvas-text/speech-bubble.ts` `SpeechBubbleFrame` | An unused nine-slice seam for speech bubbles | Nothing passes a frame; bubbles draw their own |

`--pmd-menu-border` is still published at boot for those, so
`UiOverlayAssetLoaderService.loadBorderImage` and the boot gate on it stay.

## Behavior (decided)

- **The shared inset applies to the hub's Tab menu too.** It is the same
  panel, and its lib-game-menu rows had the same title/label offset. The bag
  rows (no arrow) start on the same edge as everything else, so labels do not
  shift sideways from one page to the next.
- **Row height is the shipped font's 0.625 line box, not line-height 1.**
  0.625 keeps the list pages' rows at the height they had (44-45px at
  2560x1440). Line-height 1 would have made every row about 60% taller. The
  bag's rows drop from 90 to 44, matching the list pages.
- **The main menu's fill is the HUD panel's 0.8 black**, the same as its
  caption and the quiz's boxes, instead of the opaque `rgb(36 36 36)`. White
  on it is 12.6:1 even over a white painting.
- **A line-height token went into ngx-ui** instead of a local rule, because a
  `<button>` resets `line-height` and the lib's rows cannot be reached from
  the app. The default `normal` changes nothing for other consumers. If the
  app lands before the lib commit, rows fall back to `normal`: the uneven
  heights come back, and nothing breaks.
- Hard-coded English labels on the Actions page (`'Moves'`, `'Items'`,
  `'Party'`, `'Options'`, `'Rest (save & leave)'`, `'Mega Evolve'`) are left
  as they were. Not in scope here, but they break the en.json rule (follow-up).

## Verification

- `pnpm run lint`: pass. `pnpm run typecheck`: pass.
- `pnpm run test:dir` over `src/app/shared`, `src/app/features/dungeon/ui`,
  `src/app/features/town/ui/hub-menu`, the asset loader and `src/app/shell`:
  377 files, 6468 passed.
- `pnpm run test` (full suite): 1589 of 1590 files passed. The one failure
  was on the base commit, not this change: `i18n-keys.spec.ts`'s
  translation-state check. The Sudowoodo Wares keys (`story.shop.wares.*`,
  #1704) had gone into the packs without `pnpm run i18n:state`. Fixed in its
  own commit (23 records added, `--check` reconciled, the spec's 28 tests
  green).
- Playwright e2e not run (fleet job). The operator should check on screen
  at 2560x1440 and 390x844: the main menu, and in a dungeon Tab → Actions /
  Moves / Items / Party, by keyboard and by pad (the gold ring and the
  blinking arrow on the cursor row).
