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
    id: 'listing-1',
    sellerName: 'Team Poképals',
    good: { kind: 'item', itemId: 'reviver_seed', qty: 1 },
    price: 900,
    fee: 45,
    status: 'open',
    listedAt: '2026-09-10T00:00:00.000Z',
};

/** A keyset page (shared `pageOf`), not an offset one. */
const serverPage = {
    items: [listing],
    nextCursor: 'cursor-page-2',
    hasMore: true,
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
            expect(await market.buy('listing-1')).toBeNull();
            expect(await market.withdraw('row-1')).toBeNull();
            expect(await market.list('row-1', 100)).toBe(false);
            expect(await market.cancelListing('listing-1')).toBe(false);
            expect(await market.compose('row-1', 'ABCD')).toBe(false);
            expect(await market.acceptParcel('parcel-1')).toBe(false);
            expect(fetchMock).not.toHaveBeenCalled();
        });
    });

    describe('server-preferred reads', () => {
        it('serves the server page and marks it as such', async () => {
            fetchMock.mockResolvedValue(jsonResponse(serverPage));
            const result = await market.browse();
            expect(result.source).toBe('server');
            expect(result.data.items).toHaveLength(1);
            expect(result.data.items[0].id).toBe('listing-1');
        });

        it('carries the query to the server rather than filtering a stale page', async () => {
            fetchMock.mockResolvedValue(jsonResponse(serverPage));
            await market.browse({
                cursor: 'cursor-page-2',
                sort: 'price-asc',
                search: 'stone',
                kind: 'item',
            });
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
            expect(url).toContain('search=stone');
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
        it('lists a VAULT ROW — the payload is an id and a price, nothing else', async () => {
            fetchMock.mockResolvedValue(jsonResponse({}));
            await market.list('vault-row-9', 1234.7);
            const body = JSON.parse(String(fetchMock.mock.calls[0][1].body));
            expect(body).toEqual({ vaultRowId: 'vault-row-9', price: 1234 });
        });

        it('composes a parcel from a vault row and a friend code only', async () => {
            fetchMock.mockResolvedValue(jsonResponse({}));
            await market.compose('vault-row-9', '  ABCD-1234 ');
            const body = JSON.parse(String(fetchMock.mock.calls[0][1].body));
            expect(body).toEqual({ vaultRowId: 'vault-row-9', friendCode: 'ABCD-1234' });
        });

        it('returns the withdrawal ack the save layer de-duplicates on', async () => {
            fetchMock.mockResolvedValue(
                jsonResponse({
                    withdrawal: {
                        id: 'ack-1',
                        good: { kind: 'item', itemId: 'reviver_seed', qty: 1 },
                    },
                }),
            );
            const withdrawal = await market.withdraw('vault-row-9');
            expect(withdrawal?.id).toBe('ack-1');
        });

        it('reports a refused withdrawal as null instead of throwing', async () => {
            fetchMock.mockResolvedValue(jsonResponse({ nope: true }));
            expect(await market.withdraw('vault-row-9')).toBeNull();
        });
    });
});
