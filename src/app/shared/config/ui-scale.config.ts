/**
 * UI magnification — the one source of truth.
 *
 * ## The model
 *
 * `--ui-magnification` is how much bigger than authored a piece of UI text
 * renders on screen. Every surface in the app reaches that number; they just
 * reach it by different mechanisms, because they hang off different mount
 * points:
 *
 * | context                          | geometric scale        | font multiplier        |
 * |----------------------------------|------------------------|------------------------|
 * | design space (`.overlay-wrapper`) | `transform: scale(--ui-scale)` | `--ui-font-scale` = `--ui-design-font-scale` |
 * | screen space (CDK `.pmd-dialog-pane`) | `zoom: --ui-magnification` | `--ui-font-scale` = 1 |
 * | canvas siblings (the `<app-*>` beside it) | none | `--ui-magnification` itself, on one font size; `em` off it |
 *
 * The invariant both rows satisfy, and the thing the spec locks:
 *
 * ```
 * --ui-font-scale x (the context's geometric scale) === --ui-magnification
 * ```
 *
 * Design space: `UI_DESIGN_FONT_SCALE x --ui-scale`. Screen space:
 * `1 x --ui-magnification`. Since `--ui-magnification` is *defined* as
 * `--ui-scale x UI_DESIGN_FONT_SCALE`, the two are the same number by
 * construction rather than by two functions agreeing. `--ui-font-scale` is
 * declared in BOTH contexts (1 at `:root` in styles.scss, the design
 * multiplier on `.overlay-wrapper`), so a component that writes
 * `calc(13px * var(--ui-font-scale, 1))` renders at the same on-screen size
 * wherever it is mounted — that is no longer an accident of an unset
 * variable falling back to 1 in the body-level CDK overlay container.
 *
 * Why the two mechanisms are not collapsed into one: `transform` does not
 * affect layout and `zoom` does. Design space needs the former (the HUD is
 * an overlay pinned over a canvas; scaling it must not reflow anything) and
 * a CDK pane needs the latter (it sizes itself to its own content). The cost
 * of `zoom` is that it multiplies `vh`/`vw` too, which is what
 * `--ui-dialog-zoom-inv` exists to undo — see the note on it below. It also
 * multiplies the *used* font size, which is what `UI_FONT_LINE_HEIGHT`
 * exists to undo: `line-height: normal` is re-rounded to whole device pixels
 * at every distinct used size, so in screen space (and only there) a text
 * box's height stops tracking the viewport unless the line box is stated as
 * a ratio.
 *
 * The third context is the overlay's screen-space SIBLINGS — the ones that
 * are not in a pane either (`app-chat-widget`, `app-dungeon-move-wheel` in
 * phaser-game.component.html). They have no geometric scale at all, so
 * `--ui-font-scale` resolves to the `:root` 1 for them and writing
 * `calc(13px * var(--ui-font-scale, 1))` out there draws a plain 13px: the
 * hook is inert, not a fallback. `app-chat-widget` shipped with exactly that
 * mistake and rendered a 10-13px chat log on a 1440p monitor where every
 * other surface was at ~36px (playtest 2026-09-14).
 *
 * The fix, and the pattern for anything else mounted out here: read
 * `--ui-magnification` itself. The chat widget magnifies ONE length —
 * `:host { font-size: max(12px, calc(12px * var(--ui-magnification, 3))) }`
 * — and authors every other length in `em` off it, so the whole widget
 * tracks the player's setting through the same number the panes use. It is
 * deliberately not `zoom: var(--ui-magnification)`: `zoom` multiplies
 * `vw`/`vh` (which `--ui-dialog-zoom-inv` undoes for a pane) but also
 * `env()`, which nothing undoes — and that widget's touch docking is
 * authored in `calc(100vw / var(--pmd-game-aspect))` and
 * `env(safe-area-inset-*)`, a physical device length that must never be
 * scaled. `em` off one magnified font size leaves both in real screen px.
 *
 * `app-dungeon-move-wheel` (2026-09-21) is the second one converted, for the
 * same reason and by the same recipe: it sized itself with `vmin` clamps,
 * which track the viewport but not the preference and — worse on a big
 * monitor — stop tracking anything at all at their caps, so a 2560x1440
 * screen got a 620px compass with 19px labels. It now takes the whole screen
 * box and magnifies ONE font size (`14px x --ui-magnification`, the ground
 * menu's move row, which lists the same move names), with everything else in
 * `em`. Its one unmagnified length is the backdrop gutter, because that is
 * where the `env(safe-area-inset-*)` lives.
 *
 * The rest followed on 2026-11-01, after "overlays keep rendering
 * 1080p-sized on high-DPI" (owner): the four stacked banners (party rejoin,
 * transfer notice, map preview, story dev slot), the update prompt and the
 * boot notice, which had all been authored in plain px on the strength of a
 * guideline that said siblings were "real px, `--ui-font-scale` 1"; the emote
 * wheel, which had the move wheel's `vmin` clamps; the touch deck's labels;
 * and the 3D hosts' own status lines. Every one now reads
 * `--ui-magnification`, and `ui-scale.config.spec.ts` sweeps every `<app-*>`
 * in `phaser-game.component.html` and `app.component.html` rather than
 * naming two of them, so a new sibling fails until it magnifies too. The
 * boot notice is up BEFORE this overlay publishes anything, so
 * `AppComponent` publishes the same model from the viewport at boot.
 *
 * ## The floor
 *
 * There is exactly ONE legibility floor and it is expressed in effective
 * magnification, `MIN_UI_MAGNIFICATION`. It used to be two numbers that
 * disagreed — a 0.42 floor on `--ui-scale` (all devices) and a 1.3 floor on
 * the dialog zoom (touch only) — so between fit scales 0.42 and 0.433 the
 * HUD and the dialogs were magnified by genuinely different amounts.
 * Flooring the magnification and deriving the scale from it makes that
 * band impossible.
 *
 * ## The ceiling, and why the floor is not a constant
 *
 * Magnification is BOUNDED ON BOTH SIDES, and each bound answers a question
 * the other cannot (playtest 2026-09-21, a phone in portrait and a 1440p
 * desktop, same report):
 *
 * > "The scaling for UI especially in portrait, the text is too large and
 * > ellipsing in dialogs. […] If anything I am seeing MORE rows in my lists
 * > when screen width is reduced because things scale smaller. On my 1440p
 * > max width screen, I can only see 2 list items."
 *
 * - **Above** — `UI_OVERSIZE_TRACKING`, bounded by `MAX_UI_MAGNIFICATION`.
 *   The fit scale used to be uncapped, so a 2560x1440 container magnified by
 *   4 and a 4K one by 6: the same UI, the same number of rows in every list,
 *   just bigger. That is not what a bigger monitor is for. The first fix
 *   pinned magnification at the authored size above the design canvas, and
 *   over-corrected into the other complaint ("too small at 1440p",
 *   2026-09-22): a monitor 33% wider than the canvas got 0% more text. It
 *   now SPLITS the surplus — see the constant's doc.
 * - **Below** — `uiMagnificationFloor()`, which is `MIN_UI_MAGNIFICATION`
 *   capped by what the screen can actually carry. The floor says how big
 *   text must be to read; the screen says how many authored px there are to
 *   lay out in. On a phone those conflict, and magnifying past what the
 *   layout needs does not make text more readable — it CLIPS it, and clipped
 *   text is unreadable at any size. A 390px-wide phone at the flat 1.3 floor
 *   gave a dialog pane 390 / 1.3 = 300 authored px to lay out in, under the
 *   320 CSS px WCAG 2.2 SC 1.4.10 asks content to reflow at — and inside a
 *   `zoom`ed pane the app's authored px ARE those CSS px. So the cap is
 *   exactly that requirement stated as a magnification.
 *
 * Note what did NOT change: the fit scale is still the SMALLER of the two
 * axes. The canvas container is the game's own box, 1080 tall at an aspect
 * between 16:9 and 22:9 (`game-aspect.ts`: a window wider than 16:9 widens
 * the game rather than showing grey side bars), so on a desktop the fit
 * scale is the container's HEIGHT over 1080 and the extra width goes into
 * design-box area; a short, wide window (1920x400) follows its height the
 * same way, which is why the HUD does not overflow one.
 *
 * ## What the bounds do NOT do: rescue a layout that will not fit
 *
 * Magnification decides how big the design box is, never how the things in
 * it are stacked. A portrait phone's box is ~1000x460 design px against the
 * 1080 a panel is authored for, and no number in this file makes two 400px
 * panels fit in 460px — only the layout can (flex, shrink, scroll). Both
 * docks of `menu-overlay.component.scss` are that lesson; read its header
 * before reaching for a magnification change to fix a clipped panel.
 */

