import { BALANCE } from '../../config/balance.config';
import { normalizeShareCode } from './share-code';

/**
 * The party code a reload is allowed to try again (owner, 2026-09-21:
 * "when reloading the game when in a party, it should try to reconnect you
 * to the previous existing room/party code if it was still alive").
 *
 * Deliberately localStorage and not RxDB: this has to be readable during the
 * very first frames of a boot, before the database opens, and it is worth
 * nothing to any other device. It is shaped like `AudioSettingsService`'s
 * preferences for the same reason.
 *
 * Nothing here is authoritative about anything. The stored code is a GUESS
 * that a room is still alive — `PartyRejoinService` proves it by finding a
 * peer in there, and clears this when it cannot.
 */
const STORAGE_KEY = 'pmd.party.rejoin';

/**
 * Where we stood when the page went away. Used to aim a dungeon rejoin at
 * the tile the player actually left from rather than the party's shared
 * spawn — an aim, never a guarantee: the tile may be taken, or be on a
 * floor the party has already descended past.
 */
export interface RememberedSpot {
    floor: number;
    x: number;
    y: number;
}

export interface RememberedParty {
    code: string;
    /** Last moment this code was known to be live (epoch ms). */
    at: number;
    spot?: RememberedSpot;
    /**
     * The peer ids we have held in this party, newest last. A page load draws
     * a new one, and the party's floor still names what we did before the
     * reload under the old one.
     */
    peerIds?: string[];
}

/** The most ids kept: that many reloads back. */
const PEER_IDS_MAX = 8;

/** `window.localStorage`, or null where storage is absent/blocked. */
function storage(): Storage | null {
    try {
        return typeof localStorage === 'undefined' ? null : localStorage;
    } catch {
        // Safari in private mode throws on the property itself.
        return null;
    }
}

function write(value: RememberedParty): void {
    try {
        storage()?.setItem(STORAGE_KEY, JSON.stringify(value));
    } catch {
        /* a full or blocked quota costs us the rejoin, nothing more */
    }
}

/** Read whatever is stored, shape-checked; null when there is nothing usable. */
function read(): RememberedParty | null {
    try {
        const raw = storage()?.getItem(STORAGE_KEY);
        if (!raw) return null;
        const parsed: unknown = JSON.parse(raw);
        if (typeof parsed !== 'object' || parsed === null || Array.isArray(parsed)) return null;
        const record = parsed as Record<string, unknown>;
        // Hand-edited or half-written storage is the same as no storage.
        const code = typeof record['code'] === 'string' ? normalizeShareCode(record['code']) : null;
        const at = record['at'];
        if (!code || typeof at !== 'number' || !Number.isFinite(at)) return null;
        const spot = readSpot(record['spot']);
        const peerIds = readPeerIds(record['peerIds']);
        return { code, at, ...(spot ? { spot } : {}), ...(peerIds.length > 0 ? { peerIds } : {}) };
    } catch {
        return null;
    }
}

function readPeerIds(raw: unknown): string[] {
    if (!Array.isArray(raw)) return [];
    return raw.filter((id): id is string => typeof id === 'string' && id.length > 0).slice(-PEER_IDS_MAX);
}

function readSpot(raw: unknown): RememberedSpot | undefined {
    if (typeof raw !== 'object' || raw === null || Array.isArray(raw)) return undefined;
    const record = raw as Record<string, unknown>;
    const nums = [record['floor'], record['x'], record['y']];
    if (!nums.every(v => typeof v === 'number' && Number.isInteger(v))) return undefined;
    const [floor, x, y] = nums as number[];
    if (floor < 1 || x < 0 || y < 0) return undefined;
    return { floor, x, y };
}

/** Remember a party code we are actually in. Drops any spot and peer ids from an older party. */
export function rememberParty(code: string, now = Date.now()): void {
    const normalized = normalizeShareCode(code);
    if (!normalized) return;
    const previous = read();
    write({ ...(previous?.code === normalized ? previous : {}), code: normalized, at: now });
}

/** Our peer id in the remembered party, after the ones we held there `before` (oldest first). */
export function notePartyPeerId(peerId: string, before?: readonly string[]): void {
    const party = read();
    if (!party) return;
    const known = [...(before ?? []), ...(party.peerIds ?? [])];
    const peerIds = [...new Set(known)].filter(id => id !== peerId);
    write({ ...party, peerIds: [...peerIds, peerId].slice(-PEER_IDS_MAX) });
}

/**
 * Keep the remembered party fresh, and record where we are standing so a
 * rejoin can aim for it. `null` means "not on a dungeon floor" and drops any
 * spot — a tile from an expedition we have already walked home from is worse
 * than no tile at all.
 *
 * Called on the presence heartbeat rather than on every scene tick: this is
 * a synchronous localStorage write, and once every `BALANCE.partyPresenceIntervalMs` is
 * already finer-grained than the thing it is protecting against (a reload).
 *
 * No-op when there is no remembered party — a solo run has nothing to rejoin.
 */
export function touchParty(spot: RememberedSpot | null, now = Date.now()): void {
    const previous = read();
    if (!previous) return;
    const { spot: _left, ...party } = previous;
    write({ ...party, at: now, ...(spot ? { spot: { ...spot } } : {}) });
}

/**
 * Put back a party that was read out and then cleared — the signaling-
 * unreachable path, where the CODE is not what is broken. Keeps the original
 * timestamp so repeated offline boots cannot extend the TTL forever.
 */
export function restoreParty(remembered: RememberedParty): void {
    write({ ...remembered });
}

/** Forget the party entirely — every `leaveParty` goes through here. */
export function forgetParty(): void {
    try {
        storage()?.removeItem(STORAGE_KEY);
    } catch {
        /* nothing to do about it */
    }
}

/**
 * The party worth trying again, or null. Anything older than the TTL is
 * dropped rather than attempted: joining a dead room SUCCEEDS on this
 * transport, so a stale code costs a real player a real wait.
 */
export function recallParty(now = Date.now()): RememberedParty | null {
    const remembered = read();
    if (!remembered) return null;
    // A clock that moved backwards (timezone change, NTP correction) must not
    // make a code immortal: only the forward distance is a TTL.
    if (now - remembered.at > BALANCE.partyRejoinTtlMs) {
        forgetParty();
        return null;
    }
    return remembered;
}
