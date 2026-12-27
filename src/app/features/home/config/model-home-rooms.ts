import { BALANCE } from '../../../shared/config/balance.config';
import { HOME_LOOK, HOME_PLAN_START, type HomePlan } from '../view-3d/rooms/home-plan';
import { startPlan } from '../view-3d/rooms/pack-home';
import type { VisitedHome } from '../view-3d/rooms/pack-home-visit';
import type { DecorPiece } from '../view-3d/rooms/pack-room-decor';

/**
 * The authored neighbors' homes (`model-homes.ts`) in the packs' rooms: each
 * built as a home of its level starts, and furnished with the packs' own
 * pieces as they are on the CDN. Apart from `model-homes.ts`, which the start
 * of the game loads: this comes with the visit's dialog.
 *
 * Meters from the middle of the home. `scripts/capture-visited-home.cjs`
 * takes a picture of each.
 */

/** A piece by its pack name (`R9_…` is of room file 9): the middle of it, how it is turned, and which row's piece it stands on, how high. */
type Row = readonly [name: string, x: number, z: number, more?: { readonly turn?: number; readonly y?: number; readonly on?: number }];

/** Bidoof's gang keeps its investment here: crates, a safe, and logs to sit on. */
const BIDOOF: readonly Row[] = [
    ['R10_Box_1', -4.15, -1.65],
    ['R10_Box_1', -3.3, -1.65, { turn: 8 }],
    ['R10_Box_1', -4.05, -1.6, { turn: 12, y: 0.74, on: 0 }],
    ['R111_Box_1', -4.2, 1.95],
    ['R111_Box_1', -3.55, 2.05, { turn: 20 }],
    ['R354_Safe_1', -1.9, -1.62],
    ['R354_Money_Bag_Dollar_1', -1.05, -1.6, { turn: 270 }],
    ['R354_Coin_1', -1.0, -1.0],
    ['R354_Coin_2', -1.35, -0.85],
    ['R216_Barrel_1', 0.6, -1.7],
    ['R417_Barrel_1', -0.1, -1.7],
    ['R357_Painting_6', -3.9, -2.03, { y: 1.9 }],
    ['R10_Box_1', -1.9, 0.6],
    ['R261_Candle_1', -1.9, 0.6, { y: 0.74, on: 12 }],
    ['R303_Log_3', -2.9, 0.6],
    ['R303_Log_4', -0.9, 0.6],
    ['R303_Log_1', -0.6, 2.1],
    ['R303_Log_3', -0.35, 2.1],
    ['R303_Log_5', -0.47, 2.1, { y: 0.2, on: 17 }],
    ['R9_Fridge_1', 2.0, -1.65, { turn: 270 }],
    ['R111_Box_1', 2.95, -1.75],
    ['R264_Ladder_1', 4.3, -1.2],
    ['R113_Box_1', 4.4, 1.9],
    ['R315_Barrel_1', 4.5, 0.9],
    ['R457_Bucket_1', 3.6, -1.6],
];