/** The canvas the HUD is authored against: 1920x1080 design pixels. */
export const UI_DESIGN_WIDTH = 1920;
export const UI_DESIGN_HEIGHT = 1080;

/**
 * Design space's font multiplier: children of `.overlay-wrapper` author px
 * as if on the 1920x1080 canvas and multiply font sizes by this.
 *
 * It is also the magnification at `--ui-scale: 1`, which is what makes a
 * 16:9 desktop (fit scale exactly 1) render dialog panes at `zoom: 3`.
 * The CSS-side fallbacks for it — `--ui-magnification`'s `:root` default in
 * styles.scss and `--ui-design-font-scale`'s in base-ui-overlay.component.scss
 * — are pinned to this constant by ui-scale.config.spec.ts.
 */
export const UI_DESIGN_FONT_SCALE = 3;

/**
 * The single legibility floor, in effective magnification.
 *
 * Below this, UI text stops being readable at all: a portrait phone's raw
 * fit scale is ~0.167, which magnifies an authored 12px label to SIX real
 * pixels. At 1.3 the same label lands at ~15.6px. It is a floor on
 * magnification rather than on the fit scale so that it engages at one
 * viewport size for every surface — the HUD's design box is sized to the
 * container (`--ui-box-w/h`), so flooring costs on-screen area rather than
 * pushing the HUD off the edge, and a dialog pane's `dvh`/`dvw` caps (x
 * `--ui-dialog-zoom-inv`) keep it inside the visible viewport regardless.
 *
 * It is the flat part of `uiMagnificationFloor()`, and on a phone it is not
 * the part that binds — a screen narrow enough to want it is also narrow
 * enough for `UI_REFLOW_WIDTH` to cap it first (anything under 434px, so
 * every phone). Changing THIS number to make phone text smaller therefore
 * does nothing: at 360px the floor is already 1.08, not 1.3. That lever is
 * the divisor, and `UI_REFLOW_WIDTH`'s doc says what it costs.
 */
export const MIN_UI_MAGNIFICATION = 1.3;

/**
 * How much of a container BIGGER than the design canvas goes into
 * magnification rather than into design-box area — as an exponent on the fit
 * scale, so it is a split in proportional terms rather than a slice of px.
 *
 * ## Why not 0 (pin at the authored size) and not 1 (track all the way)
 *
 * Both were shipped and both drew the same complaint from opposite ends.
 * Tracking (exponent 1) is "the same UI, bigger": a 1440p monitor magnified
 * by 4 showed the same two list rows a 1080p one did, and buying a bigger
 * monitor bought nothing. Pinning (exponent 0) is "the same text, further
 * away": the 1440p monitor got 33% more box and 0% more text, which read as
 * small (owner, 2026-09-22 — "too small at 1440p").
 *
 * Neither is right because the surplus is not one thing. A monitor bigger
 * than the canvas is partly a bigger WINDOW (show more) and partly a bigger
 * SCREEN, usually further away (draw bigger). 0.5 splits it evenly in the
 * only sense an exponent can be even: the design box comes out as the
 * GEOMETRIC MEAN of the authored size and the container.
 *
 * | container   | fit  | magnification | design box  |
 * |-------------|------|---------------|-------------|
 * | 1920x1080   | 1    | 3             | 1920x1080   |
 * | 2560x1440   | 1.33 | 3.46          | 2217x1247   |
 * | 3840x2160   | 2    | 4.24          | 2715x1527   |
 * | 7680x4320   | 4    | 4.5 (capped)  | 5120x2880   |
 *
 * Read the 1440p row against the two failures: more text than pinning gave
 * (3.46 vs 3) AND more content than tracking gave (2217 design px of box vs
 * 1920). Nothing below the design canvas is touched — there the exponent is
 * 1 by construction, because clamping the canvas to fit is not a surplus to
 * split, it is the only way the HUD stays on screen.
 */
