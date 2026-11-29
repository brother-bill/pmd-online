/**
 * Which way a piece faces on the plan: the way its FRONT points, seen from
 * above with the camera at the bottom (owner playtest 2026-11-29: the
 * rocking horse faced right in 3D and up in 2D at the same rotation).
 *
 * `S` is down the screen, toward the camera (the front-on picture), `N` up
 * it and away, `E` to the right and `W` to the left. A quarter-turn
 * (`PlacedItem.rot`) turns a piece CLOCKWISE on the plan in both views,
 * S → W → N → E: the 3D view's `headingYaw`, and the 2D box view's turned
 * top (`composeBoxView`), already did. A turnaround strip's frames are each
 * declared with the way the piece faces in them (`FurnitureDef.turnaround`),
 * and the strip view a rotation draws is the one facing where the 3D model
 * faces (`turnaroundFrame`).
 *
 * Pure and free of the registry, so the projection audit's script can read it.
 */
export type Compass = 'S' | 'E' | 'N' | 'W';

/** The four ways, in the order a quarter-turn steps through them. */
export const COMPASS_CLOCKWISE: readonly Compass[] = ['S', 'W', 'N', 'E'];

/** `dir` turned clockwise on the plan by `quarters` quarter-turns (any whole number, negative included). */
export function turnClockwise(dir: Compass, quarters: number): Compass {
    const at = COMPASS_CLOCKWISE.indexOf(dir);
    return COMPASS_CLOCKWISE[(((at + quarters) % 4) + 4) % 4];
}

/** How many clockwise quarter-turns take `from` to `to` (0–3). */
export function quartersBetween(from: Compass, to: Compass): number {
    return (((COMPASS_CLOCKWISE.indexOf(to) - COMPASS_CLOCKWISE.indexOf(from)) % 4) + 4) % 4;
}

/** What a mirrored picture faces: left and right swap, front and back stay. */
export function mirrorCompass(dir: Compass): Compass {
    return dir === 'E' ? 'W' : dir === 'W' ? 'E' : dir;
}
