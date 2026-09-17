import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { TestBed } from '@angular/core/testing';
import { MarketService } from './market.service';
import { PmdAuthService } from '../auth/pmd-auth.service';
import { MARKET } from '../../../shared/config/balance.config';

/**
 * Trade Post client (doc 24 §5–§7). Four properties this covers:
 *
 * 1. Sign-in gating, the same shape as `RescueService.request` — no token, no
 *    request. A guest never touches the network.
 * 2. The offline face (doc 19 §7): server-preferred, falling back to the LAST
 *    PAGE THE SERVER REALLY SERVED with `source: 'local'`. Nothing is ever
 *    invented — a simulated listing would be a lie about another player's
 *    goods — and nothing throws into the hub.
 * 3. Paging is keyset: the cursor a page hands back is what opens the next
 *    one, and nothing here counts rows or asks for an offset.
 * 4. Requests carry contract-shaped server-side ids, never save contents, and
 *    a body the contract rejects is never sent at all.
 */

const listing = {
    id: 41,
    sellerId: 7,
    sellerTeamName: 'Team Poképals',
    kind: 'item',
    itemId: 'reviver_seed',
    qty: 1,
    pokemon: null,
    priceEach: 900,
    total: 900,
    status: 'active',
    expiresAt: '2026-09-17T00:00:00.000Z',
    createdAt: '2026-09-10T00:00:00.000Z',
    soldAt: null,
};

const serverPage = {
    items: [listing],
    nextCursor: 'cursor-page-2',
    hasMore: true,
};

const serverVault = {
    items: [],
    pokemon: [],
    wallet: 250,
    frozen: false,
    serverTime: '2026-09-11T00:00:00.000Z',
};

