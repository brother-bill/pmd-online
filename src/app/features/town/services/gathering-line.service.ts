import { Injectable, signal } from '@angular/core';
import { BALANCE } from '../../../shared/config/balance.config';

/**
 * The square's "Gathering the party…" line (doc 66 §4, "Waits before the
 * door"): the gate's two waits that happen on the live square, before the
 * handoff puts the curtain down. The party starter collects every member's
 * mission offers (up to `partyMissionPlanWaitMs`), and a carried rescue
 * reads its claim over HTTP (`RescueService.listMine` / `listOpen`). The
 * curtain stays up for neither: it would cover the story-choice box the
 * party starter answers right after the offers come in.
 *
 * `during(work)` holds the line for one wait. It appears only once a wait
 * has lasted the curtain's own `indicatorAfterMs`, so a quick answer shows
 * and announces nothing, as a quick door shows no progress line. Waits that
 * overlap share one showing. The line goes when the last wait settles, and
 * `clear()` (the handoff starting, the square shutting down) takes it down
 * at once, whatever is still pending. A wait from before a `clear()` that
 * settles later changes nothing.
 *
 * `GatheringLineComponent` draws it, beside the canvas.
 */
@Injectable({ providedIn: 'root' })
export class GatheringLineService {
    private readonly shown = signal(false);
    /** Whether the line is on screen. */
    readonly visible = this.shown.asReadonly();

    private pending = 0;
    private timer: ReturnType<typeof setTimeout> | undefined;
    private generation = 0;

    /** Hold the line while `work` is pending; resolves (or rejects) as `work` does. */
    async during<T>(work: Promise<T>): Promise<T> {
        const generation = this.generation;
        this.pending++;
        if (!this.shown() && this.timer === undefined) {
            this.timer = setTimeout(() => {
                this.timer = undefined;
                if (this.pending > 0) this.shown.set(true);
            }, BALANCE.sceneLoading.indicatorAfterMs);
        }
        try {
            return await work;
        } finally {
            if (generation === this.generation) {
                this.pending--;
                if (this.pending === 0) this.reset();
            }
        }
    }

    /** The handoff begins, or the square is left: the line goes now. */
    clear(): void {
        this.generation++;
        this.reset();
    }

    private reset(): void {
        this.pending = 0;
        if (this.timer !== undefined) clearTimeout(this.timer);
        this.timer = undefined;
        this.shown.set(false);
    }
}
