/**
 * A wait on the host's answer that only counts time the page was awake.
 *
 * A phone that locks, or a tab the browser freezes, runs no timers and
 * delivers no messages. On waking, an overdue timer can run before the
 * answer that has been queued beside it, so a plain `setTimeout` gave up on
 * a host that had answered. One that fires more than `lateMs` past its time
 * slept through part of its wait, and gets the whole wait again from the
 * moment the page woke. A page that stayed awake gives up exactly on time.
 */
export class AwakeTimeout {
    private handle: ReturnType<typeof setTimeout>;
    private due: number;

    constructor(
        private readonly waitMs: number,
        private readonly lateMs: number,
        private readonly giveUp: () => void,
    ) {
        this.due = Date.now() + waitMs;
        this.handle = setTimeout(() => this.fire(), waitMs);
    }

    cancel(): void {
        clearTimeout(this.handle);
    }

    private fire(): void {
        if (Date.now() - this.due <= this.lateMs) {
            this.giveUp();
            return;
        }
        this.due = Date.now() + this.waitMs;
        this.handle = setTimeout(() => this.fire(), this.waitMs);
    }
}
