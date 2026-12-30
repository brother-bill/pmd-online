import { BALANCE } from '../../../shared/config/balance.config';
import { CRAFT_RECIPES, CRAFT_TABLE_UPGRADES, RETIRED_STATION_LEVEL } from '../../../shared/config/craft-recipes.config';
import { CRAFTING_TABLE_WARE } from '../../../shared/config/crafting-table-piece';
import { CRAFTING_TABLE_ID } from '../../../shared/config/furniture-registry';
import { isReplacedFurniture } from '../../../shared/config/furniture-old.config';
import { FURNITURE_REFUNDS, FURNITURE_SWAPS } from '../../../shared/config/furniture-swaps.config';
import { PACK_PRIZES } from '../../../shared/config/pack-prizes.config';
import { isRecord } from '../../../shared/lib/util/is-record';

/**
 * The old furniture turned into the art packs' (owner 2026-12-22): what a
 * player is owed for the old pieces they have. Pure;
 * `FurnitureConversionService` holds the save.
 *
 * Nothing old is taken away. The old pieces stay in the save as they are, and
 * beside the new furniture stands how many of each were already converted
 * (`done`). What is owed is always what the player has now less that, so:
 *
 * - running it again gives nothing, on every start and every device: the new
 *   furniture, `done` and the old pieces are in one save, which is replaced
 *   whole or not at all;
 * - a piece that was away (a listing taken back, a parcel) is converted when
 *   it returns;
 * - a wrong row in the table can be put right, as what each player had is
 *   still there.
 *
 * It holds only while no old piece can be made, sold or given to another
 * player (`isConvertedFurniture`, and the market's rules on the server).
 *
 * The new pieces land in the same write as `done`. Poké and tickets live in
 * other records, so what is owed of them is written down there too (`due`),
 * paid through receipts that refuse a second time, and only then crossed off.
 *
 * The Crafting Table is the one piece that is the same thing afterwards: it
 * is converted like the rest, and nobody is told of it. A player who could
 * craft without one (`craftedBefore`) is given one, and is told.
 */

export type Counts = Readonly<Record<string, number>>;

/** Poké, and the tickets of the Play Yard and of the pond. */
export interface Paid {
    readonly money: number;
    readonly yard: number;
    readonly fishing: number;
}

/** One conversion, until it is paid and the player was told. */
export interface Due extends Paid {
    /** The receipt it is paid under: the same for the same pieces, whichever device gets there first. */
    readonly id: string;
    /** The old pieces, and how many of each. */
    readonly from: Counts;
}

export interface Converted {
    /** How many of each old piece were converted; and 1 for each prize of the packs that was handed over (`takePrize`), so it is once. */
    readonly done: Counts;
    /** All that was ever owed for them, for the server's look at sudden gains. */
    readonly paid: Paid;
    readonly due: readonly Due[];
}

const NO_PAY: Paid = { money: 0, yard: 0, fishing: 0 };
export const NOTHING_CONVERTED: Converted = { done: {}, paid: NO_PAY, due: [] };

export interface OldPiece {
    /** The ware that takes its place; null for one that is paid back. */
    readonly ware: string | null;
    /** What an owner gets beside it: the difference to a cheaper piece, so nobody is poorer for it. */
    readonly pay: Paid;
}

export const OLD_FURNITURE: ReadonlyMap<string, OldPiece> = new Map<string, OldPiece>([
    ...FURNITURE_SWAPS.map(([id, ware, worth, price]) => [id, { ware, pay: { ...NO_PAY, money: Math.max(0, worth - price) } }] as const),
    ...FURNITURE_REFUNDS.map(([id, kind, worth]) => [id, { ware: null, pay: { ...NO_PAY, [kind]: worth } }] as const),
]);

/**
 * The recipes learned from a scroll whose furniture is made no more, counted
 * as one more old piece: a scroll's price comes back for each (owner
 * 2026-12-23). The save forgets no recipe, so their number is enough to pay
 * each once.
 */
export const LOST_RECIPES = 'recipe_scrolls';
const SCROLL_RECIPES: ReadonlySet<string> = new Set(CRAFT_RECIPES.filter(({ learn, output }) => learn === 'scroll' && output.kind === 'furniture' && isReplacedFurniture(output.id)).map(({ id }) => id));

/** What a player learned from scrolls and can make no more. A starter's recipe, and one a story or a rank taught, was never paid for. */
export function lostRecipes(known: readonly string[]): Counts {
    const n = new Set(known.filter(id => SCROLL_RECIPES.has(id))).size;
    return n ? { [LOST_RECIPES]: n } : {};
}

/**
 * That the player could craft before the packs, counted as one more old piece.
 * The five other stations are paid back and nothing takes their place, so
 * whoever crafted at one of those and has no Crafting Table would have to buy
 * one to go on. Its place is after the table's own row: `convert` gives one
 * only to a player who has none by then, and settles it either way.
 */
export const CRAFTED_BEFORE = 'crafted_before';
const UPGRADES: ReadonlySet<string> = new Set(CRAFT_TABLE_UPGRADES.map(({ id }) => id));

/** Whether the save shows it: a station the table took over among the old pieces, or a table that was upgraded. */
export function craftedBefore(known: readonly string[], pieces: Counts): Counts {
    return Object.keys(RETIRED_STATION_LEVEL).some(id => pieces[id]) || known.some(id => UPGRADES.has(id)) ? { [CRAFTED_BEFORE]: 1 } : {};
}

