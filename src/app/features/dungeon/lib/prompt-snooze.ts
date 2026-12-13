/**
 * "Don't show again for 24 hours" for a prompt, remembered on this device
 * (localStorage, like the UI scale), never in the save. One stamp per
 * prompt: the epoch ms it stays away until.
 *
 * Every read and write is guarded, so a private window or blocked storage
 * simply asks every time. Two prompts use it: Set Out's carried-Poké warning
 * (owner 2026-12-06, `gate-prefs.ts`) and the friendly-fire prompt (owner
 * 2026-12-10, `FriendlyFireGuardService`).
 */

/**
 * Whether a prompt stamped `snoozedUntil` (epoch ms, 0 for never) is still
 * away at `now`. A stamp further off than the snooze's own length (a clock
 * set back) counts as expired rather than hiding the prompt for good.
 */
export function isPromptSnoozed(now: number, snoozedUntil: number, snoozeMs: number): boolean {
    return now < snoozedUntil && snoozedUntil - now <= snoozeMs;
}

/** The stamp under `key`; 0 when there is none, it is unreadable, or storage is blocked. */
export function readPromptSnoozedUntil(key: string, storage: Pick<Storage, 'getItem'> | null = safeStorage()): number {
    try {
        const until = Number(storage?.getItem(key) ?? 0);
        return Number.isFinite(until) && until > 0 ? until : 0;
    } catch {
        return 0;
    }
}

/** Snooze the prompt under `key` for `snoozeMs` from `now`. */
export function snoozePrompt(
    key: string,
    now: number,
    snoozeMs: number,
    storage: Pick<Storage, 'setItem'> | null = safeStorage(),
): void {
    try {
        storage?.setItem(key, String(now + snoozeMs));
    } catch {
        /* not remembered; the prompt shows again next time */
    }
}

function safeStorage(): Storage | null {
    try {
        return typeof localStorage === 'undefined' ? null : localStorage;
    } catch {
        return null;
    }
}
