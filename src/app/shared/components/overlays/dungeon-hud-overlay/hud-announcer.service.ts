import { DestroyRef, Injectable, inject, signal } from '@angular/core';

/** The shortest gap between two spoken HUD messages (doc 69 §6.1). */
export const HUD_ANNOUNCE_INTERVAL_MS = 700;

/** How many urgent messages may wait their turn; older ones give way. */
export const HUD_ANNOUNCE_QUEUE_MAX = 4;

/**
 * The dungeon HUD's one screen-reader voice (doc 69 §6.1, ticket H7).
 *
 * The overlay renders `message()` into ONE visually hidden `role="status"`
 * (polite). Everything the HUD wants said goes through `announce`: a
 * teammate going down, crossing low HP, a request done, and the log lines
 * the "Read battle log aloud" setting forwards (H8).
 *
 * A dungeon writes several things a turn, so this is rate-limited to one
 * message per `HUD_ANNOUNCE_INTERVAL_MS` and coalesces a burst: of the
 * ordinary messages that arrive inside one gap, only the LAST is spoken
 * (the newest state wins). An urgent message (a `danger` line, a teammate
 * down) is never coalesced away: it queues, and the queue is spoken before
 * any coalesced message.
 *
 * Root-provided because the chat widget (a canvas sibling, outside the HUD
 * overlay) forwards log lines into it.
 */
@Injectable({ providedIn: 'root' })
export class HudAnnouncerService {
    private readonly _message = signal('');
    /** What the live region holds right now. */
    readonly message = this._message.asReadonly();

    private readonly urgent: string[] = [];
    private latest: string | null = null;
    private timer: ReturnType<typeof setTimeout> | null = null;
    private lastSpokenAt = Number.NEGATIVE_INFINITY;

    constructor() {
        inject(DestroyRef).onDestroy(() => this.clear());
    }

    /** Say `text` politely, now or at the next free slot. */
    announce(text: string, options: { urgent?: boolean } = {}): void {
        const said = text.trim();
        if (!said) return;
        if (options.urgent) {
            this.urgent.push(said);
            if (this.urgent.length > HUD_ANNOUNCE_QUEUE_MAX) this.urgent.shift();
        } else {
            this.latest = said;
        }
        this.pump();
    }

    /** Forget everything pending and empty the region (a run ended). */
    clear(): void {
        if (this.timer !== null) clearTimeout(this.timer);
        this.timer = null;
        this.urgent.length = 0;
        this.latest = null;
        this._message.set('');
    }

    private pump(): void {
        if (this.timer !== null) return;
        const wait = this.lastSpokenAt + HUD_ANNOUNCE_INTERVAL_MS - Date.now();
        if (wait > 0) {
            this.timer = setTimeout(() => {
                this.timer = null;
                this.pump();
            }, wait);
            return;
        }
        let next: string | null;
        if (this.urgent.length > 0) {
            next = this.urgent.shift() ?? null;
        } else {
            next = this.latest;
            this.latest = null;
        }
        if (next === null) return;
        this.speak(next);
        if (this.urgent.length > 0 || this.latest !== null) this.pump();
    }

    private speak(text: string): void {
        // The same words twice in a row would not change the region, and a
        // screen reader says nothing for an unchanged region: a trailing
        // no-break space makes the second one a change.
        const current = this._message();
        this._message.set(current === text ? `${text}\u00a0` : text);
        this.lastSpokenAt = Date.now();
    }
}
