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
 * `--ui-dialog-zoom-inv` exists to undo — see the note on it below.
 *
 * Note the third context, deliberately outside this model: screen-space
 * siblings of the overlay that are NOT in a pane (`app-chat-widget`,
 * `app-dungeon-move-wheel` in phaser-game.component.html). They have no
 * geometric scale at all and size themselves with viewport-relative clamps
 * instead. `--ui-font-scale` resolves to the `:root` 1 there, which is
 * correct for them: they are authored in real pixels.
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
 */
export const MIN_UI_MAGNIFICATION = 1.3;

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
 */
export function computeUiScaleVars(
    containerWidth: number,
    containerHeight: number,
): Record<UiScaleVarName, string> {
    // Fit the 1920x1080 design canvas into the container; the smaller factor
    // is the one that keeps the overlay from overflowing.
    const fitScale = Math.min(
        containerWidth / UI_DESIGN_WIDTH,
        containerHeight / UI_DESIGN_HEIGHT,
    );
    // THE source of truth. Floored once, here, in magnification terms.
    const magnification = Math.max(fitScale * UI_DESIGN_FONT_SCALE, MIN_UI_MAGNIFICATION);
    // Design space's geometric half, derived — never floored a second time.
    const scale = magnification / UI_DESIGN_FONT_SCALE;

    return {
        '--ui-magnification': magnification.toString(),
        '--ui-scale': scale.toString(),
        '--ui-design-font-scale': UI_DESIGN_FONT_SCALE.toString(),
        // The design box is sized to the CONTAINER rather than pinned at
        // 1920x1080, so `right: 16px` lands on the real right edge instead
        // of the edge of a box that overflows the screen. Where the fit
        // scale already wins (every desktop, any 16:9 container) this is
        // exactly 1920x1080.
        '--ui-box-w': `${containerWidth / scale}px`,
        '--ui-box-h': `${containerHeight / scale}px`,
        // Inside a zoomed pane vh/vw are multiplied by the zoom factor;
        // viewport-relative caps multiply by this to undo that.
        '--ui-dialog-zoom-inv': (1 / magnification).toString(),
    };
}
