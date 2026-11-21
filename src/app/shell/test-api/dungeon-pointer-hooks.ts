import { tileToWorld } from '../../shared/config/dungeon-grid/dungeon.config';
import type { GridPosition } from '../../shared/types/grid';

/**
 * The maths behind `__pmdTestApi.dungeonTileClientPoint(x, y)` (#4540): where
 * on the PAGE a dungeon tile's centre is, so an e2e can put a real
 * `page.mouse` press on it and have it travel Phaser's own path back in
 * (window listener → `ScaleManager.transformX/Y` → `Camera.getWorldPoint` →
 * `worldToTile`).
 *
 * Two steps, each the inverse of what Phaser does on the way in:
 *
 * 1. world px → game px through the camera. `Camera.getWorldPoint` undoes
 *    `x + ox + (world - scrollX - ox) * zoom`, where `ox` is the camera's
 *    width times its origin (0.5: zoom pivots on the middle of the view).
 *    Read from scroll and zoom rather than `worldView`, which Phaser only
 *    refreshes in `preRender` and so lags a camera moved this frame.
 * 2. game px → client px through the canvas box. Phaser's input scales by
 *    `displayScale` = game size / the canvas's CSS box, so the way out is the
 *    canvas's `getBoundingClientRect()` over the game size.
 *
 * No rotation: the dungeon camera never rotates.
 */

/** The bits of a Phaser camera the projection reads. */
export interface PointerCamera {
    readonly x: number;
    readonly y: number;
    readonly width: number;
    readonly height: number;
    readonly scrollX: number;
    readonly scrollY: number;
    readonly zoom: number;
    readonly originX: number;
    readonly originY: number;
}

/** The canvas's CSS box in client px (`getBoundingClientRect()`). */
export interface CanvasClientBox {
    readonly left: number;
    readonly top: number;
    readonly width: number;
    readonly height: number;
}

/** The game's size in game px (`game.scale.width/height`: Phaser's base size). */
export interface GameSize {
    readonly width: number;
    readonly height: number;
}

/** A point in game (canvas) px, or in client px. */
export interface Point {
    readonly x: number;
    readonly y: number;
}

/** World px → game px through an unrotated camera. */
export function worldToGamePoint(world: Point, cam: PointerCamera): Point {
    const ox = cam.width * cam.originX;
    const oy = cam.height * cam.originY;
    return {
        x: cam.x + ox + (world.x - cam.scrollX - ox) * cam.zoom,
        y: cam.y + oy + (world.y - cam.scrollY - oy) * cam.zoom,
    };
}

/** Game px → client px through the canvas's CSS box. */
export function gameToClientPoint(game: Point, box: CanvasClientBox, size: GameSize): Point {
    return {
        x: box.left + (game.x * box.width) / size.width,
        y: box.top + (game.y * box.height) / size.height,
    };
}

/**
 * The client px of `tile`'s centre, or null when it would not land a press
 * on the dungeon: outside the camera's viewport (another camera, or nothing,
 * would take it), or the canvas has no size to scale through.
 */
export function tileClientPoint(
    tile: GridPosition,
    cam: PointerCamera,
    box: CanvasClientBox,
    size: GameSize,
): Point | null {
    if (!(size.width > 0 && size.height > 0 && box.width > 0 && box.height > 0 && cam.zoom > 0)) return null;
    const game = worldToGamePoint({ x: tileToWorld(tile.x), y: tileToWorld(tile.y) }, cam);
    if (game.x < cam.x || game.x >= cam.x + cam.width || game.y < cam.y || game.y >= cam.y + cam.height) return null;
    return gameToClientPoint(game, box, size);
}

/** What `__pmdTestApi.dungeonTileClientPoint(x, y)` answers. */
export interface DungeonTileClientPoint {
    /** Client px of the tile's centre: what `page.mouse.move/click` take. */
    readonly x: number;
    readonly y: number;
    /**
     * The tile has been explored (the minimap's `exploredTiles`). A click
     * walk crosses only explored tiles, so a probe picks its target with it.
     */
    readonly explored: boolean;
    /**
     * The canvas is the topmost element at that point, so a press there is
     * the canvas's (`isWalkPress`) rather than a HUD panel's.
     */
    readonly onCanvas: boolean;
}

/** What the hook reads off the live dungeon scene. */
export interface DungeonPointerScene {
    readonly cameras: { readonly main: PointerCamera };
    readonly game: {
        readonly canvas: HTMLCanvasElement;
        readonly scale: GameSize;
    };
}

/**
 * The hook over a live dungeon scene. The caller has already answered "is
 * there a floor, and is (x, y) on it"; this projects, and reads the page.
 */
export function readDungeonTileClientPoint(
    scene: DungeonPointerScene,
    tile: GridPosition,
    explored: boolean,
): DungeonTileClientPoint | null {
    const canvas = scene.game.canvas;
    const point = tileClientPoint(tile, scene.cameras.main, canvas.getBoundingClientRect(), scene.game.scale);
    if (!point) return null;
    const top = typeof document.elementFromPoint === 'function' ? document.elementFromPoint(point.x, point.y) : null;
    return { x: point.x, y: point.y, explored, onCanvas: top === canvas };
}
