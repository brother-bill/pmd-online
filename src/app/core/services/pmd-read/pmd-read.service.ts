import { Injectable, inject, signal } from '@angular/core';
import { MARKET } from '../../../shared/config/balance.config';
import { retryAfterDelayMs } from '../../../shared/lib/http/retry-after';
import { PmdAuthService } from '../auth/pmd-auth.service';
import { pmdApiFetch } from '../../../shared/lib/http/pmd-api';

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

    async read<T>(path: string, parse: (body: unknown) => T | null): Promise<PmdReadResult<T>> {
        try {
            const account = this.currentAccount();
            if (this.account !== account) {
                this.entries.clear();
                this.account = account;
                this.retryAt = 0;
                this.backoffMs = MARKET.readBackoffMs;
                this.rateLimited.set(false);
            }
            if (account === null) return { data: null, source: 'local' };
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
            const pending = this.fetchRead(path, account, parse, entry);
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
        account: string,
        parse: (body: unknown) => T | null,
        entry: ReadEntry,
    ): Promise<PmdReadResult<T>> {
        const current = () => this.account === account && this.entries.get(path) === entry;
        /** Set once the server answers with a status that is not ok. */
        let refusedStatus: number | undefined;
        const controller = new AbortController();
        const timer = setTimeout(() => controller.abort(), MARKET.requestTimeoutMs);
        try {
            const res = await pmdApiFetch(path, {
                method: 'GET',
                signal: controller.signal,
            }, this.auth);
            if (res.status === 429 && current()) await this.backOff(res);
            const data = res.ok ? parse(await res.json()) : null;
            // Remembered across the early returns below: the server DID answer,
            // and a caller that reports failures needs to know what it said.
            refusedStatus = res.ok ? undefined : res.status;
            if (!current()) return { data: null, source: 'local', status: refusedStatus };
            if (data !== null) {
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
        } catch {
            // Network, timeout and malformed responses all use the last good answer.
        } finally {
            clearTimeout(timer);
        }
        if (!current()) return { data: null, source: 'local', status: refusedStatus };
        entry.retryAt = Date.now() + MARKET.readCacheMs;
        return { data: entry.data as T | null, source: 'local', status: refusedStatus };
    }

    private async backOff(res: Response): Promise<void> {
        const retryAfter = res.headers.get('Retry-After');
        const cfRay = res.headers.get('cf-ray');
        const now = Date.now();
        const delay = retryAfterDelayMs(retryAfter, this.backoffMs, now);
        this.retryAt = Math.max(this.retryAt, now + delay);
        this.backoffMs = Math.min(this.backoffMs * 2, MARKET.readMaxBackoffMs);
        this.rateLimited.set(true);
        const body = await res.text().catch(() => '');
        let nest = false;
        try {
            const error = JSON.parse(body) as { statusCode?: number; message?: unknown };
            nest = error?.statusCode === 429 && typeof error.message === 'string';
        } catch { /* An edge response may be HTML, not Nest JSON. */ }
        this.lastRateLimit.set({
            origin: nest ? 'nestjs' : cfRay && /cloudflare/i.test(body) ? 'cloudflare' : 'unknown',
            cfRay,
            retryAfter,
        });
    }
}
