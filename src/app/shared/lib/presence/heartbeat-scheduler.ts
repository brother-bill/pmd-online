/** The four timer calls the scheduler makes; specs pass fake ones. */
export interface SchedulerTimers {
    setInterval(fn: () => void, ms: number): unknown;
    clearInterval(handle: unknown): void;
    setTimeout(fn: () => void, ms: number): unknown;
    clearTimeout(handle: unknown): void;
}

export interface HeartbeatSchedulerOptions {
    intervalMs: number;
    pauseAfterHiddenMs: number;
}

const GLOBAL_TIMERS: SchedulerTimers = {
    setInterval: (fn, ms) => globalThis.setInterval(fn, ms),
    clearInterval: handle => globalThis.clearInterval(handle as ReturnType<typeof setInterval>),
    setTimeout: (fn, ms) => globalThis.setTimeout(fn, ms),
    clearTimeout: handle => globalThis.clearTimeout(handle as ReturnType<typeof setTimeout>),
};

/**
 * A repeating call that rests while the tab is out of sight (#3524).
 *
 * `start()` calls `tick` at once and then every `intervalMs`. While the
 * page is hidden the ticks carry on for `pauseAfterHiddenMs`, so a player
 * who switches tabs for a minute is still counted, and past that they stop:
 * a tab left open in the background all night is not someone playing.
 * `setHidden(false)` (the tab shown again, or the window focused) resumes a
 * paused schedule with a tick at once, so the count catches up straight
 * away rather than a whole interval later. A hidden spell shorter than the
 * pause changes nothing.
 *
 * `pauseAfterHiddenMs: 0` pauses the moment the tab is hidden, which is
 * what a poll for something on screen wants (`PopulationService`).
 *
 * Pure: the timers come in through `timers`, so a spec drives it with fake
 * ones and nothing here touches `document`.
 */
export class HeartbeatScheduler {
    private started = false;
    private hidden = false;
    private interval: unknown = null;
    private pauseTimer: unknown = null;

    constructor(
        private readonly tick: () => void,
        private readonly options: HeartbeatSchedulerOptions,
        private readonly timers: SchedulerTimers = GLOBAL_TIMERS,
    ) {}

    /** Started, and not resting behind a hidden tab. */
    get beating(): boolean {
        return this.interval !== null;
    }

    /** Tick now and every interval. A second call does nothing. */
    start(): void {
        if (this.started) return;
        this.started = true;
        if (this.hidden) this.armPause();
        this.beat();
    }

    /** Stop for good (until the next `start`). */
    stop(): void {
        this.started = false;
        this.rest();
        this.disarmPause();
    }

    /** The tab was hidden (true) or shown or focused (false). */
    setHidden(hidden: boolean): void {
        if (hidden === this.hidden) {
            // A focus on a tab that never went hidden: nothing to resume.
            return;
        }
        this.hidden = hidden;
        if (!this.started) return;
        if (hidden) {
            this.armPause();
            return;
        }
        this.disarmPause();
        if (!this.beating) this.beat();
    }

    private armPause(): void {
        this.disarmPause();
        if (this.options.pauseAfterHiddenMs <= 0) {
            this.rest();
            return;
        }
        this.pauseTimer = this.timers.setTimeout(() => {
            this.pauseTimer = null;
            this.rest();
        }, this.options.pauseAfterHiddenMs);
    }

    private disarmPause(): void {
        if (this.pauseTimer === null) return;
        this.timers.clearTimeout(this.pauseTimer);
        this.pauseTimer = null;
    }

    /** Tick now, then every interval from now. */
    private beat(): void {
        this.rest();
        if (this.hidden && this.options.pauseAfterHiddenMs <= 0) return;
        this.interval = this.timers.setInterval(() => this.tick(), this.options.intervalMs);
        this.tick();
    }

    private rest(): void {
        if (this.interval === null) return;
        this.timers.clearInterval(this.interval);
        this.interval = null;
    }
}
