import { normalizeHeading } from '../../../features/dungeon/lib/heading';

/**
 * A room laid out as a grid, in 3D (doc 48 §"Room"). Three-free, so the
 * mapping is plain numbers a spec can pin, and a view can ask "where on the
 * grid is this point?" without a renderer.
 *
 * The grid lies on the ground plane (y = 0), centred on the world origin:
 * column 0 is at -x, row 0 at -z, and one cell is `cellWorld` world units on
 * a side. Grid coordinates are fractional — a cell's centre is
 * (column + 0.5, row + 0.5) — so a position between cells (a chef mid-step)
 * maps as directly as a cell does. Cells are numbered row-major,
 * `row * w + column`, as `KitchenGrid` and the 2D maps number them.
 */
export interface WorldGrid {
    /** Columns. */
    readonly w: number;
    /** Rows. */
    readonly h: number;
    /** One cell's side, world units. */
    readonly cellWorld: number;
}

/** A point on the ground plane. */
export interface GroundPoint {
    readonly x: number;
    readonly z: number;
}

/** A fractional grid position: columns and rows from the grid's corner. */
export interface GridPoint {
    readonly col: number;
    readonly row: number;
}

/** Grid coordinates (fractional) → the ground point they sit on. */
export function gridToWorld(grid: WorldGrid, col: number, row: number): GroundPoint {
    return {
        x: (col - grid.w / 2) * grid.cellWorld,
        z: (row - grid.h / 2) * grid.cellWorld,
    };
}

/** A ground point → fractional grid coordinates; the inverse of `gridToWorld`. */
export function worldToGrid(grid: WorldGrid, x: number, z: number): GridPoint {
    return {
        col: x / grid.cellWorld + grid.w / 2,
        row: z / grid.cellWorld + grid.h / 2,
    };
}

/**
 * A heading (doc 73 §2.2: degrees clockwise seen from above, 0 the authored
 * front, facing +z) as the cosine and sine that turn a point on the plan.
 * A quarter-turn is EXACT — 0s and 1s, never `Math.cos(π/2)`'s 6e-17 — so a
 * layout on quarter-turns lands on the very numbers it did when every turn
 * was a loop of `[x, z] = [-z, x]`.
 */
export function headingTurn(heading: number): { readonly cos: number; readonly sin: number } {
    const turned = normalizeHeading(heading);
    if (turned % 90 === 0) return QUARTER_TURNS[turned / 90];
    const radians = (turned * Math.PI) / 180;
    return { cos: Math.cos(radians), sin: Math.sin(radians) };
}

const QUARTER_TURNS: readonly { readonly cos: number; readonly sin: number }[] = [
    { cos: 1, sin: 0 },
    { cos: 0, sin: 1 },
    { cos: -1, sin: 0 },
    { cos: 0, sin: -1 },
];

/**
 * A point on the plan (x right, z towards the camera) turned `heading`
 * clockwise about the origin: a quarter takes the front (+z) to face -x.
 * Never -0, so a spec can compare corners exactly.
 */
export function turnOnPlan(x: number, z: number, heading: number): GroundPoint {
    const { cos, sin } = headingTurn(heading);
    return { x: x * cos - z * sin + 0, z: x * sin + z * cos + 0 };
}

/**
 * The `rotation.y` that turns an object `heading` clockwise on the plan:
 * `-heading` in radians, since three.js turns counter-clockwise seen from
 * above. A quarter-turn is `-rot · π/2` to the bit, as it always was.
 */
export function headingYaw(heading: number): number {
    const turned = normalizeHeading(heading);
    return turned % 90 === 0 ? -(turned / 90) * (Math.PI / 2) : -(turned * Math.PI) / 180;
}
