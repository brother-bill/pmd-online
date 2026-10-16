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