export const UI_OVERSIZE_TRACKING = 0.5;

/**
 * The ceiling on the AUTOMATIC magnification: half again the authored size.
 *
 * Stated as a multiple of `UI_DESIGN_FONT_SCALE` rather than as a number of
 * its own, because what it bounds is a distance from the authored size — the
 * point past which `UI_OVERSIZE_TRACKING`'s split stops being a judgement
 * about viewing distance and starts being extrapolation. It first engages at
 * a fit scale of 2.25 (an 8K monitor; 4K lands at 4.24, just under), so on
 * every display anyone is likely to sit at, the tracking curve is what
 * decides and this is a backstop.
 *
 * It bounds the automatic half ONLY. The player's preference multiplies
 * afterwards and is meant to exceed it — SC 1.4.4's 200% has to stay
 * reachable on the exact monitors this ceiling engages on.
 */
export const MAX_UI_MAGNIFICATION = UI_DESIGN_FONT_SCALE * 1.5;

/**
 * The most a CDK pane magnifies its CHROME — padding, gaps, borders, the
 * focus ring, target floors, icon cells, the scrollbar — as opposed to its
 * text.
 *
 * ## Why chrome and text part ways
 *
 * A pane is `zoom: --ui-magnification`, so every authored px in it is
 * multiplied by the same number, text and padding alike. Text should be:
 * that number is the legibility model above. Padding should not, and on a
 * big monitor the difference is what the owner reported (playtest
 * 2026-11-03, 2560x1440 at 100%): "220 pixels high for a button is a lot.
 * WCAG only requires things be at minimum ~40x40px [...] The text size is
 * fine, its the padding/spacing all around that is an issue." Measured on
 * that screen (magnification 3.46): a tab was 91 CSS px tall around 41px of
 * text, the dialog's X 83px square, the scrollbar 62px wide, a shop's icon
 * cell 152px — all because a `24px` target floor, a `6px` ring clearance and
 * a `44px` cell were authored as if they were screen px and then zoomed
 * 3.46x like the words.
 *
 * So the pane publishes a second, UNITLESS ratio, `--ui-pane-chrome`, which
 * a chrome length multiplies by (styles.scss turns it into the `--ui-chrome`
 * token family): `min(magnification, this) / magnification`. Under this
 * many times authored size it is 1 and nothing changes — every phone and
 * small window, where chrome is already tight. Above it, chrome stops
 * growing while the text keeps going: at 1440p a 6px padding draws 12 CSS
 * px instead of 21, and the X, the tab and the cell follow.
 *
 * It is not a second magnification chain and not a floor: it never touches
 * text, it is derived from the one magnification, and it can only ever make
 * chrome SMALLER than the zoom alone would. The minimum target sizes stay
 * honest because they are not chrome lengths: `--ui-target-min` (24 CSS px,
 * SC 2.5.8) is stated in real px and divided by the zoom, so it holds at
 * every magnification whatever this ratio is.
 *
 * 2 because that is where a 2px ring is still 4 CSS px (crisp, and the
 * 2.4.13 focus-appearance area) and a 6px gap 12, which is roughly what the
 * same controls measure on a 1080p screen at a 67% pane zoom, i.e. where the
 * owner's own feedback says they read right.
 */
export const UI_CHROME_MAX_MAGNIFICATION = 2;

/**
 * An icon-grid cell's floor, from the art it holds (`--ui-icon-grid-min` in
 * styles.scss, the minimum `appPmdIconGrid` counts its columns off).
 *
 * A SpriteCollab portrait is 40x40, and 1.5x is the smallest upscale at which
 * pixel art still reads as drawn rather than as noise, so the art gets 60
 * REAL px however the pane is zoomed. The cell adds the focus ring's band on
 * each side (`--lib-game-ring-clearance`, chrome), since the art is drawn
 * inside it. Where the chrome-sized cell (`--ui-icon-cell`, 44 authored px)
 * is already bigger, it stands. This is not chrome: a portrait is the thing
 * the player reads, and the owner's report of 2026-11-06 (the register at
 * sixteen portraits a row on a 1440p monitor) is what a cell that shrank
 * with the chrome cap looked like.
 */
export const ICON_GRID_PORTRAIT_PX = 40;
export const ICON_GRID_PORTRAIT_UPSCALE = 1.5;

/** styles.scss's `--ui-icon-cell` and `--lib-game-ring-clearance`, authored px of chrome. */
const ICON_CELL_CHROME_PX = 44;
const RING_CLEARANCE_CHROME_PX = 6;

/**
 * `--ui-icon-grid-min` inside a CDK pane, in the pane's AUTHORED px (what
 * the grid's `clientWidth` and the cell's computed `min-width` read), for
 * the vars `computeUiScaleVars` published.
 */
export function iconGridMinCell(vars: Record<UiScaleVarName, string>): number {
    const magnification = Number(vars['--ui-magnification']);
    const chrome = Number(vars['--ui-pane-chrome']);
    const art = (ICON_GRID_PORTRAIT_PX * ICON_GRID_PORTRAIT_UPSCALE) / magnification;
    return Math.max(ICON_CELL_CHROME_PX * chrome, art + 2 * RING_CLEARANCE_CHROME_PX * chrome);
}

