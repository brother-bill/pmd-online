import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { TestBed } from '@angular/core/testing';
import { PAGE_LIMIT_MAX } from '@singularity/pmd-contracts';
import { MarketService } from './market.service';
import { PmdAuthService } from '../auth/pmd-auth.service';

/**
 * Trade Post client (doc 24 §5–§7). Three properties this covers:
 *
 * 1. Sign-in gating, the same shape as `RescueService.request` — no token, no
 *    request. A guest never touches the network.
 * 2. The offline face (doc 19 §7): server-preferred, falling back to the LAST
 *    PAGE THE SERVER REALLY SERVED with `source: 'local'`. Nothing is ever
 *    invented — a simulated listing would be a lie about another player's
 *    goods — and nothing throws into the hub.
 * 3. Requests carry vault row ids, never save contents.
 */

const listing = {
    id: 1,
    sellerId: 7,
    sellerTeamName: 'Team Poképals',
    kind: 'item',
    itemId: 'reviver_seed',
    qty: 1,
    pokemon: null,
    priceEach: 900,
    total: 945,
    status: 'active',
    expiresAt: '2026-09-17T00:00:00.000Z',
    createdAt: '2026-09-10T00:00:00.000Z',
    soldAt: null,
};

/** A keyset page (shared `pageOf`), not an offset one. */
const serverPage = {
    items: [listing],
    nextCursor: 'cursor-page-2',
    hasMore: true,
};

const parcel = {
    id: 5,
    fromId: 7,
    toId: 42,
    offer: { items: [{ itemId: 'reviver_seed', qty: 1 }], pokemonIds: [], poke: 0 },
    ask: { items: [], pokemonIds: [], poke: 0 },
    status: 'pending',
    expiresAt: '2026-09-14T00:00:00.000Z',
    createdAt: '2026-09-11T00:00:00.000Z',
    settledAt: null,
};

function jsonResponse(body: unknown, ok = true): Response {
    return {
        ok,
        status: ok ? 200 : 500,
        json: async () => body,
    } as unknown as Response;
}

