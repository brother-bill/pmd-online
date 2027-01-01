/** A box: x, y, width and height (a camera's world view, its viewport, a client rect). */
export interface Box2d {
    readonly x: number;
    readonly y: number;
    readonly width: number;
    readonly height: number;
}

/** A box in a scene's world, or on the page: its edges. */
export interface Edges2d {
    readonly left: number;
    readonly top: number;
    readonly right: number;
    readonly bottom: number;
}

/**
 * A box in a scene's world to CLIENT px, edge by edge: the camera's world
 * view maps onto its viewport (game px), and the game's size onto the
 * canvas's on-page box, whatever the scale mode and the render scale made of
 * it. The player card stands beside a ghost by it.
 *
 * A box partly off camera keeps its edges past the canvas (the card clamps
 * itself inside the page); null when none of it is on camera, or any box is
 * empty.
 */
export function worldBoxToClient(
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
