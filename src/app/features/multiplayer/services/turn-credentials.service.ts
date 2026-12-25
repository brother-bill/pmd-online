import { HttpClient } from '@angular/common/http';
import { DestroyRef, Injectable, inject, signal } from '@angular/core';
import { ONLINE_STANDING_ERRORS, TURN_UNCONFIGURED_CODE, TurnCredentialsSchema, pmdWorld, type TurnCredentials } from '@singularity/pmd-contracts';
import { BALANCE } from '../../../shared/config/balance.config';
import { PmdAuthService } from '../../../core/services/auth/pmd-auth.service';
import { MpEventLogService, type MpTurnFetchOutcome } from './mp-event-log.service';
import { pmdRoute } from '../../../shared/lib/http/pmd-route';
import { isRecord } from '../../../shared/lib/util/is-record';

/** One set, and the local clock it is judged by (never the server's `expiresAt`). */
interface CachedSet {
    credentials: TurnCredentials;
    /** When a new set is asked for: `turnCredentialsRefreshFraction` of the TTL. */
    refreshAt: number;
    /** When this set stops being handed out at all. */
    expiresAt: number;
}

/**
 * A 403 about the account's online standing (`ONLINE_STANDING_ERRORS`): the
 * online-play notice is not accepted, or a ban from online play is in force.
 * Asking again on a timer changes neither.
 */
export type TurnStandingRefusal = Extract<MpTurnFetchOutcome, 'consent-required' | 'banned'>;

/**
 * api-time's short-lived TURN credentials (doc 52 §2.4): `GET
 * /pmd/turn-credentials` (`pmdGetTurnCredentials`) with the player's cookie
 * session, or with none for a signed-out player, who gets a short guest set
 * (owner 2026-12-06; asked for only when a party room opens, never by
 * `prefetch`), answered with the
 * `TurnCredentials` contract. The party room hands them to Trystero as its
 * `turnConfig`, so a pair that no direct route connects (two phones on
 * cellular, doc 52 §1) can still meet through the relay.
 *
 * TURN is an extra, never a gate, so nothing here rejects: a 401 to a
 * guest (an api-time from before guests got TURN), a 503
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
 * `turnCredentialsRefreshFraction` of its TTL and handed to them. A
 * watched room with NO usable set (its join's fetch timed out or failed,
 * or the old set expired with every refresh refused) keeps asking, on
 * `turnCredentialsMissingRetryMs` and then every `turnCredentialsRetryMs`,
 * so TURN is always the fallback a signed-in player's room ends up holding
 * (Sentry PMD-ONLINE-1S, 2026-12-07). Signed out or `turn_unconfigured`, it
 * asks nothing more: the answer would be the same.
 *
 * Nor does it after a 403 about the account's standing: only the player can
 * change an `online_consent_required`, by accepting the online-play notice,
 * and an `online_banned` stands until the ban ends. `standingRefusal` says
 * which, `OpenRoomConsentService` puts the notice or the ban in front of
 * them, and `askAgain` is the fetch once the answer has changed.
 *
 * Every fetch, the join's, a prefetch's and each refresh's, ends in one
 * `turn-creds` entry in the multiplayer event log (doc 52 §4): `ok
 * ttl=3600` (`ok ttl=900 guest` signed out), `unconfigured`, `signed-out`,
 * `consent-required`, `banned`, `timeout` or `error`. A set served
 * from the cache is no fetch and logs nothing.
 */
@Injectable({ providedIn: 'root' })
export class TurnCredentialsService {
    private readonly auth = inject(PmdAuthService);
    /** `GET /pmd/turn-credentials`, through its route definition (`pmdRoute`). */
    private readonly http = inject(HttpClient);
    private readonly eventLog = inject(MpEventLogService);

