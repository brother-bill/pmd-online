/**
 * When a relay tick was SENT, as near as this client can tell: what a world
 * peer's report is stamped with (`WorldRoom.onPresenceBatch`), so the
 * square interpolates on the relay's rhythm rather than on our receive times.
 *
 * Zosma's relay coalesces presence onto one `tick` per room every
 * `WORLD_TICK_MS` (doc 50 §5.2), and the frame carries no time of its own.
 * Stamped with `Date.now()` on receipt, a busy main thread or a jittery link
 * moved each report by up to a tick, and the ghosts drawn from them sped up
 * and slowed down on every segment (owner 2026-12-03, 30+ players). Two
 * ticks that queued behind one stall even arrived together, a zero-length
 * segment and a jump.
 *
 * So arrivals are snapped onto the tick grid: each stamp is the previous one
 * plus a whole number of periods (at least one, so two ticks in one stall are
 * still a tick apart), nudged a `gain` share toward the actual arrival so
 * drift and a changed phase are followed. Never more than one period ahead of
 * the arrival, and a silence longer than `resyncMs` starts afresh.
 *
 * A server timestamp on the tick frame would make this exact; it would be a
 * `@singularity/pmd-contracts` and relay change (`WorldTickFrameSchema`).
 */
export class TickClock {
    private last: number | null = null;

    constructor(
        private readonly periodMs: number,
        private readonly gain = 0.1,
        private readonly resyncMs = 2_000,
    ) {}

    /** The stamp for a tick that arrived at `now`. */
    stamp(now: number): number {
        const last = this.last;
        if (last === null || now - last > this.resyncMs || now < last - this.resyncMs) {
            this.last = now;
            return now;
        }
        // Lateness is the usual error (a busy thread, a slow hop), earliness
        // only relative to a late reference: up to 0.7 of a period late is
        // still the next tick, more than 0.3 early is not a tick early.
        const periods = Math.max(1, Math.floor((now - last) / this.periodMs + 0.3));
        const predicted = last + periods * this.periodMs;
        const stamped = Math.min(now + this.periodMs, predicted + (now - predicted) * this.gain);
        this.last = stamped;
        return stamped;
    }

    /** Forget the grid (a new socket, a new room). */
    reset(): void {
        this.last = null;
    }
}