/**
 * WCAG 2.2 SC 1.4.10 (Reflow): content must be usable at 320 CSS px of
 * width. Inside a `zoom`ed CDK pane the app's authored px are exactly those
 * CSS px, so this is a width in AUTHORED px — the layout budget every dialog
 * is entitled to whenever the screen is wide enough to grant it.
 *
 * ## Why it is not the WIDER budget the app's own dialogs want
 *
 * It looks like it should be. Every `app-pmd-dialog-frame { width: … }` rule
 * in the repo asks for 320-640 authored px, clustered at 380-520 with 440
 * the mode; dividing by 400 instead of 320 would hand a phone a fifth more
 * room to lay out in AND make its text a fifth smaller, which is both halves
 * of the 2026-09-21 report at once ("the text is too large and ellipsing in
 * dialogs"). It was tried on 2026-09-22 and reverted, because of what
 * magnification under 1 does to a screen-space target size:
 *
 * A control inside a pane renders at `authored x magnification` CSS px, and
 * the app's SC 2.5.8 idiom is a plain `min-height: 24px` in the component
 * (six of them today, plus every `44px` chevron and button). Those are
 * correct for as long as magnification is >= 1 on the screens where the
 * control is touched. A 400px budget computes 0.936 on a 390px phone and
 * 0.864 on a 360px one, i.e. 22.5 and 20.7 CSS px — under the minimum, on
 * every phone from 320px to 428px wide.
 *
 * So the phone half of that report is NOT one number in this file. It needs
 * the pane's target sizes converted first — stated in CSS px and divided by
 * the magnification, the way `--lib-game-menu-item-min-height` in
 * menu-overlay.component.scss now does it for the one menu that had the same
 * bug — and that is a change across ~20 dialogs, not a constant.
 */
export const UI_REFLOW_WIDTH = 320;

/**
 * The share of the viewport width a dialog may occupy — the `96dvw` in
 * `PmdDialogFrameComponent`'s `max-width`, stated here because the floor is
 * derived from it. Keep the two in step: the frame's cap is what decides how
 * much of the screen the reflow budget above is measured against.
 *
 * The cap is `--pmd-dialog-room-w` (styles.scss): this share, or less where
 * the overlay gutter and a notch take more. Its side gutter is
 * `min(UI_OVERLAY_GUTTER_PX, 2dvw)` precisely so that it never does on a
 * screen narrow enough for the floor to bind: below 800px wide the gutter IS
 * this share's 2% margin, and a phone held upright has no side inset.
 */
export const UI_DIALOG_WIDTH_FRACTION = 0.96;

/**
 * The CDK dialog wrapper's gutter, real px a side (`--pmd-overlay-gutter-*`
 * in styles.scss, plus that side's `env(safe-area-inset-*)`). Left and right
 * are `min(16px, 2dvw)`, see `UI_DIALOG_WIDTH_FRACTION`.
 */
export const UI_OVERLAY_GUTTER_PX = 16;

/**
 * The share of the viewport HEIGHT a dialog may occupy — the `92dvh` in
 * `PmdDialogFrameComponent`'s `max-height`, the width fraction's sibling.
 *
 * It is the number a dialog's vertical layout budget comes from. Divided by
 * the pane zoom it is the height a dialog has to lay out in, in authored px:
 * 0.92 x 1080 / 3 = 331 on a 1080p screen (and on every 16:9 screen at
 * least that — 383 at 1440p, 469 at 4K, see `UI_OVERSIZE_TRACKING`), and
 * ~276 on an 844x390 landscape phone at the 1.3 floor (less the home
 * indicator's inset on a notched one: the cap is `--pmd-dialog-room-h`, this
 * share or the height the overlay gutter leaves, whichever is smaller). A
 * dialog whose content scales with the height it is given reads it through
 * `uiDialogHeightCap()` rather than restating the 92.
 */
export const UI_DIALOG_HEIGHT_FRACTION = 0.92;

/**
 * The phone layout's edge, in real viewport px: a screen this short (a phone
 * held sideways: 480x320, 800x480, 844x390) or this narrow (a phone held
 * upright) is a phone, whatever its pointer is. Both bounds sit between the
 * largest phone and the smallest window `ui-scale.config.spec.ts` treats as
 * a desktop (960x540), so a short desktop window lays out like a phone too.
 * That is the point: it is the screen's size that runs out, not the device.
 *
 * What switches on it: the compact story box (one line, the face docked at
 * `STORY_PORTRAIT.compactSize`, capped at `UI_PHONE_STORY_BOX_FRACTION` of
 * the screen) and the dungeon HUD's corners folding away during a scripted
 * scene (owner playtest 2026-10-07: on a 480x320 phone the boss's story box
 * covered 54% of the canvas and the HUD's corners half of what was left).
 * A media query is evaluated against the viewport, untouched by the pane's
 * zoom, so no `--ui-dialog-zoom-inv` correction applies to it.
 */
export const UI_PHONE_MAX_SHORT_SIDE_PX = 500;
export const UI_PHONE_LAYOUT_QUERY =
    `(max-height: ${UI_PHONE_MAX_SHORT_SIDE_PX}px), (max-width: ${UI_PHONE_MAX_SHORT_SIDE_PX}px)`;

/**
 * The SHORT half of `UI_PHONE_LAYOUT_QUERY` alone: a phone held sideways, or
 * a window that short. Where a dialog's height, not its width, is what runs
 * out, so a dialog that stacks prose over a windowed list folds the prose
 * away here (the dojo's intro behind an info tip, the bulletin board's
 * notices behind a disclosure: hub UI audit 2026-11-06, where an 844x390
 * phone showed one ladder row and one posting). A phone held upright is not
 * short, and keeps the prose. Off a floor on a touch screen the chat rests
 * here as its icon and opens as a full-height side panel (the landscape
 * pass, owner 2026-11-30: its one-row composer left the transcript no
 * height at 844x300).
 */
export const UI_SHORT_SCREEN_QUERY = `(max-height: ${UI_PHONE_MAX_SHORT_SIDE_PX}px)`;

