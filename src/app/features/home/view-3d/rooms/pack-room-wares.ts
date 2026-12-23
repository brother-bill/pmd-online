import { BALANCE } from '../../../../shared/config/balance.config';
import type { FurnitureSize } from '../../../../shared/config/furniture-registry';
import { homePart, makeRoom, type HomePlan } from './home-plan';
import { PACK_ROOM_ROOMS, type PackRoomSet } from './pack-room';
import { sortOf } from './pack-room-arrange';
import type { CatalogPiece } from './pack-room-decor';
import { WARES_DEPARTMENTS, departmentOf, type WaresDepartment } from './wares-departments';

/** The pack sold as Sudowoodo's wares: what a piece costs, and what goes with it. Free of three.js. */

/** The rooms a buyer flips through: every furnished one. */
export const WARES_ROOMS: readonly PackRoomSet[] = PACK_ROOM_ROOMS;

/** As many showrooms as a floor of the shop has round its hall. */
const SHOWROOMS = 5;
/** The counter the shop is kept from: a room's, by the till on it. */
const TILL = { file: 411, register: 'R411_Cash_Register_1' } as const;

/**
 * The shop to walk into (owner ask 2026-12-21): a hall with Sudowoodo at
 * the counter, and on every side of it rooms furnished as the pack has them,
 * everything in them for sale. A floor is one kind of room; the kinds with
 * few rooms share theirs.
 */
export const SHOP_FLOORS: readonly PackRoomSet[] = (() => {
    const kinds = new Map<string, PackRoomSet[]>();
    for (const set of WARES_ROOMS) kinds.set(set.labelKey, [...(kinds.get(set.labelKey) ?? []), set]);
    const shared = [...kinds.values()].filter(sets => sets.length < SHOWROOMS).flat();
    const groups = [...[...kinds].filter(([, sets]) => sets.length >= SHOWROOMS), ['packRooms.wares.floorMixed', shared] as const];
    return groups.flatMap(([labelKey, sets]) => {
        const count = Math.ceil(sets.length / SHOWROOMS);
        return Array.from({ length: count }, (_, i) => shopFloor(labelKey, sets.slice(i * SHOWROOMS, (i + 1) * SHOWROOMS), count > 1 ? i + 1 : undefined));
    });
})();

function shopFloor(labelKey: string, sets: readonly PackRoomSet[], number?: number): PackRoomSet {
    const files = sets.map(set => set.parts[0].file);
    // The hall in the middle of the front; the nearest rooms first, so a floor half full has no gap.
    const places = [[5.5, 0], [0, 5.5], [11, 5.5], [0, 0], [11, 0]] as const;
    const kindOf = (set: PackRoomSet): string => set.labelKey.split('.').at(-1)!;
    const window = '256_1';
    const plan: HomePlan = {
        rooms: [makeRoom(1, 5.5, 5.5, 5.5, 5.5, 'hall', 155, 114), ...sets.map((set, i) => makeRoom(i + 2, places[i][0], places[i][1], 5.5, 5.5, kindOf(set), files[i], files[i]))],
        ways: {
            '1.back.2': { kind: 'door', at: 1.5, window }, '1.left.3': { kind: 'arch', at: 0.6, window }, '4.left.1': { kind: 'arch', at: 0.6, window },
            '3.back.5': { kind: 'door', at: 1.7, window }, '4.back.6': { kind: 'door', at: 1.7, window },
            '2.left.5': { kind: 'whole', at: 0, window }, '6.left.2': { kind: 'whole', at: 0, window },
        },
    };
    return {
        id: `shop-${files[0]}`, labelKey, number, picture: sets[0].id,
        parts: [{ ...homePart(plan), stock: Object.fromEntries(files.map((file, i) => [i + 2, file])), keeper: { room: 1, ...TILL } }],
    };
}

const ROOM_OF_FILE = new Map(WARES_ROOMS.map(set => [set.parts[0].file, set]));

export function waresRoom(file: number): PackRoomSet | undefined {
    return ROOM_OF_FILE.get(file);
}

/** The game's price band for a piece, by its longest side; what lies or hangs flat is one band less. */
export function wareSize({ size }: Pick<CatalogPiece, 'size'>): FurnitureSize {
    const bands: readonly FurnitureSize[] = ['decor', 'small', 'medium', 'large'];
    const longest = Math.max(...size);
    const band = longest < 0.4 ? 0 : longest < 0.9 ? 1 : longest < 1.7 ? 2 : 3;
    return bands[Math.min(...size) < 0.08 ? Math.max(0, band - 1) : band];
}

export function warePrice(piece: Pick<CatalogPiece, 'size'>): number {
    return BALANCE.furniturePriceBand[wareSize(piece)].buy;
}

/** A piece by what a buyer sees of it: one of several just alike in a room is the same ware. */
export function wareId({ file, picture }: Pick<CatalogPiece, 'file' | 'picture'>): string {
    return `${file}/${picture}`;
}

/** Every department with what it sells, the biggest of each first; one piece of each look, its picture the department's. */
export function departments(catalog: readonly CatalogPiece[]): ReadonlyMap<WaresDepartment, readonly CatalogPiece[]> {
    const out = new Map<WaresDepartment, CatalogPiece[]>(WARES_DEPARTMENTS.map(each => [each, []]));
    for (const piece of catalog) if (!piece.repeat) out.get(departmentOf(piece.kind))!.push(piece);
    // Kinds together, the commonest kind first, so a page is all chairs before it is benches.
    for (const pieces of out.values()) {
        const count = new Map<string, number>();
        for (const { kind } of pieces) count.set(kind, (count.get(kind) ?? 0) + 1);
        pieces.sort((a, b) => count.get(b.kind)! - count.get(a.kind)! || a.kind.localeCompare(b.kind, 'en') || a.file - b.file);
    }
    return out;
}

/** Everything of a piece's own room but itself, the biggest first. */
export function sameRoom(catalog: readonly CatalogPiece[], file: number): CatalogPiece[] {
    const bulk = ({ size: [w, d, h] }: CatalogPiece): number => w * d + w * h + d * h;
    return catalog.filter(piece => piece.file === file && !piece.repeat).sort((a, b) => bulk(b) - bulk(a));
}

/** The same sort of thing from the other rooms, the nearest in size first. */
export function alike(catalog: readonly CatalogPiece[], piece: CatalogPiece): CatalogPiece[] {
    const sort = sortOf(piece.name);
    const off = ({ size }: CatalogPiece): number => size.reduce((all, side, i) => all + Math.abs(side - piece.size[i]), 0);
    return catalog.filter(other => other.file !== piece.file && !other.repeat && sortOf(other.name) === sort).sort((a, b) => off(a) - off(b));
}
