import { DOCUMENT } from '@angular/common';
import { DestroyRef, Injectable, inject, signal, untracked } from '@angular/core';
import { BALANCE } from '../../../shared/config/balance.config';
import { pmdApiUrl } from '../../../shared/lib/http/pmd-api';
import { HeartbeatScheduler } from '../../../shared/lib/presence/heartbeat-scheduler';
import { parsePopulation } from '../../../shared/lib/presence/population';
import type { Population } from '../../../shared/lib/presence/population';

/**
 * "1,234 rescue teams · 37 players online" (#3524): `GET /api/pmd/population`,
 * read while something is showing it.
 *
 * The title screen and the Zosma row (Play Together, the world roster) each
 * `watch()` while they are up
 * and call what it returns when they go. With at least one watcher and the
 * tab visible, the count is read at once and every
 * `BALANCE.presence.populationPollMs`; a hidden tab stops reading at once
 * and reads again the moment it is shown (`HeartbeatScheduler` with no
 * grace). Nothing is read while nothing shows it, and a second watcher
 * reads at once only while there is no count yet.
 *
 * A public route: no token, so a guest and a signed-in player ask the same
 * question. A failed or malformed read keeps the last good count rather
 * than blanking the counts on one dropped request; there being none yet is
 * `null`, and the counts are then not drawn at all.
 */
@Injectable({ providedIn: 'root' })
export class PopulationService {
    private readonly document = inject(DOCUMENT);

    private readonly current = signal<Population | null>(null);
    /** The last good count, or null before the first one. */
    readonly population = this.current.asReadonly();

    private watchers = 0;
    private inFlight = false;
    private readonly scheduler = new HeartbeatScheduler(() => void this.read(), {
        intervalMs: BALANCE.presence.populationPollMs,
        pauseAfterHiddenMs: 0,
    });

    constructor() {
        const onVisibility = () => this.scheduler.setHidden(this.document.visibilityState === 'hidden');
        this.document.addEventListener('visibilitychange', onVisibility);
        onVisibility();
        inject(DestroyRef).onDestroy(() => {
            this.scheduler.stop();
            this.document.removeEventListener('visibilitychange', onVisibility);
        });
    }

    /** Keep the count fresh while the caller shows it. Call the result once, when it stops. */
    watch(): () => void {
        this.watchers += 1;
        if (this.watchers === 1) this.scheduler.start();
        // A screen that takes over from another one (the title over the
        // square) arrives before the other lets go, so the poll is already
        // running; with no count yet it should not wait out the interval.
        // Untracked: a component calls this from an effect, which must not
        // re-run on every count.
        else if (untracked(this.current) === null && this.document.visibilityState !== 'hidden') void this.read();
        let done = false;
        return () => {
            if (done) return;
            done = true;
            this.watchers -= 1;
            if (this.watchers === 0) this.scheduler.stop();
        };
    }

    private async read(): Promise<void> {
        if (this.inFlight) return;
        this.inFlight = true;
        try {
            const res = await fetch(pmdApiUrl('/pmd/population'), {
                signal: AbortSignal.timeout(BALANCE.presence.requestTimeoutMs),
            });
            if (!res.ok) return;
            const population = parsePopulation(await res.json());
            if (population) this.current.set(population);
        } catch {
            /* offline, or api-time is down: the last count stands */
        } finally {
            this.inFlight = false;
        }
    }
}
