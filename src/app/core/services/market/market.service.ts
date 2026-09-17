import { Injectable, inject, signal } from '@angular/core';
import {
    CreateListingSchema,
    CreateParcelSchema,
    ImportStockSchema,
    ImportTradeSchema,
    ListingSchema,
    MarketPageSchema,
    ParcelSchema,
    ParcelsSchema,
    VaultSchema,
    WithdrawSchema,
    WithdrawalSchema,
} from '@singularity/pmd-contracts';
import type {
    CreateListingRequest,
    CreateParcelRequest,
    ImportStockResponse,
    Listing,
    MarketPage,
    MarketQuery,
    Parcel,
    VaultResponse,
    Withdrawal,
} from '@singularity/pmd-contracts';
import { environment } from '../../../../environments/environment';
import { MARKET } from '../../../shared/config/balance.config';
import { PmdAuthService } from '../auth/pmd-auth.service';
import { PmdReadService } from '../pmd-read/pmd-read.service';
import type { PmdReadResult } from '../pmd-read/pmd-read.service';

/** Where an answer came from — carried through exactly like RaidScheduleService. */
export type MarketSource = 'server' | 'local';

/** A market read plus its provenance. `source: 'local'` = the cached face. */
export interface MarketResult<T> {
    data: T;
    source: MarketSource;
}

/**
 * The sort orders and kinds the Post understands, taken from the contract's
 * own query schema rather than re-declared. A local copy is how the UI ends up
 * offering a sort the server answers with a `400`.
 */
export type MarketSort = MarketQuery['sort'];
export type MarketKind = NonNullable<MarketQuery['kind']>;

/**
 * What `browse()` accepts: the contract's query minus `limit`, which is this
 * client's business (`MARKET.pageSize`) and not the caller's.
 */
export type MarketBrowseQuery = Omit<Partial<MarketQuery>, 'limit'>;

/** Bumped with the page shape: a v1 blob is keyset-less and cannot be shown. */
const CACHE_KEY = 'pmd-market-cache-v2';

/** The empty page every offline read falls back to when nothing is cached. */
function emptyPage(): MarketPage {
    return { items: [], nextCursor: null, hasMore: false };
}

/** An empty vault, so a signed-out Post still renders its counters. */
function emptyVault(): VaultResponse {
    return { items: [], pokemon: [], wallet: 0, frozen: false, serverTime: '' };
}

