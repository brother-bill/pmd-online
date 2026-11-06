import type { Direction8 } from './dungeon-player/pmd-animation-driver';
import { angleToDir8 } from './grid-util';

/**
 * Headings (doc 73 §2.2): degrees clockwise seen from above, `[0, 360)`, 0
 * facing down (south, toward the camera), the authored front of every piece
 * and the `down` sprite row. So a placement's `rot` quarter-turns is heading
 * `rot × 90`, and presence's `hd` and a placement's `heading` mean the same.
 *
 * | `Direction8` | heading |
 * |---|---|
 * | `down` | 0 |
 * | `down-left` | 45 |
 * | `left` | 90 |
 * | `up-left` | 135 |
 * | `up` | 180 |
 * | `up-right` | 225 |
 * | `right` | 270 |
 * | `down-right` | 315 |
 */
export const DIR8_HEADINGS: Readonly<Record<Direction8, number>> = {
    down: 0,
    'down-left': 45,
    left: 90,
    'up-left': 135,
    up: 180,
    'up-right': 225,
    right: 270,
    'down-right': 315,
};

/** Any finite angle in degrees, wrapped into `[0, 360)`. */
export function normalizeHeading(degrees: number): number {
    const wrapped = degrees % 360;
    // `+ 0` turns the -0 of a negative multiple of 360 into 0.
    return (wrapped < 0 ? wrapped + 360 : wrapped) + 0;
}

/** A heading on the wire's 1° quantum (doc 73 §3), wrapped, so 359.6 is 0, never 360. */
export function quantizeHeading(degrees: number): number {
    return normalizeHeading(Math.round(degrees));
}

/**
 * The heading of a screen-space velocity (y grows down):
 * `(atan2(vy, vx)·180/π − 90) mod 360`. `null` when standing still, which
 * has no heading: the caller keeps the one it had.
 */
export function headingFromVelocity(vx: number, vy: number): number | null {
    if (vx === 0 && vy === 0) return null;
    return normalizeHeading((Math.atan2(vy, vx) * 180) / Math.PI - 90);
}

/**
 * The 8-way facing 2D draws for a heading: `grid-util.ts`'s octant rule on
 * `(heading + 90)°`, so a boundary rounds the way the walker's own facing
 * (`angleToDir8(atan2(vy, vx))`) does.
 */
export function headingToDir8(heading: number): Direction8 {
    return angleToDir8(((heading + 90) * Math.PI) / 180);
}

/** A wire string that names a `Direction8` (presence's `dir` is a bare string). */
export function isDirection8(value: string): value is Direction8 {
    return Object.prototype.hasOwnProperty.call(DIR8_HEADINGS, value);
}

/** The heading a `Direction8` names (the table above). */
export function dir8ToHeading(dir: Direction8): number {
    return DIR8_HEADINGS[dir];
}

/** The nearest quarter-turn, the `rot` a placement still writes: `round(heading / 90) mod 4`. */
export function headingToQuarterTurn(heading: number): 0 | 1 | 2 | 3 {
    return (((Math.round(heading / 90) % 4) + 4) % 4) as 0 | 1 | 2 | 3;
}
