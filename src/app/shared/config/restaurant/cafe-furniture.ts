import type { CellKind } from './blueprints';

/**
 * What each café cell is drawn WITH (doc 45 §4.2, R21): a real object sheet
 * from the home catalogue (`furniture-registry.ts` — `objects/<Name>.png`,
 * the same art the home editor places), never a primitive.
 *
 * The object dump has no kitchen in it, so most stations stand on the
 * nearest frame there is and are marked `standIn`: those rows are the
 * "art still needed" list for the owner's painted-art ticket (#688), and a
 * painted sheet replaces a row here without touching the scene. What a
 * station HOLDS, and the glyph that says which station it is (burners, a
 * basin, a knife), is still `stations/`'s, drawn over this.
 *
 * Kinds with no row (the radio, the mop) are drawn by their own layers;
 * walls, floor and the aisle are the room's autotiled tiles.
 */
export interface CafeFurnitureArt {
    /** `FURNITURE_REGISTRY` id; its `baseTexture` is the sheet. */
    furniture: string;
    /**
     * Drawn size in world px, centred on the cell with its feet on the
     * cell's bottom edge (`placed-props.ts`'s anchoring): taller art
     * overhangs upward, and the tables' extra width tucks over their seats.
     */
    w: number;
    h: number;
    /** The nearest existing frame, not the piece's own art (#688). */
    standIn?: true;
}

/** A one-cell piece drawn in its own cell. */
const CELL = { w: 16, h: 16 } as const;

export const CAFE_FURNITURE: Readonly<Partial<Record<CellKind, CafeFurnitureArt>>> = {
    // Half of the 48 px sheet — an exact 2:1, so the stump keeps its pixels.
    table: { furniture: 'stump_table_indoors', w: 24, h: 24 },
    seat: { furniture: 'stump_chair_indoors', ...CELL },
    crate: { furniture: 'berry_basket_red', ...CELL },
    counter: { furniture: 'block_blank', ...CELL },
    // A counter until the upgrade is installed (the grid resolves it in a service).
    stoveSlot: { furniture: 'block_blank', ...CELL },
    boardSlot: { furniture: 'block_blank', ...CELL },
    door: { furniture: 'tile_shop', ...CELL },
    stove: { furniture: 'block_vault', ...CELL, standIn: true },
    board: { furniture: 'stump_chair', ...CELL, standIn: true },
    sink: { furniture: 'block_blank', ...CELL, standIn: true },
    rack: { furniture: 'block_blank', ...CELL, standIn: true },
    press: { furniture: 'block_blank', ...CELL, standIn: true },
    bin: { furniture: 'pot', ...CELL, standIn: true },
    pass: { furniture: 'block_guild', ...CELL, standIn: true },
    hatch: { furniture: 'block_guild', ...CELL, standIn: true },
    bell: { furniture: 'block_blank', ...CELL, standIn: true },
};

/** Every furniture id the café draws — what the scene loads. */
export const CAFE_FURNITURE_IDS: readonly string[] = [
    ...new Set(Object.values(CAFE_FURNITURE).map(art => art!.furniture)),
];