describe('MarketService (doc 24 §5)', () => {
    let market: MarketService;
    let token: string | null;
    let fetchMock: ReturnType<typeof vi.fn>;

    function configure(): void {
        TestBed.resetTestingModule();
        TestBed.configureTestingModule({
            providers: [
                MarketService,
                {
                    provide: PmdAuthService,
                    useValue: {
                        getValidAccessToken: async () => token,
                        isSignedIn: () => token !== null,
                    },
                },
            ],
        });
        market = TestBed.inject(MarketService);
    }

    beforeEach(() => {
        localStorage.clear();
        token = 'test-token';
        fetchMock = vi.fn();
        vi.stubGlobal('fetch', fetchMock);
        configure();
    });

    afterEach(() => {
        vi.unstubAllGlobals();
    });

    describe('sign-in gating', () => {
        beforeEach(() => {
            token = null;
            configure();
        });

        it('still browses: the market and the stall are public reads (doc 19 §4)', async () => {
            fetchMock.mockResolvedValue(jsonResponse(serverPage));
            const result = await market.browse();
            expect(result.source).toBe('server');
            // …and it went out WITHOUT an Authorization header
            expect(fetchMock.mock.calls[0][1].headers.Authorization).toBeUndefined();
        });

        it('never reaches the network for anything private', async () => {
            await market.vault();
            await market.parcels();
            await market.myListings();
            expect(fetchMock).not.toHaveBeenCalled();
        });

        it('answers guests with the read-only face instead of an error', async () => {
            fetchMock.mockRejectedValue(new Error('offline'));
            const result = await market.browse();
            expect(result.source).toBe('local');
            expect(result.data.items).toEqual([]);
            expect(market.signedIn).toBe(false);
        });

        it('refuses every write without pretending it worked', async () => {
            const empty = { items: [], pokemonIds: [], poke: 0 };
            const writes = [
                await market.buy(1),
                await market.withdraw({ kind: 'item', itemId: 'oran_berry', qty: 1 }),
                await market.list({ kind: 'item', itemId: 'oran_berry', qty: 1, priceEach: 100 }),
                await market.cancelListing(1),
                await market.compose({ toUserId: 2, offer: empty, ask: empty }),
                await market.acceptParcel(1),
            ];
            for (const write of writes) expect(write.ok).toBe(false);
            expect(fetchMock).not.toHaveBeenCalled();
        });
    });

    describe('server-preferred reads', () => {
        it('serves the server page and marks it as such', async () => {
            fetchMock.mockResolvedValue(jsonResponse(serverPage));
            const result = await market.browse();
            expect(result.source).toBe('server');
            expect(result.data.items).toHaveLength(1);
            expect(result.data.items[0].id).toBe(1);
        });

        it('carries the query to the server rather than filtering a stale page', async () => {
            fetchMock.mockResolvedValue(jsonResponse(serverPage));
            await market.browse({ cursor: 'cursor-page-2', sort: 'price-asc', kind: 'item' });
            const url = String(fetchMock.mock.calls[0][0]);
            // Keyset, not offset: the cursor is echoed back opaquely and the
            // limit is capped by the shared paging contract.
            expect(url).toContain('cursor=cursor-page-2');
            // …and the page size honours the ceiling the shared paging
            // contract enforces, so one caller cannot ask for the whole market
            // apiBaseUrl may be relative, so parse the query, not a full URL
            const limit = Number(
                new URLSearchParams(url.slice(url.indexOf('?'))).get('limit'),
            );
            expect(limit).toBeGreaterThan(0);
            expect(limit).toBeLessThanOrEqual(PAGE_LIMIT_MAX);
            expect(url).toContain('sort=price-asc');
            expect(url).toContain('kind=item');
        });

        it('degrades to the last real page when the server goes away', async () => {
            fetchMock.mockResolvedValue(jsonResponse(serverPage));
            await market.browse();

            fetchMock.mockRejectedValue(new Error('offline'));
            const offline = await market.browse();
            expect(offline.source).toBe('local');
            // The cached goods are the ones the server really served — the
            // page is stale, never fabricated.
            expect(offline.data).toEqual(serverPage);
            expect(market.degraded()).toBe(true);
        });

        it('survives a cold start offline with an empty page, not a crash', async () => {
            fetchMock.mockRejectedValue(new Error('offline'));
            const result = await market.browse();
            expect(result.source).toBe('local');
            expect(result.data.items).toEqual([]);
        });

        it('degrades on a body that does not match the contract', async () => {
            fetchMock.mockResolvedValue(jsonResponse({ listings: 'not-a-list' }));
            const result = await market.browse();
            expect(result.source).toBe('local');
            expect(result.data.items).toEqual([]);
        });

        it('degrades on a non-2xx answer', async () => {
            fetchMock.mockResolvedValue(jsonResponse({}, false));
            const result = await market.vault();
            expect(result.source).toBe('local');
            expect(result.data.items).toEqual([]);
            expect(result.data.wallet).toBe(0);
        });

        it('a later success clears the delayed-courier state', async () => {
            fetchMock.mockRejectedValueOnce(new Error('offline'));
            await market.browse();
            expect(market.degraded()).toBe(true);

            fetchMock.mockResolvedValue(jsonResponse(serverPage));
            await market.browse();
            expect(market.degraded()).toBe(false);
        });
    });

    describe('writes', () => {
        it('lists a VAULT ROW — the payload names ids, quantities and a price only', async () => {
            fetchMock.mockResolvedValue(jsonResponse(listing));
            await market.list({ kind: 'item', itemId: 'reviver_seed', qty: 2, priceEach: 1234.7 });
            const body = JSON.parse(String(fetchMock.mock.calls[0][1].body));
            expect(Object.keys(body).sort()).toEqual([
                'idempotencyKey',
                'itemId',
                'kind',
                'priceEach',
                'qty',
            ]);
            expect(body.priceEach).toBe(1234);
        });

        it('carries an idempotency key on every write (doc 24 §5.1)', async () => {
            fetchMock.mockResolvedValue(jsonResponse(listing));
            await market.buy(1);
            const body = JSON.parse(String(fetchMock.mock.calls[0][1].body));
            expect(typeof body.idempotencyKey).toBe('string');
            expect(body.idempotencyKey.length).toBeGreaterThan(8);
        });

        it('composes a parcel from vault ids only — no goods described', async () => {
            fetchMock.mockResolvedValue(jsonResponse(parcel));
            await market.compose({
                toUserId: 42,
                offer: { items: [{ itemId: 'reviver_seed', qty: 1 }], pokemonIds: [], poke: 0 },
                ask: { items: [], pokemonIds: [], poke: 0 },
            });
            const body = JSON.parse(String(fetchMock.mock.calls[0][1].body));
            expect(body.toUserId).toBe(42);
            expect(body.offer.items).toEqual([{ itemId: 'reviver_seed', qty: 1 }]);
        });

        it('returns the claimed withdrawal the save layer de-duplicates on', async () => {
            fetchMock.mockResolvedValue(
                jsonResponse({
                    id: 77,
                    kind: 'item',
                    payload: { kind: 'item', itemId: 'reviver_seed', qty: 1 },
                    status: 'claimed',
                    claimedAt: '2026-09-11T00:00:00.000Z',
                    ackedAt: null,
                }),
            );
            const result = await market.withdraw({
                kind: 'item',
                itemId: 'reviver_seed',
                qty: 1,
            });
            expect(result.ok && result.data.id).toBe(77);
        });

        it('surfaces the server’s own refusal code so Pelipper has a line for it', async () => {
            fetchMock.mockResolvedValue(jsonResponse({ code: 'insufficient-wallet' }, false));
            const result = await market.buy(1);
            expect(result).toEqual({ ok: false, code: 'insufficient-wallet' });
        });

        it('falls back to offline for a refusal with no code it recognises', async () => {
            fetchMock.mockResolvedValue(jsonResponse({ message: 'boom' }, false));
            const result = await market.buy(1);
            expect(result).toEqual({ ok: false, code: 'offline' });
        });
    });
});
