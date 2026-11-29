import { angleToDir8, dirToDelta } from '../../../../shared/lib/grid/grid-util';
import type { Direction8 } from '../../../../shared/types/grid';

/**
 * Which way a particle sheet's art points, and how one is turned to face a
 * direction (owner playtest 2026-11-29: Hydro Pump "doesn't animate
 * correctly from the pokemon its coming from / direction wise").
 *
 * The particle dump is PMDO's, and a sheet's key suffix is PMDO's
 * `RotateType`, which says how its rows cover the eight directions:
 *
 * | suffix | rows | to face `dir` |
 * |---|---|---|
 * | `.None`, `.<n>` | one | drawn as it is, any direction |
 * | `.Dir1` | one, pointing down | that row, rotated from down onto `dir` |
 * | `.Dir2` | down, down-left | down rotated for a cardinal, down-left rotated for a diagonal |
 * | `.Dir5` | down … up, the left half | the row; the right half is the left row mirrored |
 * | `.Dir8` | all eight | the row for `dir` |
 * | `.Flip` | one | mirrored for the right half, as `.Dir5` |
 *
 * Before this the loader asked for the row NAMED `dir` and fell back to
 * the sheet's first row, so a `.Dir5` sheet facing right played its DOWN
 * row, a `.Dir1` sheet was never rotated at all, and a targeted projectile
 * (which carried no direction) played every sheet's down row.
 *
 * Phaser's rotation, like PMDO's, turns clockwise on screen (y grows
 * down), so the art's own down (+Y) lands on `dir` at
 * `atan2(dy, dx) - π/2`, the rule `beam-layout.ts` uses for beams.
 */
export type ParticleRotateType = 'none' | 'dir1' | 'dir2' | 'dir5' | 'dir8' | 'flip';

/** How one particle is drawn to face a direction. */
export interface ParticleOrientation {
    /** The row (a `row_directions` name) to play. */
    row: Direction8;
    /** Mirrored left to right. */
    flipX: boolean;
    /** Sprite rotation, radians, clockwise on screen; 0 for a sheet that is not rotated. */
    rotation: number;
}

const SUFFIX_TYPES: Readonly<Record<string, ParticleRotateType>> = {
    Dir1: 'dir1',
    Dir2: 'dir2',
    Dir5: 'dir5',
    Dir8: 'dir8',
    Flip: 'flip',
};

/** A sheet's `RotateType`, read off its manifest key (`Ice_Shard.Dir8` → `dir8`). */
export function particleRotateType(sheetKey: string): ParticleRotateType {
    const dot = sheetKey.lastIndexOf('.');
    if (dot < 0) return 'none';
    return SUFFIX_TYPES[sheetKey.slice(dot + 1)] ?? 'none';
}

/** The eight facings, as PMDO numbers them: down, then counter-clockwise on screen. */
const PMDO_DIRS = [
    'down',
    'down-left',
    'left',
    'up-left',
    'up',
    'up-right',
    'right',
    'down-right',
] as const satisfies readonly Direction8[];

/** Is `value` one of the eight facings? (A loader's `dir` is an untyped string.) */
export function isDirection8(value: unknown): value is Direction8 {
    return typeof value === 'string' && (PMDO_DIRS as readonly string[]).includes(value);
}

/** The screen angle of a facing, radians (`atan2` of its delta: right is 0, down is π/2). */
export function directionAngle(dir: Direction8): number {
    const delta = dirToDelta(dir);
    return Math.atan2(delta.y, delta.x);
}

/** An angle folded into (-π, π], so a rotation reads as the short way round. */
function normalizeAngle(radians: number): number {
    let a = radians % (2 * Math.PI);
    if (a <= -Math.PI) a += 2 * Math.PI;
    if (a > Math.PI) a -= 2 * Math.PI;
    // -0 and 0 are the same turn; keep the table readable.
    return Object.is(a, -0) ? 0 : a;
}

/** The rotation that turns art pointing along `artDir` onto `dir`. */
function turn(artDir: Direction8, dir: Direction8): number {
    return normalizeAngle(directionAngle(dir) - directionAngle(artDir));
}

/** Whether `dir` is one of the four diagonals. */
function isDiagonal(dir: Direction8): boolean {
    const delta = dirToDelta(dir);
    return delta.x !== 0 && delta.y !== 0;
}

/** The left-half facing a right-half one mirrors (`up-right` → `up-left`); the rest are their own. */
function mirrorLeft(dir: Direction8): { row: Direction8; flipX: boolean } {
    const index = PMDO_DIRS.indexOf(dir);
    return index <= 4 ? { row: dir, flipX: false } : { row: PMDO_DIRS[8 - index], flipX: true };
}

/**
 * How a sheet with key `sheetKey` faces `dir`: which row, mirrored or not,
 * and turned by how much. Pure, so the eight facings of every rotate type
 * are a table in the spec.
 */
export function particleOrientation(sheetKey: string, dir: Direction8): ParticleOrientation {
    switch (particleRotateType(sheetKey)) {
        case 'dir1':
            return { row: 'down', flipX: false, rotation: turn('down', dir) };
        case 'dir2':
            return isDiagonal(dir)
                ? { row: 'down-left', flipX: false, rotation: turn('down-left', dir) }
                : { row: 'down', flipX: false, rotation: turn('down', dir) };
        case 'dir5':
            return { ...mirrorLeft(dir), rotation: 0 };
        case 'dir8':
            return { row: dir, flipX: false, rotation: 0 };
        case 'flip':
            return { row: 'down', flipX: mirrorLeft(dir).flipX, rotation: 0 };
        default:
            return { row: 'down', flipX: false, rotation: 0 };
    }
}

/**
 * The facing of a shot from one world point to another, snapped to the
 * nearest of the eight (`angleToDir8`), or null when the two are the same
 * point and there is no line to face along.
 */
export function travelDirection(fromX: number, fromY: number, toX: number, toY: number): Direction8 | null {
    const dx = toX - fromX;
    const dy = toY - fromY;
    if (!Number.isFinite(dx) || !Number.isFinite(dy) || (dx === 0 && dy === 0)) return null;
    return angleToDir8(Math.atan2(dy, dx));
}

/**
 * Where the drawn art points once oriented, as a screen angle: the row's
 * own heading, mirrored left to right if flipped (θ → π − θ), then turned
 * by the rotation. Phaser flips in the sprite's own space before it
 * rotates, so this is the order.
 */
export function orientedHeading(o: ParticleOrientation): number {
    const row = directionAngle(o.row);
    return (o.flipX ? Math.PI - row : row) + o.rotation;
}
