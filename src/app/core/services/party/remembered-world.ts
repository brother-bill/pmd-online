import { WorldIdSchema } from '@singularity/pmd-contracts';
import { BALANCE } from '../../../shared/config/balance.config';

/**
 * The Zosma world a reload goes back to (doc 50 §7a.6), next to
 * `remembered-party.ts`'s `pmd.party.rejoin` and shaped like it: localStorage
 * (readable before the database opens, worth nothing to another device), the
 * same `partyRejoinTtlMs` TTL, and nothing authoritative about it — the
 * relay says whether the world still has room.
 *
 * Written by `joinWorld` (the requested id, then the id `welcome` resolved
 * `'auto'` to), kept fresh while the world is held, and forgotten by
 * `leaveWorld`. `'auto'` is stored too: a player whose first `welcome` never
 * came still asked for a world.
 */
const STORAGE_KEY = 'pmd.world.rejoin';

export interface RememberedWorld {
    /** A world id, or `'auto'`. */
    id: string;
    /** Last moment this world was known to be held (epoch ms). */
    at: number;
}

function storage(): Storage | null {
    try {
        return typeof localStorage === 'undefined' ? null : localStorage;
    } catch {
        return null;
    }
}

function validId(id: unknown): id is string {
    return id === 'auto' || WorldIdSchema.safeParse(id).success;
}

/** Remember the world we are in (or asked for). */
export function rememberWorld(id: string, now = Date.now()): void {
    if (!validId(id)) return;
    try {
        storage()?.setItem(STORAGE_KEY, JSON.stringify({ id, at: now } satisfies RememberedWorld));
    } catch {
        /* a full or blocked quota costs us the rejoin, nothing more */
    }
}

/** Forget the world entirely — `leaveWorld` goes through here. */
export function forgetWorld(): void {
    try {
        storage()?.removeItem(STORAGE_KEY);
    } catch {
        /* nothing to do about it */
    }
}

/** The world worth going back to, or null. Past the TTL it is dropped rather than tried. */
export function recallWorld(now = Date.now()): RememberedWorld | null {
    let remembered: RememberedWorld | null = null;
    try {
        const raw = storage()?.getItem(STORAGE_KEY);
        const parsed: unknown = raw ? JSON.parse(raw) : null;
        if (typeof parsed === 'object' && parsed !== null && !Array.isArray(parsed)) {
            const { id, at } = parsed as Record<string, unknown>;
            if (validId(id) && typeof at === 'number' && Number.isFinite(at)) remembered = { id, at };
        }
    } catch {
        remembered = null;
    }
    if (!remembered) return null;
    if (now - remembered.at > BALANCE.partyRejoinTtlMs) {
        forgetWorld();
        return null;
    }
    return remembered;
}
