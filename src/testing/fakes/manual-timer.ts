/**
 * A scheduler a spec runs by hand: `set` records a callback due `ms` from
 * this timer's own "now", and nothing fires until the spec calls
 * `advance`. It fits `View3dDeadlineTimer` (`VIEW_3D_DEADLINE_TIMER`), so a
 * mount deadline runs out at the moment the spec chooses, never late
 * because the box is busy (view-3d-fallback.spec, 2026-11-19).
 *
 * Narrower than `vi.useFakeTimers()` on purpose: only what is handed this
 * timer is faked, so `settle`'s macrotasks, Angular's scheduler and the
 * `@defer` machinery stay on the real event loop.
 */
export class ManualTimer {
    private now = 0;
    private nextId = 1;
    private readonly due = new Map<number, { readonly at: number; readonly callback: () => void }>();

    set(callback: () => void, ms: number): number {
        const id = this.nextId++;
        this.due.set(id, { at: this.now + Math.max(0, ms), callback });
        return id;
    }

    clear(handle: unknown): void {
        this.due.delete(handle as number);
    }

    /** How many callbacks are waiting. */
    get pending(): number {
        return this.due.size;
    }

    /**
     * Move "now" on by `ms`, firing every callback that falls due on the
     * way, earliest first (in the order they were set at a tie). One set
     * while firing runs too if it falls due inside the same advance.
     */
    advance(ms: number): void {
        const end = this.now + Math.max(0, ms);
        for (;;) {
            let next: [number, { readonly at: number; readonly callback: () => void }] | null = null;
            for (const entry of this.due) {
                if (entry[1].at <= end && (!next || entry[1].at < next[1].at)) next = entry;
            }
            if (!next) break;
            this.due.delete(next[0]);
            this.now = next[1].at;
            next[1].callback();
        }
        this.now = end;
    }
}
