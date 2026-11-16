import { BALANCE } from '../../../../shared/config/balance.config';

/**
 * Wall time → machine ticks (doc 45 §3.2). The ONLY place a clock meets the
 * kitchen, and it does not read one: the clock is injected, so a spec drives
 * it with a counter and the host drives it with `performance.now()`.
 *
 * An accumulator at `tickHz` (50 ms). At most `maxCatchUpTicks` per `due()`
 * call — past that it DROPS time rather than spiral: a stalled host slows
 * the service for everyone rather than fast-forwarding through it. Solo runs
 * the same runner over a loopback transport.
 *
 * The kitchen-speed assist (§6.4) is the tick length this targets; the
 * machine itself is unchanged by it.
 */
export interface KitchenRunnerOptions {
    /** `BALANCE.restaurant.assist.speed` multiplier: 0.7 = ticks 1/0.7 as long. */
    speed?: number;
    maxCatchUp?: number;
}

export class KitchenRunner {
    readonly tickMs: number;
    private readonly maxCatchUp: number;
    private last: number | null = null;
    private acc = 0;
    private paused = false;
    /** Ms of wall time dropped by the catch-up cap, all told (a diagnostic). */
    dropped = 0;

    constructor(
        private readonly clock: () => number,
        options: KitchenRunnerOptions = {},
    ) {
        const speed = options.speed && options.speed > 0 ? options.speed : 1;
        this.tickMs = 1000 / BALANCE.restaurant.tickHz / speed;
        this.maxCatchUp = options.maxCatchUp ?? BALANCE.restaurant.maxCatchUpTicks;
    }

    /** Start (or restart) counting from now. */
    start(): void {
        this.last = this.clock();
        this.acc = 0;
        this.paused = false;
    }

    /** Solo pauses instead of handing off (§3.2). Time while paused never counts. */
    pause(): void {
        this.paused = true;
    }

    resume(): void {
        if (!this.paused) return;
        this.paused = false;
        this.last = this.clock();
    }

    get isPaused(): boolean {
        return this.paused;
    }

    /** How many ticks to step now, 0…`maxCatchUp`. Call once a frame. */
    due(): number {
        if (this.paused) return 0;
        const now = this.clock();
        if (this.last === null) {
            this.last = now;
            return 0;
        }
        // A clock that steps backwards (a tab restore, a test) costs nothing.
        this.acc += Math.max(0, now - this.last);
        this.last = now;
        let ticks = Math.floor(this.acc / this.tickMs);
        this.acc -= ticks * this.tickMs;
        if (ticks > this.maxCatchUp) {
            this.dropped += (ticks - this.maxCatchUp) * this.tickMs;
            ticks = this.maxCatchUp;
        }
        return ticks;
    }

    /** Fraction of the next tick already elapsed, 0…1 — for interpolating the view. */
    alpha(): number {
        return Math.min(1, this.acc / this.tickMs);
    }
}
