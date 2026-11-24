/**
 * The per-model exceptions to the one fit rule (`furniture3dFit`,
 * `furniture-3d-fit.ts`), keyed by model id (`MODEL_REGISTRY`): the room
 * (`home3dStandModel`) and the yard (`camp3dStandYardModel`) read the same
 * row, so a model stands the same in either view. A model with no row takes
 * every default: no turn, the uniform fit, `FURNITURE_3D_FIT.maxStretch`,
 * anchored to any wall it touches, and fitted to its footprint in the yard.
 *
 * Deliberately free of three.js: the materials script and the specs read it.
 */

/**
 * Where a model stands in its footprint indoors (outdoors it is always
 * centered):
 *  - `wall`, the default: its box against each wall the footprint touches
 *    (the back wall, the left or the right side), centered along the rest;
 *  - `back`: against the back wall only, centered between the sides;
 *  - `center`: centered whatever it touches.
 */
export type Furniture3dAnchor = 'center' | 'wall' | 'back';

export interface Furniture3dFitRow {
    /**
     * The turn (radians about +y) that brings the file's front to face the
     * room (+z, the camera) at rot 0. Absent: it faces +z already, or is round.
     */
    readonly yaw?: number;
    /** A multiplier on the fitted uniform scale: below 1 for a model that should not fill its footprint. Absent: 1. */
    readonly scale?: number;
    /** This model's own cap on the per-axis stretch (`FURNITURE_3D_FIT.maxStretch`); 1 turns it off. */
    readonly stretch?: number;
    /** Where it stands in its footprint indoors (`Furniture3dAnchor`). Absent: `wall`. */
    readonly anchor?: Furniture3dAnchor;
    /**
     * The yard stands it at its registry size (`ModelRow.scale`, `yOffset`)
     * instead of fitting it to its footprint: a model whose size is tuned
     * against its neighbors.
     */
    readonly ownSize?: true;
}

export const FURNITURE_3D_FIT_ROWS: Readonly<Partial<Record<string, Furniture3dFitRow>>> = {
    // The room's Tripo pieces (2026-11-04) were generated facing +x, so a
    // bookshelf stood side-on and the bed lay across its 2x3 footprint; a
    // quarter turn puts the headboard and the shelves' face against the back
    // wall, as the 2D sprites have them.
    bed: { yaw: -Math.PI / 2 },
    table: { yaw: -Math.PI / 2 },
    chair_wood: { yaw: -Math.PI / 2 },
    lamp: { yaw: -Math.PI / 2 },
    bookshelf: { yaw: -Math.PI / 2 },
    // One panel: a post at each end and two rails. Its registry size puts
    // its posts one cell apart, so a row's panels share the post between
    // them (`MODEL_REGISTRY.fence`); fitted to a cell, each panel would
    // stand its own posts beside its neighbor's.
    fence: { ownSize: true },
};

/** A model's row (`FURNITURE_3D_FIT_ROWS`), empty for one with none. */
export function furniture3dFitRow(modelId: string): Furniture3dFitRow {
    return FURNITURE_3D_FIT_ROWS[modelId] ?? {};
}
