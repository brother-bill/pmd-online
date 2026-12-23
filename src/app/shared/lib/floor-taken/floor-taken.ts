import { DETOUR_WIRE_CODE, type DungeonDetour } from '../dungeon-detour/dungeon-detour';

/**
 * What a run took on the floor it was parked on, as strings
 * (`PmdRunState.lootedTiles`), so a resume lays out only what is left (owner
 * 2026-12-23: "need to make sure people can't duplicate"). An entry is:
 *
 * - `x,y`: a tile of the floor whose item was taken;
 * - `shelf:N`: Kecleon's shelf was sold from, and has N wares left;
 * - `room@x,y`, `chamber@x,y`, `bazaar@x,y`: the same for a tile of a room
 *   off this floor's staircases (`DungeonDetour`). A run frozen in one comes
 *   back on the floor, whose stairs lead there again;
 * - `bazaar-sold:N`: Ursaring sold this player N rows of his shelf there.
 *
 * Strings in the one list, not fields of their own: a build that knows only
 * tiles finds none under the others and passes them over.
 */
export const SHELF_LEFT_PREFIX = 'shelf:';
const BAZAAR_SOLD_PREFIX = 'bazaar-sold:';

const TILE = /^\d{1,3},\d{1,3}$/;
const COUNT = /^\d{1,3}$/;
const DETOURS = Object.keys(DETOUR_WIRE_CODE) as DungeonDetour[];

/** The most entries, and the most trap uses, one floor's record may name on the wire. */
export const FLOOR_TAKEN_MAX = 2048;
/** The most times one trap may have been sprung: what `pmdRunStateSchema.trapUses` stores. */
export const TRAP_USES_MAX = 99;

/** What was taken on one floor, as a party's resume shares it (`RunStartPayload.floorTaken`). */
export interface FloorTaken {
    lootedTiles: string[];
    /** "x,y" → times sprung, for the traps with a use limit. */
    trapUses: Record<string, number>;
}

/** An "x,y" tile key. */
export function isTileKey(value: string): boolean {
    return TILE.test(value);
}

/** An entry about a room off the staircases, or its counter: nothing on the floor itself. */
export function isRoomEntry(entry: string): boolean {
    if (entry.startsWith(BAZAAR_SOLD_PREFIX)) return COUNT.test(entry.slice(BAZAAR_SOLD_PREFIX.length));
    return DETOURS.some(kind => entry.startsWith(`${kind}@`) && isTileKey(entry.slice(kind.length + 1)));
}

/** An entry a party's record may hold: any but the bazaar's shelf, which is each player's own. */
export function isSharedEntry(entry: string): boolean {
    if (entry.startsWith(BAZAAR_SOLD_PREFIX)) return false;
    if (entry.startsWith(SHELF_LEFT_PREFIX)) return COUNT.test(entry.slice(SHELF_LEFT_PREFIX.length));
    return isTileKey(entry) || isRoomEntry(entry);
}

/** The tiles taken from in one room, as its own "x,y" keys. */
export function takenInRoom(entries: readonly string[], room: DungeonDetour): string[] {
    const prefix = `${room}@`;
    return entries.filter(entry => entry.startsWith(prefix)).map(entry => entry.slice(prefix.length));
}

/** `entries` with `tiles` as everything taken in `room`. */
export function withTakenInRoom(entries: readonly string[], room: DungeonDetour, tiles: readonly string[]): string[] {
    const prefix = `${room}@`;
    return [...entries.filter(entry => !entry.startsWith(prefix)), ...tiles.map(tile => `${prefix}${tile}`)];
}

/** How many rows of the Secret Bazaar's shelf this player bought. */
export function bazaarRowsSold(entries: readonly string[]): number {
    const entry = entries.find(candidate => candidate.startsWith(BAZAAR_SOLD_PREFIX));
    const count = entry === undefined ? 0 : Number(entry.slice(BAZAAR_SOLD_PREFIX.length));
    return Number.isInteger(count) && count > 0 ? count : 0;
}

/** `entries` with `sold` rows of the Secret Bazaar's shelf bought. */
export function withBazaarRowsSold(entries: readonly string[], sold: number): string[] {
    const rest = entries.filter(entry => !entry.startsWith(BAZAAR_SOLD_PREFIX));
    return sold > 0 ? [...rest, `${BAZAAR_SOLD_PREFIX}${sold}`] : rest;
}

/**
 * A parked run's record as its party is told it: only what every member's
 * `parseRunStart` accepts (`isSharedEntry`), because one entry it refuses
 * would keep the whole party in town.
 */
export function sharedFloorTaken(row: Partial<FloorTaken>): FloorTaken {
    return {
        lootedTiles: (row.lootedTiles ?? []).filter(isSharedEntry).slice(0, FLOOR_TAKEN_MAX),
        trapUses: Object.fromEntries(
            Object.entries(row.trapUses ?? {})
                .filter(([tile, uses]) => isTileKey(tile) && Number.isInteger(uses) && uses >= 1 && uses <= TRAP_USES_MAX)
                .slice(0, FLOOR_TAKEN_MAX),
        ),
    };
}

/**
 * The party's record in place of our own, which may be of another floor
 * (undefined): everything but the rows WE bought off the bazaar's shelf.
 */
export function withPartyFloorTaken(party: FloorTaken, own: readonly string[] | undefined): FloorTaken {
    return { ...party, lootedTiles: withBazaarRowsSold(party.lootedTiles, bazaarRowsSold(own ?? [])) };
}
