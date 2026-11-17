import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { HttpRequest } from '@angular/common/http';
import { HttpTestingController } from '@angular/common/http/testing';
import { TestBed } from '@angular/core/testing';
import type { Withdrawal } from '@singularity/pmd-contracts';
import { VaultWithdrawalService } from './vault-withdrawal.service';
import { MarketService } from './market.service';
import { PmdAuthService } from '../../../core/services/auth/pmd-auth.service';
import { SaveService } from '../../../core/services/save/save.service';
import { DatabaseService } from '../../../core/services/database/database.service';
import { SyncService } from '../../../core/services/sync/sync.service';
import { MARKET } from '../../../shared/config/balance.config';
import { makeDb } from '../../../../testing/fake-save-db';
import { answerPmdApiAsSent, type PmdApiReply } from '../../../../testing/pmd-api-testing';

/**
 * Phase two of the Trade Post withdrawal (doc 24 §5, §3.5): the client's half
 * of api-time's `POST /pmd/vault/withdrawals/:id/ack` + `GET
 * /pmd/vault/withdrawals` contract, which shipped with no caller at all — so
 * every withdrawal sat `claimed` on the server forever and a lost reply was
 * goods that had left the vault and reached nobody.
 *
 * Run against the REAL MarketService (so the key reuse is the real
 * `request()`'s) and the REAL SaveService over an in-memory DB (so "applied
 * once" is the real `collectedIds` guard), with only `fetch` and the sync
 * gate stubbed. api-time is the generated client's HttpClient over the
 * testing backend, each request answered as it is sent
 * (`answerPmdApiAsSent`). What has to hold:
 *
 *  1. the goods are in the save BEFORE the ack leaves;
 *  2. a withdrawal whose ack was lost is acked on the next visit WITHOUT
 *     being applied again, and one whose claim reply was lost is applied then;
 *  3. nothing is ever applied twice, however recovery and a fresh withdrawal
 *     overlap;
 *  4. a retried ack is the same attempt — the same Idempotency-Key.
 */

const API = /\/pmd\/vault\/withdrawals/;

const claimed = (id: number, qty = 2): Withdrawal => ({
    id,
    kind: 'item',
    payload: { kind: 'item', itemId: 'reviver_seed', qty },
    status: 'claimed',
    claimedAt: '2026-09-23T00:00:00.000Z',
    ackedAt: null,
});

function json(body: unknown, status = 200): PmdApiReply {
    return { status, body };
}

/** The network failing, as a browser reports it. */
const OFFLINE: PmdApiReply = 'offline';

