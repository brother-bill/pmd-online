import { DestroyRef, Injectable, inject } from '@angular/core';
import { TURN_UNCONFIGURED_CODE, TurnCredentialsSchema, type TurnCredentials } from '@singularity/pmd-contracts';
import { environment } from '../../../../environments/environment';
import { BALANCE } from '../../../shared/config/balance.config';
import { PmdAuthService } from '../auth/pmd-auth.service';
import { MpEventLogService, type MpTurnFetchOutcome } from './mp-event-log.service';

/** One set, and the local clock it is judged by (never the server's `expiresAt`). */
interface CachedSet {
    credentials: TurnCredentials;
    /** When a new set is asked for: `turnCredentialsRefreshFraction` of the TTL. */
    refreshAt: number;
    /** When this set stops being handed out at all. */
    expiresAt: number;
}

/**
 * api-time's short-lived TURN credentials (doc 52 §2.4): `GET
 * /pmd/turn-credentials` with the player's bearer, answered with the
 * `TurnCredentials` contract. The party room hands them to Trystero as its
 * `turnConfig`, so a pair that no direct route connects (two phones on
 * cellular, doc 52 §1) can still meet through the relay.
 *
 * TURN is an extra, never a gate, so nothing here rejects: signed out, a 503
 * (`turn_unconfigured`, every deployment until the relay is applied), a body
 * the contract refuses, a network error or a timeout are all `null`, and the
 * caller joins STUN-only exactly as it did before TURN existed. Unlike
 * `WorldTicketService`, which rejects because a failed ticket IS a failed
 * attempt.
 *
 * `current()` answers within `BALANCE.turnCredentialsTimeoutMs`. The request
 * behind it keeps going for up to `turnCredentialsFetchTimeoutMs`, and a set
 * that lands after the answer was `null` still reaches every `watch`er — so a
 * slow first fetch on a cold phone costs the room its TURN for a second, not
 * for its whole life. While somebody watches, a set is re-fetched at
 * `turnCredentialsRefreshFraction` of its TTL and handed to them.
 *
 * Every fetch, the join's, a prefetch's and each refresh's, ends in one
 * `turn-creds` entry in the multiplayer event log (doc 52 §4): `ok
 * ttl=3600`, `unconfigured`, `signed-out`, `timeout` or `error`. A set served
 * from the cache is no fetch and logs nothing.
 */
@Injectable({ providedIn: 'root' })
export class TurnCredentialsService {
    private readonly auth = inject(PmdAuthService);
    private readonly eventLog = inject(MpEventLogService);

    private cached: CachedSet | null = null;
    private inFlight: Promise<TurnCredentials | null> | null = null;
    private readonly listeners = new Set<(credentials: TurnCredentials) => void>();
    private refreshTimer: ReturnType<typeof setTimeout> | undefined;

    constructor() {
        inject(DestroyRef).onDestroy(() => this.disarmRefresh());
    }

    /**
     * The set to join with: the cached one while it is short of its refresh
     * point, otherwise a fresh fetch — or, if that fails, the cached one while
     * it has not yet expired. `null` once `turnCredentialsTimeoutMs` has
     * passed with no answer.
     */
    async current(): Promise<TurnCredentials | null> {
        const fresh = this.fresh();
        if (fresh) return fresh;
        let timer: ReturnType<typeof setTimeout> | undefined;
        const bound = new Promise<null>(resolve => {
            timer = setTimeout(() => resolve(null), BALANCE.turnCredentialsTimeoutMs);
        });
        try {
            return (await Promise.race([this.fetchShared(), bound])) ?? this.stillValid();
        } finally {
            clearTimeout(timer);
        }
    }

    /**
     * A join is coming (the Play Together dialog opened, a Zosma invite is
     * on screen, a remembered party is about to be rejoined): start the
     * fetch now, so the `current()` that join makes finds the set cached
     * instead of waiting on it. Trystero builds its pooled offers at
     * `joinRoom`, so a set that lands after that bound never reaches them
     * (#1406 audit §3.4: ICE failed 4/4 when the late side's pooled offer
     * was the one used).
     *
     * Does nothing while a cached set is short of its refresh point, and
     * nothing at all while signed out — no request and no `signed-out`
     * entry, which the join's own `current()` still logs exactly as before.
     * Shares the in-flight request with any `current()` or refresh, never
     * rejects, and never arms the refresh timer: that stays `watch()`'s.
     */
    prefetch(): void {
        void this.prefetchOnce();
    }

