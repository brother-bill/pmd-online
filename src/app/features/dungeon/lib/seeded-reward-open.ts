/**
 * The `Idempotency-Key` the week's rewarded Weekly Trial attempt is opened
 * under (doc 87 §10.3), kept on this device (`localStorage`) until the
 * attempt is in the save.
 *
 * The open spends the week's one reward on the server, so its answer must
 * not be lost with the reward: a timeout, or a tab closed between the answer
 * and the record's write, would leave the week spent on an attempt nobody
 * can play. Asking again under the same key answers with the same attempt,
 * so the key outlives the ask, a retry and a reload. It is dropped once the
 * attempt is in the save, or once the server refuses it.
 *
 * It belongs to one account and one game week: another account's, or last
 * week's, is never sent.
 *
 * Imports no value from pmd-contracts: `SeededAttemptsService` reads it, and
 * the square's boot closure holds that service.
 */
const KEY = 'pmd.seeded.reward-open';

interface KeptOpen {
    readonly user: number;
    readonly week: string;
    readonly key: string;
}

function storage(): Storage | null {
    try {
        return typeof localStorage === 'undefined' ? null : localStorage;
    } catch {
        // Safari in private mode throws on the property itself.
        return null;
    }
}

/** The key kept for `user`'s rewarded open of `week`, or null when there is none. */
export function keptRewardOpen(user: number, week: string): string | null {
    try {
        const kept = JSON.parse(storage()?.getItem(KEY) ?? 'null') as Partial<KeptOpen> | null;
        return kept?.user === user && kept.week === week && typeof kept.key === 'string' ? kept.key : null;
    } catch {
        return null;
    }
}

/** Keep `key` for `user`'s rewarded open of `week`, before it is sent. A blocked store costs the retry after a reload, never the open. */
export function keepRewardOpen(user: number, week: string, key: string): void {
    try {
        storage()?.setItem(KEY, JSON.stringify({ user, week, key } satisfies KeptOpen));
    } catch {
        /* a full or blocked quota */
    }
}

/** The attempt is in the save, or the server refused it: the key is done with. */
export function dropRewardOpen(): void {
    try {
        storage()?.removeItem(KEY);
    } catch {
        /* nothing to do */
    }
}
