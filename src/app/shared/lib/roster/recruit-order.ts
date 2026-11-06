/**
 * Newest-first recruit order, as the camp list and the camp plea read it
 * (doc 65). Pure: no storage, no Angular.
 *
 * `recruitedAt` is an ISO timestamp in milliseconds, and the wall clock alone
 * cannot order by it: two recruits in one millisecond tie, and a clock that
 * steps back (an NTP correction, a WSL resync) stamps the newer one EARLIER.
 * A tie used to fall back to `SaveService.getRoster()`'s unsorted `find()`,
 * so Mystic Lake's sign read `Dratini, Lapras` on one run and
 * `Lapras, Dratini` on the next (singularity job 5068). Two halves fix it:
 *
 * - **Every new stamp is strictly after the save's newest** (`nextRecruitedAt`,
 *   which `SaveService.addToRoster` stamps with), so the order a player
 *   recruited in is the order the stamps sort in, whatever the clock did.
 * - **A tie left in an older save breaks on id** (`newestRecruitFirst`), so
 *   it is at least the same order on every read.
 */

/** The `recruitedAt` for a new recruit: now, or 1ms after the newest stamp in the roster. */
export function nextRecruitedAt(roster: readonly { recruitedAt?: string }[], now = Date.now()): string {
    let newest = Number.NEGATIVE_INFINITY;
    for (const entry of roster) {
        const at = Date.parse(entry.recruitedAt ?? '');
        if (at > newest) newest = at;
    }
    return new Date(Math.max(now, newest + 1)).toISOString();
}

/** Comparator: newest `recruitedAt` first, ties by id ascending. */
export function newestRecruitFirst(
    a: { id: string; recruitedAt?: string },
    b: { id: string; recruitedAt?: string },
): number {
    return (b.recruitedAt ?? '').localeCompare(a.recruitedAt ?? '') || a.id.localeCompare(b.id);
}
