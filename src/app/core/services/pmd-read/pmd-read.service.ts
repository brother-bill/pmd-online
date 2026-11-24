import { Injectable, inject, signal } from '@angular/core';
import { MARKET } from '../../../shared/config/balance.config';
import { retryAfterDelayMs } from '../../../shared/lib/http/retry-after';
import { PmdAuthService } from '../auth/pmd-auth.service';
import { pmdCall, type PmdCallSend } from '../../../shared/lib/http/pmd-call';
import { parsedBy, pmdRequest, type PmdRequestRefused, type PmdRequestResult } from '../../../shared/lib/http/pmd-request';
import { isRecord } from '../../../shared/lib/util/is-record';

export interface PmdReadResult<T> {
    data: T | null;
    source: 'server' | 'local';
    /**
     * The HTTP status, when the server answered and the answer was not ok.
     *
     * `source` alone cannot carry this: `local` means "here is the last good
     * answer", which is the same word for a cache hit and for a request the
     * server refused. A caller that needs to TELL THE PLAYER something went
     * wrong — the Guild Register surfaces a 404 rather than failing silently —
     * cannot distinguish the two without it. Absent means no server response to
     * report: fresh cache, no session, a network error or an abort.
     */
    status?: number;
}

/** How the call form reads. */
export interface PmdReadOptions {
    /**
     * The route is public (`security: []` in its contract: the Wares stock,
     * Kecleon's stall), so a guest reads it too. Without it a signed-out read
     * sends nothing. The cache still empties on every change of account, so a
     * public answer is never kept across one either.
     */
    public?: boolean;
}

interface ReadEntry {
    data: unknown;
    freshUntil: number;
    retryAt: number;
    pending?: Promise<PmdReadResult<unknown>>;
}

/** One owner for the Post and register reads sharing the API's read budget. */
@Injectable({ providedIn: 'root' })
export class PmdReadService {
    private readonly auth = inject(PmdAuthService);
    private readonly entries = new Map<string, ReadEntry>();
    /**
     * Whose reads the cache holds: the signed-in account (its version and
     * id), null when signed out. A change of account empties it, so private
     * data never crosses a sign-out or an account switch.
     */
    private account: string | null = null;
    private retryAt = 0;
    private backoffMs: number = MARKET.readBackoffMs;
    readonly rateLimited = signal(false);
    /** Response evidence for diagnostics; cf-ray alone also appears on proxied origin errors. */
    readonly lastRateLimit = signal<{
        origin: 'nestjs' | 'cloudflare' | 'unknown';
        cfRay: string | null;
        retryAfter: string | null;
    } | null>(null);

    private currentAccount(): string | null {
        if (!this.auth.isSignedIn()) return null;
        return `${this.auth.accountVersion}:${this.auth.user()?.id ?? ''}`;
    }

    /**
     * A shared read, by its path (`pmdRequest`) or through a `send`
     * (`pmdCall`: a route definition's is `pmdRouteSend`, the generated
     * client's a `Pmd*Service` method).
     *
     * In the call form `key` is the path the call requests, query included,
     * exactly as the path form would name it: the dedupe, the cache and
     * `invalidate()`'s prefixes all go by it, so the two forms of one read
     * share an entry. The path form goes once every reader has moved.
     *
     * Signed out, nothing is sent unless the call form says the route is
     * public ({@link PmdReadOptions}).
     */
    read<T>(path: string, parse: (body: unknown) => T | null): Promise<PmdReadResult<T>>;
    read<T>(
        key: string,
        send: PmdCallSend,
        parse: (body: unknown) => T | null,
        options?: PmdReadOptions,
    ): Promise<PmdReadResult<T>>;
    async read<T>(
        path: string,
        sendOrParse: PmdCallSend | ((body: unknown) => T | null),
        callParse?: (body: unknown) => T | null,
        options?: PmdReadOptions,
    ): Promise<PmdReadResult<T>> {
        try {
            const parse = callParse ?? (sendOrParse as (body: unknown) => T | null);
            const call = { schema: parsedBy(parse), timeoutMs: MARKET.requestTimeoutMs, session: this.auth };
            const request = callParse
                ? () => pmdCall(sendOrParse as PmdCallSend, call)
                : () => pmdRequest({ path, ...call });
            const account = this.currentAccount();
            if (this.account !== account) {
                this.entries.clear();
                this.account = account;
                this.retryAt = 0;
                this.backoffMs = MARKET.readBackoffMs;
                this.rateLimited.set(false);
            }
            if (account === null && !options?.public) return { data: null, source: 'local' };
            let entry = this.entries.get(path);
            if (!entry) {
                // Bound the cache even when a player visits many different market queries.
                if (this.entries.size >= MARKET.readCacheEntries) {
                    const oldest = [...this.entries].find(([, value]) => !value.pending);
                    if (oldest) this.entries.delete(oldest[0]);
                }
                entry = { data: null, freshUntil: 0, retryAt: 0 };
                this.entries.set(path, entry);
            }
            if (entry.pending) return entry.pending as Promise<PmdReadResult<T>>;
            const now = Date.now();
            if (now < this.retryAt || now < entry.retryAt) {
                return { data: entry.data as T | null, source: 'local' };
            }
            if (now < entry.freshUntil) {
                return { data: entry.data as T, source: 'server' };
            }
            const pending = this.fetchRead(path, account, request, entry);
            entry.pending = pending;
            try {
                return await pending;
            } finally {
                entry.pending = undefined;
            }
        } catch {
            // Auth refresh can fail too; a background read must never reject into the hub.
            return { data: null, source: 'local' };
        }
    }

