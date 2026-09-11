import { Injectable, inject, signal } from '@angular/core';
import {
    PAGE_LIMIT_MAX,
    ImportStallSchema,
    MarketPageSchema,
    ParcelListSchema,
    VaultPageSchema,
    WithdrawalResponseSchema,
} from '@singularity/pmd-contracts';
import type {
    ImportStall,
    MarketPage,
    MarketSort,
    Parcel,
    VaultPage,
    Withdrawal,
} from '@singularity/pmd-contracts';
import { environment } from '../../../../environments/environment';
import { MARKET } from '../../../shared/config/balance.config';
import { PmdAuthService } from '../auth/pmd-auth.service';

/** Where an answer came from — carried through exactly like RaidScheduleService. */
export type MarketSource = 'server' | 'local';

/** A market read plus its provenance. `source: 'local'` = the cached face. */
export interface MarketResult<T> {
    data: T;
    source: MarketSource;
}

export interface MarketQuery {
    /**
     * Opaque keyset cursor from a previous page's `nextCursor`; absent = the
     * first page. Never parsed or constructed here — the shared paging
     * contract owns its meaning and changes it when the sort changes.
     */
    cursor?: string;
    sort?: MarketSort;
    /** Free-text filter, matched server-side against the good's name. */
    search?: string;
    /** Restrict to one kind of good. */
    kind?: 'item' | 'pokemon' | 'poke';
}

/** v2: keyset pages (items/nextCursor/hasMore) replaced the offset shape. */
const CACHE_KEY = 'pmd-market-cache-v2';

/** The empty page every offline read falls back to when nothing is cached. */
function emptyPage(): MarketPage {
    return { items: [], nextCursor: null, hasMore: false };
}

/** Page size, clamped to the ceiling the shared paging contract enforces. */
function limitOf(size: number): string {
    return String(Math.min(size, PAGE_LIMIT_MAX));
}

/**
 * Pelipper's Trade Post client (design doc 24 §5–§7).
 *
 * Three rules shape every method here:
 *
 * 1. **Server-authoritative.** Only server-side Vault goods trade. Nothing in
 *    this service reads the bag, storage, roster or carried Poké — the List
 *    and Compose calls take a VAULT ROW ID, never a save payload — and there
 *    is no deposit route to send one to. Withdrawal is the one-way door back
 *    into the save, and SaveService.applyVaultWithdrawal owns that side.
 * 2. **Sign-in gated**, the same shape as `RescueService.request`: no token,
 *    no request. Guests get the read-only face.
 * 3. **Never throws, never blocks the hub.** Server-preferred with a hard
 *    timeout; any failure degrades to the last cached page plus Pelipper's
 *    keyed "the courier is delayed" line. Nothing is ever simulated — an
 *    invented listing is a lie about another player's goods.
 *
 * It also never calls `SyncService.pushSnapshot()`. Pushing the local save
 * because a market read happened would be exactly the client→server save
 * flow the design forbids the market from having.
 */
@Injectable({ providedIn: 'root' })
export class MarketService {
    private readonly auth = inject(PmdAuthService);

    /** Last page the server actually served — the offline face (doc 19 §7). */
    readonly cachedPage = signal<MarketPage | null>(this.readCache());

    /** True after any read failed this session — drives the delayed-courier line. */
    readonly degraded = signal(false);

    private apiUrl(path: string): string {
        return `${environment.apiBaseUrl.replace(/\/+$/, '')}${path}`;
    }

    /**
     * One authenticated request. Null on every failure path — signed out,
     * offline, timed out, non-2xx, or a body that doesn't match the contract
     * (a deployment skew must degrade, not feed half a listing into the UI).
     */
    private async request<T>(
        path: string,
        method: 'GET' | 'POST',
        parse: (body: unknown) => T | null,
        body?: unknown,
    ): Promise<T | null> {
        const token = await this.auth.getValidAccessToken();
        if (!token) return null;
        const controller = new AbortController();
        const timer = setTimeout(() => controller.abort(), MARKET.requestTimeoutMs);
        try {
            const res = await fetch(this.apiUrl(path), {
                method,
                headers: {
                    'Content-Type': 'application/json',
                    Authorization: `Bearer ${token}`,
                },
                body: body === undefined ? undefined : JSON.stringify(body),
                signal: controller.signal,
            });
            if (!res.ok) {
                this.degraded.set(true);
                return null;
            }
            const parsed = parse(await res.json());
            if (parsed === null) {
                console.warn(`[Market] unexpected ${path} shape — showing the cached Post`);
                this.degraded.set(true);
            }
            return parsed;
        } catch {
            this.degraded.set(true);
            return null;
        } finally {
            clearTimeout(timer);
        }
    }

    /** Signed in? The dialog shows the bulletin-board "sign in" affordance when not. */
    get signedIn(): boolean {
        return this.auth.isSignedIn();
    }

    // ─── Market (browse / buy) ───

    /**
     * A page of open listings. Offline (or signed out) this answers with the
     * last page the server served — real goods that were really listed, just
     * possibly stale — and `source: 'local'` so the UI can say so.
     */
    async browse(query: MarketQuery = {}): Promise<MarketResult<MarketPage>> {
        const params = new URLSearchParams({
            limit: limitOf(MARKET.pageSize),
            sort: query.sort ?? 'recent',
        });
        if (query.cursor) params.set('cursor', query.cursor);
        if (query.search) params.set('search', query.search);
        if (query.kind) params.set('kind', query.kind);
        const page = await this.request(`/pmd/market/listings?${params}`, 'GET', body => {
            const parsed = MarketPageSchema.safeParse(body);
            return parsed.success ? parsed.data : null;
        });
        if (page) {
            this.degraded.set(false);
            this.cachedPage.set(page);
            this.writeCache(page);
            return { data: page, source: 'server' };
        }
        return { data: this.cachedPage() ?? emptyPage(), source: 'local' };
    }

