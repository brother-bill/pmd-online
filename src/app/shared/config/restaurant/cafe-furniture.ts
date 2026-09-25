import type { CellKind } from './blueprints';

/**
 * What each café cell is drawn WITH (doc 45 §4.2, R21): a real object sheet
 * from the home catalogue (`furniture-registry.ts` — `objects/<Name>.png`,
 * the same art the home editor places), never a primitive.
 *
 * The object dump has no kitchen in it — no range, board, basin, rack,
 * press, bin, pass, pot or pan (R23 looked through all 93 sheets). So every
 * kitchen station stands on the COUNTER block it is built into and is marked
 * `standIn`, and `stations/` draws the appliance on its top — a hob, a board
 * and its knife, a basin — plus its always-on tag ("Board", "Pan") on its
 * front. Until R23 the stand-ins were the "nearest" frames — the board a
 * tree stump, the bin a clay pot beside the cooking pots, the stove a vault
 * door — and the owner's playtest could not find the board. A stand-in may
 * be plain; it may not be a piece of the dining room's furniture.
 *
 * The `standIn` rows are the "art still needed" list for the owner's
 * painted-art ticket (#688); a painted sheet replaces a row here (and its
 * `stations/` drawing) without touching the scene.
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
    /** Not the piece's own art: a counter block with the appliance drawn on it by `stations/` (#688). */
    standIn?: true;
}

/** A one-cell piece drawn in its own cell. */
const CELL = { w: 16, h: 16 } as const;
/** The counter block: counters, and every kitchen station built into the counter run. */
const COUNTER = { furniture: 'block_blank', ...CELL } as const;

export const CAFE_FURNITURE: Readonly<Partial<Record<CellKind, CafeFurnitureArt>>> = {
    // Half of the 48 px sheet — an exact 2:1, so the stump keeps its pixels.
    table: { furniture: 'stump_table_indoors', w: 24, h: 24 },
    seat: { furniture: 'stump_chair_indoors', ...CELL },
    crate: { furniture: 'berry_basket_red', ...CELL },
    counter: COUNTER,
    // A counter until the upgrade is installed (the grid resolves it in a service).
    stoveSlot: COUNTER,
    boardSlot: COUNTER,
    door: { furniture: 'tile_shop', ...CELL },
    // The kitchen: a counter block each, the appliance drawn on it (#688).
    stove: { ...COUNTER, standIn: true },
    board: { ...COUNTER, standIn: true },
    sink: { ...COUNTER, standIn: true },
    rack: { ...COUNTER, standIn: true },
    press: { ...COUNTER, standIn: true },
    bin: { ...COUNTER, standIn: true },
    pass: { ...COUNTER, standIn: true },
    hatch: { ...COUNTER, standIn: true },
    bell: { ...COUNTER, standIn: true },
};

/** Every furniture id the café draws — what the scene loads. */
export const CAFE_FURNITURE_IDS: readonly string[] = [
    ...new Set(Object.values(CAFE_FURNITURE).map(art => art!.furniture)),
];
