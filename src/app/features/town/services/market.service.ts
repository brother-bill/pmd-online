import { Injectable, inject, signal } from '@angular/core';
import type { HttpContext } from '@angular/common/http';
import { PmdMarketService } from '@singularity/contracts/angular';
import type { PmdCreateListing, PmdCreateParcel, PmdImportTrade, PmdWithdraw } from '@singularity/contracts/angular';
import {
    MARKET_ERROR_CODES,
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
    WithdrawalsSchema,
} from '@singularity/pmd-contracts';
import type {
    CreateListingRequest,
    CreateParcelRequest,
    ImportStockResponse,
    Listing,
    MarketErrorCode,
    MarketPage,
    MarketQuery,
    Parcel,
    VaultResponse,
    Withdrawal,
} from '@singularity/pmd-contracts';
import { MARKET } from '../../../shared/config/balance.config';
import { newIdempotencyKey } from '../../../shared/lib/registry/registry-queue';
import { PmdAuthService } from '../../../core/services/auth/pmd-auth.service';
import { PmdReadService } from '../../../core/services/pmd-read/pmd-read.service';
import type { PmdReadResult } from '../../../core/services/pmd-read/pmd-read.service';
import { pmdCall, type PmdCallSend } from '../../../shared/lib/http/pmd-call';
import { parsedBy } from '../../../shared/lib/http/pmd-request';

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

/**
 * What the Post said when it refused a write (a 4xx, or a 5xx that named a
 * code). `code` is one of the contract's `MARKET_ERROR_CODES` or null when
 * the server answered with something this client does not know; `raw` is
 * whatever it did say, for the dev-build line and the console.
 */
export interface MarketRefusal {
    status: number;
    code: MarketErrorCode | null;
    raw: string;
}

/** A refusal as a line for the notice: a `story.market.refusal.*` key plus params. */
export interface MarketRefusalLine {
    key: string;
    params?: Record<string, string | number>;
}

/**
 * The key a refusal is narrated with. A known code has its own line; an
 * unknown one gets the generic line, which in a dev build also quotes what the
 * server said — the difference between a bug report and "it didn't work".
 */
export function refusalLine(refusal: MarketRefusal, dev: boolean): MarketRefusalLine {
    if (refusal.code) return { key: `story.market.refusal.${refusal.code}` };
    return dev
        ? { key: 'story.market.refusal.unknownDev', params: { code: refusal.raw } }
        : { key: 'story.market.refusal.unknown' };
}

/**
 * Pull the refusal out of an error body. The api answers
 * `{ statusCode, message: '<code>' }` for a bare `HttpException('<code>')`
 * and `{ statusCode, code, message }` when it throws an object, so both are
 * read; a 429 from the throttler carries no code of ours and is named here.
 */
export function parseRefusal(status: number, body: unknown): MarketRefusal {
    const fields = typeof body === 'object' && body !== null ? (body as Record<string, unknown>) : {};
    const said = [fields['code'], fields['message']].find(
        (value): value is string => typeof value === 'string' && value.length > 0,
    );
    const known = (MARKET_ERROR_CODES as readonly string[]).includes(said ?? '')
        ? (said as MarketErrorCode)
        : status === 429
          ? 'rate-limited'
          : null;
    return { status, code: known, raw: said ?? `HTTP ${status}` };
}

/**
 * How an ack ended. `acked: false` with a refusal is the Post's definite
 * answer (a 4xx, or a 5xx that named a code); with `refusal: null` the courier
 * never came back, every retry included, and the row is still `claimed` on
 * the server — the next Post entry's recovery pass acks it.
 */
