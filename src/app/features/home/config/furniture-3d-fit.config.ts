import { isArtPreview } from '../../../shared/lib/graphics/art-preview';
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
     * The turn (radians about +y, three.js's sense) that brings the file's
     * front (`FURNITURE_MODEL_FRONTS`) round to the way the piece's rot-0
     * picture faces (`FurnitureDef.facing`): +z, the camera, for a front-on
     * picture. Absent: it faces that way already, or is round.
     * `furniture-facing.spec.ts` fails a turn that leaves the two views
     * facing different ways.
     */
    readonly yaw?: number;
    /** A multiplier on the fitted uniform scale: below 1 for a model that should not fill its footprint. Absent: 1. */
    readonly scale?: number;
    /**
     * This model's own cap on the per-axis stretch (`FURNITURE_3D_FIT.maxStretch`); 1 turns it off.
     * Above the default, a model whose proportions are wrong for its footprint (a square kotatsu on
     * a two-cell one) is pulled out to fill it.
     */
    readonly stretch?: number;
    /**
     * The tallest it stands, in placement cells (`HOME_3D.cellWorld`): a model taller than this
     * after the fit is scaled down whole to it, never pressed (a fridge, a stool under its table).
     */
    readonly heightCells?: number;
    /** Where it stands in its footprint indoors (`Furniture3dAnchor`). Absent: `wall`. */
    readonly anchor?: Furniture3dAnchor;
    /**
     * The yard stands it at its registry size (`ModelRow.scale`, `yOffset`)
     * instead of fitting it to its footprint: a model whose size is tuned
     * against its neighbors.
     */
    readonly ownSize?: true;
    /**
     * Why this model is let off the fit audit's thresholds
     * (`furniture-3d-fit-audit.spec.ts`: the footprint's fill and the
     * height bands, `FURNITURE_3D_HEIGHTS.bands`). The audit fails a model
     * that misses one without it, and a model that carries one and misses
     * none. `docs/implementation/3d-look/furniture-fit.md` lists each.
     */
    readonly exception?: string;
}

/*
 * The audit's exceptions share their reasons: one wording a kind of model
 * (`docs/implementation/3d-look/furniture-fit.md` reads them, grouped).
 */

/** A flat or one-sided thing: a board, a flag, a panel. The open cell around it is its shape. */
const THIN = 'a flat or one-sided thing (a sign, a flag, a panel, a frame): it fills its width, and the open cell in front of and behind it is its shape';
/** A big outdoor piece sized by its own model: a tent, a house, a landmark. */
const OWN_SHAPE = 'a big outdoor piece (a tent, a house, a landmark) that keeps its own shape: its door and its face would read stretched';
/** A tuft: the weeds' grass clump, a landscape model in the middle of its cell. */
const TUFT = 'a tuft of grass in the middle of its cell (the weeds stand the landscape\'s grass clump): its open ground round it is the weed patch\'s look';
/** Smaller than its cell by the owner's call (2026-11-24: "oversized"). */
const SMALLER = 'held smaller than its cell (owner 2026-11-24: "oversized"): the height cap shrinks it whole and it keeps its proportions';

export const FURNITURE_3D_FIT_ROWS: Readonly<Partial<Record<string, Furniture3dFitRow>>> = {
    // The room's Tripo pieces (2026-11-04) were generated facing +x, so a
    // bookshelf stood side-on and the bed lay across its 2x3 footprint; a
    // quarter turn puts the headboard and the shelves' face against the back
    // wall, as the 2D sprites have them.
    // The bed is 0.89 by 1 against a 2 by 3 footprint: stretched along its
    // length to fill it (a mattress reads longer, never wrong).
    bed: { yaw: -Math.PI / 2, stretch: 1.35 },
    // The owner's "oversized" four (2026-11-24): each fills its cell at its
    // picture's height, and stands smaller now, at its own proportions.
    // The table is the one of the room's Tripo pieces generated facing +Z:
    // unturned, its planks run across the room as its 2D top's do (they ran
    // front to back under a quarter turn, until the facing audit of 2026-11-29).
    table: { scale: 0.85, stretch: 1, exception: SMALLER },
    chair_wood: { yaw: -Math.PI / 2, heightCells: 1.1, stretch: 1, exception: SMALLER },
    lamp: { yaw: -Math.PI / 2, heightCells: 1.1, stretch: 1, exception: SMALLER },
    bookshelf: { yaw: -Math.PI / 2, anchor: 'back' },
    // One panel: a post at each end and two rails. Its registry size puts
    // its posts one cell apart, so a row's panels share the post between
    // them (`MODEL_REGISTRY.fence`); fitted to a cell, each panel would
    // stand its own posts beside its neighbor's.
    fence: { ownSize: true, exception: THIN },

    // Ornaments no taller than the table under them (`bands.surface`).
    vase: { heightCells: 0.85 },

    // Plain boxes and tops whose model is a little short of a long
    // footprint: stretched to fill it (1.5 at most on one axis).
    crafting_table: { stretch: 1.3 },

    // The weeds' landscape clump (`flatModelAsk`), measured in the camp's table (`CAMP_MODEL_BOUNDS`).
    scenery_grass_clump: { exception: TUFT },
    sign: { exception: THIN },
    tent: { exception: OWN_SHAPE },
};

/** A model's row (`FURNITURE_3D_FIT_ROWS`), empty for one with none. */
export function furniture3dFitRow(modelId: string): Furniture3dFitRow {
    if (isArtPreview(modelId)) return {};
    return FURNITURE_3D_FIT_ROWS[modelId] ?? {};
}
