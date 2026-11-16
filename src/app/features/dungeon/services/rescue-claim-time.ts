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
