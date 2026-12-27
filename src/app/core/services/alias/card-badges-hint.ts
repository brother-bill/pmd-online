import { isRecord } from '../../../shared/lib/util/is-record';

/**
 * The badge ids on this account's own player card as last read, kept on this
 * device (`localStorage`) so what a badge owns (the Trial Laurel, doc 87
 * §10.2) still is owned while the server cannot be asked: offline, an
 * outage, or a boot whose card has not come back yet.
 *
 * A hint and nothing more: the next card read replaces it. It belongs to one
 * account and is never read for another. It is not part of the save, so it
 * never travels with one.
 */
const KEY = 'pmd.card.badges';

/** The ids kept for `userId`; none when nothing was, or it was another account's. */
export function keptCardBadges(userId: number): readonly string[] {
    try {
        const kept: unknown = JSON.parse(localStorage.getItem(KEY) ?? 'null');
        if (!isRecord(kept) || kept['user'] !== userId || !Array.isArray(kept['badges'])) return [];
        return kept['badges'].filter((id): id is string => typeof id === 'string');
    } catch {
        // Blocked storage, or a row nobody can read.
        return [];
    }
}

/** Keep `badges` as `userId`'s card's. Blocked storage costs the offline answer only. */
export function keepCardBadges(userId: number, badges: readonly string[]): void {
    try {
        localStorage.setItem(KEY, JSON.stringify({ user: userId, badges }));
    } catch {
        /* a full or blocked quota */
    }
}