/** All that is converted or paid back. */
const OWED: ReadonlyMap<string, OldPiece> = new Map<string, OldPiece>([
    ...OLD_FURNITURE,
    [LOST_RECIPES, { ware: null, pay: { ...NO_PAY, money: BALANCE.crafting.scrollPrice } }],
    [CRAFTED_BEFORE, { ware: CRAFTING_TABLE_WARE, pay: NO_PAY }],
]);

const plus = (a: Paid, b: Paid, times = 1): Paid => ({ money: a.money + b.money * times, yard: a.yard + b.yard * times, fishing: a.fishing + b.fishing * times });

/** How many of each old piece a player has: standing in the home, in the bag and in storage, with what is over its limit there (`lockedQty`, which only moves to `qty`). Pieces lent to a friend's plot are still in storage. */
export function oldPieces(
    rooms: readonly Readonly<Record<string, unknown>>[] | undefined,
    rows: readonly { readonly itemId: string; readonly qty: number; readonly lockedQty?: number }[],
    table: ReadonlyMap<string, unknown> = OLD_FURNITURE,
): Counts {
    const have: Record<string, number> = {};
    const add = (id: unknown, n: number): void => {
        if (typeof id === 'string' && table.has(id) && n > 0) have[id] = (have[id] ?? 0) + n;
    };
    for (const { placed } of rooms ?? []) for (const piece of Array.isArray(placed) ? placed as unknown[] : []) if (isRecord(piece)) add(piece['furnitureId'], 1);
    for (const { itemId, qty, lockedQty = 0 } of rows) add(itemId, qty + lockedQty);
    return have;
}

/**
 * How many new pieces are due for `more` old ones. A build from before the
 * table was converted forgets that it was (`readConverted`), and nobody is to
 * have two for one: never more tables than old ones to have come from. One
 * for having crafted before is for whoever has none, and never had one here.
 */
function newOnes(id: string, ware: string, more: number, have: Counts, owned: Counts, done: Counts): number {
    if (id === CRAFTED_BEFORE) return owned[ware] || done[CRAFTING_TABLE_ID] ? 0 : 1;
    return id === CRAFTING_TABLE_ID ? Math.min(more, Math.max(0, have[id] - (owned[ware] ?? 0))) : more;
}

/** The home with every old piece in `have` converted; the same home when none is new. */
export function convert<T extends { readonly owned: Counts; readonly converted: Converted }>(home: T, have: Counts, table: ReadonlyMap<string, OldPiece> = OWED): T {
    const { done, paid, due } = home.converted;
    const owned: Record<string, number> = { ...home.owned };
    const from: Record<string, number> = {};
    const after: Record<string, number> = { ...done };
    let pay = NO_PAY;
    for (const [id, piece] of table) {
        const n = (have[id] ?? 0) - (done[id] ?? 0);
        if (n <= 0) continue;
        after[id] = have[id];
        pay = plus(pay, piece.pay, n);
        const due = piece.ware ? newOnes(id, piece.ware, n, have, owned, after) : 0;
        if (id === CRAFTED_BEFORE ? due : id !== CRAFTING_TABLE_ID) from[id] = n;
        if (piece.ware && due) owned[piece.ware] = (owned[piece.ware] ?? 0) + due;
    }
    if (Object.keys(after).every(id => after[id] === done[id])) return home;
    if (!Object.keys(from).length) return { ...home, owned, converted: { ...home.converted, done: after } };
    // `done` only grows, so no two conversions of a save share a total.
    const id = `furniture-${Object.entries(after).reduce((all, [old, n]) => all + (table.has(old) ? n : 0), 0)}`;
    return { ...home, owned, converted: { done: after, paid: plus(paid, pay), due: [...due, { id, from, ...pay }] } };
}

/** The home with a prize of the packs handed over; the same home when it was before. */
export function takePrize<T extends { readonly owned: Counts; readonly converted: Converted }>(home: T, prize: string): T {
    const ware = PACK_PRIZES[prize]?.ware;
    if (!ware || home.converted.done[prize]) return home;
    return { ...home, owned: { ...home.owned, [ware]: (home.owned[ware] ?? 0) + 1 }, converted: { ...home.converted, done: { ...home.converted.done, [prize]: 1 } } };
}

const count = (value: unknown): number => (typeof value === 'number' && Number.isSafeInteger(value) && value > 0 ? value : 0);
const counts = (value: unknown): Counts => Object.fromEntries(Object.entries(isRecord(value) ? value : {}).filter(([id, n]) => (OWED.has(id) || Object.hasOwn(PACK_PRIZES, id)) && count(n)) as [string, number][]);
const readPaid = (value: Record<string, unknown>): Paid => ({ money: count(value['money']), yard: count(value['yard']), fishing: count(value['fishing']) });

export function readConverted(value: unknown): Converted {
    if (!isRecord(value)) return NOTHING_CONVERTED;
    const due = (Array.isArray(value['due']) ? value['due'] as unknown[] : []).flatMap(each => (isRecord(each) && typeof each['id'] === 'string' ? [{ id: each['id'], from: counts(each['from']), ...readPaid(each) }] : []));
    return { done: counts(value['done']), paid: isRecord(value['paid']) ? readPaid(value['paid']) : NO_PAY, due };
}
