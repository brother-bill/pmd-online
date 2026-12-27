import { isRecord } from '../../../../shared/lib/util/is-record';
import { HOME_PLAN_START, type HomePlan } from './home-plan';
import { NOTHING_CONVERTED, readConverted, type Converted } from '../../lib/furniture-conversion';
import { readSpots, type CampSpots } from '../../lib/camp-spots';
import { parseDecor, type DecorPiece } from './pack-room-decor';
import { YARD_ID } from './pack-yard';

/**
 * The home of the art packs, as the save holds it: one record in the home's
 * own free list (`pmdHome.placed`, which nothing else uses), so it needs no
 * migration. Whatever is read back is checked; the plans are checked where
 * they are used (`readPlan`). Free of three.js and of Angular.
 */

const PACK_HOME_ID = 'pack-home';
/**
 * The most each list may hold, so that the home always fits the save
 * (`SAVE_LIMITS.homeBytes`, which the old home shares): the editor takes no
 * more pieces than this into a room, the shop sells no more kinds than this
 * to one player (the conversion of the old furniture adds up to `converted`
 * on top), and a new mark in the shop takes the oldest one's place.
 * `pack-home.spec.ts` weighs it all full.
 */
export const PACK_HOME_MOST = { pieces: 500, yardPieces: 140, wares: 2000, tracked: 300, designs: 8, designWares: 120, converted: 400, trades: 40 } as const;

/** How many pieces a room may hold; the yard, which the camp draws all the time, holds fewer. */
export function mostPieces(room: string): number {
    return room === YARD_ID ? PACK_HOME_MOST.yardPieces : PACK_HOME_MOST.pieces;
}

/** A room as it is kept: how it is built, and what stands in it. */
export interface KeptRoom {
    readonly plan?: HomePlan;
    readonly pieces?: readonly DecorPiece[];
}

/** A whole room the player wants to furnish: which one, and what is in it. */
export interface TrackedDesign {
    /** The room's id (`PackRoomSet`). */
    readonly id: string;
    readonly wares: readonly string[];
}

export interface PackHome {
    readonly id: typeof PACK_HOME_ID;
    /** The home and the design rooms, by the id of their set. */
    readonly rooms: Readonly<Record<string, KeptRoom>>;
    /** How many of each ware the player has, standing in the home or not; the walls and floors too (`lookWare`). */
    readonly owned: Readonly<Record<string, number>>;
    /** Single wares marked in the shop, and rooms marked whole. */
    readonly tracked: readonly string[];
    readonly designs: readonly TrackedDesign[];
    /** The old furniture that was turned into the packs' (`furniture-conversion.ts`). */
    readonly converted: Converted;
    /** The last moves of a trade that this record took part in (`<trade id>:out`, `:in`, `:back`), so that none is done twice. Older ones are settled in the trades' own ledger. */
    readonly trades?: readonly string[];
    /** The last list of furniture that was bought in one press (`SaveService.buyHomeWares`): told from the receipt of one that was paid for and never came. */
    readonly bought?: string;
    /** Where the player moved their house and Sudowoodo's shop on the camp; absent, where the camp puts them. */
    readonly spots?: CampSpots;
}

export function emptyPackHome(): PackHome {
    return { id: PACK_HOME_ID, rooms: {}, owned: {}, tracked: [], designs: [], converted: NOTHING_CONVERTED };
}

const isText = (value: unknown): value is string => typeof value === 'string';
const texts = (value: unknown): string[] => (Array.isArray(value) ? value.filter(isText) : []);

export function readPackHome(placed: readonly Record<string, unknown>[] | undefined): PackHome {
    const raw = placed?.find(each => each['id'] === PACK_HOME_ID);
    if (!raw) return emptyPackHome();
    const rooms: Record<string, KeptRoom> = {};
    for (const [id, room] of Object.entries(isRecord(raw['rooms']) ? raw['rooms'] : {})) {
        if (!isRecord(room)) continue;
        const pieces = parseDecor(room['pieces']);
        rooms[id] = { ...(room['plan'] ? { plan: room['plan'] as HomePlan } : {}), ...(pieces ? { pieces: pieces.slice(0, mostPieces(id)) } : {}) };
    }
    const owned = Object.entries(isRecord(raw['owned']) ? raw['owned'] : {})
        .filter((each): each is [string, number] => Number.isInteger(each[1]) && (each[1] as number) > 0)
        .slice(0, PACK_HOME_MOST.wares + PACK_HOME_MOST.converted);
    const designs = (Array.isArray(raw['designs']) ? raw['designs'] : [])
        .flatMap(value => (isRecord(value) && isText(value['id']) ? [{ id: value['id'], wares: texts(value['wares']).slice(0, PACK_HOME_MOST.designWares) }] : []))
        .slice(-PACK_HOME_MOST.designs);
    const trades = texts(raw['trades']).slice(-PACK_HOME_MOST.trades);
    const spots = readSpots(raw['spots']);
    return { id: PACK_HOME_ID, rooms, owned: Object.fromEntries(owned), tracked: texts(raw['tracked']).slice(-PACK_HOME_MOST.tracked), designs, converted: readConverted(raw['converted']), ...(trades.length && { trades }), ...(isText(raw['bought']) && { bought: raw['bought'] }), ...(spots && { spots }) };
}

/** A wall or a floor of the shop, as a ware. */
export function lookWare(kind: 'Wall' | 'Floor', look: number): string {
    return `${kind}/${look}`;
}

/** Whether a ware is a wall or a floor: one papers every room, so nobody buys a second. */
export function isLookWare(ware: string): boolean {
    return /^(Wall|Floor)\//.test(ware);
}

/** The home a player has before building: as many of the first rooms as their house has space for. */
export function startPlan(rooms: number): HomePlan {
    return { ...HOME_PLAN_START, rooms: HOME_PLAN_START.rooms.slice(0, Math.max(1, rooms)) };
}

/** How many of each ware stand in a room. */
export function countWares(pieces: readonly DecorPiece[], wareOf: (piece: DecorPiece) => string | null): ReadonlyMap<string, number> {
    const out = new Map<string, number>();
    for (const piece of pieces) {
        const ware = wareOf(piece);
        if (ware) out.set(ware, (out.get(ware) ?? 0) + 1);
    }
    return out;
}
