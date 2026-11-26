import { DOCUMENT } from '@angular/common';
import { HttpClient } from '@angular/common/http';
import { DestroyRef, Injectable, inject, signal, untracked } from '@angular/core';
import { pmdPopulation } from '@singularity/pmd-contracts';
import { BALANCE } from '../../../shared/config/balance.config';
import { pmdRoute } from '../../../shared/lib/http/pmd-route';
import { parsedBy } from '../../../shared/lib/http/pmd-request';
import { HeartbeatScheduler } from '../lib/presence/heartbeat-scheduler';
import { parsePopulation } from '../../../shared/lib/population/population';
import type { Population } from '../../../shared/lib/population/population';
import { ONLINE_FEATURES } from '../../../shared/lib/http/online-features';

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
 * A public route (`pmdGetPopulation`): no session renewal, so a guest and a
 * signed-in player ask the same question. A failed or malformed read keeps
 * the last good count rather than blanking the counts on one dropped
 * request; there being none yet is `null`, and the counts are then not drawn
 * at all.
 */
@Injectable({ providedIn: 'root' })
export class PopulationService {
    private readonly document = inject(DOCUMENT);
    /** `GET /pmd/population`, through its route definition (`pmdRoute`). */
    private readonly http = inject(HttpClient);
    private readonly online = inject(ONLINE_FEATURES);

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
        // The community build has no server to count players on: no poll,
        // and the count stays null, which every reader shows as nothing.
        if (!this.online) return () => undefined;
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
        // Offline, api-time down or a body this build cannot read: the last count stands.
        const answer = await pmdRoute(pmdPopulation.pmdGetPopulation, {}, {
            http: this.http,
            schema: parsedBy(parsePopulation),
            timeoutMs: BALANCE.presence.requestTimeoutMs,
        });
        this.inFlight = false;
        if (answer.ok) this.current.set(answer.data);
    }
}
