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

/** A box in the 2D room's world, or on the page: its edges. */
export interface Edges2d {
    readonly left: number;
    readonly top: number;
    readonly right: number;
    readonly bottom: number;
}

/**
 * A box in the 2D room's world to CLIENT px: the piece toolbar's anchor
 * over the 2D room, the piece's (the cursor's outline and its label) whole
 * box, as the 3D views publish the piece's projected box, so the bar
 * centres on it, stands above its top and flips below its base. The same
 * mapping as `roomPointToClient`, edge by edge.
 *
 * A box partly off camera keeps its edges past the canvas (the bar clamps
 * itself inside its box); null when none of it is on camera, or any box is
 * empty.
 */
export function roomBoxToClient(
    world: Edges2d,
    view: Box2d,
    viewport: Box2d,
    game: { readonly width: number; readonly height: number },
    canvas: Box2d,
): Edges2d | null {
    if (view.width <= 0 || view.height <= 0 || game.width <= 0 || game.height <= 0 || canvas.width <= 0 || canvas.height <= 0) {
        return null;
    }
    if (world.right < view.x || world.left > view.x + view.width || world.bottom < view.y || world.top > view.y + view.height) {
        return null;
    }
    const x = (wx: number) =>
        Math.round(canvas.x + ((viewport.x + ((wx - view.x) / view.width) * viewport.width) * canvas.width) / game.width);
    const y = (wy: number) =>
        Math.round(canvas.y + ((viewport.y + ((wy - view.y) / view.height) * viewport.height) * canvas.height) / game.height);
    return { left: x(world.left), top: y(world.top), right: x(world.right), bottom: y(world.bottom) };
}