/**
 * A short WINDOW, not just a phone: a laptop at 1280x720 or 1366x768, a
 * desktop window that is not maximized. Every 16:9 screen up to 1080p gives
 * a dialog the same ~331 authored px of height (`UI_DIALOG_HEIGHT_FRACTION`),
 * but under a magnification of `UI_CHROME_MAX_MAGNIFICATION` the chrome
 * stops shrinking, so at 720p every padding and gap is full size while
 * at 1080p it is two thirds. The Trade Post Market showed one row of tiles
 * there, two listings a page, under the intro line and the search's
 * two-line hint (operator, 2026-11-23). Here a dialog with a windowed list
 * folds that prose: the line stays for a screen reader, and a hint goes
 * behind an info tip. Above it nothing changes. A phone held sideways is
 * inside it too (`UI_SHORT_SCREEN_QUERY` is the narrower case); a phone
 * held upright (390x844) is not.
 */
export const UI_SHORT_WINDOW_MAX_HEIGHT_PX = 800;
export const UI_SHORT_WINDOW_QUERY = `(max-height: ${UI_SHORT_WINDOW_MAX_HEIGHT_PX}px)`;

/**
 * Where a dialog FILLS the screen (owner on an iPhone 13 Pro, 2026-12-01:
 * "at a certain height level, maybe we should just allow scrolling the
 * entire contents of the dialog [...] the x button and header title can
 * remain [...] maybe make them take up the entire screen space too instead
 * of having padding"). `PmdDialogFrameComponent` reads it (its `fill` mode):
 * the frame is the whole safe area, with no gutter and no rounded edge, and
 * the money line, the tab strip and the body scroll as ONE column. Upright,
 * the title, the X and the footer stay put; on a short screen
 * (`UI_SHORT_SCREEN_QUERY`) only the X does.
 *
 * It is the phone edge itself, `UI_PHONE_LAYOUT_QUERY`: 500px of height (a
 * phone held sideways) or of width (one held upright). Why that number and
 * not a new one, measured in the units the floors are written in:
 *
 * - The fixed layout stacks a title row, a tab row and a footer row before
 *   the first row of content, each a finger's `UI_TOUCH_TARGET_PX` (44)
 *   tall, and the frame's padding and gaps around them (~56 authored px,
 *   ~73 real px at the 1.3 floor). With three rows of content (132) and the
 *   gutters (32) plus an iPhone's home indicator (21) that is ~390px, so an
 *   844x390 phone is already out of room before the text is counted, and a
 *   player's 2x text size or a wrapped tab strip takes the rest of the
 *   margin up to ~480-500.
 * - Every phone sideways is under it (the tallest, 430px), and the smallest
 *   window `ui-scale.config.spec.ts` treats as a desktop (960x540) and every
 *   tablet (an iPad mini sideways: 744 tall) are over it, so desktops,
 *   laptops and tablets keep today's centered panel.
 * - It is the edge the compact story box, the folded dungeon HUD and the
 *   short-screen folds already switch on. A second number 20px away would
 *   leave a band where a dialog folds its prose for a phone but still
 *   floats in a gutter like a desktop one.
 */
export const UI_DIALOG_FILL_QUERY = UI_PHONE_LAYOUT_QUERY;

/** `UI_PHONE_LAYOUT_QUERY` as arithmetic, for code that stages a screen it is not on. */
export function isPhoneLayout(viewportWidth: number, viewportHeight: number): boolean {
    return viewportHeight <= UI_PHONE_MAX_SHORT_SIDE_PX || viewportWidth <= UI_PHONE_MAX_SHORT_SIDE_PX;
}

/** The most of the screen's HEIGHT the compact story box may take. */
export const UI_PHONE_STORY_BOX_FRACTION = 0.35;

/**
 * A finger's target, in real CSS px: what `--ui-target-min` becomes inside a
 * dialog pane (and the full view) on a coarse pointer, and what ngx-ui's
 * game-button floor (`--lib-game-btn-touch-target`) is set to there. WCAG
 * 2.5.5 and the platforms' own guidance. A mouse keeps SC 2.5.8's 24.
 *
 * Why a pane needs it stated at all: a pane's zoom is its magnification, and
 * on a phone `uiMagnificationFloor` holds that at 0.96-1.3, so a control
 * sized for a cursor stayed a cursor's size under a finger. The hub audit of
 * 2026-11-06 measured tabs 27px tall, an Accept button 43x26 and the rail's
 * chevron 26px square on a 360x640 phone. The floor is real px divided by
 * the zoom (`--ui-real-px`), like every target token, so it is 44 on every
 * phone and never grows with a big screen's magnification.
 */
export const UI_TOUCH_TARGET_PX = 44;

/**
 * The smallest any target may be, in real CSS px (WCAG 2.2 SC 2.5.8):
 * `--ui-target-min` outside a pane. The dungeon bar's floor on every screen,
 * a phone's included (owner 2026-12-26): L, R and START open the same with
 * a finger's target.
 */
export const UI_TARGET_MIN_PX = 24;

/**
 * The smallest text a dialog pane draws on a phone-sized screen
 * (`UI_PHONE_LAYOUT_QUERY`), in real CSS px: `--ui-text-floor` in
 * styles.scss, which every small font size in a pane's stylesheets floors
 * against (`max(var(--ui-text-floor, 0px), calc(10px * …))`).
 *
 * A pane authors its secondary text at 7-11px and the zoom carries it; at a
 * phone's 1.08 that came out 7.6-11.9px (the register's LEAD tag at 7.6, a
 * shop's price tags at 9.7). It is a FLOOR rather than a bigger zoom because
 * the zoom is what `UI_REFLOW_WIDTH` already spends: a phone's pane has
 * exactly 320 authored px to lay out in, and a bigger zoom would take them
 * away. Raising only the text that is under 12px costs the dense dialogs
 * some scrolling (the owner's noted trade) and leaves everything else as it
 * was. Outside a phone-sized screen the token is 0 and changes nothing: a
 * desktop pane's zoom is 2 and up, so its smallest authored size is already
 * well past the floor.
 */
export const UI_TEXT_FLOOR_PX = 12;

/**
 * The smallest font a text field, textarea or select has on a touch screen,
 * in CSS px (styles.scss, "Text fields never zoom the page"). iOS zooms the
 * page onto a focused field under 16px, and the game's canvas blocks the
 * pinch that would zoom it back out (Discord #bugs, 2026-12-10, iPhone 16).
 * Held both as the computed size and as the size drawn under a pane's zoom,
 * since WebKit's check could read either.
 */