    /**
     * Drop cached reads a write just made stale, including requests started
     * before the write.
     *
     * `paths` are PREFIXES, and passing none still clears everything — a
     * caller that cannot name what it changed must assume it changed all of
     * it. Naming them matters because this cache is shared: the register
     * blowing the whole map on every mint threw away the Post's listings and
     * the player's alias too, and each of those then had to be re-fetched
     * out of the same rate-limited budget the write had just spent.
     */
    invalidate(paths?: readonly string[]): void {
        if (!paths) {
            this.entries.clear();
            return;
        }
        for (const key of [...this.entries.keys()]) {
            if (paths.some(prefix => key.startsWith(prefix))) this.entries.delete(key);
        }
    }

    private async fetchRead<T>(
        path: string,
        account: string | null,
        request: () => Promise<PmdRequestResult<T>>,
        entry: ReadEntry,
    ): Promise<PmdReadResult<T>> {
        const current = () => this.account === account && this.entries.get(path) === entry;
        /** Set once the server answers with a status that is not ok. */
        let refusedStatus: number | undefined;
        const answer = await request();
        if (answer.ok) {
            const data = answer.data;
            if (!current()) return { data: null, source: 'local' };
            entry.data = data;
            entry.freshUntil = Date.now() + MARKET.readCacheMs;
            entry.retryAt = 0;
            // Another concurrent endpoint may have just received a 429.
            if (Date.now() >= this.retryAt) {
                this.rateLimited.set(false);
                this.backoffMs = MARKET.readBackoffMs;
                return { data, source: 'server' };
            }
            return { data, source: 'local' };
        }
        // Network, timeout and malformed responses all use the last good answer.
        // Remembered across the early returns below: the server DID answer,
        // and a caller that reports failures needs to know what it said. A
        // 2xx this build cannot read is not a refusal, so it reports none.
        if (answer.refusal !== 'malformed') refusedStatus = answer.status ?? undefined;
        if (answer.refusal === 'rate-limited' && current()) this.backOff(answer);
        if (!current()) return { data: null, source: 'local', status: refusedStatus };
        entry.retryAt = Date.now() + MARKET.readCacheMs;
        return { data: entry.data as T | null, source: 'local', status: refusedStatus };
    }

    private backOff(answer: PmdRequestRefused): void {
        const retryAfter = answer.retryAfter;
        const cfRay = answer.headers?.get('cf-ray') ?? null;
        const now = Date.now();
        const delay = retryAfterDelayMs(retryAfter, this.backoffMs, now);
        this.retryAt = Math.max(this.retryAt, now + delay);
        this.backoffMs = Math.min(this.backoffMs * 2, MARKET.readMaxBackoffMs);
        this.rateLimited.set(true);
        // Nest answers a throttle with its JSON error; an edge (Cloudflare's
        // rate-limit page) with HTML, which is no JSON at all.
        const body = answer.body;
        const nest = isRecord(body) && body['statusCode'] === 429 && typeof body['message'] === 'string';
        this.lastRateLimit.set({
            origin: nest ? 'nestjs' : cfRay && body === null ? 'cloudflare' : 'unknown',
            cfRay,
            retryAfter,
        });
    }
}