    private cached: CachedSet | null = null;
    private inFlight: Promise<TurnCredentials | null> | null = null;
    private readonly listeners = new Set<(credentials: TurnCredentials) => void>();
    private refreshTimer: ReturnType<typeof setTimeout> | undefined;
    /** How the last fetch failed, null after a success: whether asking again can help. */
    private lastFailure: MpTurnFetchOutcome | null = null;
    /** Retries spent since the room last held a usable set (`turnCredentialsMissingRetryMs`). */
    private missingRetries = 0;
    private readonly _standingRefusal = signal<TurnStandingRefusal | null>(null);
    /**
     * Why api-time refused this account a set over its online standing. Kept
     * until a fetch succeeds or `askAgain`.
     */
    readonly standingRefusal = this._standingRefusal.asReadonly();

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
     * nothing at all while signed out — no request and no entry. A guest's
     * set is asked for only by the join's own `current()`: the owner's
     * condition (2026-12-06) is that a guest is issued one only when a party
     * connection is actually being set up, not when a dialog opens.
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
            if (!this.auth.isSignedIn()) return;
        } catch {
            return;
        }
        // A join that raced the wait above may have fetched already.
        if (this.fresh()) return;
        await this.fetchShared();
    }

    /**
     * A party link was lost to the network and is about to be re-paired
     * (`PartyRejoinService.linkLost`, doc 49 §7.2 item 5): make sure the set
     * the room holds is one a relay will still take, so the pairing that
     * follows may end on a relay. A set short of its refresh point is left
     * alone (`fresh`). Otherwise this is `current()`: a fetch whose set
     * reaches the room through `watch()` like any refresh (`refreshed`), the
     * old set while it has not expired when the fetch fails (`kept`), or
     * nothing (`none`). The refresh timer would get there too, but a page
     * the browser froze in the background runs its timers only once it
     * thaws, which is the moment its links are re-paired. Never rejects.
     */
    async ensureFresh(): Promise<'fresh' | 'refreshed' | 'kept' | 'none'> {
        if (this.fresh()) return 'fresh';
        let set: TurnCredentials | null;
        try {
            set = await this.current();
        } catch {
            return 'none';
        }
        if (!set) return 'none';
        return this.fresh() === set ? 'refreshed' : 'kept';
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
            if (this.listeners.size > 0) return;
            this.disarmRefresh();
            // The next room starts the missing-set schedule from its start.
            this.missingRetries = 0;
        };
    }

    /**
     * Whose answer api-time gives has changed (the player accepted the
     * online-play notice, or signed in or out under an open room): a watched
     * room asks once now, whatever set it still holds. With nobody watching
     * nothing is asked; the next join does that itself.
     */
    askAgain(): void {
        if (isStandingRefusal(this.lastFailure)) this.lastFailure = null;
        this._standingRefusal.set(null);
        void this.askOnceMore();
    }

    private async askOnceMore(): Promise<void> {
        // A request already out was sent before the change: its answer is the old one.
        if (this.inFlight) await this.inFlight;
        if (this.listeners.size === 0) return;
        this.disarmRefresh();
        await this.refresh();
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
        const fail = (outcome: MpTurnFetchOutcome): null => {
            this.lastFailure = outcome;
            this.eventLog.turnCredentials(outcome);
            if (isStandingRefusal(outcome)) {
                this.disarmRefresh();
                this._standingRefusal.set(outcome);
                return null;
            }
            // A room watching with no usable set asks again (a join's fetch
            // that failed after the room opened lands here). While an old
            // set still works, `refresh` owns the retry.
            if (!this.stillValid()) this.armRefresh();
            return null;
        };
        let signedIn: boolean;
        try {
            signedIn = this.auth.isSignedIn();
        } catch {
            // An auth service that could not be asked: STUN-only too.
            return fail('error');
        }
        // A guest asks too (owner 2026-12-06): api-time answers a caller with
        // no session a short set named by its address. Sent with no session,
        // so a refusal is not answered with a renewal there is none to make.
        const answer = await pmdRoute(pmdWorld.pmdGetTurnCredentials, {}, {
            http: this.http,
            schema: TurnCredentialsSchema,
            timeoutMs: BALANCE.turnCredentialsFetchTimeoutMs,
            ...(signedIn ? { session: this.auth } : {}),
        });
        if (!answer.ok) {
            // Offline, too slow, or a body that is not JSON: STUN-only, as
            // before TURN existed.
            if (answer.refusal === 'timeout') return fail('timeout');
            // An api-time from before guests got TURN refuses one 401: the
            // same answer every time, so it is never asked again.
            if (!signedIn && answer.status === 401) return fail('signed-out');
            if (signedIn && answer.status === 403) {
                const code = codeOf(answer.body);
                if (code === ONLINE_STANDING_ERRORS.consentRequired) return fail('consent-required');
                if (code === ONLINE_STANDING_ERRORS.banned) return fail('banned');
            }
            return fail(answer.status === 503 && isUnconfigured(answer.body) ? 'unconfigured' : 'error');
        }
        this.eventLog.turnCredentials(`ok ttl=${answer.data.ttlSeconds}${signedIn ? '' : ' guest'}`);
        this.store(answer.data);
        return answer.data;
    }

    private store(credentials: TurnCredentials): void {
        this.lastFailure = null;
        this._standingRefusal.set(null);
        this.missingRetries = 0;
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
        if (this.refreshTimer !== undefined || this.listeners.size === 0) return;
        if (isStandingRefusal(this.lastFailure)) return;
        const delay = this.stillValid() && this.cached
            ? Math.max(0, this.cached.refreshAt - Date.now())
            : this.missingSetDelay();
        if (delay === null) return;
        this.refreshTimer = setTimeout(() => {
            this.refreshTimer = undefined;
            void this.refresh();
        }, delay);
    }

    /**
     * No usable set to hand a watcher: when to ask again, or null when
     * asking cannot help (signed out, refused over the account's standing,
     * an unconfigured deployment, or no fetch has failed yet: the join's own
     * is still out, and its answer reaches the watchers either way).
     */
    private missingSetDelay(): number | null {
        if (this.lastFailure !== 'timeout' && this.lastFailure !== 'error') return null;
        const delay = BALANCE.turnCredentialsMissingRetryMs[this.missingRetries] ?? BALANCE.turnCredentialsRetryMs;
        this.missingRetries += 1;
        return delay;
    }

    private disarmRefresh(): void {
        clearTimeout(this.refreshTimer);
        this.refreshTimer = undefined;
    }

    /**
     * A successful fetch re-arms through `store`. A failed one tries again
     * every `turnCredentialsRetryMs` while the old set still works; once
     * there is none, on the missing-set schedule (`missingSetDelay`). One
     * refused over the account's standing waits for `askAgain`.
     */
    private async refresh(): Promise<void> {
        if (await this.fetchShared()) return;
        if (this.listeners.size === 0 || this.refreshTimer !== undefined) return;
        if (isStandingRefusal(this.lastFailure)) return;
        if (!this.stillValid()) {
            this.armRefresh();
            return;
        }
        this.refreshTimer = setTimeout(() => {
            this.refreshTimer = undefined;
            void this.refresh();
        }, BALANCE.turnCredentialsRetryMs);
    }
}

function isStandingRefusal(outcome: MpTurnFetchOutcome | null): outcome is TurnStandingRefusal {
    return outcome === 'consent-required' || outcome === 'banned';
}

/** api-time's 503 for a deployment with no TURN server, as opposed to any other 503 on the way. */
function isUnconfigured(body: unknown): boolean {
    return codeOf(body) === TURN_UNCONFIGURED_CODE;
}

function codeOf(body: unknown): unknown {
    return isRecord(body) ? body['code'] : undefined;
}
