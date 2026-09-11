import { Injectable, inject, signal } from '@angular/core';
import {
    ImportStockSchema,
    ListingSchema,
    MARKET_ERROR_CODES,
    MarketPageSchema,
    ParcelSchema,
    ParcelsSchema,
    VaultSchema,
    WithdrawalSchema,
    WithdrawalsSchema,
} from '@singularity/pmd-contracts';
import type {
    ImportStockResponse,
    Listing,
    MarketErrorCode,
    MarketPage,
    Parcel,
    ParcelSide,
    VaultResponse,
    Withdrawal,
} from '@singularity/pmd-contracts';
import { environment } from '../../../../environments/environment';
import { MARKET_UI } from '../../../shared/config/balance.config';
import { PmdAuthService } from '../auth/pmd-auth.service';

/** Where an answer came from — carried through exactly like RaidScheduleService. */
export type MarketSource = 'server' | 'local';

/** A market read plus its provenance. `source: 'local'` = the cached face. */
export interface MarketResult<T> {
    data: T;
    source: MarketSource;
}

/** A write either succeeded, or failed with a code Pelipper has a line for. */
export type MarketWrite<T> = { ok: true; data: T } | { ok: false; code: MarketErrorCode };

export interface BrowseQuery {
    /** Opaque keyset cursor from a previous page's `nextCursor`. */
    cursor?: string;
    sort?: 'newest' | 'price-asc' | 'price-desc' | 'expiring';
    kind?: 'item' | 'pokemon';
    itemId?: string;
    species?: string;
}

/** v3: #233's listing shape replaced T6b's placeholder one. */
const CACHE_KEY = 'pmd-market-cache-v3';

const ERROR_CODES = new Set<string>(MARKET_ERROR_CODES);

function emptyPage(): MarketPage {
    return { items: [], nextCursor: null, hasMore: false };
}

/** The vault as it reads when nobody is signed in — empty, not unknown. */
const EMPTY_VAULT: VaultResponse = {
    items: [],
    pokemon: [],
    wallet: 0,
    frozen: false,
    serverTime: '',
};

/**
 * Pelipper's Trade Post client (design doc 24 §4, §6).
 *
 * Three rules shape every method here:
 *
 * 1. **Server-authoritative.** Only vault rows trade. Nothing in this service
 *    reads the bag, storage, roster or carried Poké — the only client-supplied
 *    facts on a write are vault row ids, quantities and prices (doc 24 §2.2) —
 *    and there is no deposit route to send anything else to. Withdrawal is the
 *    one-way door back into the save, and `SaveService.applyVaultWithdrawal`
 *    owns that side.
 * 2. **Reads degrade, writes refuse.** `GET /pmd/market` and `GET /pmd/import`
 *    are public (doc 19 §4: "a guest reaching the Trade Post can still read the
 *    market and post nothing"), so browsing works signed out. Every write is
 *    gated on a token, the same shape as `RescueService.request`.
 * 3. **Never throws, never blocks the hub.** Server-preferred with a hard
 *    timeout; any failure degrades to the last page the server really served,
 *    plus Pelipper's keyed "the courier is delayed" line. Nothing is ever
 *    simulated — an invented listing is a lie about another player's goods.
 *
 * It also never calls `SyncService.pushSnapshot()`: pushing the local save
 * because a market read happened would be the client→server save flow the
 * design forbids the market from having.
 */
@Injectable({ providedIn: 'root' })
export class MarketService {
    private readonly auth = inject(PmdAuthService);

    /** Last page the server actually served — the offline face (doc 19 §7). */
    readonly cachedPage = signal<MarketPage | null>(this.readCache());

    /** True after any read failed this session — drives the delayed-courier line. */
    readonly degraded = signal(false);

    /** The server's reason for the most recent refusal, for `write()`. */
    private lastErrorCode: MarketErrorCode | null = null;

    private apiUrl(path: string): string {
        return `${environment.apiBaseUrl.replace(/\/+$/, '')}${path}`;
    }

    /**
     * Every write carries one (doc 24 §5.1): a retry through a dropped
     * response replays the stored outcome instead of buying twice.
     */
    private idempotencyKey(): string {
        return crypto.randomUUID();
    }