/** Chansey's: every book on its shelf, two forms on the cabinet, and tea for a visitor. */
const CHANSEY: readonly Row[] = [
    ['R6_Bookcase_2', -3.85, -4.08, { turn: 270 }],
    ['R6_Books_23', -4.29, -4.02, { y: 0.52, on: 0 }],
    ['R6_Books_24', -3.85, -4.02, { y: 0.52, on: 0 }],
    ['R6_Books_3', -3.41, -4.02, { y: 0.52, on: 0 }],
    ['R6_Books_28', -4.29, -4.02, { y: 0.98, on: 0 }],
    ['R6_Books_38', -3.85, -4.02, { y: 0.98, on: 0 }],
    ['R6_Books_40', -3.41, -4.02, { y: 0.98, on: 0 }],
    ['R6_Books_20', -4.29, -4.02, { y: 1.39, on: 0 }],
    ['R6_Books_21', -3.85, -4.02, { y: 1.39, on: 0 }],
    ['R6_Books_16', -3.41, -4.02, { y: 1.39, on: 0 }],
    ['R6_Books_11', -4.29, -4.02, { y: 1.79, on: 0 }],
    ['R6_Books_15', -3.85, -4.02, { y: 1.79, on: 0 }],
    ['R6_Books_26', -3.41, -4.02, { y: 1.79, on: 0 }],
    ['R6_Books_5', -4.29, -4.02, { y: 2.2, on: 0 }],
    ['R6_Books_6', -3.85, -4.02, { y: 2.2, on: 0 }],
    ['R6_Books_17', -3.41, -4.02, { y: 2.2, on: 0 }],
    ['R6_Bookcase_2', 0.22, -4.08, { turn: 270 }],
    ['R6_Books_43', -0.22, -4.02, { y: 0.52, on: 16 }],
    ['R6_Books_44', 0.22, -4.02, { y: 0.52, on: 16 }],
    ['R6_Books_7', 0.66, -4.02, { y: 0.52, on: 16 }],
    ['R6_Books_39', -0.22, -4.02, { y: 0.98, on: 16 }],
    ['R6_Books_41', 0.22, -4.02, { y: 0.98, on: 16 }],
    ['R6_Books_12', 0.66, -4.02, { y: 0.98, on: 16 }],
    ['R6_Books_30', -0.22, -4.02, { y: 1.39, on: 16 }],
    ['R6_Books_25', 0.22, -4.02, { y: 1.39, on: 16 }],
    ['R6_Books_14', 0.66, -4.02, { y: 1.39, on: 16 }],
    ['R6_Books_36', -0.22, -4.02, { y: 1.79, on: 16 }],
    ['R6_Books_4', 0.22, -4.02, { y: 1.79, on: 16 }],
    ['R6_Books_1', 0.66, -4.02, { y: 1.79, on: 16 }],
    ['R6_Books_32', -0.22, -4.02, { y: 2.2, on: 16 }],
    ['R14_Cabinet_1', -4.28, -0.6],
    ['R257_Document_Folder_2', -4.28, -0.75, { turn: 90, y: 0.8, on: 30 }],
    ['R257_Document_Folder_5', -4.28, -0.72, { y: 0.99, on: 31 }],
    ['R353_Wall_Clock_1', -4.53, -0.6, { y: 2.1 }],
    ['R1_Carpet_2', -1.8, -1.8, { turn: 270 }],
    ['R9_Table_1', -1.8, -1.8],
    ['R20_Teapot', -1.8, -1.85, { turn: 270, y: 0.42, on: 35 }],
    ['R20_Cup', -2.15, -1.6, { turn: 270, y: 0.42, on: 35 }],
    ['R20_Cup', -1.45, -1.6, { turn: 270, y: 0.42, on: 35 }],
    ['R1_Armchair_1', -3.3, -1.8],
    ['R1_Armchair_1', -0.4, -1.8, { turn: 180 }],
    ['R9_Kitchen_Cabinet_1', 1.95, -3.95],
    ['R9_Sink_Cabinet_1', 2.98, -3.95],
    ['R9_Kitchen_Cabinet_2', 3.79, -3.95],
    ['R9_Fridge_1', 4.52, -3.85, { turn: 270 }],
    ['R9_Kettle_1', 1.95, -3.95, { y: 0.91, on: 41 }],
    ['R4_Plant_3', 4.45, -0.4],
    ['R19_Bed', -3.28, 2.5],
    ['R1_Table_2', -4.25, 4.1],
    ['R1_Lamp_2', -4.25, 4.1, { y: 0.47, on: 48 }],
    ['R12_Cabinet_1', -3.2, 0.97, { turn: 270 }],
    ['R12_Painting_3', -3.2, 0.71, { turn: 270, y: 1.7 }],
    ['R12_Carpet_1', -1.2, 2.6],
    ['R12_Plant_2', 0.25, 4.0],
    ['R4_Sink_Cabinet_1', 2.15, 1.06],
    ['R4_Sink_1', 2.15, 1.06, { y: 0.83, on: 54 }],
    ['R4_Soap_Dispenser_1', 2.65, 1.2, { y: 0.83, on: 54 }],
    ['R4_Mirror_2', 2.15, 0.79, { y: 1.5 }],
    ['R4_Bath_1', 4.1, 2.0],
    ['R14_Laundry_Hamper', 1.8, 2.1, { turn: 90 }],
    ['R4_Carpet_1', 2.8, 2.4],
];

/** Nobody lives here yet: what was left behind, and a candle. */
const BOARDED: readonly Row[] = [
    ['R113_Box_1', -4.0, 1.3, { turn: 15 }],
    ['R261_Candle_1', -4.0, 1.3, { y: 0.43, on: 0 }],
    ['R417_Barrel_1', 0.5, -1.6],
    ['R111_Box_1', -4.2, -1.7, { turn: 10 }],
    ['R357_Painting_1', -0.4, -1.85],
    ['R113_Ladder_1', -2.4, -1.8, { turn: 270 }],
    ['R457_Bucket_1', 3.4, -0.2],
    ['R113_Box_1', 4.4, -1.75],
];

function standing(rows: readonly Row[]): DecorPiece[] {
    const ids = rows.map(([name], index) => {
        const before = rows.slice(0, index).filter(([other]) => other === name).length;
        return before ? `${name}+${before}` : name;
    });
    return rows.map(([name, x, z, { turn = 0, y = 0, on } = {}], index) => ({
        id: ids[index], file: Number(/^R(\d+)_/.exec(name)![1]), name, x, y, z, turn, on: on === undefined ? null : ids[on],
    }));
}

/** The boarded house: the same plain walls all through, and no window left open. */
function boardedUp(plan: HomePlan): HomePlan {
    const [{ looks, floor }] = HOME_PLAN_START.rooms;
    const shut = { kind: 'whole', at: 0, window: HOME_LOOK.window } as const;
    return {
        rooms: plan.rooms.map(room => ({ ...room, looks, floor })),
        ways: { ...plan.ways, '1.left.out0': shut, '1.back.out0': shut, '2.back.out0': shut },
    };
}

const start = (tier: number): HomePlan => startPlan(BALANCE.packHomeRoomsByTier[tier]);
const HOMES: Readonly<Record<string, VisitedHome>> = {
    bidoof: { plan: start(1), pieces: standing(BIDOOF) },
    chansey: { plan: start(2), pieces: standing(CHANSEY) },
    boarded: { plan: boardedUp(start(1)), pieces: standing(BOARDED) },
};

/** The rooms of an authored neighbor, by their id in `MODEL_HOMES`; null for anyone else. */
export function modelHomeRooms(id: string): VisitedHome | null {
    return HOMES[id] ?? null;
}
