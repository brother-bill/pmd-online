import type { AnnouncerLine } from './kitchen-announcements';

/**
 * The live region's pacing (doc 45 §6.2): **at most one line a second**,
 * urgent lines (a burn, a customer about to walk out) jump the queue.
 *
 * A busy kitchen produces lines faster than a screen reader can say them,
 * and a polite region that is rewritten mid-sentence says neither line. So
 * the queue is bounded: past `maxPolite` the OLDEST polite line goes — a
 * wave from twenty seconds ago is not news any more — while urgent lines
 * are kept (there are few of them, and every one matters).
 *
 * Pure and clock-injected: the component calls `take(now)` on a timer, a
 * spec calls it with numbers.
 */
export class AnnouncerQueue {
    private readonly urgent: AnnouncerLine[] = [];
    private readonly polite: AnnouncerLine[] = [];
    private lastAt = -Infinity;

    constructor(
        private readonly gapMs = 1000,
        private readonly maxPolite = 4,
    ) {}

    push(line: AnnouncerLine): void {
        if (line.urgent) {
            this.urgent.push(line);
            return;
        }
        this.polite.push(line);
        if (this.polite.length > this.maxPolite) this.polite.shift();
    }

    /** The next line to speak, if one is waiting and a second has passed since the last. */
    take(now: number): AnnouncerLine | null {
        if (now - this.lastAt < this.gapMs) return null;
        const line = this.urgent.shift() ?? this.polite.shift() ?? null;
        if (line) this.lastAt = now;
        return line;
    }

    get size(): number {
        return this.urgent.length + this.polite.length;
    }

    clear(): void {
        this.urgent.length = 0;
        this.polite.length = 0;
    }
}
