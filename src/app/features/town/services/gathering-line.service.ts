import { Injectable, computed, signal } from '@angular/core';
import { BALANCE } from '../../../shared/config/balance.config';

/** What the square is waiting for: the gate's party, or the board's word on a team awaiting rescue. */
export type SquareWait = 'party' | 'rescue';

const SHOWN_AFTER_MS: Record<SquareWait, number> = {
    party: BALANCE.sceneLoading.indicatorAfterMs,
    rescue: BALANCE.sceneLoading.rescueCheckAfterMs,
};

/** The waits of one kind. `due`: they have lasted long enough to be said. */
interface Waiting {
    pending: number;
    due: boolean;
    timer: ReturnType<typeof setTimeout> | undefined;
}

const idle = (): Waiting => ({ pending: 0, due: false, timer: undefined });

/**
 * The square's one-line notice of a wait on the live square (doc 66 §4,
 * "Waits before the door").
 *
 * "Gathering the party…" (`party`) is the gate's two waits before the handoff
 * puts the curtain down. The party starter collects every member's mission
 * offers (up to `partyMissionPlanWaitMs`), and a carried rescue reads its
 * claim over HTTP (`RescueService.listMine` / `listOpen`). The curtain stays
 * up for neither: it would cover the story-choice box the party starter
 * answers right after the offers come in.
 *
 * "Checking on your team's rescue…" (`rescue`, owner 2026-12-30) is an
 * arrival, a reload's included, asking the board whether a team awaiting
 * rescue was brought home, before the expedition board can open.
 *
 * `during(work, wait)` holds the line for one wait. It appears only once a
 * wait has lasted its kind's delay, so a quick answer shows and announces
 * nothing, as a quick door shows no progress line. Waits of one kind that
 * overlap share one showing. Two kinds never share the corner: the line that
 * came up first stays until its last wait settles, and the other follows if
 * it is still due. `clear()` (the handoff starting, the square shutting down)
 * takes the line down at once, whatever is still pending. A wait from before
 * a `clear()` that settles later changes nothing.
 *
 * `GatheringLineComponent` draws it, beside the canvas.
 */
@Injectable({ providedIn: 'root' })
export class GatheringLineService {
    private readonly shown = signal<SquareWait | null>(null);
    /** Which line is on screen, or null. */
    readonly line = this.shown.asReadonly();
    /** Whether a line is on screen. */
    readonly visible = computed(() => this.shown() !== null);

    private readonly repeat = signal(false);
    /** The rescue line was already read out this visit: this showing is drawn, not announced. */
    readonly alreadyHeard = this.repeat.asReadonly();

    private waits: Record<SquareWait, Waiting> = { party: idle(), rescue: idle() };
    private rescueHeard = false;

    /** Hold the line while `work` is pending; resolves (or rejects) as `work` does. */
    async during<T>(work: Promise<T>, wait: SquareWait = 'party'): Promise<T> {
        const waits = this.waits;
        const mine = waits[wait];
        mine.pending++;
        if (!mine.due && mine.timer === undefined) {
            mine.timer = setTimeout(() => {
                mine.timer = undefined;
                mine.due = true;
                if (this.shown() === null) this.show(wait);
            }, SHOWN_AFTER_MS[wait]);
        }
        try {
            return await work;
        } finally {
            if (waits === this.waits && --mine.pending === 0) {
                clearTimeout(mine.timer);
                waits[wait] = idle();
                if (this.shown() === wait) this.show(this.nextDue());
            }
        }
    }

    /** The handoff begins, or the square is left: the line goes now. */
    clear(): void {
        for (const { timer } of Object.values(this.waits)) clearTimeout(timer);
        this.waits = { party: idle(), rescue: idle() };
        this.rescueHeard = false;
        this.show(null);
    }

    private nextDue(): SquareWait | null {
        if (this.waits.party.due) return 'party';
        return this.waits.rescue.due ? 'rescue' : null;
    }

    private show(line: SquareWait | null): void {
        this.repeat.set(line === 'rescue' && this.rescueHeard);
        if (line === 'rescue') this.rescueHeard = true;
        this.shown.set(line);
    }
}
