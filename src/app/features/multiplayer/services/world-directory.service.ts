import { DestroyRef, Injectable, inject, signal } from '@angular/core';
import { WorldDirectorySchema, type WorldDirectory } from '@singularity/pmd-contracts';
import { BALANCE } from '../../../shared/config/balance.config';
import type { DirectoryFailureCause } from '../lib/world-availability';
import { WorldConfigService } from './world-config.service';

/**
 * How the last `GET /worlds` went (owner 2026-12-02): why it failed, or null
 * when it answered; how many tries it took (a failed try is retried once);
 * how long the last try took; and when it ended (epoch ms).
 */
export interface DirectoryLoadFacts {
    failure: DirectoryFailureCause | null;
    attempts: number;
    durationMs: number;
    at: number;
}

/** One try's outcome: the directory, or why there is none. */
type DirectoryTry = { worlds: WorldDirectory } | { failure: DirectoryFailureCause };

/**
 * The relay's directory as an https URL: `environment.worldUrl` is the
 * socket (`wss://world.pmd-online.com`), and `GET /worlds` is the same host
 * over http(s) (doc 50 §14). `null` when no world is configured.
 */
export function worldDirectoryUrl(worldUrl: string): string | null {
    if (!worldUrl) return null;
    try {
        const url = new URL(worldUrl);
        url.protocol = url.protocol === 'ws:' ? 'http:' : 'https:';
        url.pathname = `${url.pathname.replace(/\/+$/, '')}/worlds`;
        url.search = '';
        url.hash = '';
        return url.toString();
    } catch {
        return null;
    }
}

/**
 * The public world list (doc 50 §4): `[{ id, name, population, capacity,
 * open }]`, readable before sign-in so the Zosma row can say "Zosma 23/50".
 *
 * No ticket and no api-time: it is the relay's own public endpoint. Fail-soft
 * like every read here, and P2P parties are untouched by it.
 *
 * One slow answer is not an outage (owner 2026-12-02). A try that fails
 * (`directoryTimeoutMs` without an answer, an HTTP error, a body that is not
 * the contract, the network) is tried once more after `directoryRetryMs`.
 * When both fail, the last directory that loaded is kept, with `stale` set,
 * until `directoryStaleMs` after it loaded; the row then still shows its
 * count, marked out of date. Only with nothing that recent is `worlds` null,
 * which the row shows as "Zosma is unavailable". While a stale directory is
 * shown, the service asks again by itself when its window closes, so a stale
 * count never outlives the window. `lastLoad` says how the last load went,
 * for the "Town world unavailable" report (`WorldAvailabilityService`).
 */
@Injectable({ providedIn: 'root' })
export class WorldDirectoryService {
    private readonly config = inject(WorldConfigService);
    private readonly _worlds = signal<WorldDirectory | null>(null);
    /**
     * The directory to show: the last that loaded while it is fresh or
     * within its stale window, otherwise null (never loaded, or nothing
     * recent enough).
     */
    readonly worlds = this._worlds.asReadonly();
    private readonly _stale = signal(false);
    /** `worlds` is a directory kept from before a load that failed. */
    readonly stale = this._stale.asReadonly();
    private readonly _lastLoad = signal<DirectoryLoadFacts | null>(null);
    /** How the last load went; null before the first one ended. */
    readonly lastLoad = this._lastLoad.asReadonly();

    private inFlight: Promise<WorldDirectory | null> | null = null;
    /** The last directory that loaded and when (epoch ms). */
    private lastGood: { worlds: WorldDirectory; at: number } | null = null;
    /** Asks again when a stale directory's window closes. */
    private staleTimer: ReturnType<typeof setTimeout> | null = null;

    constructor() {
        inject(DestroyRef).onDestroy(() => this.clearStaleTimer());
    }

    /** Ask the relay for its worlds. Concurrent callers share one request. */
    load(): Promise<WorldDirectory | null> {
        this.inFlight ??= this.fetchDirectory().finally(() => {
            this.inFlight = null;
        });
        return this.inFlight;
    }

    private async fetchDirectory(): Promise<WorldDirectory | null> {
        const url = worldDirectoryUrl(this.config.url());
        if (url === null) {
            this.lastGood = null;
            this.show(null, false);
            return null;
        }
        const { directoryRetryMs, directoryStaleMs } = BALANCE.worldAvailability;
        let attempts = 1;
        let started = Date.now();
        let outcome = await this.tryOnce(url);
        if ('failure' in outcome) {
            await new Promise(resolve => setTimeout(resolve, directoryRetryMs));
            attempts = 2;
            started = Date.now();
            outcome = await this.tryOnce(url);
        }
        const now = Date.now();
        const failure = 'failure' in outcome ? outcome.failure : null;
        this._lastLoad.set({ failure, attempts, durationMs: Math.max(0, now - started), at: now });
        if (!('failure' in outcome)) {
            this.lastGood = { worlds: outcome.worlds, at: now };
            this.clearStaleTimer();
            this.show(outcome.worlds, false);
            return outcome.worlds;
        }
        const kept = this.lastGood;
        const left = kept === null ? 0 : kept.at + directoryStaleMs - now;
        if (kept === null || left <= 0) {
            this.clearStaleTimer();
            this.show(null, false);
            return null;
        }
        this.show(kept.worlds, true);
        this.clearStaleTimer();
        this.staleTimer = setTimeout(() => {
            this.staleTimer = null;
            void this.load();
        }, left);
        return kept.worlds;
    }

    /** One `GET /worlds`, bounded by `directoryTimeoutMs`. */
    private async tryOnce(url: string): Promise<DirectoryTry> {
        const controller = new AbortController();
        let timedOut = false;
        const timer = setTimeout(() => {
            timedOut = true;
            controller.abort();
        }, BALANCE.worldAvailability.directoryTimeoutMs);
        try {
            let res: Response;
            try {
                res = await fetch(url, { signal: controller.signal });
            } catch {
                return { failure: timedOut ? 'directory-timeout' : 'directory-network' };
            }
            if (!res.ok) return { failure: `directory-http-${res.status}` };
            let body: unknown;
            try {
                body = await res.json();
            } catch {
                return { failure: timedOut ? 'directory-timeout' : 'directory-parse' };
            }
            const parsed = WorldDirectorySchema.safeParse(body);
            return parsed.success ? { worlds: parsed.data } : { failure: 'directory-parse' };
        } finally {
            clearTimeout(timer);
        }
    }

    private show(worlds: WorldDirectory | null, stale: boolean): void {
        this._worlds.set(worlds);
        this._stale.set(stale);
    }

    private clearStaleTimer(): void {
        if (this.staleTimer !== null) clearTimeout(this.staleTimer);
        this.staleTimer = null;
    }
}
