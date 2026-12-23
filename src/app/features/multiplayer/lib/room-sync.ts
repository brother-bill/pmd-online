/**
 * Being in one furnished room together (owner ask 2026-12-21): who is where
 * and on what seat, which doors, drawers and lamps were used, and how a
 * piece on show was turned. All of it is for the visit: nothing that comes
 * in here is ever saved, and a room nobody is in is as its files have it.
 *
 * Sent peer to peer on the party's `roomSync` channel to whoever is in the
 * same room. A peer who enters asks (`ask`) and everyone there answers with
 * all they know (`all`). What is used or turned carries a count that only
 * goes up (a Lamport clock) and its writer, so whatever order the messages
 * come in everyone ends with the same room.
 *
 * Pure: no Angular, no network. Everything read off the wire goes through
 * `parseRoomSync`.
 */

/** The party channel's name. */
export const ROOM_SYNC_ACTION = 'roomSync';

export const ROOM_SYNC_LIMITS = {
    /** Letters in a room's, a piece's or a part's id. */
    id: 120,
    /** Things one room can have used or turned, sent or kept. */
    entries: 400,
    /** Farther from the middle than any room or shop reaches, cm. */
    reach: 100_00,
    /** The highest count a message may carry. */
    count: 1_000_000_000,
} as const;

/** Where a Pokémon is in the room, in the room's own meters from its middle. */
export interface RoomSyncPose {
    readonly x: number;
    readonly z: number;
    /** Which of the eight ways it faces, by SpriteCollab row (`pmdDirIndex`). */
    readonly dir: number;
    readonly moving: boolean;
    /** The piece it sits or lies on, or null. */
    readonly seat: string | null;
    readonly lying: boolean;
}

/** One thing's latest state: `on` for a door or a lamp, degrees for a turned piece. */
export interface RoomSyncEntry<T extends boolean | number = boolean | number> {
    readonly id: string;
    readonly value: T;
    readonly count: number;
    readonly by: string;
}

export type RoomSyncMessage = { readonly room: string } & (
    | { readonly kind: 'ask' }
    | { readonly kind: 'bye' }
    | { readonly kind: 'me'; readonly pose: RoomSyncPose }
    | { readonly kind: 'set'; readonly id: string; readonly value: boolean; readonly count: number }
    | { readonly kind: 'turn'; readonly id: string; readonly value: number; readonly count: number }
    | { readonly kind: 'all'; readonly pose: RoomSyncPose | null; readonly sets: readonly RoomSyncEntry<boolean>[]; readonly turns: readonly RoomSyncEntry<number>[] }
);

type WirePose = readonly [x: number, z: number, dir: number, moving: 0 | 1, seat: string | null, lying: 0 | 1];
type WireEntry = readonly [id: string, value: number, count: number, by: string];

/** What goes on the wire: short names, whole centimeters. */
export type RoomSyncWire = { readonly r: string } & (
    | { readonly k: 'ask' | 'bye' }
    | { readonly k: 'me'; readonly p: WirePose }
    | { readonly k: 'set' | 'turn'; readonly i: string; readonly v: number; readonly n: number }
    | { readonly k: 'all'; readonly p: WirePose | null; readonly s: readonly WireEntry[]; readonly t: readonly WireEntry[] }
);

const packPose = ({ x, z, dir, moving, seat, lying }: RoomSyncPose): WirePose => [Math.round(x * 100), Math.round(z * 100), dir, moving ? 1 : 0, seat, lying ? 1 : 0];
const packEntry = ({ id, value, count, by }: RoomSyncEntry): WireEntry => [id, Number(value), count, by];

export function packRoomSync(message: RoomSyncMessage): RoomSyncWire {
    const { room: r } = message;
    switch (message.kind) {
        case 'ask':
        case 'bye': return { r, k: message.kind };
        case 'me': return { r, k: 'me', p: packPose(message.pose) };
        case 'set':
        case 'turn': return { r, k: message.kind, i: message.id, v: Number(message.value), n: message.count };
        case 'all': return { r, k: 'all', p: message.pose && packPose(message.pose), s: message.sets.map(packEntry), t: message.turns.map(packEntry) };
    }
}