const withdrawal = {
    id: 88,
    kind: 'item',
    payload: { kind: 'item', itemId: 'reviver_seed', qty: 1 },
    status: 'claimed',
    claimedAt: '2026-09-11T00:00:00.000Z',
    ackedAt: null,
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
        vi.restoreAllMocks();
    });

    describe('sign-in gating', () => {
        beforeEach(() => {
            token = null;
            configure();
        });

        it('never reaches the network without a token', async () => {
            await market.browse();
            await market.vault();
            await market.parcels();
            await market.imports();
            await market.myListings();
            expect(fetchMock).not.toHaveBeenCalled();
        });

        it('answers guests with the read-only face instead of an error', async () => {
            const result = await market.browse();
            expect(result.source).toBe('local');
            expect(result.data.items).toEqual([]);
            expect(market.signedIn).toBe(false);
        });

        it('refuses every write without pretending it worked', async () => {
            expect(await market.buy(41)).toBeNull();
            expect(await market.withdrawItem('reviver_seed', 1)).toBeNull();
            expect(
                await market.list({ kind: 'item', itemId: 'reviver_seed', qty: 1, priceEach: 100 }),
            ).toBeNull();
            expect(await market.cancelListing(41)).toBeNull();
            expect(
                await market.compose({
                    toUserId: 9,
                    offer: { items: [], pokemonIds: [], poke: 10 },
                    ask: { items: [], pokemonIds: [], poke: 0 },
                }),
            ).toBeNull();
            expect(await market.acceptParcel(3)).toBeNull();
            expect(fetchMock).not.toHaveBeenCalled();
        });
    });

    describe('server-preferred reads', () => {
        it('serves the server page and marks it as such', async () => {
            fetchMock.mockResolvedValue(jsonResponse(serverPage));
            const result = await market.browse();
            expect(result.source).toBe('server');
            expect(result.data.items).toHaveLength(1);
            expect(result.data.items[0].id).toBe(41);
        });

        it('carries the query to the server rather than filtering a stale page', async () => {
            fetchMock.mockResolvedValue(jsonResponse(serverPage));
            await market.browse({ cursor: 'abc', sort: 'price-asc', itemId: 'stone', kind: 'item' });
            const url = String(fetchMock.mock.calls[0][0]);
            expect(url).toContain('cursor=abc');
            expect(url).toContain('sort=price-asc');
            expect(url).toContain('itemId=stone');
            expect(url).toContain('kind=item');
        });

        it('asks for the first page with no cursor at all, never an offset', async () => {
            fetchMock.mockResolvedValue(jsonResponse(serverPage));
            await market.browse();
            const url = String(fetchMock.mock.calls[0][0]);
            expect(url).not.toContain('cursor=');
            expect(url).not.toContain('page=');
            expect(url).toContain('limit=');
        });

        it('degrades to the last real page when the server goes away', async () => {
            fetchMock.mockResolvedValue(jsonResponse(serverPage));
            await market.browse();

            vi.spyOn(Date, 'now').mockReturnValue(Date.now() + MARKET.readCacheMs);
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
            expect(result.data.nextCursor).toBeNull();
        });

        it('degrades on a body that does not match the contract', async () => {
            fetchMock.mockResolvedValue(jsonResponse({ items: 'not-a-list' }));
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

            vi.spyOn(Date, 'now').mockReturnValue(Date.now() + MARKET.readCacheMs);
            fetchMock.mockResolvedValue(jsonResponse(serverPage));
            await market.browse();
            expect(market.degraded()).toBe(false);
        });
    });

    it('shares the vault across callers, then refetches after a successful mutation', async () => {
        fetchMock.mockResolvedValue(jsonResponse(serverVault));
        await Promise.all([market.vault(), market.vault(), market.vault(), market.vault()]);
        expect(fetchMock).toHaveBeenCalledTimes(1);
        fetchMock.mockResolvedValueOnce(jsonResponse(withdrawal));
        await market.withdrawItem('reviver_seed', 1);
        await market.vault();
        expect(fetchMock).toHaveBeenCalledTimes(3);
    });

    it('keeps a previously loaded vault visible with local provenance during a cooldown', async () => {
        fetchMock.mockResolvedValueOnce(jsonResponse(serverVault));
        await market.vault();
        vi.spyOn(Date, 'now').mockReturnValue(Date.now() + MARKET.readCacheMs);
        fetchMock.mockResolvedValueOnce(new Response('', { status: 429 }));
        expect(await market.vault()).toEqual({ data: serverVault, source: 'local' });
        expect(await market.vault()).toEqual({ data: serverVault, source: 'local' });
        expect(market.rateLimited()).toBe(true);
        expect(fetchMock).toHaveBeenCalledTimes(2);
    });

    describe('writes', () => {
        it('lists a VAULT ROW — the payload is the contract create body, nothing else', async () => {
            fetchMock.mockResolvedValue(jsonResponse(listing));
            await market.list({
                kind: 'item',
                itemId: 'reviver_seed',
                qty: 2,
                priceEach: 1234,
            });
            const body = JSON.parse(String(fetchMock.mock.calls[0][1].body));
            expect(body).toEqual({
                kind: 'item',
                itemId: 'reviver_seed',
                qty: 2,
                priceEach: 1234,
            });
        });

        it('composes a parcel from vault ids and a player id — no free text', async () => {
            fetchMock.mockResolvedValue(
                jsonResponse({
                    id: 3,
                    fromId: 7,
                    toId: 9,
                    offer: { items: [], pokemonIds: [], poke: 10 },
                    ask: { items: [], pokemonIds: [], poke: 0 },
                    status: 'pending',
                    expiresAt: '2026-09-14T00:00:00.000Z',
                    createdAt: '2026-09-11T00:00:00.000Z',
                    settledAt: null,
                }),
            );
            await market.compose({
                toUserId: 9,
                offer: { items: [], pokemonIds: [], poke: 10 },
                ask: { items: [], pokemonIds: [], poke: 0 },
            });
            const body = JSON.parse(String(fetchMock.mock.calls[0][1].body));
            expect(body).toEqual({
                toUserId: 9,
                offer: { items: [], pokemonIds: [], poke: 10 },
                ask: { items: [], pokemonIds: [], poke: 0 },
            });
        });

        it('never sends a body the contract itself would reject', async () => {
            fetchMock.mockResolvedValue(jsonResponse(listing));
            // A Pokémon listing is exactly one Pokémon (CreateListingSchema),
            // so this one is refused HERE rather than at the server.
            const refused = await market.list({
                kind: 'pokemon',
                pokemonId: '11111111-2222-3333-4444-555555555555',
                qty: 4,
                priceEach: 100,
            });
            expect(refused).toBeNull();
            expect(fetchMock).not.toHaveBeenCalled();
        });

        it('returns the withdrawal ack the save layer de-duplicates on', async () => {
            fetchMock.mockResolvedValue(jsonResponse(withdrawal));
            const ack = await market.withdrawItem('reviver_seed', 1);
            expect(ack?.id).toBe(88);
            expect(ack?.payload).toEqual({ kind: 'item', itemId: 'reviver_seed', qty: 1 });
        });

        it('reports a refused withdrawal as null instead of throwing', async () => {
            fetchMock.mockResolvedValue(jsonResponse({ nope: true }));
            expect(await market.withdrawPokemon('11111111-2222-3333-4444-555555555555')).toBeNull();
        });

        it('answers an import trade with the vault the server now holds', async () => {
            fetchMock.mockResolvedValue(jsonResponse(serverVault));
            const vault = await market.buyImport('reviver_seed', 1);
            expect(vault?.wallet).toBe(250);
            const body = JSON.parse(String(fetchMock.mock.calls[0][1].body));
            expect(body).toEqual({ itemId: 'reviver_seed', qty: 1 });
        });
    });
});
