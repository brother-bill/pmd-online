/**
 * The battle log's screen-reader voice: new lines spoken through one polite
 * live region, throttled (owner 2026-10-27). A busy turn lands a dozen lines
 * in a second; read one by one they would queue speech long past the fight
 * they describe. So lines gather for at least `intervalMs` after the last
 * announcement, and each announcement is the latest `maxLines` of them,
 * after a count of the ones it skipped (`composeAnnouncement`).
 */
export class LogAnnouncer {
    private queue: string[] = [];
    private timer: ReturnType<typeof setTimeout> | null = null;
    private lastAt = Number.NEGATIVE_INFINITY;

    constructor(
        private readonly say: (message: string) => void,
        private readonly compose: (texts: readonly string[]) => string,
        private readonly intervalMs: number,
        private readonly now: () => number = () => Date.now(),
    ) {}

    /** New lines' text, oldest first. */
    push(texts: readonly string[]): void {
        if (texts.length === 0) return;
        this.queue.push(...texts);
        if (this.timer !== null) return;
        // A line in a quiet spell still waits a tick, so the rest of its
        // turn's lines that land in the same frame go in the same breath.
        const wait = Math.max(0, this.lastAt + this.intervalMs - this.now());
        this.timer = setTimeout(() => this.flush(), wait);
    }

    /** Stop: nothing queued is read (the panel closed). */
    dispose(): void {
        if (this.timer !== null) clearTimeout(this.timer);
        this.timer = null;
        this.queue = [];
    }

    private flush(): void {
        this.timer = null;
        if (this.queue.length === 0) return;
        const batch = this.queue;
        this.queue = [];
        this.lastAt = this.now();
        this.say(this.compose(batch));
    }
}

/**
 * One announcement from a batch of lines: the latest `maxLines` of them,
 * after `skipped(n)` ("3 more lines in the log.") when it leaves any out.
 */
export function composeAnnouncement(texts: readonly string[], maxLines: number, skipped: (n: number) => string): string {
    const keep = Math.max(1, maxLines);
    const shown = texts.slice(-keep);
    const more = texts.length - shown.length;
    return [...(more > 0 ? [skipped(more)] : []), ...shown].join(' ');
}
