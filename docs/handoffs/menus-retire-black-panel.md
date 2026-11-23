# Menus and overlays on the navy panel surface; the black panel retired

Owner, 2026-11-23, right after the Action menu report (#4715, landed as
#1780): "Same color should be used for main menu options too, the black dark
color should be retired."

NOT auto-land: the operator screenshots before merging.

## Inventory: what drew the black panel

The black was ONE token, `--hud-panel-bg: rgba(0, 0, 0, 0.8)` in
`src/styles.scss`, plus fallbacks that spelled the same value. Its readers:

| surface | file |
|---|---|
| Main menu options box (also the quiz's answers) | `shared/components/menu/menu-overlay/menu-overlay.component.scss` (`--lib-game-menu-bg`) |
| Main menu caption (also the quiz's question box) | same file, `.menu-overlay-description` |
| Main menu build-version plate | `shared/components/overlays/main-menu-overlay/main-menu-overlay.component.scss` |
| Row menu (a dialog row's action list) | `shared/components/menu/pmd-row-menu/pmd-row-menu.component.ts` |
| Notices and banners | boot notice, app update prompt, transfer notice, party rejoin, gift prompt, tutorial skip, restaurant announcer / coach / day badge, hub online badge, story-dev and map-preview banners |
| Wheels and HUD bits | emote wheel (three rules), Colosseum 3D host (two), dungeon damage trace (a literal, dev tool) |
| 3D views and editors | view-3d label (and its tip), view-3d fallback notice, home 3D overlay, home editor (two), camp 3D graphics notice, lakeside view |
| Rhythm game | `--rh-panel-bg` (topbar, highway, towers, legend) |
| Progress tracks and cards | scene loading curtain and gate map (`--lib-pb-track`), casino card, daily dig (`color-mix`) |

The Tab menus (hub and dungeon, `pmd-menu-panel.scss`) had their own
translucent navy pair, `--pmd-menu-panel-bg` / `--pmd-menu-panel-solid-bg`.
#1780 had already put the dungeon's on the HUD chrome; the hub's still drew
the old flat navy with a white hairline and no header tone. The main menu's
phone sheet also read the solid one.

Checked and left alone, because none is a black menu panel:

- Dialogs (`PmdDialogFrameComponent`): already a navy gradient. Settings,
  pause-style pages and the quiz's verdict are dialogs.
- The title screen: no menu. "Press START" over the poster, and a 0.5 black
  scrim over the poster when it reloads (scene art).
- ngx-ui's `lib-game-menu`: its `.look-retro` default fill is
  `rgb(36 36 36)`, but this page never carries `look-retro`, and both of
  pmd's `lib-game-menu` mappings set the token (to `transparent`). No ngx-ui
  change was needed.
- The touch deck's controller body (`#16161c`), count chips on item and
  Pokémon icons (black at 0.65 or 0.7), the dev model viewer's stage, and
  the Colosseum's canvas HP bar backing. These are device art, badges and scene
  art, not menu panels.

## What changed

- **One token set** in `styles.scss`, `--pmd-panel-*`: `-bg` (`#0b1633`, the
  flat fill), `-top` (`#18306b`), `-surface` (the 175deg gradient between
  the two, computed on `:root`), `-frame` (the soft blue hairline),
  `-header-bg` (the 0.08 white wash) and `-header-text` (`--pmd-gold`).
  These are exactly the dungeon HUD's values. The `--dhud-panel-bg`,
  `--dhud-panel-top`, `--dhud-frame-soft`, `--dhud-header-bg` and
  `--dhud-header-text` tokens are now aliases of them, so the HUD and every
  menu cannot drift apart. `DHUD_PANEL_BG` (the TS mirror) is unchanged.
- **Retired:** `--hud-panel-bg`, `--pmd-menu-panel-bg` and
  `--pmd-menu-panel-solid-bg` are gone. `--hud-panel-border` stays 2px (its
  width is in the main menu's height budget) and takes the hairline's color:
  `2px solid var(--pmd-panel-frame)`.
- **Main menu** (options and caption; the quiz's two boxes are the same
  rules): the gradient surface. On the options box it is painted on
  `lib-game-menu`'s host with `--lib-game-menu-bg: transparent`, because a
  gradient on the lib's own panel tiles into its 18px transparent band.
  Both boxes use `background-origin: border-box`, so the gradient does not
  tile into the 2px line either. The phone sheet's band is the flat fill. The
  version plate is the flat fill.
- **Tab menus** (hub and dungeon, one shared sheet `pmd-menu-panel.scss`):
  the panel is the gradient surface with a 1px hairline, a 12px corner and
  the HUD's drop (#1780's look, now on the shared sheet). Every page's title
  is a header strip: the wash, in gold, flush with the top edge. The info
  line's divider is the hairline. The dungeon menu's own `.dhud-surface`
  override and the hub's opaque-fill override are removed. The dungeon title
  keeps #1780's `line-height: 1.2` locally.
- **Row menu**: the gradient surface and the header strip (the strip takes
  the panel's old 0.3em of top padding).
- **Everything else** on the list above: the flat `--pmd-panel-bg`, with
  fallbacks dropped. Contrast comments that measured against the black are
  restated against the navy.

## Behavior (decided)

- Opaque everywhere. The old fill was black at 0.8, so some notices and the
  rhythm highway showed a little of the scene through. The navy is opaque,
  as the HUD has been since the owner's 2026-11-04 playtest ("I don't like
  the transparency"). It is darker than the old black over a white floor
  (17.8:1 for white against 12.6:1), so every light text color that held
  AA there holds here.
- Menus take the gradient and the header tone. Notices, chips, tracks and
  tips take the flat fill: the gradient's light end is about as light as
  the old worst case, and the flat fill keeps every pre-existing contrast
  claim with room to spare.
- The main menu keeps its 2px line and 8px corner. Its height budget
  (`ui-scale.config.spec`) is unchanged.
- The hub's Tab menu now has the dungeon's geometry: a 1px line, not 2px, a
  12px corner and a title strip. On the desktop, the hub's title text sits 4px
  higher than before.
- **Phone layouts.** The hub's band sheet keeps its title row where it was:
  the strip runs from the top edge and absorbs the sheet's old 8px top
  padding and the 1px hairline under the title (12px over the text, 9px
  under it, and a 52px row floor instead of 44px). The rows, the Back / Close
  button and the info line sit where they did. The only change is
  horizontal: the frame is 1px instead of 2px, so content moves 1px toward
  each edge. Captures of the phone sheet show no reflow.
- Focus, hover, selected and disabled are unchanged: ngx-ui's gold ring, the
  cursor row's 0.15 wash and gold outline, and the disabled row's 0.4 dim.
  They are measured against both gradient ends below.

## Specs

- New `src/app/shared/config/panel-surface-retired.spec.ts`, the guard. Comments are
  stripped before it reads anything. It fails when:
  - any of the three retired tokens is declared or read anywhere in `src/`;
  - any fill (`background`, `background-color`, or a custom property
    named `*bg`, `*track`, `*fill` or `*surface`) holds black at 0.8, in
    any of its spellings: `rgba()`/`rgb()` with commas or slash, `.8`,
    `0.80`, `80%`, `#000000cc` or `#000c`.

  It also pins the token set and the aliases, and that every menu panel draws
  from the surface. It was proven by planting `background: rgba(0,0,0,.8)`
  and `var(--hud-panel-bg)` in a probe file: two failures, both naming the
  file.
- `menu-panel.layout.spec.ts`: the two contrast blocks (the hub's translucent
  fill, the Action menu's HUD panel) are one now: both Tab menus on the
  surface. That covers both gradient ends, both cursor washes, the header
  strip (title and rank line), the dimmed counts, the gold ring, and a new
  disabled-row check. The frame width in the fit arithmetic is read from the
  shared sheet. `token()` reads declarations only (it used to match a
  comment) and follows aliases.
- `ui-colours.config.spec.ts`: `token()` and `over()` follow aliases. The
  test that pinned `--hud-panel-bg` to the black is replaced by one that
  checks white, the status accents and a notice's 0.5 white edge on the flat
  fill and on the light end.
- `menu-overlay-description.spec.ts`: the caption, the options and the Tab
  menus read the surface, and neither Tab menu restates a fill.

## Verified

- `pnpm run lint` and `pnpm run typecheck`: pass.
- `pnpm run test` (the full suite) and `pnpm run test:dir src`: both pass,
  1629 files and 28,981 tests (17 skipped).
- Captures from the e2e build (`scripts/capture-menu-chrome.cjs`, run with a
  hub Tab menu step added and at 1920x1080 instead of 2560x1440) on desktop
  and on a 390x844 touch phone: the main menu, the hub Tab menu and the
  dungeon Action menu's pages. The main menu's options box shows no seam at
  its top edge. No Playwright spec was run.

## Baselines

No e2e spec takes a screenshot (`toHaveScreenshot` / `toMatchSnapshot` appear
nowhere under `e2e/`), so no VRT baseline needs regenerating. Specs whose
screens change color, which assert behavior and geometry only: `quiz`,
`dungeon-run`, `activation-keys`, `hub`, `ui-scale-probe` (both probes,
including the phone main menu sheet), `chat-own-name`, `restaurant`,
`tutorial-skip` and the rhythm specs. For the operator's screenshots: the
main menu (desktop and phone), the hub Tab menu (desktop and the phone
sheet), the dungeon Action menu, a row menu (team management), the boot,
update and rejoin notices, and the rhythm topbar and highway.
