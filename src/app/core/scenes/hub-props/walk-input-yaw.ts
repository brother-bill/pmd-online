/** A walker's input vector: x east, y DOWN the 2D map (plot-world px axes). */
export interface WalkInput {
    readonly x: number;
    readonly y: number;
}

/**
 * Turn a walker's key or stick vector for a 3D camera at azimuth `yaw`
 * (doc 77 §6, W1: camera-relative walking on the 3D camp).
 *
 * `yaw` is the camera's azimuth as `orbitPosition` reads it: radians round
 * from +z (south, down the map), with the lens at
 * `(sin yaw, cos yaw)` from its pivot on the ground. Up on the keys or the
 * stick then walks AWAY from the camera, `(-sin yaw, -cos yaw)` in map
 * axes, and right walks to the screen's right, `(cos yaw, -sin yaw)`. That
 * is a rotation of the map vector by `-yaw`, so it keeps every length: a
 * diagonal stays a diagonal's length and a half-tilt stays half speed.
 *
 * A yaw of 0 (2D, the 3D room, the camp's middle stop) and a non-finite
 * one return the input itself, bit for bit.
 */
export function turnWalkInput(input: WalkInput, yaw: number): WalkInput {
    if (yaw === 0 || !Number.isFinite(yaw)) return input;
    const cos = Math.cos(yaw);
    const sin = Math.sin(yaw);
    return {
        x: input.x * cos + input.y * sin,
        y: input.y * cos - input.x * sin,
    };
}
