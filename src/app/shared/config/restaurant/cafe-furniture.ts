import type { CellKind } from './blueprints';

/**
 * What each café cell is drawn WITH (doc 45 §4.2): the owner-approved café
 * set (2026-11-06, `docs/design/cafe-art/`), one atlas on the CDN built by
 * `pnpm run build:cafe-art`. Every piece is native 16 px a cell, the room's
 * own `ROOM_CELL_PX`, so nothing is drawn at anything but its own size.
 *
 * Anchoring is `placed-props.ts`'s: a piece stands centred on its cell with
 * its FEET on the cell's bottom edge, and any extra height overhangs upward
 * (a counter's 4 px of top, a stove's pipe). Nothing in a run is wider than
 * its cell; only the dining table (19 px) tucks over the stools beside it.
 *
 * Until the atlas is in (a first visit, an offline CDN) the room draws the
 * flat stand-ins `restaurant.scene.ts` keeps, and the stations their
 * primitives (`stations/station-art.ts`).
 */

/** The atlas: texture key and CDN paths (`feature/cafe/<version>/`). */
export const CAFE_ATLAS = {
    key: 'cafe-art-v2',
    image: 'feature/cafe/v2/cafe-art.png',
    json: 'feature/cafe/v2/cafe-art.json',
} as const;

/** The HUD's frames and icons, as single images for the DOM (`ui/<name>.png`). */
export const CAFE_UI_PATH = 'feature/cafe/v2/ui';

export type CafeCounterVariant = 'left' | 'middle' | 'right' | 'single';

/** One atlas frame and its size in world px (the art's own: 1 art px = 1 world px). */
export interface CafeFrame {
    frame: string;
    w: number;
    h: number;
}

/**
 * Cell kinds built into the counter run: plain counters, the two upgrade
 * slots, and the stations that are a counter with an appliance standing on
 * it (`CAFE_COUNTER_ITEMS`). They join as ONE piece of joinery — a finished
 * left end, middles, a finished right end — and the appliance stands on top.
 * The stove, sink, pass and hatch are blocks of their own and break a run.
 */
export const CAFE_COUNTER_RUN: ReadonlySet<CellKind> = new Set<CellKind>([
    'counter',
    'stoveSlot',
    'boardSlot',
    'board',
    'rack',
    'press',
    'bell',
]);

export const CAFE_COUNTER_ART: Readonly<Record<CafeCounterVariant, CafeFrame>> = {
    left: { frame: 'counter_left', w: 16, h: 20 },
    middle: { frame: 'counter_middle', w: 16, h: 20 },
    right: { frame: 'counter_right', w: 16, h: 20 },
    single: { frame: 'counter_single', w: 16, h: 20 },
};

/**
 * What stands on a counter-run station, feet `CAFE_COUNTER_ITEM_RISE` px up
 * the block (on its top, just behind the front edge — measured off the
 * approved `station_*` composites, where every item sits there).
 */
export const CAFE_COUNTER_ITEMS: Readonly<Partial<Record<CellKind, CafeFrame>>> = {
    board: { frame: 'item_board', w: 16, h: 11 },
    rack: { frame: 'item_rack', w: 16, h: 14 },
    press: { frame: 'item_press', w: 15, h: 19 },
    bell: { frame: 'item_bell', w: 14, h: 13 },
};

/** How far above the cell's bottom edge a counter item's feet stand. */
export const CAFE_COUNTER_ITEM_RISE = 10;

/**
 * The counter top's middle, px above the cell's centre: where whatever a
 * counter-run station, a stove or the pass holds is drawn (the block is
 * 16×20 — an 11 px top over a 9 px front — so its top's middle is 6 px
 * above the middle of the cell it stands in).
 */
export const CAFE_SURFACE_LIFT = 6;

/** Pieces of their own, one per cell kind. */
export const CAFE_PIECES: Readonly<Partial<Record<CellKind, CafeFrame>>> = {
    stove: { frame: 'station_stove', w: 16, h: 28 },
    sink: { frame: 'station_sink', w: 16, h: 23 },
    pass: { frame: 'station_pass', w: 16, h: 20 },
    hatch: { frame: 'station_hatch', w: 16, h: 26 },
    bin: { frame: 'station_bin', w: 12, h: 14 },
    crate: { frame: 'crate_empty', w: 16, h: 18 },
    radio: { frame: 'station_radio', w: 16, h: 20 },
    table: { frame: 'table_flower', w: 19, h: 20 },
    seat: { frame: 'stool', w: 12, h: 14 },
    /**
     * A potted plant (the blueprint's `plants`), in a dining corner nobody
     * needs: never the path, a walk-up, the arrival, a chef's spawn or the
     * queue, and never where its leaves (7 px into the cell above) or a
     * customer rising over it would overlap a seat, a table, the runner or
     * the doorway (`decor-clearance.ts`, held by `room-art.spec.ts`). The
     * Diner's and the Split's sat at (1, 6), its leaves over the counter or
     * partition above and beside the first stool, so it moved to the dining
     * room's free end, left of the chef's table. The Terrace has none: its
     * edge is tables, its middle the working kitchen.
     */
    plant: { frame: 'plant', w: 18, h: 23 },
    door: { frame: 'door_mat', w: 16, h: 16 },
};

