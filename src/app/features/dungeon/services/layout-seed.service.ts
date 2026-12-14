import { HttpClient } from '@angular/common/http';
import { Injectable, inject } from '@angular/core';
import { ConnectionHealthService } from '@singularity/ngx-ui';
import { BALANCE } from '../../../shared/config/balance.config';
import { ONLINE_FEATURES } from '../../../shared/lib/http/online-features';
import { offlineSeeds, saltedSeeds, type RunSeeds } from '../../../shared/lib/run-seeds/run-seeds';
import { freshSeed } from '../../../shared/lib/util/rng';
import type { fetchLayoutSeed as FetchLayoutSeedFn } from './layout-seed-fetch';

type FetchLayoutSeed = typeof FetchLayoutSeedFn;

/**
 * What api-time said about one public seed.
 *
 * - `salted`: the layout seed under this build's generator version.
 * - `retired`: a 410. This build's generator is older than the oldest one
 *   api-time still answers: the build is out of date.
 * - `unanswered`: anything else. A build with no server, a network error, a
 *   5xx, a 429, an answer this build cannot read, or no answer within
 *   `BALANCE.layoutSeedTimeoutMs`.
 */
export type LayoutSeedAnswer =
    | { readonly kind: 'salted'; readonly layoutSeed: number }
    | { readonly kind: 'retired' }
    | { readonly kind: 'unanswered' };

/** Why a salted code's run cannot start: no answer, or this build is retired. */
export type LayoutSeedRefusal = 'seed-unreachable' | 'seed-retired';

/** One public seed asked about, and the answer once it is in. */
interface SeedQuestion {
    readonly publicSeed: number;
    readonly answer: Promise<LayoutSeedAnswer>;
    /** The answer once it has arrived, null while it is in flight. */
    settled(): LayoutSeedAnswer | null;
}

/**
 * Salted layout seeds for expeditions (doc 87 §9.2).
 *
 * A public seed is the number a player sees and shares; the floors are built
 * from the layout seed api-time derives from it under a salt it holds for
 * each generator version (`GET /pmd/seeds/layout`, `pmdSeeds.pmdGetLayoutSeed`).
 * This client only ever asks for its own `GENERATOR_VERSION`, one seed per
 * request, and the route is public: guests play expeditions too.
 *
 * Only an EXPEDITION start asks (a registry dungeon entered as itself: the
 * gate's run and a mission code's run). The pit, a raid, a dojo bout, a story
 * run, the tutorial and the seeded runs build from their seed as given, and
 * a party follower, a board rescuer, a reload and a resume never ask: each
 * already holds the layout seed (§9.2.3). The rule, by case:
 *
 * - A fresh run (`takeFresh`): the client draws the public seed and plays
 *   the server's layout seed, or with no answer plays the public seed
 *   unsalted and is marked offline for its whole life. A 410 plays offline
 *   too: those are this build's own floors.
 * - A salted code (`resolveCode`): plays the server's layout seed, and with
 *   no answer is refused by name, never played on other floors under the
 *   code's name. A 410 is refused as an out-of-date build.
 * - An offline code: is its own layout seed, with no request.
 *
 * No waiting at the gate: `prepareFresh` draws the next run's public seed and
 * asks for it as the Set Out gate opens, while the player is still choosing,
 * so the start normally finds the answer already there. The bound only binds
 * when the network is down, and a timeout is reported to
 * `ConnectionHealthService.record` like any slow file.
 *
 * The request itself (the route definition, its schema) is its own chunk,
 * `layout-seed-fetch.ts`, loaded on the first question rather than at boot.
 */
@Injectable({ providedIn: 'root' })
export class LayoutSeedService {
    private readonly http = inject(HttpClient);
    private readonly health = inject(ConnectionHealthService);
    private readonly online = inject(ONLINE_FEATURES);

    /** The next fresh run's public seed and its question, asked as the gate opened. */
    private prepared: SeedQuestion | null = null;

    /**
     * Whether this build can salt a seed at all. A build with no server (the
     * community build) cannot, so every run it plays is offline and every
     * code it mints for a run nobody has played yet says so.
     */
    salts(): boolean {
        return this.online;
    }

    /**
     * Draw the next fresh run's public seed and ask for its layout seed now
     * (the Set Out gate's opening). Kept until a fresh run takes it; asked
     * again when the last answer was none, so a gate opened offline and
     * reopened online gets a salted run.
     */
    prepareFresh(): void {
        if (this.prepared && this.prepared.settled()?.kind !== 'unanswered') return;
        this.prepared = this.ask(freshSeed());
    }

    /**
     * A fresh expedition's seeds: the prepared public seed when the gate
     * asked for one, otherwise a new draw asked for now. Salted when api-time
     * answered, offline (`L = P`) otherwise, a 410 included. Never rejects.
     */
    async takeFresh(): Promise<RunSeeds> {
        const prepared = this.prepared ?? this.ask(freshSeed());
        this.prepared = null;
        const answer = await prepared.answer;
        return answer.kind === 'salted' ? saltedSeeds(prepared.publicSeed, answer.layoutSeed) : offlineSeeds(prepared.publicSeed);
    }

    /**
     * A code's seeds: an offline code is its own layout seed, with no
     * request. A salted code is the server's layout seed for it, or a
     * refusal: `seed-unreachable` when nothing answered (the run must not
     * play other floors under the code's name), `seed-retired` when this
     * build is too old to be answered.
     */
    async resolveCode(code: { readonly seed: number; readonly offline: boolean }): Promise<RunSeeds | LayoutSeedRefusal> {
        if (code.offline) return offlineSeeds(code.seed);
        const answer = await this.ask(code.seed).answer;
        if (answer.kind === 'salted') return saltedSeeds(code.seed, answer.layoutSeed);
        return answer.kind === 'retired' ? 'seed-retired' : 'seed-unreachable';
    }

    /** `GET /pmd/seeds/layout` for one public seed, under this build's generator. */
    private ask(seed: number): SeedQuestion {
        const publicSeed = seed | 0;
        let settled: LayoutSeedAnswer | null = null;
        const answer = this.fetchAnswer(publicSeed).then(reply => (settled = reply));
        return { publicSeed, answer, settled: () => settled };
    }

    private async fetchAnswer(publicSeed: number): Promise<LayoutSeedAnswer> {
        if (!this.online) return { kind: 'unanswered' };
        let fetchLayoutSeed: FetchLayoutSeed;
        try {
            ({ fetchLayoutSeed } = await import('./layout-seed-fetch'));
        } catch {
            // A chunk that would not load is no answer: the run plays offline.
            return { kind: 'unanswered' };
        }
        const startedAt = Date.now();
        const reply = await fetchLayoutSeed(this.http, publicSeed >>> 0, BALANCE.layoutSeedTimeoutMs);
        if (reply.kind !== 'unanswered') return reply;
        if (reply.timedOut) this.health.record('timeout', Date.now() - startedAt);
        return { kind: 'unanswered' };
    }
}
