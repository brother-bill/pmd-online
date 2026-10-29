/**
 * The Phaser game's internal width for a viewport (owner playtest
 * 2026-10-27, #3112: "the grey bars should be avoided if possible unless we
 * have no space").
 *
 * The game is 1080 tall on every screen — every scene lays itself out against
 * that height — and only its WIDTH follows the viewport, so Phaser FIT fills
 * the window with canvas instead of pillarboxing it in the host's #212121.
 * The camera just shows more world sideways; the DOM HUD sizes itself from
 * the container (`computeUiScaleVars`), so nothing here scales anything.
 *
 * - **Desktop** follows the window's own aspect. A window WIDER than 16:9
 *   (every maximised browser window, because of its toolbars) widens the
 *   game up to 22:9; past that there is genuinely no room and the side bars
 *   come back. A window TALLER than 16:9 keeps the 1920-wide game and its
 *   top/bottom bands, because a 1080-tall game cannot grow downwards.
 * - **Touch** reads the long side over the short one, so a phone held
 *   upright gets the same wide game as the phone turned on its side (the
 *   portrait layout pins that canvas to the top at full width, over the
 *   control deck).
 *
 * The result is even, and mirrored into `--pmd-game-aspect` by
 * `PhaserGameComponent` for the container CSS.
 */

/** The game's internal height, the same on every screen. */
export const GAME_HEIGHT = 1080;

/** The narrowest game: the 1920x1080 design canvas. */
export const MIN_GAME_ASPECT = 16 / 9;

/** The widest game; a wider viewport gets bars at the sides. */
export const MAX_GAME_ASPECT = 22 / 9;

/**
 * @param viewportWidth  the viewport's width, in CSS px
 * @param viewportHeight the viewport's height, in CSS px
 * @param touch          a touch device (`TouchDeviceService.isTouchDevice`):
 *                       the aspect is long side over short, either way up
 */
export function gameWidthForViewport(viewportWidth: number, viewportHeight: number, touch: boolean): number {
    const raw = touch
        ? Math.max(viewportWidth, viewportHeight) / Math.min(viewportWidth, viewportHeight)
        : viewportWidth / viewportHeight;
    // A zero-sized or not-yet-laid-out window gives NaN or Infinity; neither
    // is a shape, so it gets the design canvas.
    const aspect = Number.isFinite(raw) ? Math.min(Math.max(raw, MIN_GAME_ASPECT), MAX_GAME_ASPECT) : MIN_GAME_ASPECT;
    return Math.round((GAME_HEIGHT * aspect) / 2) * 2;
}
