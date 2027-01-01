import { slotScopedKey } from '../save-slots/save-slot-pointer';

/**
 * The parked runs this device has had of an account's save, by
 * `suspendedRunKey` (the activity and the moment it was parked): every one it
 * sent, heard of in a save it agreed with, or took over from the cloud.
 *
 * A cloud save can go on holding such a run after it ended here: the upload's
 * answer was lost and another device pushed on top, or a device left for days
 * put its own save over the one that said so. With the run's row gone, this is
 * all that says its bag is home already (`cloudRunsToAdopt`). The sync stamp
 * cannot: it names the last save agreed with, and the uploads nobody
 * answered for go with the next one.
 *
 * localStorage, for `last-synced.ts`'s reason, and a key an account and slot,
 * so it is still there when the account's save comes back.
 */
export const RUNS_SEEN_KEY_PREFIX = 'pmd.sync.runsSeen.';

/** The newest this many. A device holds one run an activity, and each park is a new one. */
export const RUNS_SEEN_KEPT = 64;

export function readRunsSeen(userId: number | null): ReadonlySet<string> {
    if (userId === null) return new Set();
    try {
        const parsed = JSON.parse(localStorage.getItem(slotScopedKey(`${RUNS_SEEN_KEY_PREFIX}${userId}`)) ?? '[]') as unknown;
        return new Set(Array.isArray(parsed) ? parsed.filter(key => typeof key === 'string') : []);
    } catch {
        return new Set();
    }
}

export function noteRunsSeen(userId: number | null, keys: readonly string[]): void {
    const seen = readRunsSeen(userId);
    if (userId === null || keys.every(key => seen.has(key))) return;
    try {
        const all = [...new Set([...seen, ...keys])].slice(-RUNS_SEEN_KEPT);
        localStorage.setItem(slotScopedKey(`${RUNS_SEEN_KEY_PREFIX}${userId}`), JSON.stringify(all));
    } catch {
        /* storage full or disabled: the stamp still names the last save's runs */
    }
}
