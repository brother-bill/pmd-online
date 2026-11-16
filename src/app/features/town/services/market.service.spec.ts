import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { TestBed } from '@angular/core/testing';
import { existsSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { MARKET_ERROR_CODES } from '@singularity/pmd-contracts';
import { MarketService, parseRefusal, refusalLine } from './market.service';
import { PmdAuthService } from '../../../core/services/auth/pmd-auth.service';
import { MARKET } from '../../../shared/config/balance.config';

/**
 * Trade Post client (doc 24 §5–§7). Four properties this covers:
 *
 * 1. Sign-in gating, the same shape as `RescueService.request` — no session, no
 *    request. A guest never touches the network.
 * 2. The offline face (doc 19 §7): server-preferred, falling back to the LAST
 *    PAGE THE SERVER REALLY SERVED with `source: 'local'`. Nothing is ever
 *    invented — a simulated listing would be a lie about another player's
 *    goods — and nothing throws into the hub.
 * 3. Paging is keyset: the cursor a page hands back is what opens the next
 *    one, and nothing here counts rows or asks for an offset.
 * 4. Requests carry contract-shaped server-side ids, never save contents, and
 *    a body the contract rejects is never sent at all.
 * 5. Every write carries an `Idempotency-Key` naming one logical attempt, and
 *    a refusal (4xx) is reported as the server's code, not as the courier
 *    being delayed (prod, 2026-09-23: every write was `400
 *    idempotency-required` and the player was told "did not go through").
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

function errorResponse(status: number, body: unknown): Response {
    return { ok: false, status, json: async () => body } as unknown as Response;
}

// A real RFC 4122 v4 id: the contract's `uuid()` refuses the all-digits placeholder.
const POKEMON_ID = '11111111-2222-4333-8444-555555555555';
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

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
                        user: () => (token === null ? null : { id: 1 }),
                        accountVersion: 0,
                        renewSession: async () => false,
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

        it('never reaches the network without a session', async () => {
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
            expect(await market.withdrawPokemon(POKEMON_ID)).toBeNull();
            expect(fetchMock).toHaveBeenCalledTimes(1);
        });

        it('answers an import trade with the vault the server now holds', async () => {
            fetchMock.mockResolvedValue(jsonResponse(serverVault));
            const vault = await market.buyImport('reviver_seed', 1);
            expect(vault?.wallet).toBe(250);
            const body = JSON.parse(String(fetchMock.mock.calls[0][1].body));
            expect(body).toEqual({ itemId: 'reviver_seed', qty: 1 });
        });
    });

    describe('idempotency keys (doc 24 §5.1)', () => {
        function keyOf(call: number): string | undefined {
            const init = fetchMock.mock.calls[call][1] as RequestInit;
            return (init.headers as Record<string, string>)['Idempotency-Key'];
        }

        /** Every write the client can make, each with a body the contract accepts. */
        const writes: [string, (m: MarketService) => Promise<unknown>][] = [
            ['buy', m => m.buy(41)],
            ['list', m => m.list({ kind: 'item', itemId: 'reviver_seed', qty: 1, priceEach: 100 })],
            ['cancelListing', m => m.cancelListing(41)],
            ['withdrawItem', m => m.withdrawItem('reviver_seed', 1)],
            ['withdrawPokemon', m => m.withdrawPokemon(POKEMON_ID)],
            ['withdrawPoke', m => m.withdrawPoke(100)],
            ['buyImport', m => m.buyImport('reviver_seed', 1)],
            ['sellImport', m => m.sellImport('reviver_seed', 1)],
            [
                'compose',
                m =>
                    m.compose({
                        toUserId: 9,
                        offer: { items: [], pokemonIds: [], poke: 10 },
                        ask: { items: [], pokemonIds: [], poke: 0 },
                    }),
            ],
            ['acceptParcel', m => m.acceptParcel(3)],
            ['declineParcel', m => m.declineParcel(3)],
            ['cancelParcel', m => m.cancelParcel(3)],
        ];

        it.each(writes)('%s sends a UUID Idempotency-Key', async (_name, write) => {
            fetchMock.mockResolvedValue(jsonResponse({}));
            await write(market);
            expect(fetchMock).toHaveBeenCalledTimes(1);
            expect(keyOf(0)).toMatch(UUID);
        });

        it('reuses the key when the same attempt is retried after the courier failed', async () => {
            fetchMock.mockRejectedValueOnce(new Error('offline'));
            fetchMock.mockResolvedValueOnce(errorResponse(503, { statusCode: 503 }));
            fetchMock.mockResolvedValueOnce(jsonResponse(withdrawal));
            expect(await market.withdrawPoke(100)).toBeNull();
            expect(await market.withdrawPoke(100)).toBeNull();
            expect(await market.withdrawPoke(100)).not.toBeNull();
            // Three sends, one attempt: whatever the server did with the first
            // two, the third is answered as their replay, never a second draw.
            expect(new Set([keyOf(0), keyOf(1), keyOf(2)]).size).toBe(1);
        });

        it('mints a new key for a new attempt once the server has answered', async () => {
            fetchMock.mockResolvedValueOnce(jsonResponse(withdrawal));
            fetchMock.mockResolvedValueOnce(
                errorResponse(400, { statusCode: 400, message: 'insufficient-wallet' }),
            );
            fetchMock.mockResolvedValueOnce(jsonResponse(withdrawal));
            await market.withdrawPoke(100);
            await market.withdrawPoke(100);
            await market.withdrawPoke(100);
            expect(new Set([keyOf(0), keyOf(1), keyOf(2)]).size).toBe(3);
        });

        it('never shares a key between two different writes', async () => {
            fetchMock.mockRejectedValue(new Error('offline'));
            await market.withdrawPoke(100);
            await market.withdrawPoke(200);
            await market.withdrawItem('reviver_seed', 1);
            expect(new Set([keyOf(0), keyOf(1), keyOf(2)]).size).toBe(3);
        });
    });

    describe('withdrawal phase two (ack + recovery list)', () => {
        afterEach(() => vi.useRealTimers());

        function keyOf(call: number): string | undefined {
            const init = fetchMock.mock.calls[call][1] as RequestInit;
            return (init.headers as Record<string, string>)['Idempotency-Key'];
        }

        it('acks by id with a keyed, bodiless POST', async () => {
            fetchMock.mockResolvedValue(jsonResponse({ ok: true }));
            expect(await market.ackWithdrawal(88)).toEqual({ acked: true });
            const [url, init] = fetchMock.mock.calls[0] as [string, RequestInit];
            expect(url).toMatch(/\/pmd\/vault\/withdrawals\/88\/ack$/);
            expect(init.method).toBe('POST');
            expect(init.body).toBeUndefined();
            expect(keyOf(0)).toMatch(UUID);
        });

        it('retries an unknown outcome under the same key', async () => {
            vi.useFakeTimers();
            fetchMock.mockRejectedValueOnce(new Error('offline'));
            fetchMock.mockResolvedValueOnce(jsonResponse({ ok: true }));
            const acking = market.ackWithdrawal(88);
            await vi.runAllTimersAsync();
            expect(await acking).toEqual({ acked: true });
            expect(fetchMock).toHaveBeenCalledTimes(2);
            expect(keyOf(0)).toBe(keyOf(1));
        });

        it('does not retry a definite refusal, and hands back its code', async () => {
            fetchMock.mockResolvedValue(
                errorResponse(404, { statusCode: 404, message: 'withdrawal-gone' }),
            );
            const ack = await market.ackWithdrawal(88);
            expect(ack).toEqual({
                acked: false,
                refusal: { status: 404, code: 'withdrawal-gone', raw: 'withdrawal-gone' },
            });
            expect(fetchMock).toHaveBeenCalledTimes(1);
        });

        it(`stops after ${MARKET.ackAttempts} unanswered tries`, async () => {
            vi.useFakeTimers();
            fetchMock.mockRejectedValue(new Error('offline'));
            const acking = market.ackWithdrawal(88);
            await vi.runAllTimersAsync();
            expect(await acking).toEqual({ acked: false, refusal: null });
            expect(fetchMock).toHaveBeenCalledTimes(MARKET.ackAttempts);
        });

        it('reads the claimed-but-unacked list', async () => {
            fetchMock.mockResolvedValue(jsonResponse({ rows: [withdrawal] }));
            const rows = await market.pendingWithdrawals();
            expect(rows.map(row => row.id)).toEqual([88]);
            const [url, init] = fetchMock.mock.calls[0] as [string, RequestInit];
            expect(url).toMatch(/\/pmd\/vault\/withdrawals$/);
            expect(init.method).toBe('GET');
        });

        it('answers an unreadable list with nothing to recover, never a guess', async () => {
            fetchMock.mockResolvedValue(jsonResponse({ rows: [{ id: 'nope' }] }));
            expect(await market.pendingWithdrawals()).toEqual([]);
        });

        it('neither acks nor lists for a guest', async () => {
            token = null;
            configure();
            expect(await market.ackWithdrawal(88)).toEqual({ acked: false, refusal: null });
            expect(await market.pendingWithdrawals()).toEqual([]);
            expect(fetchMock).not.toHaveBeenCalled();
        });
    });

    describe('refusals', () => {
        it('a 400 with a known code is a refusal, not a delayed courier', async () => {
            fetchMock.mockResolvedValue(
                errorResponse(400, { statusCode: 400, message: 'idempotency-required' }),
            );
            expect(await market.withdrawPoke(100)).toBeNull();
            expect(market.refusal()).toEqual({
                status: 400,
                code: 'idempotency-required',
                raw: 'idempotency-required',
            });
            expect(market.degraded()).toBe(false);
        });

        it('reads an object-shaped body too (`{ code }`)', async () => {
            fetchMock.mockResolvedValue(
                errorResponse(409, { statusCode: 409, code: 'stall-full', message: 'Conflict' }),
            );
            await market.list({ kind: 'item', itemId: 'reviver_seed', qty: 1, priceEach: 100 });
            expect(market.refusal()?.code).toBe('stall-full');
            expect(market.degraded()).toBe(false);
        });

        it('a 503 is the courier being delayed', async () => {
            fetchMock.mockResolvedValue(errorResponse(503, { statusCode: 503, message: 'Unavailable' }));
            expect(await market.buy(41)).toBeNull();
            expect(market.degraded()).toBe(true);
            expect(market.refusal()).toBeNull();
        });

        it('a 503 that names its reason still says it', async () => {
            fetchMock.mockResolvedValue(
                errorResponse(503, { statusCode: 503, message: 'market-paused' }),
            );
            await market.buy(41);
            expect(market.degraded()).toBe(true);
            expect(market.refusal()?.code).toBe('market-paused');
        });

        it('a network failure is degraded with no refusal to quote', async () => {
            fetchMock.mockRejectedValue(new Error('offline'));
            await market.withdrawPoke(100);
            expect(market.degraded()).toBe(true);
            expect(market.refusal()).toBeNull();
        });

        it('forgets the last refusal when the next write starts', async () => {
            fetchMock.mockResolvedValueOnce(
                errorResponse(400, { statusCode: 400, message: 'insufficient-wallet' }),
            );
            fetchMock.mockResolvedValueOnce(jsonResponse(withdrawal));
            await market.withdrawPoke(100);
            expect(market.refusal()).not.toBeNull();
            await market.withdrawPoke(100);
            expect(market.refusal()).toBeNull();
        });

        it('names a throttler 429 even though its body carries no code of ours', () => {
            const refusal = parseRefusal(429, {
                statusCode: 429,
                message: 'ThrottlerException: Too Many Requests',
            });
            expect(refusal.code).toBe('rate-limited');
        });

        it('keys a known code to its own line, and an unknown one to the generic line', () => {
            expect(refusalLine(parseRefusal(400, { message: 'vault-full' }), false)).toEqual({
                key: 'story.market.refusal.vault-full',
            });
            const unknown = parseRefusal(409, { message: 'vault-row-missing' });
            expect(refusalLine(unknown, false)).toEqual({ key: 'story.market.refusal.unknown' });
            // The dev build quotes what the server said.
            expect(refusalLine(unknown, true)).toEqual({
                key: 'story.market.refusal.unknownDev',
                params: { code: 'vault-row-missing' },
            });
            expect(refusalLine(parseRefusal(400, null), true).params).toEqual({ code: 'HTTP 400' });
        });

        it('has a line for every contract code in every language pack', () => {
            for (const lang of ['en', 'es', 'ja']) {
                const file = [`public/i18n/${lang}.json`, `apps/pmd-online/public/i18n/${lang}.json`]
                    .map(p => join(process.cwd(), p))
                    .find(existsSync)!;
                const pack = JSON.parse(readFileSync(file, 'utf-8')) as {
                    story: { market: { refusal: Record<string, string> } };
                };
                const lines = pack.story.market.refusal;
                for (const code of [...MARKET_ERROR_CODES, 'unknown', 'unknownDev']) {
                    expect(lines[code], `${lang}: story.market.refusal.${code}`).toBeTruthy();
                }
                expect(lines['unknownDev']).toContain('{{code}}');
            }
        });
    });
});
