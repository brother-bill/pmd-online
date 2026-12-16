import { BALANCE } from '../../../../shared/config/balance.config';

/**
 * Where a recorded seeded attempt's input log waits on this device (doc 87
 * §5.3, SR-6): `localStorage`, one key per attempt, until the server answers
 * the attempt's end.
 *
 * Not the save: the log is up to ~100 kB, it is worth nothing to another
 * device (a resume there marks the gap instead), and the cloud save should
 * not carry it. It is written on each floor's arrival (so a reload reopens
 * the floor's copy) and once more as the run ends (so the end, and a resend
 * of it, carries the whole log).
 *
 * Nothing here reads the log's shape: it is kept and handed back as stored,
 * and its reader checks it (`SeededInputLogSchema`). So this file imports no
 * value from pmd-contracts, and the square's boot closure stays without them
 * (`SeededAttemptsService` reads it).
 */
const PREFIX = 'pmd.seeded.log.';

interface Kept {
    /** When it was last written, epoch ms: an abandoned attempt's log ages out. */
    readonly at: number;
    readonly log: unknown;
}

function storage(): Storage | null {
    try {
        return typeof localStorage === 'undefined' ? null : localStorage;
    } catch {
        // Safari in private mode throws on the property itself.
        return null;
    }
}

/**
 * Keep `attemptKey`'s log, and drop any other attempt's that has waited
 * longer than `BALANCE.seededInputLogKeepMs`. A full or blocked store costs
 * the log, never the run.
 */
export function keepSeededLog(attemptKey: string, log: unknown, now: number = Date.now()): void {
    const store = storage();
    if (!store) return;
    try {
        dropStale(store, attemptKey, now);
        store.setItem(PREFIX + attemptKey, JSON.stringify({ at: now, log } satisfies Kept));
    } catch {
        /* a full or blocked quota costs the log, nothing more */
    }
}

/** `attemptKey`'s kept log as stored, or null when there is none to read. */
export function keptSeededLog(attemptKey: string): unknown {
    try {
        const raw = storage()?.getItem(PREFIX + attemptKey);
        if (!raw) return null;
        const kept: unknown = JSON.parse(raw);
        return typeof kept === 'object' && kept !== null && 'log' in kept ? kept.log : null;
    } catch {
        return null;
    }
}

/** The server answered `attemptKey`'s end: its log has gone up, or never will. */
export function dropSeededLog(attemptKey: string): void {
    try {
        storage()?.removeItem(PREFIX + attemptKey);
    } catch {
        /* nothing to do */
    }
}

function dropStale(store: Storage, keep: string, now: number): void {
    const stale: string[] = [];
    for (let i = 0; i < store.length; i += 1) {
        const key = store.key(i);
        if (!key?.startsWith(PREFIX) || key === PREFIX + keep) continue;
        if (!(now - keptAt(store.getItem(key)) < BALANCE.seededInputLogKeepMs)) stale.push(key);
    }
    for (const key of stale) store.removeItem(key);
}

/** When a stored entry was written; NaN (so it ages out) when it does not read. */
function keptAt(raw: string | null): number {
    try {
        const kept: unknown = raw ? JSON.parse(raw) : null;
        const at = typeof kept === 'object' && kept !== null && 'at' in kept ? kept.at : null;
        return typeof at === 'number' ? at : Number.NaN;
    } catch {
        return Number.NaN;
    }
}
