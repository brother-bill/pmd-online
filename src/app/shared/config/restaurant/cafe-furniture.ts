import type { CellKind } from './blueprints';

/**
 * What each café cell is drawn WITH (doc 45 §4.2, R21): a real object sheet
 * from the home catalogue (`furniture-registry.ts` — `objects/<Name>.png`,
 * the same art the home editor places), never a primitive.
 *
 * The home object dump has no kitchen in it — no range, board, basin, rack,
 * press, bin, pass, pot or pan (R23 looked through all 93 sheets). So every
 * kitchen station stands on the COUNTER block it is built into and remains
 * marked `standIn` here. Published `Cafe_*` station sheets and the stove's
 * animated strip are separate art for the restaurant renderer; the primitive
 * in `stations/` is their load-time fallback, plus its always-on tag
 * ("Board", "Pan") on the block's front.
 *
 * The `standIn` rows retain the counter fallback for sheets that have not
 * landed. They are not home-furniture placeholders: the separate station art
 * table below binds a published `Cafe_*` sheet without adding an unrelated
 * item to the home catalogue.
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

/** A published kitchen sheet, drawn in the café's world-pixel space. */
export interface CafeObjectArt {
    /** Exact key in `objects/manifest.json`, including its suffix. */
    texture: string;
    /** Display size, independent of the sheet's authored canvas. */
    w: number;
    h: number;
}

export type CafeCounterVariant = 'left' | 'middle' | 'right';

/** A one-cell piece drawn in its own cell. */
const CELL = { w: 16, h: 16 } as const;
/** The counter block: counters, and every kitchen station built into the counter run. */
const COUNTER = { furniture: 'block_blank', ...CELL } as const;

export const CAFE_FURNITURE: Readonly<Partial<Record<CellKind, CafeFurnitureArt>>> = {
    // Reviewed doc-42 sheets; retain the café's existing cell geometry.
    table: { furniture: 'table', w: 24, h: 24 },
    seat: { furniture: 'chair_wood', w: 16, h: 24 },
    crate: { furniture: 'crate', ...CELL },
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

/**
 * The painted kitchen pieces are station art, not home-furniture rows. A
 * station still stands on the catalogue counter block, but these sheets own
 * what the player sees on that block once they have loaded.
 */
export const CAFE_STATION_ART: Readonly<Partial<Record<CellKind, CafeObjectArt>>> = {
    board: { texture: 'Cafe_Chopping_Board.None', w: 16, h: 16 },
    sink: { texture: 'Cafe_Sink.None', w: 32, h: 16 },
    rack: { texture: 'Cafe_Drying_Rack.None', w: 16, h: 16 },
    press: { texture: 'Cafe_Juice_Press.None', w: 16, h: 32 },
    bin: { texture: 'Cafe_Bin.None', w: 16, h: 16 },
    pass: { texture: 'Cafe_Serving_Pass.None', w: 32, h: 16 },
};

/**
 * Station art that is an ANIMATED `objects/` strip (doc 30 §3.2). Apart from
 * `CAFE_STATION_ART` because it loads apart: a strip is an atlas through
 * `SheetLoaderService`, played at its `ANIMATED_OBJECTS` rate, and a plain
 * `load.image` of it would paint every frame side by side on one counter.
 *
 * The stove is the home catalogue's `stove` sheet at the café's 2/3 scale
 * (48² authored, 32² drawn): its chimney stands a cell above the station and
 * its body overhangs the neighbouring cells, as the sink's does.
 */
export const CAFE_STATION_STRIPS: Readonly<Partial<Record<CellKind, CafeObjectArt>>> = {
    stove: { texture: 'Stove_Iron.4', w: 32, h: 32 },
};

/** Every animated café strip the scene may load, kept beside the binding. */
export const CAFE_STRIP_TEXTURES: readonly string[] = [
    ...new Set(Object.values(CAFE_STATION_STRIPS).map(art => art!.texture)),
];

/** Counter tiles and vessel/plate art used by the restaurant renderer. */
export const CAFE_COUNTER_ART: Readonly<Record<CafeCounterVariant, CafeObjectArt>> = {
    left: { texture: 'Cafe_Counter_Left.None', w: 16, h: 16 },
    middle: { texture: 'Cafe_Counter_Middle.None', w: 16, h: 16 },
    right: { texture: 'Cafe_Counter_Right.None', w: 16, h: 16 },
};

export const CAFE_VESSEL_ART = {
    pan: { texture: 'Cafe_Pan.None', w: 12, h: 12 },
    plateClean: { texture: 'Cafe_Plate_Clean.None', w: 12, h: 12 },
    plateDirty: { texture: 'Cafe_Plate_Dirty.None', w: 11, h: 11 },
    plateStack: { texture: 'Cafe_Plate_Stack.None', w: 12, h: 12 },
} as const satisfies Readonly<Record<string, CafeObjectArt>>;

/** Every static café sheet this scene may queue, kept beside the bindings. */
export const CAFE_ART_TEXTURES: readonly string[] = [
    ...new Set([
        ...Object.values(CAFE_STATION_ART).map(art => art!.texture),
        ...Object.values(CAFE_COUNTER_ART).map(art => art.texture),
        ...Object.values(CAFE_VESSEL_ART).map(art => art.texture),
    ]),
];

/** Cell kinds that sit on the counter run and use a left/middle/right tile. */
function isCounterCell(kind: CellKind | undefined): boolean {
    return CAFE_FURNITURE[kind ?? 'wall']?.furniture === COUNTER.furniture;
}

/**
 * Pick the end variant for a counter cell. Layouts are authored as runs, so
 * an interior cell gets the seamless middle tile and each exposed end gets
 * its finished side. An isolated counter uses the middle tile as the only
 * published variant without two finished ends.
 */
export function cafeCounterArt(
    kinds: readonly CellKind[],
    cell: number,
    width: number,
): CafeObjectArt | undefined {
    if (!isCounterCell(kinds[cell])) return undefined;
    const left = cell > 0 && cell % width > 0 && isCounterCell(kinds[cell - 1]);
    const right = cell + 1 < kinds.length && cell % width < width - 1 && isCounterCell(kinds[cell + 1]);
    const variant: CafeCounterVariant = !left && right ? 'left' : left && !right ? 'right' : 'middle';
    return CAFE_COUNTER_ART[variant];
}

/** Every furniture id the café draws — what the scene loads. */
export const CAFE_FURNITURE_IDS: readonly string[] = [
    ...new Set(Object.values(CAFE_FURNITURE).map(art => art!.furniture)),
];