export type WithdrawalAck = { acked: true } | { acked: false; refusal: MarketRefusal | null };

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
 *    back into the save, and VaultWithdrawalService owns that side.
 * 2. **Sign-in gated**, the same shape as `RescueService.request`: no session,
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
    /** The generated client for every Trade Post route (`@singularity/contracts/angular`). */
    private readonly api = inject(PmdMarketService);
    readonly rateLimited = this.reads.rateLimited.asReadonly();

    /** Last page the server actually served — the offline face (doc 19 §7). */
    readonly cachedPage = signal<MarketPage | null>(this.readCache());

    /** True after any read failed this session — drives the delayed-courier line. */
    readonly degraded = signal(false);

    /**
     * Why the LAST write was refused, or null (it succeeded, it never left, or
     * the courier failed). Reset at the start of every write, so the dialog
     * reads it straight after the await it belongs to.
     */
    readonly refusal = signal<MarketRefusal | null>(null);

    /** Idempotency keys of writes whose outcome is still unknown, by route + body. */
    private readonly attempts = new Map<string, string>();

    /**
     * One authenticated WRITE. Null on every failure path — signed out,
     * offline, timed out, non-2xx, or a body that doesn't match the contract
     * (a deployment skew must degrade, not feed half a listing into the UI).
     *
     * Every write carries an `Idempotency-Key` (doc 24 §5.1 — the server
     * answers a write without one `400 idempotency-required`). The key names
     * one logical attempt: it is minted the first time this exact write
     * (path + body) is sent, REUSED if the same write is sent again while the
     * last answer was unknown (network error, timeout, 5xx — the server may
     * have done it), and forgotten the moment the server gives a definite
     * answer, so the next press is a new attempt with a new key. A reused key
     * is what turns a withdrawal whose reply was lost into a replay of the
     * first answer instead of a second withdrawal.
     *
     * How it failed is reported two ways: a 4xx is a REFUSAL (`refusal`, the
     * server's code) and never sets `degraded`; a network failure or a 5xx is
     * the courier being delayed and does.
     *
     * `path` is the route the call POSTs to, which names the attempt (and
     * the console lines); `send` makes that call through the generated
     * client, passing the key as its `idempotencyKey`.
     */
    private async request<T>(
        path: string,
        send: (idempotencyKey: string) => PmdCallSend,
        parse: (body: unknown) => T | null,
        body?: unknown,
    ): Promise<T | null> {
        this.refusal.set(null);
        if (!this.auth.isSignedIn()) return null;
        // The attempt's name is the wire body: HttpClient serialises it the same way.
        const attempt = `${path}\n${body === undefined ? '' : JSON.stringify(body)}`;
        let key = this.attempts.get(attempt);
        if (!key) {
            key = newIdempotencyKey();
            this.attempts.set(attempt, key);
        }
        const answer = await pmdCall(send(key), {
            schema: parsedBy(parse),
            timeoutMs: MARKET.requestTimeoutMs,
            session: this.auth,
        });
        if (answer.ok || answer.refusal === 'malformed') {
            this.attempts.delete(attempt);
            this.reads.invalidate();
            if (answer.ok) return answer.data;
            console.warn(`[Market] unexpected ${path} shape — showing the cached Post`);
            this.degraded.set(true);
            return null;
        }
        if (answer.status === null) {
            this.degraded.set(true);
            return null;
        }
        const refusal = parseRefusal(answer.status, answer.body);
        console.warn(`[Market] ${path} refused: ${answer.status} ${refusal.raw}`);
        if (answer.refusal === 'unavailable') {
            // Unknown outcome: keep the key for the retry. A 503 can
            // still name why (`market-paused`), so say it if it did.
            this.degraded.set(true);
            if (refusal.code) this.refusal.set(refusal);
        } else {
            this.attempts.delete(attempt);
            this.refusal.set(refusal);
        }
        return null;
    }

    /**
     * A read: GET, parsed by the contract schema, null on any failure. `path`
     * is the shared read cache's key, the route as requested with its query,
     * so a write's `invalidate()` still drops it by prefix.
     */
    private async read<T>(path: string, send: PmdCallSend, parse: (body: unknown) => T | null): Promise<PmdReadResult<T>> {
        const result = await this.reads.read(path, send, parse);
        this.degraded.set(result.source === 'local');
        return result;
    }

    /** A write with no payload at all — the id is in the path (cancel, accept). */
    private command<T>(
        path: string,
        parse: (body: unknown) => T | null,
        send: (idempotencyKey: string) => PmdCallSend,
    ): Promise<T | null> {
        return this.request(path, send, parse);
    }

    /**
     * A write WITH a payload. The payload goes through the contract's request
     * schema first, so a body this client has no business sending is refused
     * here rather than at the server — and, more to the point, the only fields
     * that can reach the wire are the ones the contract names.
     *
     * `send` is handed what the schema accepted, typed as the generated
     * client's model of the same body (its enums are the contract's literals).
     */
    private post<T, B>(
        path: string,
        schema: { safeParse(input: unknown): { success: boolean; data?: unknown } },
        payload: unknown,
        parse: (body: unknown) => T | null,
        send: (body: B, idempotencyKey: string) => PmdCallSend,
    ): Promise<T | null> {
        const checked = schema.safeParse(payload);
        if (!checked.success) {
            console.warn(`[Market] refusing to send a ${path} body the contract rejects`);
            return Promise.resolve(null);
        }
        const body = checked.data as B;
        return this.request(path, key => send(body, key), parse, body);
    }

    /** The generated client's options for one call on `context`. */
    private static on(context: HttpContext): { context: HttpContext } {
        return { context };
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
        const send: PmdCallSend = ctx =>
            this.api.pmdBrowseMarket(
                {
                    limit: MARKET.pageSize,
                    sort: query.sort ?? 'newest',
                    cursor: query.cursor || undefined,
                    kind: query.kind || undefined,
                    itemId: query.itemId || undefined,
                    species: query.species || undefined,
                },
                'response',
                false,
                MarketService.on(ctx),
            );
        const { data: page, source } = await this.read(`/pmd/market?${params}`, send, parseMarketPage);
        if (page) {
            this.cachedPage.set(page);
            this.writeCache(page);
            return { data: page, source };
        }
        return { data: this.cachedPage() ?? emptyPage(), source: 'local' };
    }

    /** Buy a listing. Null = refused/offline; the caller narrates, never throws. */
    async buy(listingId: number): Promise<Listing | null> {
        return this.command(`/pmd/market/listings/${listingId}/buy`, parseListing, idempotencyKey => ctx =>
            this.api.pmdBuyListing({ id: listingId, idempotencyKey }, 'response', false, MarketService.on(ctx)),
        );
    }

    // ─── My Stall (list / cancel) ───

    /** My listings, all statuses (`GET /pmd/market/mine`). */
    async myListings(): Promise<MarketResult<MarketPage>> {
        const { data: page, source } = await this.read(
            '/pmd/market/mine',
            ctx => this.api.pmdListMyListings({}, 'response', false, MarketService.on(ctx)),
            parseMarketPage,
        );
        return page ? { data: page, source } : { data: emptyPage(), source: 'local' };
    }

    /**
     * List a VAULT ROW at a price. `CreateListingSchema` is the whole of what
     * may travel: a kind, the vault item id or register uuid it names, a
     * quantity and a price. By construction it cannot carry save contents.
     */
    async list(request: CreateListingRequest): Promise<Listing | null> {
        return this.post('/pmd/market/listings', CreateListingSchema, request, parseListing, (body: PmdCreateListing, idempotencyKey) => ctx =>
            this.api.pmdCreateListing({ pmdCreateListing: body, idempotencyKey }, 'response', false, MarketService.on(ctx)),
        );
    }

    async cancelListing(listingId: number): Promise<Listing | null> {
        return this.command(`/pmd/market/listings/${listingId}/cancel`, parseListing, idempotencyKey => ctx =>
            this.api.pmdCancelListing({ id: listingId, idempotencyKey }, 'response', false, MarketService.on(ctx)),
        );
    }

    // ─── Vault (server goods / withdrawal) ───

    /** The whole vault (`GET /pmd/vault`): items, Pokémon, wallet, standing. */
    async vault(): Promise<MarketResult<VaultResponse>> {
        const { data: result, source } = await this.read(
            '/pmd/vault',
            ctx => this.api.pmdGetVault('response', false, MarketService.on(ctx)),
            parseVault,
        );
        return result
            ? { data: result, source }
            : { data: emptyVault(), source: 'local' };
    }

    /**
     * Take goods out of the Post (`POST /pmd/vault/withdraw`). One method per
     * kind, because `WithdrawSchema` is one-kind-one-field-set and spelling
     * that out at the call site is what stops a half-filled body being sent.
     *
     * The answer is the claimed withdrawal the caller hands to
     * `VaultWithdrawalService.deliver`, which applies it to the save (at most
     * once per id) and then acks it.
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
        return this.post('/pmd/vault/withdraw', WithdrawSchema, payload, parseWithdrawal, (body: PmdWithdraw, idempotencyKey) => ctx =>
            this.api.pmdWithdrawFromVault({ pmdWithdraw: body, idempotencyKey }, 'response', false, MarketService.on(ctx)),
        );
    }

    /**
     * Phase two (`POST /pmd/vault/withdrawals/:id/ack`): tell the Post the
     * goods are in the save. Only `VaultWithdrawalService` calls this, and only
     * once the apply has committed — an ack is a statement about the save.
     *
     * Retried here while the outcome is unknown (network, timeout, a 5xx), and
     * every retry is the SAME attempt: `request()` keeps the key until the
     * server answers definitely, so a retried ack is a replay, never a second
     * write. The server treats a second ack as a no-op anyway; the key is what
     * keeps a retry from costing the write budget a fresh entry.
     */
    async ackWithdrawal(withdrawalId: number): Promise<WithdrawalAck> {
        const path = `/pmd/vault/withdrawals/${withdrawalId}/ack`;
        for (let attempt = 1; ; attempt++) {
            const acked = await this.command(path, parseAck, idempotencyKey => ctx =>
                this.api.pmdAckWithdrawal({ id: withdrawalId, idempotencyKey }, 'response', false, MarketService.on(ctx)),
            );
            if (acked) return { acked: true };
            const refusal = this.refusal();
            const definite = refusal !== null && refusal.status < 500;
            if (definite || attempt >= MARKET.ackAttempts || !this.signedIn) {
                return { acked: false, refusal };
            }
            await new Promise(resolve => setTimeout(resolve, MARKET.ackRetryDelayMs * attempt));
        }
    }

    /**
     * Claimed-but-unacked withdrawals (`GET /pmd/vault/withdrawals`) — the
     * crash-recovery list. The server windows it by `withdrawalReclaimMs`, so a
     * withdrawal some tab is applying right now is not on it. Empty when
     * signed out or when the Post could not be reached: recovery is retried on
     * the next entry, never guessed at.
     */
    async pendingWithdrawals(): Promise<Withdrawal[]> {
        const { data } = await this.read(
            '/pmd/vault/withdrawals',
            ctx => this.api.pmdListUnackedWithdrawals('response', false, MarketService.on(ctx)),
            body => {
                const parsed = WithdrawalsSchema.safeParse(body);
                return parsed.success ? parsed.data : null;
            },
        );
        return data?.rows ?? [];
    }

    // ─── Kecleon Imports (the reference stall) ───

    /** Today's stall (`GET /pmd/import`) — a public read, rolled from the day key. */
    async imports(): Promise<MarketResult<ImportStockResponse>> {
        const { data: stall, source } = await this.read(
            '/pmd/import',
            ctx => this.api.pmdGetImportStock('response', false, MarketService.on(ctx)),
            body => {
                const parsed = ImportStockSchema.safeParse(body);
                return parsed.success ? parsed.data : null;
            },
        );
        return stall
            ? { data: stall, source }
            : { data: { dayKey: '', serverTime: '', rows: [] }, source: 'local' };
    }

    /** Buy from the brothers; the goods land in the Vault, never in the bag. */
    async buyImport(itemId: string, qty: number): Promise<VaultResponse | null> {
        return this.post('/pmd/import/buy', ImportTradeSchema, { itemId, qty }, parseVault, (body: PmdImportTrade, idempotencyKey) => ctx =>
            this.api.pmdBuyFromImportStall({ pmdImportTrade: body, idempotencyKey }, 'response', false, MarketService.on(ctx)),
        );
    }

    /** Sell VAULT items to the brothers (never a bag stack). */
    async sellImport(itemId: string, qty: number): Promise<VaultResponse | null> {
        return this.post('/pmd/import/sell', ImportTradeSchema, { itemId, qty }, parseVault, (body: PmdImportTrade, idempotencyKey) => ctx =>
            this.api.pmdSellToImportStall({ pmdImportTrade: body, idempotencyKey }, 'response', false, MarketService.on(ctx)),
        );
    }

    // ─── Parcels ───

    /** Both sides of the parcel office (`GET /pmd/parcels`). */
    async parcels(): Promise<MarketResult<{ inbox: Parcel[]; outbox: Parcel[] }>> {
        const { data: list, source } = await this.read(
            '/pmd/parcels',
            ctx => this.api.pmdListParcels('response', false, MarketService.on(ctx)),
            body => {
                const parsed = ParcelsSchema.safeParse(body);
                return parsed.success ? parsed.data : null;
            },
        );
        return list
            ? { data: list, source }
            : { data: { inbox: [], outbox: [] }, source: 'local' };
    }

    /** Lodge a parcel: vault rows out of MY vault, addressed by player id. */
    async compose(request: CreateParcelRequest): Promise<Parcel | null> {
        return this.post('/pmd/parcels', CreateParcelSchema, request, parseParcel, (body: PmdCreateParcel, idempotencyKey) => ctx =>
            this.api.pmdLodgeParcel({ pmdCreateParcel: body, idempotencyKey }, 'response', false, MarketService.on(ctx)),
        );
    }

    /** Accept an incoming parcel — the goods move into MY Vault, not the save. */
    async acceptParcel(parcelId: number): Promise<Parcel | null> {
        return this.command(`/pmd/parcels/${parcelId}/accept`, parseParcel, idempotencyKey => ctx =>
            this.api.pmdAcceptParcel({ id: parcelId, idempotencyKey }, 'response', false, MarketService.on(ctx)),
        );
    }

    async declineParcel(parcelId: number): Promise<Parcel | null> {
        return this.command(`/pmd/parcels/${parcelId}/decline`, parseParcel, idempotencyKey => ctx =>
            this.api.pmdDeclineParcel({ id: parcelId, idempotencyKey }, 'response', false, MarketService.on(ctx)),
        );
    }

    /** The sender's side of declining: pull a lodged parcel back. */
    async cancelParcel(parcelId: number): Promise<Parcel | null> {
        return this.command(`/pmd/parcels/${parcelId}/cancel`, parseParcel, idempotencyKey => ctx =>
            this.api.pmdCancelParcel({ id: parcelId, idempotencyKey }, 'response', false, MarketService.on(ctx)),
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

function parseMarketPage(body: unknown): MarketPage | null {
    const parsed = MarketPageSchema.safeParse(body);
    return parsed.success ? parsed.data : null;
}

function parseWithdrawal(body: unknown): Withdrawal | null {
    const parsed = WithdrawalSchema.safeParse(body);
    return parsed.success ? parsed.data : null;
}

function parseListing(body: unknown): Listing | null {
    const parsed = ListingSchema.safeParse(body);
    return parsed.success ? parsed.data : null;
}

function parseAck(body: unknown): true | null {
    return typeof body === 'object' && body !== null && (body as { ok?: unknown }).ok === true
        ? true
        : null;
}

function parseParcel(body: unknown): Parcel | null {
    const parsed = ParcelSchema.safeParse(body);
    return parsed.success ? parsed.data : null;
}

function parseVault(body: unknown): VaultResponse | null {
    const parsed = VaultSchema.safeParse(body);
    return parsed.success ? parsed.data : null;
}