export const UI_FIELD_FONT_MIN_PX = 16;

/**
 * `share` of the frame's height cap as a CSS length, for use INSIDE a
 * dialog pane: the same `--pmd-dialog-room-h x --ui-dialog-zoom-inv`
 * expression the frame caps itself with, so it is authored px and follows
 * the real viewport, gutter and safe area included.
 */
export function uiDialogHeightCap(share = 1): string {
    const inverse = (1 / UI_DESIGN_FONT_SCALE).toFixed(4);
    return `calc(var(--pmd-dialog-room-h, ${UI_DIALOG_HEIGHT_FRACTION * 100}dvh) * var(--ui-dialog-zoom-inv, ${inverse}) * ${share})`;
}

/**
 * The legibility floor, capped by what the container width can carry.
 *
 * Two requirements, and on a phone they disagree: `MIN_UI_MAGNIFICATION`
 * wants text big enough to read, `UI_REFLOW_WIDTH` wants the layout enough
 * authored px to be laid out AT ALL. Reflow wins, because a floor that
 * magnifies a dialog past the edge of the screen has not made its text
 * readable — it has made it unreachable. (The dialog frame's `96dvw` cap
 * then clips the panel instead of letting it overflow, so what the player
 * sees is truncated content, which is the reported "ellipsing in dialogs".)
 *
 * At the design size this is inert — 0.96 x 1920 / 320 is 5.76, nowhere near
 * 1.3 — and it stays inert down to a 434px-wide container. Below that the two
 * meet: a 390px phone floors at 1.17 (300 -> 320 authored px of dialog, the
 * reflow target exactly), and at the narrowest supported 320px width the
 * requirements balance at 0.96.
 *
 * It is still ONE floor, not two: one expression, evaluated once, applied to
 * the one magnification both mount points read. The thing the old two-floor
 * bug did — a different number per CHAIN — remains impossible.
 */
export function uiMagnificationFloor(containerWidth: number): number {
    if (!Number.isFinite(containerWidth) || containerWidth <= 0) {
        return MIN_UI_MAGNIFICATION;
    }
    return Math.min(
        MIN_UI_MAGNIFICATION,
        (UI_DIALOG_WIDTH_FRACTION * containerWidth) / UI_REFLOW_WIDTH,
    );
}

/**
 * The player's own magnification preference (WCAG 2.2 SC 1.4.4, Resize
 * Text), as a multiplier on the automatic magnification above.
 *
 * ## Why there is a preference at all
 *
 * Everything above this point derives magnification from the CONTAINER.
 * That is the whole of what the app can know, and it is not the whole of
 * the question: "big enough" is a property of the player's monitor size,
 * how far away they sit and how well they see. A 1440p desktop and a 1440p
 * TV across a room compute the identical magnification 3.46 and are not
 * remotely the same reading experience. `UI_OVERSIZE_TRACKING` is a GUESS at
 * the viewing distance a bigger screen implies; this is the player telling
 * the app it guessed wrong.
 *
 * ## Why a multiplier and not a second scale
 *
 * It folds into `computeUiScaleVars()` before the properties are published,
 * so it reaches BOTH mount points through the one number they already
 * share. There is still exactly one magnification model, one set of custom
 * properties and one legibility floor — a component never learns that the
 * preference exists, and the parity spec's invariant
 * (`--ui-font-scale x geometric scale === --ui-magnification`) is untouched
 * because the preference lands upstream of the split.
 *
 * ## The range
 *
 * 0.75x to 2x in 0.25 steps, default 1 (which computes byte-identical
 * properties to before the preference existed — the no-regression lock in
 * ui-scale.config.spec.ts).
 *
 * - **The top.** 2x is SC 1.4.4's 200%, and it is safe at the top of the
 *   range rather than merely allowed there: a CDK pane is capped at
 *   `96dvw`/`92dvh` x `--ui-dialog-zoom-inv` (pmd-dialog-frame), so a dialog
 *   is held inside the real viewport at any magnification, and design space
 *   is sized to the container (`--ui-box-w/h`), so the HUD's edge anchors
 *   keep landing on the real edges — magnifying costs design-space AREA
 *   (1920x1080 design px become 960x540 at 2x on a 1080p container) instead
 *   of pushing anything off-screen. That is the same trade the legibility
 *   floor already makes on a phone: wherever `UI_REFLOW_WIDTH` caps it the
 *   design box comes out exactly `3 x 320 / 0.96` = 1000 design px wide,
 *   whatever the phone is (1000x1500 on a 320x480 container, 1000x562 on a
 *   360x202 one) — the budget is the width, by construction.
 * - **The bottom.** 0.75x is a real want on a large monitor (more of the
 *   dungeon visible per screen) and on a phone (more of the field; the
 *   battle log took a quarter of one, Discord 2026-12-05). On a phone the
 *   automatic size IS the floor, so a reduction there takes the floor down
 *   with it (owner, dec7 review 2026-12-06) — see `computeUiScaleVars`;
 *   the real-px text and target floors still hold.
 */
export const UI_SCALE_PREF_DEFAULT = 1;
export const UI_SCALE_PREF_MIN = 0.75;
export const UI_SCALE_PREF_MAX = 2;
export const UI_SCALE_PREF_STEP = 0.25;

/**
 * Every selectable preference value, low to high — the setting is a short
 * ordered list, not a continuum, so the control, the service and the spec
 * all enumerate the same steps rather than each re-deriving them.
 */
export const UI_SCALE_PREF_STEPS: readonly number[] = Array.from(
    { length: Math.round((UI_SCALE_PREF_MAX - UI_SCALE_PREF_MIN) / UI_SCALE_PREF_STEP) + 1 },
    (_, index) => round2(UI_SCALE_PREF_MIN + index * UI_SCALE_PREF_STEP),
);

/**
 * Clamp an arbitrary number onto the step grid above.
 *
 * Applied in two places on purpose: the service clamps what it stores (so
 * hand-edited or stale localStorage cannot persist an off-grid value) and
 * `computeUiScaleVars` clamps what it consumes (so nothing downstream of a
 * corrupted read can publish a 40x interface).
 */
