/**
 * Spatial (directional) navigation over points laid out freely in 2D — the
 * world map's nodes, where "next along the road" can point any way on
 * screen (owner, 2026-10-05: on the top row the road runs right-to-left, so
 * Right moved the cursor left).
 *
 * The usual spatial-nav metric: a candidate must lie inside a cone around
 * the pressed direction, and the nearest wins, with distance off the axis
 * costing extra so a node straight ahead beats a nearer one far to the side.
 */

export type NavDirection = 'up' | 'down' | 'left' | 'right';

export interface NavPoint {
    readonly x: number;
    readonly y: number;
}

/** Unit vectors in SCREEN space: y grows downward. */
const NAV_VECTORS: Readonly<Record<NavDirection, readonly [number, number]>> = {
    up: [0, -1],
    down: [0, 1],
    left: [-1, 0],
    right: [1, 0],
};

/**
 * Half-angle of the cone, in degrees. 60 lets a diagonal step (the map's
 * roads climb at 30–45°) answer the arrow it leans toward. A node near the
 * edge answers both arrows it sits between — from the Hometown Wilds the
 * Sealed Coast is Right AND (59.5° off) Down, the only thing below them.
 */
export const NAV_CONE_HALF_ANGLE_DEG = 60;

/**
 * What one px off the axis costs, on top of the straight-line distance.
 * 1 keeps both rows of the map walking along their road (the Sealed Coast's
 * Left is the Hometown Wilds, not the Raid's star further along the shore);
 * 2 already pulls the Coast's Left past the Wilds to the Raid.
 */
export const NAV_OFF_AXIS_WEIGHT = 1;

/**
 * The index of the best point from `points[from]` in `dir`, or `null` when
 * nothing lies inside the cone — the cursor stays put, it never wraps.
 *
 * A tie goes to the EARLIER index, so the answer never depends on anything
 * but the list's own order.
 */
export function nearestInDirection(
    points: readonly NavPoint[],
    from: number,
    dir: NavDirection,
): number | null {
    const origin = points[from];
    if (!origin) return null;
    const [ux, uy] = NAV_VECTORS[dir];
    const coneSlope = Math.tan((NAV_CONE_HALF_ANGLE_DEG * Math.PI) / 180);
    let best: number | null = null;
    let bestScore = Infinity;
    for (let i = 0; i < points.length; i++) {
        if (i === from) continue;
        const dx = points[i].x - origin.x;
        const dy = points[i].y - origin.y;
        const along = dx * ux + dy * uy;
        if (along <= 0) continue;
        const across = Math.abs(dx * uy - dy * ux);
        // A small tolerance, so a point exactly ON the cone's edge is in
        // whatever tan() rounds to.
        if (across > along * coneSlope + 1e-9) continue;
        const score = Math.hypot(dx, dy) + NAV_OFF_AXIS_WEIGHT * across;
        if (score < bestScore) {
            best = i;
            bestScore = score;
        }
    }
    return best;
}