const isId = (value: unknown): value is string => typeof value === 'string' && value.length > 0 && value.length <= ROOM_SYNC_LIMITS.id;
const isWhole = (value: unknown, least: number, most: number): value is number => Number.isInteger(value) && (value as number) >= least && (value as number) <= most;
const isFlag = (value: unknown): value is 0 | 1 => value === 0 || value === 1;
const isCount = (value: unknown): value is number => isWhole(value, 1, ROOM_SYNC_LIMITS.count);
const isTurn = (value: unknown): value is number => isWhole(value, 0, 359);

function readPose(value: unknown): RoomSyncPose | null {
    if (!Array.isArray(value) || value.length !== 6) return null;
    const [x, z, dir, moving, seat, lying] = value as readonly unknown[];
    const { reach } = ROOM_SYNC_LIMITS;
    if (!isWhole(x, -reach, reach) || !isWhole(z, -reach, reach) || !isWhole(dir, 0, 7) || !isFlag(moving) || !isFlag(lying)) return null;
    if (seat !== null && !isId(seat)) return null;
    return { x: x / 100, z: z / 100, dir, moving: moving === 1, seat, lying: lying === 1 && seat !== null };
}

function readEntries<T extends boolean | number>(value: unknown, read: (value: unknown) => T | null): RoomSyncEntry<T>[] | null {
    if (!Array.isArray(value) || value.length > ROOM_SYNC_LIMITS.entries) return null;
    const out: RoomSyncEntry<T>[] = [];
    for (const entry of value as readonly unknown[]) {
        if (!Array.isArray(entry) || entry.length !== 4) return null;
        const [id, raw, count, by] = entry as readonly unknown[];
        const known = read(raw);
        if (!isId(id) || known === null || !isCount(count) || !isId(by)) return null;
        out.push({ id, value: known, count, by });
    }
    return out;
}

const readFlag = (value: unknown): boolean | null => (isFlag(value) ? value === 1 : null);
const readTurn = (value: unknown): number | null => (isTurn(value) ? value : null);

/** A message off the wire, or null for anything that is not one. */
export function parseRoomSync(value: unknown): RoomSyncMessage | null {
    if (typeof value !== 'object' || value === null) return null;
    const { r: room, k: kind, p, i: id, v, n: count, s, t } = value as Record<string, unknown>;
    if (!isId(room)) return null;
    switch (kind) {
        case 'ask':
        case 'bye': return { room, kind };
        case 'me': {
            const pose = readPose(p);
            return pose && { room, kind, pose };
        }
        case 'set': return isId(id) && isFlag(v) && isCount(count) ? { room, kind, id, value: v === 1, count } : null;
        case 'turn': return isId(id) && isTurn(v) && isCount(count) ? { room, kind, id, value: v, count } : null;
        case 'all': {
            const pose = p === null ? null : readPose(p);
            const sets = readEntries(s, readFlag);
            const turns = readEntries(t, readTurn);
            return (pose || p === null) && sets && turns ? { room, kind, pose, sets, turns } : null;
        }
        default: return null;
    }
}

/** The latest of every thing used or turned in one room: the higher count wins, then the higher writer. */
export class RoomSyncState {
    private count = 0;
    private readonly known = { set: new Map<string, RoomSyncEntry<boolean>>(), turn: new Map<string, RoomSyncEntry<number>>() };

    /** Something done here; null when the room can hold no more. */
    write(kind: 'set', id: string, value: boolean, by: string): RoomSyncEntry<boolean> | null;
    write(kind: 'turn', id: string, value: number, by: string): RoomSyncEntry<number> | null;
    write(kind: 'set' | 'turn', id: string, value: boolean | number, by: string): RoomSyncEntry | null {
        const entry = { id, value, count: Math.min(this.count + 1, ROOM_SYNC_LIMITS.count), by };
        return this.take(kind, entry) ? entry : null;
    }

    /** Something heard of; whether it is news. */
    take(kind: 'set' | 'turn', entry: RoomSyncEntry): boolean {
        const known = this.known[kind] as Map<string, RoomSyncEntry>;
        const before = known.get(entry.id);
        if (!before && known.size >= ROOM_SYNC_LIMITS.entries) return false;
        this.count = Math.max(this.count, entry.count);
        if (before && (before.count > entry.count || (before.count === entry.count && before.by >= entry.by))) return false;
        known.set(entry.id, entry);
        return true;
    }

    all(): { readonly sets: readonly RoomSyncEntry<boolean>[]; readonly turns: readonly RoomSyncEntry<number>[] } {
        return { sets: [...this.known.set.values()], turns: [...this.known.turn.values()] };
    }
}