    /**
     * One request. Null on every failure path — signed out where a token is
     * required, offline, timed out, non-2xx, or a body that doesn't match the
     * contract (a deployment skew must degrade, not feed half a listing into
     * the UI).
     */
    private async request<T>(
        path: string,
        method: 'GET' | 'POST',
        parse: (body: unknown) => T | null,
        opts: { body?: unknown; auth?: 'required' | 'optional' } = {},
    ): Promise<T | null> {
        this.lastErrorCode = null;
        const token = await this.auth.getValidAccessToken();
        if (!token && opts.auth !== 'optional') return null;
        const controller = new AbortController();
        const timer = setTimeout(() => controller.abort(), MARKET_UI.requestTimeoutMs);
        try {
            const res = await fetch(this.apiUrl(path), {
                method,
                headers: {
                    'Content-Type': 'application/json',
                    ...(token ? { Authorization: `Bearer ${token}` } : {}),
                },
                body: opts.body === undefined ? undefined : JSON.stringify(opts.body),
                signal: controller.signal,
            });
            if (!res.ok) {
                this.lastErrorCode = await this.errorCodeFrom(res);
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

    /**
     * The server's refusal reason, when it is one of the codes doc 24 §6.4
     * gives Pelipper a line for. Anything else becomes 'offline' — a refusal
     * the player cannot act on reads the same as not being heard.
     */
    private async errorCodeFrom(res: Response): Promise<MarketErrorCode> {
        try {
            const body = (await res.json()) as { code?: unknown };
            if (typeof body.code === 'string' && ERROR_CODES.has(body.code)) {
                return body.code as MarketErrorCode;
            }
        } catch {
            /* no body, or not JSON */
        }
        return res.status === 429 ? 'rate-limited' : 'offline';
    }

    /** Wrap a write so callers get either the row or a code to narrate. */
    private write<T>(result: T | null): MarketWrite<T> {
        if (result === null) return { ok: false, code: this.lastErrorCode ?? 'offline' };
        return { ok: true, data: result };
    }

    /** Signed in? Guests read the market and post nothing (doc 19 §4). */
    get signedIn(): boolean {
        return this.auth.isSignedIn();
    }

    // ─── Market (browse / buy) ───

    /**
     * A page of open listings. Public, so this works signed out; offline it
     * answers with the last page the server served — real goods that were
     * really listed, just possibly stale — and `source: 'local'` to say so.
     */
    async browse(query: BrowseQuery = {}): Promise<MarketResult<MarketPage>> {
        const params = new URLSearchParams({
            limit: String(MARKET_UI.pageSize),
            sort: query.sort ?? 'newest',
        });
        if (query.cursor) params.set('cursor', query.cursor);
        if (query.kind) params.set('kind', query.kind);
        if (query.itemId) params.set('itemId', query.itemId);
        if (query.species) params.set('species', query.species);
        const page = await this.request(
            `/pmd/market?${params}`,
            'GET',
            body => {
                const parsed = MarketPageSchema.safeParse(body);
                return parsed.success ? parsed.data : null;
            },
            { auth: 'optional' },
        );
        if (page) {
            this.degraded.set(false);
            this.cachedPage.set(page);
            this.writeCache(page);
            return { data: page, source: 'server' };
        }
        return { data: this.cachedPage() ?? emptyPage(), source: 'local' };
    }

    /** My listings, every status. Empty when signed out or offline. */
    async myListings(): Promise<MarketResult<MarketPage>> {
        const page = await this.request('/pmd/market/mine', 'GET', body => {
            const parsed = MarketPageSchema.safeParse(body);
            return parsed.success ? parsed.data : null;
        });
        return page ? { data: page, source: 'server' } : { data: emptyPage(), source: 'local' };
    }

    async buy(listingId: number): Promise<MarketWrite<Listing>> {
        return this.write(
            await this.request(
                `/pmd/market/listings/${listingId}/buy`,
                'POST',
                body => {
                    const parsed = ListingSchema.safeParse(body);
                    return parsed.success ? parsed.data : null;
                },
                { body: { idempotencyKey: this.idempotencyKey() } },
            ),
        );
    }

    /**
     * List a VAULT ROW. The payload is a kind, an id the server already holds
     * a vault row for, a quantity and a price — by construction it cannot
     * describe goods, which is what stops it being a deposit route wearing a
     * listing's clothes (doc 24 §2.2).
     */
    async list(input: {
        kind: 'item' | 'pokemon';
        itemId?: string;
        qty?: number;
        pokemonId?: string;
        priceEach: number;
    }): Promise<MarketWrite<Listing>> {
        return this.write(
            await this.request(
                '/pmd/market/listings',
                'POST',
                body => {
                    const parsed = ListingSchema.safeParse(body);
                    return parsed.success ? parsed.data : null;
                },
                {
                    body: {
                        kind: input.kind,
                        ...(input.itemId ? { itemId: input.itemId } : {}),
                        ...(input.qty ? { qty: input.qty } : {}),
                        ...(input.pokemonId ? { pokemonId: input.pokemonId } : {}),
                        priceEach: Math.floor(input.priceEach),
                        idempotencyKey: this.idempotencyKey(),
                    },
                },
            ),
        );
    }

    async cancelListing(listingId: number): Promise<MarketWrite<Listing>> {
        return this.write(
            await this.request(`/pmd/market/listings/${listingId}/cancel`, 'POST', body => {
                const parsed = ListingSchema.safeParse(body);
                return parsed.success ? parsed.data : null;
            }),
        );
    }

    // ─── Vault (server goods / withdrawal) ───

    async vault(): Promise<MarketResult<VaultResponse>> {
        const vault = await this.request('/pmd/vault', 'GET', body => {
            const parsed = VaultSchema.safeParse(body);
            return parsed.success ? parsed.data : null;
        });
        return vault ? { data: vault, source: 'server' } : { data: EMPTY_VAULT, source: 'local' };
    }

    /**
     * Phase one of the one-way door (doc 24 §3.5): the server moves the goods
     * OUT of the vault and hands back a claimed withdrawal. The caller applies
     * the payload locally and then `ack`s it. A crash in between leaves the row
     * re-claimable, which is why the local side de-duplicates on the id.
     */
    async withdraw(input: {
        kind: 'item' | 'pokemon' | 'poke';
        itemId?: string;
        qty?: number;
        pokemonId?: string;
        poke?: number;
    }): Promise<MarketWrite<Withdrawal>> {
        return this.write(
            await this.request(
                '/pmd/vault/withdraw',
                'POST',
                body => {
                    const parsed = WithdrawalSchema.safeParse(body);
                    return parsed.success ? parsed.data : null;
                },
                { body: { ...input, idempotencyKey: this.idempotencyKey() } },
            ),
        );
    }

    /** Phase two: tell the Post the goods landed. Idempotent server-side. */
    async ackWithdrawal(id: number): Promise<boolean> {
        const ok = await this.request(`/pmd/vault/withdrawals/${id}/ack`, 'POST', () => true);
        return ok === true;
    }

    /**
     * Withdrawals claimed but never acked — crash recovery. The Post still
     * holds the payload, so a session that died mid-withdrawal collects on the
     * next visit instead of the goods falling between the two halves.
     */
    async pendingWithdrawals(): Promise<Withdrawal[]> {
        const rows = await this.request('/pmd/vault/withdrawals', 'GET', body => {
            const parsed = WithdrawalsSchema.safeParse(body);
            return parsed.success ? parsed.data.rows : null;
        });
        return rows ?? [];
    }

    // ─── Kecleon Imports ───

    /** Today's stall. Public, so guests see the reference prices too. */
    async imports(): Promise<MarketResult<ImportStockResponse>> {
        const stock = await this.request(
            '/pmd/import',
            'GET',
            body => {
                const parsed = ImportStockSchema.safeParse(body);
                return parsed.success ? parsed.data : null;
            },
            { auth: 'optional' },
        );
        return stock
            ? { data: stock, source: 'server' }
            : { data: { dayKey: '', serverTime: '', rows: [] }, source: 'local' };
    }

    /** Buy from the stall — vault wallet out, vault goods in. */
    async buyImport(itemId: string, qty = 1): Promise<MarketWrite<VaultResponse>> {
        return this.importTrade('/pmd/import/buy', itemId, qty);
    }

    /** Sell a VAULT row to the stall (never a bag stack). */
    async sellImport(itemId: string, qty = 1): Promise<MarketWrite<VaultResponse>> {
        return this.importTrade('/pmd/import/sell', itemId, qty);
    }

    private async importTrade(
        path: string,
        itemId: string,
        qty: number,
    ): Promise<MarketWrite<VaultResponse>> {
        return this.write(
            await this.request(
                path,
                'POST',
                body => {
                    const parsed = VaultSchema.safeParse(body);
                    return parsed.success ? parsed.data : null;
                },
                { body: { itemId, qty, idempotencyKey: this.idempotencyKey() } },
            ),
        );
    }

    // ─── Parcels ───

    async parcels(): Promise<MarketResult<{ inbox: Parcel[]; outbox: Parcel[] }>> {
        const parcels = await this.request('/pmd/parcels', 'GET', body => {
            const parsed = ParcelsSchema.safeParse(body);
            return parsed.success ? parsed.data : null;
        });
        return parcels
            ? { data: parcels, source: 'server' }
            : { data: { inbox: [], outbox: [] }, source: 'local' };
    }

    /**
     * Lodge a parcel. Both sides are drawn from vaults, so both are
     * id-and-quantity only — a gift is an `offer` with an empty `ask`.
     */
    async compose(input: {
        toUserId: number;
        offer: ParcelSide;
        ask: ParcelSide;
    }): Promise<MarketWrite<Parcel>> {
        return this.write(
            await this.request(
                '/pmd/parcels',
                'POST',
                body => {
                    const parsed = ParcelSchema.safeParse(body);
                    return parsed.success ? parsed.data : null;
                },
                { body: { ...input, idempotencyKey: this.idempotencyKey() } },
            ),
        );
    }

    async acceptParcel(id: number): Promise<MarketWrite<Parcel>> {
        return this.settleParcel(id, 'accept', true);
    }

    async declineParcel(id: number): Promise<MarketWrite<Parcel>> {
        return this.settleParcel(id, 'decline', false);
    }

    private async settleParcel(
        id: number,
        action: 'accept' | 'decline',
        idempotent: boolean,
    ): Promise<MarketWrite<Parcel>> {
        return this.write(
            await this.request(
                `/pmd/parcels/${id}/${action}`,
                'POST',
                body => {
                    const parsed = ParcelSchema.safeParse(body);
                    return parsed.success ? parsed.data : null;
                },
                idempotent ? { body: { idempotencyKey: this.idempotencyKey() } } : {},
            ),
        );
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