    /** Buy a listing. Null = refused/offline; the caller narrates, never throws. */
    async buy(listingId: string): Promise<Withdrawal | null> {
        return this.request(`/pmd/market/listings/${listingId}/buy`, 'POST', body => {
            const parsed = WithdrawalResponseSchema.safeParse(body);
            return parsed.success ? parsed.data.withdrawal : null;
        });
    }

    // ─── My Stall (list / cancel) ───

    /** My open listings. Empty when signed out or offline. */
    async myListings(): Promise<MarketResult<MarketPage>> {
        const page = await this.request('/pmd/market/stall', 'GET', body => {
            const parsed = MarketPageSchema.safeParse(body);
            return parsed.success ? parsed.data : null;
        });
        return page
            ? { data: page, source: 'server' }
            : { data: emptyPage(), source: 'local' };
    }

    /**
     * List a VAULT ROW at a price. The payload is a vault row id and a
     * number — by construction it cannot carry save contents.
     */
    async list(vaultRowId: string, price: number): Promise<boolean> {
        const ok = await this.request('/pmd/market/listings', 'POST', () => true, {
            vaultRowId,
            price: Math.floor(price),
        });
        return ok === true;
    }

    async cancelListing(listingId: string): Promise<boolean> {
        const ok = await this.request(
            `/pmd/market/listings/${listingId}/cancel`,
            'POST',
            () => true,
        );
        return ok === true;
    }

    // ─── Vault (server goods / withdrawal) ───

    async vault(cursor?: string): Promise<MarketResult<VaultPage>> {
        const params = new URLSearchParams({ limit: limitOf(MARKET.vaultPageSize) });
        if (cursor) params.set('cursor', cursor);
        const result = await this.request(`/pmd/market/vault?${params}`, 'GET', body => {
            const parsed = VaultPageSchema.safeParse(body);
            return parsed.success ? parsed.data : null;
        });
        return result
            ? { data: result, source: 'server' }
            : {
                  data: { items: [], nextCursor: null, hasMore: false },
                  source: 'local',
              };
    }

    /**
     * Take a Vault row out of the Post. The server answers with an ack id the
     * caller hands to `SaveService.applyVaultWithdrawal`, which refuses to
     * apply the same id twice.
     */
    async withdraw(vaultRowId: string): Promise<Withdrawal | null> {
        return this.request(`/pmd/market/vault/${vaultRowId}/withdraw`, 'POST', body => {
            const parsed = WithdrawalResponseSchema.safeParse(body);
            return parsed.success ? parsed.data.withdrawal : null;
        });
    }

    // ─── Kecleon Imports (the reference stall) ───

    async imports(): Promise<MarketResult<ImportStall>> {
        const stall = await this.request('/pmd/market/imports', 'GET', body => {
            const parsed = ImportStallSchema.safeParse(body);
            return parsed.success ? parsed.data : null;
        });
        return stall
            ? { data: stall, source: 'server' }
            : { data: { offers: [], refreshedAt: '' }, source: 'local' };
    }

    /** Buy one of the brothers' imports; the good lands in the Vault. */
    async buyImport(itemId: string): Promise<boolean> {
        const ok = await this.request('/pmd/market/imports/buy', 'POST', () => true, { itemId });
        return ok === true;
    }

    /** Sell a VAULT ROW to the brothers (never a bag stack). */
    async sellImport(vaultRowId: string): Promise<boolean> {
        const ok = await this.request('/pmd/market/imports/sell', 'POST', () => true, {
            vaultRowId,
        });
        return ok === true;
    }

    // ─── Parcels ───

    async parcels(): Promise<MarketResult<Parcel[]>> {
        const list = await this.request('/pmd/market/parcels', 'GET', body => {
            const parsed = ParcelListSchema.safeParse(body);
            return parsed.success ? parsed.data.parcels : null;
        });
        return list ? { data: list, source: 'server' } : { data: [], source: 'local' };
    }

    /** Send a Vault row to a friend code. */
    async compose(vaultRowId: string, friendCode: string): Promise<boolean> {
        const ok = await this.request('/pmd/market/parcels', 'POST', () => true, {
            vaultRowId,
            friendCode: friendCode.trim(),
        });
        return ok === true;
    }

    /** Accept an incoming parcel — the good moves into MY Vault, not the save. */
    async acceptParcel(parcelId: string): Promise<boolean> {
        const ok = await this.request(`/pmd/market/parcels/${parcelId}/accept`, 'POST', () => true);
        return ok === true;
    }

    async declineParcel(parcelId: string): Promise<boolean> {
        const ok = await this.request(
            `/pmd/market/parcels/${parcelId}/decline`,
            'POST',
            () => true,
        );
        return ok === true;
    }

    // ─── offline face cache ───

    private readCache(): MarketPage | null {
        try {
            const raw = localStorage.getItem(CACHE_KEY);
            if (!raw) return null;
            const parsed = MarketPageSchema.safeParse(JSON.parse(raw));
            return parsed.success ? parsed.data : null;
        } catch {
            return null;
        }
    }

    private writeCache(page: MarketPage): void {
        try {
            localStorage.setItem(CACHE_KEY, JSON.stringify(page));
        } catch {
            /* storage unavailable — the in-memory cache still serves this session */
        }
    }
}
