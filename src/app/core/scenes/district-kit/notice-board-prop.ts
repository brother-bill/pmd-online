import type Phaser from 'phaser';
import { ambientPropDepth } from '../hub-props/hub-ambient-props';
import type { MapPoint } from './district-map';

/**
 * A notice board standing on an outdoor map (W1; doc 68 §5, "a board with
 * that region's notices"). The square's bulletin board was the first, and a
 * region map's board is the same prop: one sheet, loaded the same way and
 * stood the same way.
 *
 * Three numbers, and each of them is read off the sheet rather than guessed:
 *
 * - `Mission_Board.None` is a 72² frame holding art that runs x 4…67 and
 *   y 3…53. PMDO pads its object frames, the way `Fence.Flip` holds a
 *   one-cell post in a 48² frame (doc 31 §2.3's first idea). So the sprite
 *   is FEET-anchored at the art's own feet (`NOTICE_BOARD_FEET`, row 54 of
 *   72) and not at the frame's bottom edge, which would hang the whole board
 *   19px in the air above the spot the prompt measures.
 * - `NOTICE_BOARD_PX` scales the 72² frame so the visible board is ~36×28
 *   world px, a shade over two tiles, which is what the square's painting
 *   draws its own stalls and signposts at. At native size it is 64 wide and
 *   swamps a crossroads.
 * - it draws in the ambient band by its row, so the leader walks BEHIND the
 *   board when they are north of it and in front when they are south, the
 *   same rule every flower bed is on (`ambientPropDepth`).
 *
 * The map's station point is where the board stands, so the walk-up prompt,
 * which measures that point, names the prop.
 */

/** The board's `objects/` sheet: texture key and file stem. */
export const NOTICE_BOARD_KEY = 'Mission_Board.None';
/** Where the art's feet are in its 72² frame, as a fraction (row 54 of 72). */
export const NOTICE_BOARD_FEET = 54 / 72;
/** Frame size on screen: a visible board of ~36×28 world px. */
export const NOTICE_BOARD_PX = 40;

/** What loading the board needs: the scene's loader and the asset URL of an `objects/` file. */
export interface NoticeBoardLoad {
    readonly load: Pick<Phaser.Loader.LoaderPlugin, 'image'>;
    assetUrl(path: string): string;
}

/** Queue the board's sheet in a scene's `preload`. */
export function preloadNoticeBoard({ load, assetUrl }: NoticeBoardLoad): void {
    load.image(NOTICE_BOARD_KEY, assetUrl(`objects/${NOTICE_BOARD_KEY}.png`));
}

/** The parts of a scene the board is stood in. */
export type NoticeBoardScene = Pick<Phaser.Scene, 'add' | 'textures'>;

/**
 * Stand the board at `point`, its feet on the point, sorted by its row. Null
 * when the sheet never loaded (a 404, an offline CDN): the station still
 * works, there is just no prop on it. Lighting is the caller's, since only a
 * scene with a lighting rig knows how to register art with it.
 */
export function mountNoticeBoard(scene: NoticeBoardScene, point: MapPoint): Phaser.GameObjects.Image | null {
    if (!scene.textures.exists(NOTICE_BOARD_KEY)) return null;
    return scene.add
        .image(point.x, point.y, NOTICE_BOARD_KEY)
        .setOrigin(0.5, NOTICE_BOARD_FEET)
        .setDisplaySize(NOTICE_BOARD_PX, NOTICE_BOARD_PX)
        .setDepth(ambientPropDepth(point.y));
}