/**
 * The mop's stand (§15.1's upgrade), drawn by the modifiers layer rather
 * than the room, because what it shows changes in a service: the mop in its
 * bucket while it is home, the bucket alone while a chef has it out.
 */
export const CAFE_MOP_STAND = {
    home: { frame: 'station_mop', w: 16, h: 24 },
    out: { frame: 'station_bucket', w: 16, h: 24 },
} as const satisfies Readonly<Record<string, CafeFrame>>;

/** The stove's ember flicker: `station_stove`, then the two the build drew. */
export const CAFE_STOVE_FRAMES: readonly string[] = ['station_stove', 'station_stove_1', 'station_stove_2'];
export const CAFE_STOVE_FPS = 4;

/** Steam off a pot while it cooks, three frames rising. */
export const CAFE_STEAM_FRAMES: readonly string[] = ['steam_0', 'steam_1', 'steam_2'];
export const CAFE_STEAM_FPS = 5;

/** The open top of a crate, where its ingredient's icon sits: centre px above the cell's bottom. */
export const CAFE_CRATE_ICON = { rise: 12, size: 11 } as const;

export const CAFE_VESSEL_ART = {
    pot: { frame: 'vessel_pot', w: 13, h: 11 },
    pan: { frame: 'vessel_pan', w: 11, h: 9 },
    plateClean: { frame: 'plate_clean', w: 14, h: 13 },
    plateDirty: { frame: 'plate_dirty', w: 14, h: 13 },
    plateStack: { frame: 'plate_stack', w: 14, h: 17 },
} as const satisfies Readonly<Record<string, CafeFrame>>;

/**
 * A timed dish's frames in the café atlas, one per stage: raw, its three
 * bands (`DishDef.doneness` order), burnt (`docs/design/cafe-art/inventory.md`,
 * "Timed food and the doneness gauge"). Each is 12×12, seen from above.
 *
 * The v2 atlas carries all ten, from the PixelLab pipeline
 * (`docs/design/cafe-art/pixellab-ids.md`); v1 had none. Until the atlas is
 * in, `foodTexture()` (`stations/food-art.ts`) paints the food from
 * `DONENESS_LOOKS`, and it keeps doing so for any frame a loaded atlas lacks.
 */
export const CAFE_FOOD_FRAMES: Readonly<Record<string, readonly [string, string, string, string, string]>> = {
    steak: ['food_steak_raw', 'food_steak_rare', 'food_steak_medium', 'food_steak_well', 'food_steak_burnt'],
    hotcakes: ['food_hotcakes_batter', 'food_hotcakes_fluffy', 'food_hotcakes_golden', 'food_hotcakes_crispy', 'food_hotcakes_burnt'],
};

/** A food frame's size in art px. */
export const CAFE_FOOD_FRAME_PX = 12;

/**
 * The atlas frame for a timed dish at `band` (-1 raw, 0–2 its bands, 3
 * burnt), or null for a dish without frames or a band outside that range.
 */
export function cafeFoodFrame(dishId: string, band: number): string | null {
    const frames = CAFE_FOOD_FRAMES[dishId];
    if (!frames || !Number.isInteger(band)) return null;
    return frames[band + 1] ?? null;
}

/** The lobby's chef's table (two cells) and the records board's plaque. */
export const CAFE_CHEF_TABLE: CafeFrame = { frame: 'chef_table', w: 32, h: 18 };
export const CAFE_RECORDS_PLAQUE: CafeFrame = { frame: 'records_plaque', w: 12, h: 14 };

/**
 * The counter-run piece for a cell, or undefined for a cell outside the run.
 * Layouts are authored as horizontal runs, so an interior cell is a middle,
 * each exposed end its finished side, and a lone counter the single block.
 */
export function cafeCounterArt(kinds: readonly CellKind[], cell: number, width: number): CafeFrame | undefined {
    if (!CAFE_COUNTER_RUN.has(kinds[cell])) return undefined;
    const x = cell % width;
    const left = x > 0 && CAFE_COUNTER_RUN.has(kinds[cell - 1]);
    const right = x < width - 1 && CAFE_COUNTER_RUN.has(kinds[cell + 1]);
    const variant: CafeCounterVariant = left && right ? 'middle' : left ? 'right' : right ? 'left' : 'single';
    return CAFE_COUNTER_ART[variant];
}