/**
 * Pelipper's Trade Post client (design doc 24 §5–§7).
 *
 * Three rules shape every method here:
 *
 * 1. **Server-authoritative.** Only server-side Vault goods trade. Nothing in
 *    this service reads the bag, storage, roster or carried Poké, and every
 *    write body is handed to the CONTRACT'S OWN request schema before it is
 *    sent — so the field vocabulary a request can carry is the contract's
 *    (vault item ids, register uuids, quantities, prices) and there is no
 *    deposit route to send a save payload to. Withdrawal is the one-way door
 *    back into the save, and SaveService.applyVaultWithdrawal owns that side.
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
    private readonly reads = inject(PmdReadService);
    readonly rateLimited = this.reads.rateLimited.asReadonly();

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
        method: 'POST',
        parse: (body: unknown) => T | null,
        body?: unknown,
    ): Promise<T | null> {
        const controller = new AbortController();
        const timer = setTimeout(() => controller.abort(), MARKET.requestTimeoutMs);
        try {
            const token = await this.auth.getValidAccessToken();
            if (!token) return null;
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
            this.reads.invalidate();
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

    /** A read: GET, parsed by the contract schema, null on any failure. */
    private async read<T>(path: string, parse: (body: unknown) => T | null): Promise<PmdReadResult<T>> {
        const result = await this.reads.read(path, parse);
        this.degraded.set(result.source === 'local');
        return result;
    }

    /** A write with no payload at all — the id is in the path (cancel, accept). */
    private command<T>(path: string, parse: (body: unknown) => T | null): Promise<T | null> {
        return this.request(path, 'POST', parse);
    }

    /**
     * A write WITH a payload. The payload goes through the contract's request
     * schema first, so a body this client has no business sending is refused
     * here rather than at the server — and, more to the point, the only fields
     * that can reach the wire are the ones the contract names.
     */
    private post<T>(
        path: string,
        schema: { safeParse(input: unknown): { success: boolean; data?: unknown } },
        payload: unknown,
        parse: (body: unknown) => T | null,
    ): Promise<T | null> {
        const checked = schema.safeParse(payload);
        if (!checked.success) {
            console.warn(`[Market] refusing to send a ${path} body the contract rejects`);
            return Promise.resolve(null);
        }
        return this.request(path, 'POST', parse, checked.data);
    }

    /** Signed in? The dialog shows the bulletin-board "sign in" affordance when not. */
    get signedIn(): boolean {
        return this.auth.isSignedIn();
    }

    // ─── Market (browse / buy) ───

    /**
     * A page of open listings (`GET /pmd/market`). Offline (or signed out) this
     * answers with the last page the server served — real goods that were
     * really listed, just possibly stale — and `source: 'local'` so the UI can
     * say so.
     *
     * Paging is keyset, not offset: `cursor` is whatever the previous page's
     * `nextCursor` was, opaque by contract (`paging.ts`).
     */
    async browse(query: MarketBrowseQuery = {}): Promise<MarketResult<MarketPage>> {
        const params = new URLSearchParams({
            limit: String(MARKET.pageSize),
            sort: query.sort ?? 'newest',
        });
        if (query.cursor) params.set('cursor', query.cursor);
        if (query.kind) params.set('kind', query.kind);
        if (query.itemId) params.set('itemId', query.itemId);
        if (query.species) params.set('species', query.species);
        const { data: page, source } = await this.read(`/pmd/market?${params}`, body => {
            const parsed = MarketPageSchema.safeParse(body);
            return parsed.success ? parsed.data : null;
        });
        if (page) {
            this.cachedPage.set(page);
            this.writeCache(page);
            return { data: page, source };
        }
        return { data: this.cachedPage() ?? emptyPage(), source: 'local' };
    }

    /** Buy a listing. Null = refused/offline; the caller narrates, never throws. */
    async buy(listingId: number): Promise<Listing | null> {
        return this.command(`/pmd/market/listings/${listingId}/buy`, parseListing);
    }

    // ─── My Stall (list / cancel) ───

    /** My listings, all statuses (`GET /pmd/market/mine`). */
    async myListings(): Promise<MarketResult<MarketPage>> {
        const { data: page, source } = await this.read('/pmd/market/mine', body => {
            const parsed = MarketPageSchema.safeParse(body);
            return parsed.success ? parsed.data : null;
        });
        return page ? { data: page, source } : { data: emptyPage(), source: 'local' };
    }

    /**
     * List a VAULT ROW at a price. `CreateListingSchema` is the whole of what
     * may travel: a kind, the vault item id or register uuid it names, a
     * quantity and a price. By construction it cannot carry save contents.
     */
    async list(request: CreateListingRequest): Promise<Listing | null> {
        return this.post('/pmd/market/listings', CreateListingSchema, request, parseListing);
    }

    async cancelListing(listingId: number): Promise<Listing | null> {
        return this.command(`/pmd/market/listings/${listingId}/cancel`, parseListing);
    }

    // ─── Vault (server goods / withdrawal) ───

    /** The whole vault (`GET /pmd/vault`): items, Pokémon, wallet, standing. */
    async vault(): Promise<MarketResult<VaultResponse>> {
        const { data: result, source } = await this.read('/pmd/vault', body => {
            const parsed = VaultSchema.safeParse(body);
            return parsed.success ? parsed.data : null;
        });
        return result
            ? { data: result, source }
            : { data: emptyVault(), source: 'local' };
    }

    /**
     * Take goods out of the Post (`POST /pmd/vault/withdraw`). One method per
     * kind, because `WithdrawSchema` is one-kind-one-field-set and spelling
     * that out at the call site is what stops a half-filled body being sent.
     *
     * The answer is the ack the caller hands to
     * `SaveService.applyVaultWithdrawal`, which refuses to apply the same id
     * twice.
     */
    async withdrawItem(itemId: string, qty: number): Promise<Withdrawal | null> {
        return this.withdraw({ kind: 'item', itemId, qty });
    }

    async withdrawPokemon(pokemonId: string): Promise<Withdrawal | null> {
        return this.withdraw({ kind: 'pokemon', pokemonId });
    }

    async withdrawPoke(poke: number): Promise<Withdrawal | null> {
        return this.withdraw({ kind: 'poke', poke });
    }

    private withdraw(payload: unknown): Promise<Withdrawal | null> {
        return this.post('/pmd/vault/withdraw', WithdrawSchema, payload, body => {
            const parsed = WithdrawalSchema.safeParse(body);
            return parsed.success ? parsed.data : null;
        });
    }

    // ─── Kecleon Imports (the reference stall) ───

    /** Today's stall (`GET /pmd/import`) — a public read, rolled from the day key. */
    async imports(): Promise<MarketResult<ImportStockResponse>> {
        const { data: stall, source } = await this.read('/pmd/import', body => {
            const parsed = ImportStockSchema.safeParse(body);
            return parsed.success ? parsed.data : null;
        });
        return stall
            ? { data: stall, source }
            : { data: { dayKey: '', serverTime: '', rows: [] }, source: 'local' };
    }

    /** Buy from the brothers; the goods land in the Vault, never in the bag. */
    async buyImport(itemId: string, qty: number): Promise<VaultResponse | null> {
        return this.post('/pmd/import/buy', ImportTradeSchema, { itemId, qty }, parseVault);
    }

    /** Sell VAULT items to the brothers (never a bag stack). */
    async sellImport(itemId: string, qty: number): Promise<VaultResponse | null> {
        return this.post('/pmd/import/sell', ImportTradeSchema, { itemId, qty }, parseVault);
    }

    // ─── Parcels ───

    /** Both sides of the parcel office (`GET /pmd/parcels`). */
    async parcels(): Promise<MarketResult<{ inbox: Parcel[]; outbox: Parcel[] }>> {
        const { data: list, source } = await this.read('/pmd/parcels', body => {
            const parsed = ParcelsSchema.safeParse(body);
            return parsed.success ? parsed.data : null;
        });
        return list
            ? { data: list, source }
            : { data: { inbox: [], outbox: [] }, source: 'local' };
    }

    /** Lodge a parcel: vault rows out of MY vault, addressed by player id. */
    async compose(request: CreateParcelRequest): Promise<Parcel | null> {
        return this.post('/pmd/parcels', CreateParcelSchema, request, parseParcel);
    }

    /** Accept an incoming parcel — the goods move into MY Vault, not the save. */
    async acceptParcel(parcelId: number): Promise<Parcel | null> {
        return this.command(`/pmd/parcels/${parcelId}/accept`, parseParcel);
    }

    async declineParcel(parcelId: number): Promise<Parcel | null> {
        return this.command(`/pmd/parcels/${parcelId}/decline`, parseParcel);
    }

    /** The sender's side of declining: pull a lodged parcel back. */
    async cancelParcel(parcelId: number): Promise<Parcel | null> {
        return this.command(`/pmd/parcels/${parcelId}/cancel`, parseParcel);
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

function parseListing(body: unknown): Listing | null {
    const parsed = ListingSchema.safeParse(body);
    return parsed.success ? parsed.data : null;
}

function parseParcel(body: unknown): Parcel | null {
    const parsed = ParcelSchema.safeParse(body);
    return parsed.success ? parsed.data : null;
}

function parseVault(body: unknown): VaultResponse | null {
    const parsed = VaultSchema.safeParse(body);
    return parsed.success ? parsed.data : null;
}
