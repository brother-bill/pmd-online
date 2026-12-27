import { Scenes } from '../../../shared/enums/scenes';
import { UI_PHONE_MAX_SHORT_SIDE_PX } from '../../../shared/config/ui-scale.config';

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
 *
 * **The portrait fill** is the one exception (#1341's review: the café on an
 * upright phone drew in the top quarter of the screen over an empty band of
 * deck). A scene in `PORTRAIT_FILL_SCENES` gets, on an upright touch screen,
 * the whole of the screen the deck does not need: the deck shrinks to its
 * controls, the canvas box takes the rest, and the game's width follows that
 * box (`gameWidthForBox`), so the game is NARROWER than 16:9 there. Only a
 * scene that lays itself out against its own camera and draws nothing at a
 * fixed screen x may join: the café does (`room/cafe-camera.ts`), and so do
 * the town's three maps (polish pass 2026-11-22: the square on a phone held
 * upright was a 390x180 strip over an empty band of deck). They are
 * `DistrictScene`s, whose follow camera centers on the walker in whatever
 * box it is given and whose screen-fixed washes size themselves from the
 * camera, so an upright phone sees a portrait slice of the map around the
 * player. Their tiles come out larger than on the same phone turned on its
 * side wherever the box is taller than the phone is wide (390x844: a 495 px
 * box against a 390 px landscape screen).
 *
 * A dungeon floor on a phone held upright is sized to its box the same way,
 * but its zoom follows the shape, so that it shows no more of the floor than
 * the phone does on its side (`touch-device/upright-layout.ts`).
 *
 * **The narrow window** (`NARROW_PORTRAIT_QUERY`): a browser window held
 * upright and no wider than a phone, with no touch screen behind it (a
 * desktop browser squeezed to 390x844, or a capture of one, which is what
 * the 2026-11-22 report was: the 16:9 game centered in a 390x219 strip with
 * black above and below). There is no deck to keep room for, so a portrait
 * fill scene's box is the whole window. A desktop window wider than a phone
 * keeps everything above unchanged.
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

/**
 * The scenes that fill an upright touch screen above the deck, and a narrow
 * upright window (the portrait fill, above): the café, the square and the
 * two districts either side of it.
 */
export const PORTRAIT_FILL_SCENES: ReadonlySet<string> = new Set<string>([
    Scenes.Restaurant,
    Scenes.HubWorld,
    Scenes.DistrictNorth,
    Scenes.DistrictSouth,
]);

/**
 * A window held upright and no wider than a phone's short side
 * (`UI_PHONE_MAX_SHORT_SIDE_PX`, 500): the narrow window, above. Without a
 * touch screen (the touch query owns that case and keeps room for the deck),
 * a portrait fill scene's canvas box is the whole window.
 */
export const NARROW_PORTRAIT_QUERY = `(orientation: portrait) and (max-width: ${UI_PHONE_MAX_SHORT_SIDE_PX}px)`;

/**
 * The narrowest game the portrait fill draws: 9:20, the shape of the
 * tallest phones in use (a 390x844 screen is 9:19.5), so a phone-shaped
 * window fills top to bottom. A box taller than that keeps it and centers.
 */
export const MIN_FILL_ASPECT = 9 / 20;

/**
 * The game's internal width for a canvas box of this size (the portrait
 * fill): the box's own aspect, from `MIN_FILL_ASPECT` up to
 * `MAX_GAME_ASPECT`, even. A box not laid out yet gets the design canvas.
 */
export function gameWidthForBox(boxWidth: number, boxHeight: number): number {
    const raw = boxWidth / boxHeight;
    const aspect = Number.isFinite(raw) && raw > 0 ? Math.min(Math.max(raw, MIN_FILL_ASPECT), MAX_GAME_ASPECT) : MIN_GAME_ASPECT;
    return Math.round((GAME_HEIGHT * aspect) / 2) * 2;
}
