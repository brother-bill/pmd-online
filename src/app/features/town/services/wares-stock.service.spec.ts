import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { HttpRequest } from '@angular/common/http';
import { HttpTestingController } from '@angular/common/http/testing';
import { TestBed } from '@angular/core/testing';
import { existsSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { WARES_ERRORS, WARES_ERROR_CODES, WaresStockResponseSchema, waresStockForDayKey } from '@singularity/pmd-contracts';
import type { WaresPurchaseCheckRequest } from '@singularity/pmd-contracts';
import { WaresStockService } from './wares-stock.service';
import { PmdAuthService } from '../../../core/services/auth/pmd-auth.service';
import { MARKET } from '../../../shared/config/balance.config';
import { answerPmdApiAsSent, type PmdApiReply } from '../../../../testing/pmd-api-testing';
import { FakeServerClock } from '../../../../testing/fake-server-clock';
import { waresStockFixture } from '../../../../testing/wares-stock.fixture';

/**
 * Sudowoodo Wares' day from api-time (#4598). What this holds:
 *
 * 1. Open only on an answer the contract accepts, for a day not yet over on
 *    `ServerClock`; closed (and why) on everything else. Never a made-up row.
 * 2. A stock whose `nextRotationAt` has passed is never served, from any
 *    cache: it is read again, and closed if that fails.
 * 3. The purchase check maps each `WARES_ERROR_CODES` refusal to itself, and
 *    anything without a verdict to 'unreachable'.
 * 4. Both routes are public: a guest reads and checks.
 * 5. Nothing is rolled on the device.
 */

const TODAY = '2026-11-23';
const TOMORROW = '2026-11-24';
/** 10:00 in New York on TODAY, well inside its game day. */
const MORNING = '2026-11-23T15:00:00.000Z';
/** 03:00 in New York on TOMORROW: TODAY's stock has rotated. */
const AFTER_ROLLOVER = '2026-11-24T08:00:00.000Z';

const OFFLINE: PmdApiReply = 'offline';
const ok = (body: unknown): PmdApiReply => ({ status: 200, body });

const purchase = (overrides: Partial<WaresPurchaseCheckRequest> = {}): WaresPurchaseCheckRequest => {
    const row = waresStockForDayKey(TODAY)![0];
    return { dayKey: TODAY, itemKey: row.itemKey, qty: 1, buyPrice: row.buyPrice, ...overrides };
};

describe('WaresStockService (#4598)', () => {
    let wares: WaresStockService;
    let clock: FakeServerClock;
    let signedIn: boolean;
    let sent: HttpRequest<unknown>[];
    let once: PmdApiReply[];
    let always: PmdApiReply | null;
    const answer = (reply: PmdApiReply) => (always = reply);
    const answerOnce = (...replies: PmdApiReply[]) => once.push(...replies);
    const stockReads = () => sent.filter(request => request.method === 'GET' && request.url.endsWith('/pmd/wares'));

    function configure(): void {
        TestBed.resetTestingModule();
        TestBed.configureTestingModule({
            providers: [
                clock.provider(),
                answerPmdApiAsSent(request => {
                    sent.push(request);
                    const reply = once.shift() ?? always;
                    if (!reply) throw new Error(`unexpected request ${request.method} ${request.urlWithParams}`);
                    return reply;
                }),
                {
                    provide: PmdAuthService,
                    useValue: {
                        user: () => (signedIn ? { id: 1 } : null),
                        accountVersion: 0,
                        renewSession: async () => false,
                        isSignedIn: () => signedIn,
                    },
                },
            ],
        });
        wares = TestBed.inject(WaresStockService);
    }

    beforeEach(() => {
        clock = new FakeServerClock(MORNING);
        signedIn = true;
        sent = [];
        once = [];
        always = null;
        configure();
    });

    afterEach(() => {
        TestBed.inject(HttpTestingController).verify();
        vi.restoreAllMocks();
    });

    it('makes no request when it is built', () => {
        expect(sent).toEqual([]);
    });

    describe('load', () => {
        it('is open on a good answer, with the stock exactly as api-time sent it', async () => {
            const stock = waresStockFixture(TODAY);
            answer(ok(stock));
            expect(await wares.load()).toEqual({ state: 'open', stock });
            expect(stockReads()).toHaveLength(1);
        });

        it('shares one request between callers that ask at once', async () => {
            answer(ok(waresStockFixture(TODAY)));
            const [first, second] = await Promise.all([wares.load(), wares.load()]);
            expect(first.state).toBe('open');
            expect(second).toEqual(first);
            expect(stockReads()).toHaveLength(1);
        });

        it('is closed, unreachable, on a network error', async () => {
            answer(OFFLINE);
            expect(await wares.load()).toEqual({ state: 'closed', reason: 'unreachable' });
        });

        it.each([500, 502, 503])('is closed, refused, on a %i', async status => {
            answer({ status, body: { statusCode: status, message: 'Internal server error' } });
            expect(await wares.load()).toEqual({ state: 'closed', reason: 'refused' });
        });

        it.each([
            ['a missing field', (() => {
                const { rows: _rows, ...rest } = waresStockFixture(TODAY);
                return rest;
            })()],
            ['a negative price', (() => {
                const stock = waresStockFixture(TODAY);
                return { ...stock, rows: [{ ...stock.rows[0], buyPrice: -5 }, ...stock.rows.slice(1)] };
            })()],
            ['another day rule', { ...waresStockFixture(TODAY), dayRule: 2 }],
            ['no body at all', null],
        ])('is closed, malformed, on a body the schema refuses (%s)', async (_name, body) => {
            expect(WaresStockResponseSchema.safeParse(body).success).toBe(false);
            answer(ok(body));
            expect(await wares.load()).toEqual({ state: 'closed', reason: 'malformed' });
        });

        it('serves the day it already has while api-time is down, until it rotates', async () => {
            const stock = waresStockFixture(TODAY);
            answerOnce(ok(stock));
            answer({ status: 503, body: null });
            expect((await wares.load()).state).toBe('open');
            // Past the shared read cache, so the next load asks api-time again,
            // and a later hour of the same game day: the stock is still today's.
            const later = Date.now() + MARKET.readCacheMs + 1;
            vi.spyOn(Date, 'now').mockReturnValue(later);
            clock.set('2026-11-23T20:00:00.000Z');
            expect(await wares.load()).toEqual({ state: 'open', stock });
            expect(stockReads()).toHaveLength(2);
        });

        describe('reload, the closed counter\'s Try again', () => {
            it('asks api-time again at once after a failed read, and opens on its answer', async () => {
                answerOnce(OFFLINE);
                expect((await wares.load()).state).toBe('closed');
                // A plain load inside the shared read cache's window sends nothing…
                expect((await wares.load()).state).toBe('closed');
                expect(stockReads()).toHaveLength(1);
                // …and reload does.
                const stock = waresStockFixture(TODAY);
                answer(ok(stock));
                expect(await wares.reload()).toEqual({ state: 'open', stock });
                expect(stockReads()).toHaveLength(2);
            });

            it('is closed again when the second read fails too', async () => {
                answer({ status: 503, body: null });
                expect((await wares.load()).state).toBe('closed');
                expect(await wares.reload()).toEqual({ state: 'closed', reason: 'refused' });
                expect(stockReads()).toHaveLength(2);
            });

            it('joins a load already in flight rather than sending a second request', async () => {
                answer(ok(waresStockFixture(TODAY)));
                const [first, second] = await Promise.all([wares.load(), wares.reload()]);
                expect(second).toEqual(first);
                expect(stockReads()).toHaveLength(1);
            });
        });

        describe('a stock whose day is over', () => {
            it('is never served from the cache: it re-reads, and is closed when that fails', async () => {
                answerOnce(ok(waresStockFixture(TODAY)));
                expect((await wares.load()).state).toBe('open');
                clock.set(AFTER_ROLLOVER);
                answer(OFFLINE);
                expect(await wares.load()).toEqual({ state: 'closed', reason: 'unreachable' });
                expect(stockReads()).toHaveLength(2);
                // Nor on the next try: the stale day is gone from the cache.
                expect(await wares.load()).toEqual({ state: 'closed', reason: 'unreachable' });
            });

            it('is closed, refused, when the re-read is a 5xx', async () => {
                answerOnce(ok(waresStockFixture(TODAY)));
                await wares.load();
                clock.set(AFTER_ROLLOVER);
                answer({ status: 500, body: null });
                expect(await wares.load()).toEqual({ state: 'closed', reason: 'refused' });
            });

            it('opens on the new day when the re-read answers it', async () => {
                answerOnce(ok(waresStockFixture(TODAY)));
                await wares.load();
                clock.set(AFTER_ROLLOVER);
                const tomorrow = waresStockFixture(TOMORROW, { serverTime: AFTER_ROLLOVER });
                answerOnce(ok(tomorrow));
                expect(await wares.load()).toEqual({ state: 'open', stock: tomorrow });
                expect(stockReads()).toHaveLength(2);
            });

            it('is closed, malformed, when api-time itself answers a day already over', async () => {
                clock.set(AFTER_ROLLOVER);
                answer(ok(waresStockFixture(TODAY)));
                expect(await wares.load()).toEqual({ state: 'closed', reason: 'malformed' });
                // Not kept for the next load: it asks again, once.
                expect(await wares.load()).toEqual({ state: 'closed', reason: 'malformed' });
                expect(stockReads()).toHaveLength(2);
            });
        });

        it('reads signed out: the route is public', async () => {
            signedIn = false;
            configure();
            const stock = waresStockFixture(TODAY);
            answer(ok(stock));
            expect(await wares.load()).toEqual({ state: 'open', stock });
            expect(stockReads()).toHaveLength(1);
        });
    });

    describe('check', () => {
        const checks = () => sent.filter(request => request.method === 'POST' && request.url.endsWith('/pmd/wares/check'));

        it('is ok when api-time says the purchase is in the day\'s stock, and posts the request as given', async () => {
            answer(ok({ ok: true, dayKey: TODAY }));
            const request = purchase();
            expect(await wares.check(request)).toBe('ok');
            expect(checks()).toHaveLength(1);
            expect(checks()[0].body).toEqual(request);
        });

        it.each(WARES_ERROR_CODES.map(code => [code, WARES_ERRORS[code]] as const))(
            'maps %s (%i) to itself',
            async (code, status) => {
                answer({ status, body: { statusCode: status, message: code } });
                expect(await wares.check(purchase())).toBe(code);
            },
        );

        it('reads a refusal carried as a code field too', async () => {
            answer({ status: 400, body: { statusCode: 400, code: 'not-in-stock', message: 'Not in stock' } });
            expect(await wares.check(purchase())).toBe('not-in-stock');
        });

        it.each<[string, PmdApiReply]>([
            ['a network error', OFFLINE],
            ['a 5xx', { status: 500, body: { statusCode: 500, message: 'Internal server error' } }],
            ['a throttle', { status: 429, body: { statusCode: 429, message: 'ThrottlerException: Too Many Requests' } }],
            ['a refusal with no code of ours', { status: 400, body: { statusCode: 400, message: ['qty must be an integer'] } }],
            ['a 2xx the schema refuses', ok({ ok: 'yes' })],
        ])('is unreachable on %s', async (_name, reply) => {
            answer(reply);
            expect(await wares.check(purchase())).toBe('unreachable');
        });

        it('never sends a request the contract refuses', async () => {
            expect(await wares.check(purchase({ qty: 0 }))).toBe('unreachable');
            expect(await wares.check(purchase({ dayKey: 'today' }))).toBe('unreachable');
            expect(sent).toEqual([]);
        });

        it.each(['stale-day', 'price-mismatch'] as const)('drops the cached stock on a %s, so the next load re-reads', async code => {
            answerOnce(ok(waresStockFixture(TODAY)));
            await wares.load();
            answerOnce({ status: 409, body: { statusCode: 409, message: code } });
            expect(await wares.check(purchase())).toBe(code);
            answerOnce(ok(waresStockFixture(TODAY)));
            expect((await wares.load()).state).toBe('open');
            expect(stockReads()).toHaveLength(2);
        });

        it('keeps the cached stock on a 400 refusal', async () => {
            answerOnce(ok(waresStockFixture(TODAY)));
            await wares.load();
            answerOnce({ status: 400, body: { statusCode: 400, message: 'over-stock' } });
            expect(await wares.check(purchase({ qty: 99 }))).toBe('over-stock');
            expect((await wares.load()).state).toBe('open');
            expect(stockReads()).toHaveLength(1);
        });

        it('checks signed out: the route is public', async () => {
            signedIn = false;
            configure();
            answer(ok({ ok: true, dayKey: TODAY }));
            expect(await wares.check(purchase())).toBe('ok');
            expect(checks()).toHaveLength(1);
        });
    });

    describe('nothing is rolled on the device', () => {
        const file = ['', 'apps/pmd-online/']
            .map(root => join(process.cwd(), `${root}src/app/features/town/services/wares-stock.service.ts`))
            .find(existsSync)!;
        const source = readFileSync(file, 'utf-8');

        it('does not import the client roll, or any roll', () => {
            expect(source).not.toMatch(/\bdailyShopStock\b/);
            expect(source).not.toMatch(/shop\.config/);
            expect(source).not.toMatch(/\bwaresStockForDayKey\b|\bwaresStockResponseFor\b/);
            expect(source).not.toMatch(/\brng\b|mulberry32|hashString/);
        });

        it('closed means no rows at all', async () => {
            answer(OFFLINE);
            const result = await wares.load();
            expect(result).toEqual({ state: 'closed', reason: 'unreachable' });
            expect('stock' in result).toBe(false);
        });
    });
});

describe('waresStockFixture', () => {
    it('is the day api-time would answer, rows from waresStockForDayKey', () => {
        const stock = waresStockFixture(TODAY);
        expect(stock.dayKey).toBe(TODAY);
        expect(stock.weekday).toBe('monday');
        expect(stock.rows).toEqual(waresStockForDayKey(TODAY));
        expect(stock.season).toBeNull();
        expect(stock.nextRotationAt).toBe('2026-11-24T07:00:00.000Z');
    });

    it('carries the day\'s own season when it has one', () => {
        const stock = waresStockFixture('2026-10-15');
        expect(stock.season).toEqual({ id: 'halloween', endsDayKey: '2026-10-31' });
        expect(stock.rows.some(row => row.seasonal)).toBe(true);
    });

    it('puts a chosen season on any day, and takes one away', () => {
        const winter = waresStockFixture(TODAY, { season: 'winter-holidays' });
        expect(winter.season).toEqual({ id: 'winter-holidays', endsDayKey: '2026-12-26' });
        expect(winter.rows.filter(row => row.seasonal).map(row => row.itemKey)).toContain('winter_snowman');

        const none = waresStockFixture('2026-10-15', { season: null });
        expect(none.season).toBeNull();
        expect(none.rows.some(row => row.seasonal)).toBe(false);
    });

    it('refuses a serverTime outside the day', () => {
        expect(() => waresStockFixture(TODAY, { serverTime: AFTER_ROLLOVER })).toThrow(/game day/);
    });
});