describe('VaultWithdrawalService (doc 24 §5 phase two)', () => {
    let service: VaultWithdrawalService;
    let save: SaveService;
    /** Every request api-time was sent, in order. */
    let sent: HttpRequest<unknown>[];
    let token: string | null;
    let settled: boolean;
    let markDirty: ReturnType<typeof vi.fn>;
    /** What the Post's recovery list answers. */
    let pending: Withdrawal[];
    /** How each ack answers, in order; the last entry repeats. */
    let ackAnswers: (() => Promise<PmdApiReply>)[];

    const acks = () => sent.filter(request => /\/ack$/.test(request.url) && request.method === 'POST');
    const lists = () => sent.filter(request => API.test(request.url) && request.method === 'GET');
    const keyOf = (request: HttpRequest<unknown>) => request.headers.get('Idempotency-Key');
    const bagQty = async () =>
        (await save.getBag()).find(entry => entry.itemId === 'reviver_seed')?.qty ?? 0;

    beforeEach(() => {
        token = 'test-token';
        settled = true;
        pending = [];
        ackAnswers = [async () => json({ ok: true })];
        markDirty = vi.fn();
        let ackCount = 0;
        sent = [];
        const reply = (request: HttpRequest<unknown>): Promise<PmdApiReply> | PmdApiReply => {
            sent.push(request);
            if (/\/ack$/.test(request.url)) {
                return ackAnswers[Math.min(ackCount++, ackAnswers.length - 1)]();
            }
            if (API.test(request.url) && request.method === 'GET') return json({ rows: pending });
            throw new Error(`unexpected request ${request.method} ${request.urlWithParams}`);
        };

        TestBed.resetTestingModule();
        TestBed.configureTestingModule({
            providers: [
                VaultWithdrawalService,
                MarketService,
                answerPmdApiAsSent(reply),
                SaveService,
                { provide: DatabaseService, useValue: makeDb().service },
                {
                    provide: PmdAuthService,
                    useValue: {
                        user: () => (token === null ? null : { id: 1 }),
                        accountVersion: 0,
                        renewSession: async () => false,
                        isSignedIn: () => token !== null,
                        sessionReady: Promise.resolve(),
                    },
                },
                {
                    provide: SyncService,
                    useValue: { markDirty, settled: async () => settled },
                },
            ],
        });
        service = TestBed.inject(VaultWithdrawalService);
        save = TestBed.inject(SaveService);
    });

    afterEach(() => {
        vi.useRealTimers();
        TestBed.inject(HttpTestingController).verify();
        vi.restoreAllMocks();
    });

    describe('a fresh withdrawal', () => {
        it('applies the goods, checkpoints, and only THEN acks', async () => {
            let bagWhenAcked = -1;
            let dirtyWhenAcked = false;
            ackAnswers = [
                async () => {
                    bagWhenAcked = await bagQty();
                    dirtyWhenAcked = markDirty.mock.calls.length > 0;
                    return json({ ok: true });
                },
            ];
            const delivery = await service.deliver(claimed(88));

            expect(delivery.outcome).toMatchObject({ applied: true, toBag: 2 });
            expect(delivery.ack).toEqual({ acked: true });
            expect(bagWhenAcked).toBe(2);
            expect(dirtyWhenAcked).toBe(true);
            expect(acks()[0].url).toMatch(/\/pmd\/vault\/withdrawals\/88\/ack$/);
            expect(keyOf(acks()[0])).toBeTruthy();
        });

        it('acks nothing it could not place — the row stays on the recovery list', async () => {
            const unknown: Withdrawal = {
                ...claimed(89),
                payload: { kind: 'item', itemId: 'no_such_item', qty: 1 },
            };
            const delivery = await service.deliver(unknown);
            expect(delivery.outcome).toEqual({ applied: false, reason: 'unsupported-item' });
            expect(delivery.ack).toBeNull();
            expect(acks()).toHaveLength(0);
            expect(markDirty).not.toHaveBeenCalled();
        });

        it('reports a coded ack refusal without retrying it, goods still delivered', async () => {
            ackAnswers = [async () => json({ statusCode: 404, message: 'withdrawal-gone' }, 404)];
            const delivery = await service.deliver(claimed(90));
            expect(delivery.outcome.applied).toBe(true);
            expect(delivery.ack).toEqual({
                acked: false,
                refusal: { status: 404, code: 'withdrawal-gone', raw: 'withdrawal-gone' },
            });
            expect(acks()).toHaveLength(1);
        });
    });

    describe('ack retries', () => {
        it('retries an unanswered ack under the SAME key, then succeeds', async () => {
            vi.useFakeTimers();
            ackAnswers = [
                async () => OFFLINE,
                async () => json({ statusCode: 503 }, 503),
                async () => json({ ok: true }),
            ];
            const delivering = service.deliver(claimed(91));
            await vi.runAllTimersAsync();
            const delivery = await delivering;

            expect(delivery.ack).toEqual({ acked: true });
            expect(acks()).toHaveLength(3);
            expect(new Set(acks().map(keyOf)).size).toBe(1);
        });

        it(`gives up after ${MARKET.ackAttempts} tries and leaves the rest to recovery`, async () => {
            vi.useFakeTimers();
            ackAnswers = [async () => OFFLINE];
            const delivering = service.deliver(claimed(92));
            await vi.runAllTimersAsync();
            const delivery = await delivering;

            expect(delivery.outcome.applied).toBe(true);
            expect(delivery.ack).toEqual({ acked: false, refusal: null });
            expect(acks()).toHaveLength(MARKET.ackAttempts);
        });
    });

    describe('recovery on the next visit', () => {
        it('acks a withdrawal whose ack was lost, WITHOUT applying it again', async () => {
            vi.useFakeTimers();
            ackAnswers = [async () => OFFLINE];
            const first = service.deliver(claimed(93));
            await vi.runAllTimersAsync();
            await first;
            expect(await bagQty()).toBe(2);
            vi.useRealTimers();

            // Next visit: the Post still has it as `claimed`.
            ackAnswers = [async () => json({ ok: true })];
            pending = [claimed(93)];
            const [delivery] = await service.recover();

            expect(delivery.outcome).toEqual({ applied: false, reason: 'duplicate' });
            expect(delivery.ack).toEqual({ acked: true });
            expect(await bagQty()).toBe(2);
            // Still the one attempt the lost ack started: a replay, not a new write.
            expect(new Set(acks().map(keyOf)).size).toBe(1);
        });

        it('applies a withdrawal whose claim reply never arrived, then acks it', async () => {
            pending = [claimed(94, 3)];
            const [delivery] = await service.recover();
            expect(delivery.outcome).toMatchObject({ applied: true, toBag: 3 });
            expect(delivery.ack).toEqual({ acked: true });
            expect(await bagQty()).toBe(3);
            expect(markDirty).toHaveBeenCalled();
        });

        it('never applies twice: repeat visits, overlapping passes, a racing fresh delivery', async () => {
            pending = [claimed(95), claimed(96, 1)];
            await Promise.all([service.recover(), service.recover(), service.deliver(claimed(95))]);
            await service.recover();
            expect(await bagQty()).toBe(3);
            // Overlapping recover() calls share one pass: two visits' worth of
            // list reads, not three.
            expect(lists()).toHaveLength(2);
        });

        it('ignores a row the Post already calls acked', async () => {
            pending = [{ ...claimed(97), status: 'acked', ackedAt: '2026-09-23T00:05:00.000Z' }];
            expect(await service.recover()).toEqual([]);
            expect(await bagQty()).toBe(0);
            expect(acks()).toHaveLength(0);
        });

        it('waits out an unanswered restore offer rather than write into a save it may replace', async () => {
            settled = false;
            pending = [claimed(98)];
            expect(await service.recover()).toEqual([]);
            expect(sent).toEqual([]);
            expect(await bagQty()).toBe(0);
        });

        it('does nothing for a guest', async () => {
            token = null;
            pending = [claimed(99)];
            expect(await service.recover()).toEqual([]);
            expect(sent).toEqual([]);
        });

        it(`delivers at most ${MARKET.recoveryPerPass} per pass — acks spend the write budget`, async () => {
            pending = Array.from({ length: MARKET.recoveryPerPass + 2 }, (_, i) => claimed(200 + i, 1));
            const deliveries = await service.recover();
            expect(deliveries).toHaveLength(MARKET.recoveryPerPass);
            expect(acks()).toHaveLength(MARKET.recoveryPerPass);
        });

        it('stops the pass at a rate limit; the rest wait for the next visit', async () => {
            ackAnswers = [async () => json({ statusCode: 429 }, 429)];
            pending = [claimed(300, 1), claimed(301, 1), claimed(302, 1)];
            const deliveries = await service.recover();
            expect(deliveries).toHaveLength(1);
            expect(deliveries[0].ack).toMatchObject({ acked: false, refusal: { code: 'rate-limited' } });
            // …and the one it applied is re-acked, not re-applied, next time.
            ackAnswers = [async () => json({ ok: true })];
            const next = await service.recover();
            expect(next.map(d => d.outcome.applied)).toEqual([false, true, true]);
            expect(await bagQty()).toBe(3);
        });

        it('boot recovery runs once the session is known', async () => {
            pending = [claimed(400)];
            service.recoverOnBoot();
            await vi.waitFor(async () => expect(await bagQty()).toBe(2));
            await vi.waitFor(() => expect(acks()).toHaveLength(1));
        });
    });
});
