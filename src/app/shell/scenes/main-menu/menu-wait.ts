/**
 * The menu's one waiting line (`MenuControllerService.setBusy`) for one
 * choice, from its press until it is answered.
 *
 * `text` shows once the wait has run longer than `delayMs`, so a choice that
 * is answered at once does not flash it. `say` puts other words up in the
 * meantime, at once, and hands back to `text` afterwards without a gap.
 * It paints only what changed, so a choice that never waited touches nothing.
 */
export class MenuWait {
    private timer?: ReturnType<typeof setTimeout>;
    private overdue = false;
    private said: string | null = null;
    private shown: string | null = null;

    constructor(
        private readonly show: (text: string | null) => void,
        private readonly text: () => string,
        private readonly delayMs: number,
    ) {}

    /** The wait has started. Again while it runs: nothing, the first start counts. */
    begin(): void {
        if (this.overdue || this.timer !== undefined) return;
        this.timer = setTimeout(() => {
            this.timer = undefined;
            this.overdue = true;
            this.paint();
        }, this.delayMs);
    }

    /** These words now, or (null) back to the line's own. */
    say(text: string | null): void {
        this.said = text;
        this.paint();
    }

    /** Take the line down: the choice is answered, or a question is up. */
    end(): void {
        clearTimeout(this.timer);
        this.timer = undefined;
        this.overdue = false;
        this.said = null;
        this.paint();
    }

    private paint(): void {
        const text = this.said ?? (this.overdue ? this.text() : null);
        if (text === this.shown) return;
        this.shown = text;
        this.show(text);
    }
}
