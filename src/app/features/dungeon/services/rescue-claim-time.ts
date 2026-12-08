/** Only the server deadline is authoritative. A missing deadline stays unknown. */
export function rescueClaimTime(deadline: string | null | undefined, now: number): string | null {
    if (!deadline || !Number.isFinite(now)) return null;
    const expires = Date.parse(deadline);
    if (!Number.isFinite(expires)) return null;
    const minutes = Math.min(5999, Math.max(0, Math.ceil((expires - now) / 60_000)));
    return `${Math.floor(minutes / 60)}h ${minutes % 60}m`;
}

export function hasLiveRescueDeadline(deadline: string | null | undefined, now: number): boolean {
    return !!deadline && Number.isFinite(Date.parse(deadline)) && Date.parse(deadline) > now;
}

/**
 * Time left to a server deadline, short: `45m` under an hour, `5h 59m` from
 * one, `0m` once it has passed. Null when the deadline is missing or
 * unreadable. Used where a short window is the norm (the start-by time, a
 * release unlocking), so "0h 20m" never reads like a long wait.
 */
export function rescueShortTime(deadline: string | null | undefined, now: number): string | null {
    const long = rescueClaimTime(deadline, now);
    if (long === null) return null;
    return long.startsWith('0h ') ? long.slice(3) : long;
}
