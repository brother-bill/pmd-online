import { gameToClientPoint, worldToGamePoint, type DungeonPointerScene, type Point } from './dungeon-pointer-hooks';

/**
 * Two test-API reads for the movement parity e2e (owner 2026-11-26: "it
 * would be nice if movement controls are the same in the hub world and in
 * the cafe and dance stadium"), kept beside the dungeon's pointer maths they
 * share.
 *
 * - `walkerPace()`: how fast the live scene's walker is going, in units two
 *   scenes can be compared in. World px are not: the square draws its walker
 *   at ×1 under a zoom-3 camera, the Stadium at ×3 under zoom 1. Body widths
 *   a second (the pace over the Arcade feet box's width, which scales with
 *   the sprite) are.
 * - `worldClientPoint(x, y)`: where on the PAGE a world point of the live
 *   scene is, through its main camera and the canvas box, so a spec can put
 *   a real `page.mouse` press or touch on it.
 */

/** The bits of a walker `walkerPace` reads (`HubWorldPlayer`). */
export interface PacedWalker {
    readonly pacePxPerSecond?: number;
    readonly running?: boolean;
    readonly sprite?: { readonly isDestroyed?: boolean; readonly body?: { readonly width: number } | null };
}

/** What `__pmdTestApi.walkerPace()` answers. */
export interface WalkerPace {
    /** World px a second, as this frame's velocity was set (`HubWorldPlayer.pacePxPerSecond`). */
    readonly pxPerSecond: number;
    /** Sprint held while walking. */
    readonly running: boolean;
    /** The feet box's width in world px: 16 at ×1, 48 in the Stadium. */
    readonly bodyWidthPx: number;
    /** The scene-free measure: the pace in body widths a second. */
    readonly bodyWidthsPerSecond: number;
    /** The main camera's zoom, for the canvas px a second (`pxPerSecond × zoom`). */
    readonly cameraZoom: number;
}

export function readWalkerPace(walker: PacedWalker | undefined, cameraZoom: number): WalkerPace | null {
    const body = walker?.sprite?.isDestroyed ? null : walker?.sprite?.body;
    if (!walker || !body || !(body.width > 0)) return null;
    const pxPerSecond = walker.pacePxPerSecond ?? 0;
    return {
        pxPerSecond,
        running: !!walker.running,
        bodyWidthPx: body.width,
        bodyWidthsPerSecond: pxPerSecond / body.width,
        cameraZoom,
    };
}

/** What `__pmdTestApi.worldClientPoint(x, y)` answers. */
export interface WorldClientPoint extends Point {
    /** The canvas is the topmost element there, so a press is the canvas's (`isWalkPress`). */
    readonly onCanvas: boolean;
}

/** Client px of a world point on the live scene's main camera, or null off its viewport. */
export function readWorldClientPoint(scene: DungeonPointerScene, world: Point): WorldClientPoint | null {
    const cam = scene.cameras.main;
    const canvas = scene.game.canvas;
    const box = canvas.getBoundingClientRect();
    const size = scene.game.scale;
    if (!(size.width > 0 && size.height > 0 && box.width > 0 && box.height > 0 && cam.zoom > 0)) return null;
    const game = worldToGamePoint(world, cam);
    if (game.x < cam.x || game.x >= cam.x + cam.width || game.y < cam.y || game.y >= cam.y + cam.height) return null;
    const point = gameToClientPoint(game, box, size);
    const top = typeof document.elementFromPoint === 'function' ? document.elementFromPoint(point.x, point.y) : null;
    return { x: point.x, y: point.y, onCanvas: top === canvas };
}