export function clampUiScalePref(value: number): number {
    if (!Number.isFinite(value)) return UI_SCALE_PREF_DEFAULT;
    const clamped = Math.min(UI_SCALE_PREF_MAX, Math.max(UI_SCALE_PREF_MIN, value));
    const stepped =
        UI_SCALE_PREF_MIN +
        Math.round((clamped - UI_SCALE_PREF_MIN) / UI_SCALE_PREF_STEP) * UI_SCALE_PREF_STEP;
    return round2(stepped);
}

/** Two decimals — 0.25 steps off a 0.75 base are exact there, floats are not. */
function round2(value: number): number {
    return Math.round(value * 100) / 100;
}

/**
 * The UI font's own line box, as a unitless `line-height`, stated once so
 * the browser never re-derives it.
 *
 * ## Why a line box has to be stated at all in screen space
 *
 * `line-height: normal` is not a ratio the browser keeps in floating point.
 * Blink resolves it from the font's metrics **rounded to whole device
 * pixels at the used font size**:
 *
 * ```
 * normal = round(ascent x usedPx) + round(descent x usedPx)
 * ```
 *
 * In DESIGN space that is harmless: a child of `.overlay-wrapper` authors a
 * constant font size (`13px x --ui-font-scale` = 39px at every viewport) and
 * `transform: scale()` multiplies the finished layout geometrically, so the
 * rounding happens once and lands identically at 720p and at 4K.
 *
 * In SCREEN space it is the bug. `zoom` multiplies the *used* font size, so
 * an 18px heading is laid out at 36px at 720p, 54px at 1080p, 72px at 1440p
 * and 108px at 4K — four different roundings:
 *
 * | used px | round(.5625 x s) | round(.0625 x s) | normal | 0.625 x s |
 * |---------|------------------|------------------|--------|-----------|
 * | 36      | 20               | 2                | 22     | 22.5      |
 * | 54      | 30               | 3                | 33     | 33.75     |
 * | 72      | 41 (40.5 up)     | 5 (4.5 up)       | **46** | 45        |
 * | 108     | 61               | 7                | **68** | 67.5      |
 *
 * 22 : 33 : 46 : 68 against viewport widths 1280 : 1920 : 2560 : 3840 is a
 * 4.5% spread — a dialog heading that does not track the viewport the way
 * every length around it does, which is what
 * the (since demoted) `proportional-rendering` e2e probe caught. A unitless line-height
 * is computed as `font-size x number` in layout units instead (1/64 px), so
 * it stays proportional to whatever the zoom is.
 *
 * ## Why 0.625 specifically
 *
 * It is not a taste value and not a magic number — it is
 * `pokemon-mystery-dungeon.otf`'s declared line box: `hhea.ascender` 1125 +
 * `-hhea.descender` 125 + `lineGap` 0, over `head.unitsPerEm` 2000. (OS/2
 * `usWinAscent`/`usWinDescent` agree; `fsSelection` bit 7 USE_TYPO_METRICS
 * is clear, so the win metrics are the ones Blink takes.) So where the text
 * is the game font, this renders what `normal` was already rendering minus
 * the rounding — +0.75 device px on the 1080p dialog title.
 *
 * `ui-scale.config.spec.ts` pins this to the shipped `.ttf`'s metrics and to
 * the `h2.title` declaration in styles.scss, so swapping the font without
 * revisiting the number goes red.
 *
 * ## Why this is on the heading idiom and NOT on `.pmd-dialog-pane`
 *
 * The mechanism above is the *scheme's*: every text box in a zoomed pane has
 * it, not just the heading. One declaration on `.pmd-dialog-pane` would
 * inherit down and make all of them proportional — but it would also be an
 * app-wide restyle, which was measured rather than guessed (open all 13
 * station dialogs, diff every element's height with the ratio against
 * `normal`):
 *
 * - Lines that are purely game-font text barely move: the shop title 33 ->
 *   33.75, a shop row 69 -> 68.63, a `.lib-game-btn` 45 -> 44.63.
 * - Lines containing a glyph **Pokemon-MD does not have** collapse, because
 *   today their box is sized by the taller fallback face that renders that
 *   glyph and 0.625 is not its ratio: the shop's money row (`💰 0 Poké`)
 *   46 -> 24.4, an item name (`Heal Seed ×3`) 35 -> 22.75, the pond's ticket
 *   line (`🎟 0 tickets`) 33 -> 20.6, a Team Log feature state (`··· Forgotten`)
 *   35 -> 18.8, the pond's tab strip 69 -> 50.6.
 *
 * That second group is ~20 dialogs moving by 12-18 device px per line. It is
 * also a latent problem of its own — those layouts are currently sized by
 * *which characters happen to be missing from the game font* — but resizing
 * them is a design decision, not a scaling bug fix, so it is deliberately
 * left alone. `h2.title` is the bounded, checkable slice: one idiom, and
 * the headings whose text is NOT all game font get `UI_FALLBACK_LINE_HEIGHT`
 * instead, from one rule (below).
 */
export const UI_FONT_LINE_HEIGHT = 0.625;

/**
 * The dialog heading's line box when its text is set in a FALLBACK face.
 *
 * Pokemon-MD carries 80 codepoints. A title with a glyph outside them
 * (kana, an accent, an inverted question mark, an ampersand, an emoji) is
 * drawn by a fallback face whose box is roughly twice as tall, and that
 * glyph sizes the line; `UI_FONT_LINE_HEIGHT` on it halves the heading
 * (measured 63 -> 33.75 device px at 1080p). 1.2 lands within ~2 device px
 * of what `line-height: normal` produced for those headings, and unlike
 * `normal` it stays proportional through the pane zoom.
 *
 * ONE rule in styles.scss applies it, next to the 0.625 one, and it is keyed
 * two ways:
 *
 * - by document language, for every pack but English (`:lang(es)`,
 *   `:lang(ja)`): a translated title is drawn in the fallback face whenever
 *   it has one glyph the game font lacks, which in es and ja is nearly all
 *   of them. `<html lang>` follows the active pack (`provideDocumentLanguage`).
 * - by the `fallback-face` class, for the few ENGLISH titles that carry such
 *   a glyph ("Team & Guild Register", the Luminous Spring's sparkle, the
 *   Wardrobe's em dash). The class goes on the heading, next to the text
 *   that needs it.
 *
 * English titles in the game font keep `UI_FONT_LINE_HEIGHT` exactly. Before
 * this, each es/ja translation pass pasted its own copy of the override into
 * the dialog it touched (fifteen by 2026-09-28); `ui-scale.config.spec.ts`
 * now fails on a copy, and on a title the rule does not reach.
 */