    private async prefetchOnce(): Promise<void> {
        if (this.fresh()) return;
        try {
            // Waits for the restored session's check, so a revoked one asks
            // api-time for nothing; every later join finds it long resolved.
            await this.auth.sessionReady;
            if (!(await this.auth.getValidAccessToken())) return;
        } catch {
            return;
        }
        // A join that raced the wait above may have fetched already.
        if (this.fresh()) return;
        await this.fetchShared();
    }

    /** A cached set short of its refresh point: hand it out, fetch nothing. */
    private fresh(): TurnCredentials | null {
        return this.cached && Date.now() < this.cached.refreshAt ? this.cached.credentials : null;
    }

    /**
     * Call `listener` with every set fetched from now on, until the returned
     * function is called. The refresh timer runs only while somebody watches:
     * an idle square asks api-time for nothing.
     */
    watch(listener: (credentials: TurnCredentials) => void): () => void {
        this.listeners.add(listener);
        this.armRefresh();
        return () => {
            this.listeners.delete(listener);
            if (this.listeners.size === 0) this.disarmRefresh();
        };
    }

    private stillValid(): TurnCredentials | null {
        return this.cached && Date.now() < this.cached.expiresAt ? this.cached.credentials : null;
    }

    /** One request at a time: a join and a refresh that overlap share it. */
    private fetchShared(): Promise<TurnCredentials | null> {
        this.inFlight ??= this.fetchOnce().finally(() => {
            this.inFlight = null;
        });
        return this.inFlight;
    }

    private async fetchOnce(): Promise<TurnCredentials | null> {
        const controller = new AbortController();
        const timer = setTimeout(() => controller.abort(), BALANCE.turnCredentialsFetchTimeoutMs);
        const fail = (outcome: MpTurnFetchOutcome): null => {
            this.eventLog.turnCredentials(outcome);
            return null;
        };
        try {
            const token = await this.auth.getValidAccessToken();
            if (!token) return fail('signed-out');
            const res = await fetch(`${environment.apiBaseUrl.replace(/\/+$/, '')}/pmd/turn-credentials`, {
                headers: { Authorization: `Bearer ${token}` },
                signal: controller.signal,
            });
            if (!res.ok) return fail(res.status === 503 && (await isUnconfigured(res)) ? 'unconfigured' : 'error');
            const parsed = TurnCredentialsSchema.safeParse(await res.json());
            if (!parsed.success) return fail('error');
            this.eventLog.turnCredentials(`ok ttl=${parsed.data.ttlSeconds}`);
            this.store(parsed.data);
            return parsed.data;
        } catch {
            // Offline, aborted, a body that is not JSON, or an auth service
            // that could not be asked: STUN-only, as before TURN existed.
            return fail(controller.signal.aborted ? 'timeout' : 'error');
        } finally {
            clearTimeout(timer);
        }
    }

    private store(credentials: TurnCredentials): void {
        const now = Date.now();
        const ttlMs = credentials.ttlSeconds * 1000;
        this.cached = {
            credentials,
            refreshAt: now + ttlMs * BALANCE.turnCredentialsRefreshFraction,
            expiresAt: now + ttlMs,
        };
        for (const listener of [...this.listeners]) listener(credentials);
        this.disarmRefresh();
        this.armRefresh();
    }

    private armRefresh(): void {
        if (this.refreshTimer !== undefined || this.listeners.size === 0 || !this.cached) return;
        const delay = Math.max(0, this.cached.refreshAt - Date.now());
        this.refreshTimer = setTimeout(() => {
            this.refreshTimer = undefined;
            void this.refresh();
        }, delay);
    }

    private disarmRefresh(): void {
        clearTimeout(this.refreshTimer);
        this.refreshTimer = undefined;
    }

    /**
     * A successful fetch re-arms through `store`. A failed one tries again
     * every `turnCredentialsRetryMs` while the old set still works, and then
     * gives up: the next join asks for itself.
     */
    private async refresh(): Promise<void> {
        if (await this.fetchShared()) return;
        if (this.listeners.size === 0 || this.refreshTimer !== undefined || !this.stillValid()) return;
        this.refreshTimer = setTimeout(() => {
            this.refreshTimer = undefined;
            void this.refresh();
        }, BALANCE.turnCredentialsRetryMs);
    }
}

/** api-time's 503 for a deployment with no TURN server, as opposed to any other 503 on the way. */
async function isUnconfigured(res: Response): Promise<boolean> {
    try {
        const body: unknown = await res.json();
        return typeof body === 'object' && body !== null && (body as { code?: unknown }).code === TURN_UNCONFIGURED_CODE;
    } catch {
        return false;
    }
}
