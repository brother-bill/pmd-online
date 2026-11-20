/** A box: x, y, width and height (a camera's world view, its viewport, a client rect). */
export interface Box2d {
    readonly x: number;
    readonly y: number;
    readonly width: number;
    readonly height: number;
}

/**
 * A point in the 2D room's world to CLIENT px (#4474 part 3): where the
 * piece toolbar stands over the 2D room, the way the 3D views project the
 * piece's top. The camera's world view maps onto its viewport (game px),
 * and the game's size onto the canvas's on-page box, whatever the scale
 * mode and the render scale made of it.
 *
 * Null when the point is outside what the camera shows, or any box is
 * empty: a bar for a piece off screen would be clamped somewhere it is not.
 */
export function roomPointToClient(
    world: { readonly x: number; readonly y: number },
    view: Box2d,
    viewport: Box2d,
    game: { readonly width: number; readonly height: number },
    canvas: Box2d,
): { x: number; y: number } | null {
    if (view.width <= 0 || view.height <= 0 || game.width <= 0 || game.height <= 0 || canvas.width <= 0 || canvas.height <= 0) {
        return null;
    }
    const fx = (world.x - view.x) / view.width;
    const fy = (world.y - view.y) / view.height;
    if (fx < 0 || fx > 1 || fy < 0 || fy > 1) return null;
    const gx = viewport.x + fx * viewport.width;
    const gy = viewport.y + fy * viewport.height;
    return {
        x: Math.round(canvas.x + (gx * canvas.width) / game.width),
        y: Math.round(canvas.y + (gy * canvas.height) / game.height),
    };
}