export const UI_FALLBACK_LINE_HEIGHT = 1.2;

/**
 * Every custom property the magnification model owns, in one list so that
 * the component setting them and the teardown removing them cannot drift.
 */
export const UI_SCALE_VARS = [
    '--ui-magnification',
    '--ui-scale',
    '--ui-design-font-scale',
    '--ui-box-w',
    '--ui-box-h',
    '--ui-dialog-zoom-inv',
    '--ui-pane-chrome',
] as const;

export type UiScaleVarName = (typeof UI_SCALE_VARS)[number];

/**
 * The whole model, as the custom properties to put on `:root`.
 *
 * Pure and exported so the parity spec can assert both chains from exactly
 * what ships, rather than from a re-derivation of it.
 *
 * @param containerWidth  width of the canvas container, in real px
 * @param containerHeight height of the canvas container, in real px
 * @param scalePref       the player's magnification preference (WCAG 1.4.4);
 *                        defaults to 1, which computes exactly what this
 *                        returned before the preference existed
 */
export function computeUiScaleVars(
    containerWidth: number,
    containerHeight: number,
    scalePref: number = UI_SCALE_PREF_DEFAULT,
): Record<UiScaleVarName, string> {
    // Fit the 1920x1080 design canvas into the container; the smaller factor
    // is the one that keeps the overlay from overflowing.
    const fitScale = Math.min(
        containerWidth / UI_DESIGN_WIDTH,
        containerHeight / UI_DESIGN_HEIGHT,
    );
    // The legibility floor, capped by the layout budget the width can grant.
    const floor = uiMagnificationFloor(containerWidth);
    // Below the design canvas the fit scale IS the answer — the HUD has to
    // be clamped to fit or it leaves the screen. Above it the container is a
    // surplus to divide between magnification and design-box area, which is
    // what the exponent does (and at or below 1 it is the identity, so this
    // is one curve rather than two branches meeting at a seam).
    const tracked =
        fitScale <= 1 ? fitScale : Math.pow(fitScale, UI_OVERSIZE_TRACKING);
    // What the container alone asks for, bounded on both sides: floored for
    // legibility, ceilinged at half again the authored size.
    const automatic = Math.min(
        Math.max(tracked * UI_DESIGN_FONT_SCALE, floor),
        MAX_UI_MAGNIFICATION,
    );
    // THE source of truth: the automatic magnification times what the player
    // asked for, and never below the floor.
    //
    // The floor appears twice and is still ONE floor — the same expression,
    // both times a statement that magnification may not go under it. The
    // inner application is what makes the preference meaningful on a small
    // screen: multiply the RAW fit instead and a phone (raw 0.5) would sit
    // at the floor from 1x all the way to 2.6x, so the player's setting
    // would do nothing at exactly the size where they most need it.
    //
    // The outer one moves WITH a reduction. It used to be the bare floor,
    // and that made every step under 100% dead on a phone: the automatic
    // size there IS the floor, so 0.75x of it was floored straight back
    // (Discord 2026-12-05, a controller player whose battle log took a
    // quarter of the screen). The player asking for less is the player
    // deciding the size, so below 1x the floor is the floor times what they
    // asked for (owner, dec7 review 2026-12-06): a 390px phone at 75% gets
    // 0.88, 75% of its 1.17. What the floor protects stays protected
    // elsewhere: pane text under 12 real px is held by `--ui-text-floor`
    // and HUD text by `--pmd-hud-text-floor`, both in real px, and every
    // touch target by its own real-px floor. A reduction only ever ADDS
    // reflow room (fewer px of zoom per authored px). At 1x and above this
    // is the bare floor, so those properties are byte-identical to before.
    //
    // The CEILING is deliberately not re-applied out here: `scalePref` is
    // SC 1.4.4's resize control and must still reach 200% of the automatic
    // size on exactly the large monitors the ceiling engages on.
    const pref = clampUiScalePref(scalePref);
    const magnification = Math.max(automatic * pref, floor * Math.min(1, pref));
    // Design space's geometric half, derived — never floored a second time.
    const scale = magnification / UI_DESIGN_FONT_SCALE;

    return {
        '--ui-magnification': magnification.toString(),
        '--ui-scale': scale.toString(),
        '--ui-design-font-scale': UI_DESIGN_FONT_SCALE.toString(),
        // The design box is sized to the CONTAINER rather than pinned at
        // 1920x1080, so `right: 16px` lands on the real right edge instead
        // of the edge of a box that overflows the screen. On a 16:9
        // container at exactly the design size this is exactly 1920x1080;
        // above it, it is the geometric mean of the two (UI_OVERSIZE_TRACKING),
        // and below it the container's own shape.
        '--ui-box-w': `${containerWidth / scale}px`,
        '--ui-box-h': `${containerHeight / scale}px`,
        // Inside a zoomed pane vh/vw are multiplied by the zoom factor;
        // viewport-relative caps multiply by this to undo that.
        '--ui-dialog-zoom-inv': (1 / magnification).toString(),
        // What a pane's CHROME lengths multiply by (UI_CHROME_MAX_MAGNIFICATION):
        // 1 until the zoom passes the cap, then the cap over the zoom, so
        // chrome stops growing with the text.
        '--ui-pane-chrome': (
            Math.min(magnification, UI_CHROME_MAX_MAGNIFICATION) / magnification
        ).toString(),
    };
}
