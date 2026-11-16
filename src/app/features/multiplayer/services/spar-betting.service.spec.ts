import { TestBed } from '@angular/core/testing';
import { signal } from '@angular/core';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { SparBettingService } from './spar-betting.service';
import { PartySessionService } from './party-session.service';
import { DatabaseService } from '../../../core/services/database/database.service';
import type { PmdProfile } from '../../../core/services/database/database.service';
import { FakeCollection } from '../../../core/services/database/database.testing';
import { SaveService } from '../../../core/services/save/save.service';
import { SyncService } from '../../../core/services/sync/sync.service';
import type { SparBetMessage, SparPool } from '../lib/spar-betting';
import { DOJO_DEFAULT_RULESET } from '../lib/dojo-ruleset';
import { initialFloorState, startSparringMatch } from '../lib/floor-state';
import { BALANCE } from '../../../shared/config/balance.config';

const rules = { ...DOJO_DEFAULT_RULESET, mode: '1v1' as const, bestOf: 1 };
function pool(): SparPool {
    return {
        id: 'pool-one',
        host: 'a-host',
        seats: ['b-fighter', 'c-fighter'],
        revision: 0,
        phase: 'open',
        wagers: {},
        winner: null,
    };
}
async function setup(selfId = 'd-bettor', seed: Partial<PmdProfile> = {}) {
    TestBed.resetTestingModule();
    const profile = new FakeCollection<PmdProfile & Record<string, unknown>>('id', [
        {
            id: 'main',
            teamName: 'Spar tests',
            money: 1000,
            bankMoney: 5000,
            rankPoints: 0,
            storyFlags: {},
            updatedAt: '',
            ...seed,
        },
    ]);
    const party = {
        selfId,
        isActive: signal(true),
        peers: signal(
            ['a-host', 'b-fighter', 'c-fighter', 'd-bettor']
                .filter(id => id !== selfId)
                .map(peerId => ({ peerId })),
        ),
        sendSparBet: vi.fn(),
    };
    TestBed.configureTestingModule({
        providers: [
            { provide: PartySessionService, useValue: party },
            {
                provide: DatabaseService,
                useValue: { collections: async () => ({ pmdProfile: profile }) },
            },
            { provide: SyncService, useValue: { markDirty: vi.fn() } },
        ],
    });
    const betting = TestBed.inject(SparBettingService);
    const session = party as unknown as PartySessionService;
    const save = TestBed.inject(SaveService);
    const drain = async () => {
        // Flush the service promise chain and the real serialized save queue.
        for (let i = 0; i < 12; i++) {
            await save.getProfile();
            await Promise.resolve();
        }
    };
    await drain();
    return {
        betting,
        session,
        party,
        save,
        profile,
        drain,
        stored: () => profile.rows[0] as PmdProfile,
        receive: (p: SparPool, from = p.host) =>
            session.onSparBetMessage?.({ kind: 'pool', pool: p }, from),
        wager: () =>
            (
                party.sendSparBet.mock.calls.find(([m]) => m.kind === 'bet')![0] as Extract<
                    SparBetMessage,
                    { kind: 'bet' }
                >
            ).wager,
    };
}

afterEach(() => {
    TestBed.resetTestingModule();
    vi.useRealTimers();
    vi.restoreAllMocks();
});

describe('spectator wagers use the casino money path', () => {
    it('reserves once, preserves bank/settings, pays an accepted win once', async () => {
        const s = await setup('d-bettor', { settings: { volume: 0.5 } });
        const p = pool();
        s.receive(p);
        const results = await Promise.all([s.betting.bet('a', 100), s.betting.bet('b', 100)]);
        expect(results).toEqual([true, false]);
        expect(s.stored()).toMatchObject({
            money: 900,
            bankMoney: 5000,
            settings: { volume: 0.5 },
        });
        expect(s.betting.receipt()?.status).toBe('pending');
        const running: SparPool = {
            ...p,
            revision: 1,
            phase: 'running',
            wagers: { 'd-bettor': s.wager() },
        };
        s.receive(running);
        await s.drain();
        expect(s.stored().money).toBe(900);
        const ended: SparPool = { ...running, revision: 2, phase: 'settled', winner: 'a' };
        s.receive(ended);
        s.receive(ended);
        await s.drain();
        expect(s.stored().money).toBe(1100);
        expect(s.betting.receipt()).toMatchObject({ status: 'win', payout: 200 });
        s.receive({ ...ended, phase: 'open', revision: 99, winner: null });
        expect(s.betting.canBet()).toBe(false);
    });

    it('an accepted loss is final; an unaccepted or mismatched intent refunds', async () => {
        for (const acceptance of ['exact', 'missing', 'wrong-amount']) {
            const s = await setup();
            const p = pool();
            s.receive(p);
            await s.betting.bet('a', 100);
            const wager = s.wager();
            s.receive({
                ...p,
                revision: 1,
                phase: 'settled',
                winner: 'b',
                wagers:
                    acceptance === 'missing'
                        ? {}
                        : { 'd-bettor': { ...wager, amount: acceptance === 'exact' ? 100 : 200 } },
            });
            await s.drain();
            expect(s.stored().money).toBe(acceptance === 'exact' ? 900 : 1000);
        }
    });

    it('refunds a lost intent at lock and ignores a later settlement', async () => {
        const s = await setup();
        const p = pool();
        s.receive(p);
        await s.betting.bet('a', 100);
        s.receive({ ...p, phase: 'running', revision: 1 });
        await s.drain();
        expect(s.stored().money).toBe(1000);
        s.receive({
            ...p,
            phase: 'settled',
            revision: 2,
            winner: 'a',
            wagers: { 'd-bettor': s.wager() },
        });
        await s.drain();
        expect(s.stored().money).toBe(1000);
    });

    it('rejects fighters, host, invalid bets and bank borrowing', async () => {
        for (const id of ['a-host', 'b-fighter', 'c-fighter']) {
            const s = await setup(id);
            s.receive(pool());
            expect(await s.betting.bet('a', 100)).toBe(false);
        }
        const s = await setup('d-bettor', { money: 0 });
        s.receive(pool());
        for (const bet of [100, -10, 10.5, NaN, Infinity, 100000])
            expect(await s.betting.bet('a', bet)).toBe(false);
        expect(s.stored()).toMatchObject({ money: 0, bankMoney: 5000 });
    });

    it('serializes against bank deposits and casino/shop spending', async () => {
        const s = await setup('d-bettor', { money: 100 });
        s.receive(pool());
        const [deposit, wager] = await Promise.all([
            s.save.depositMoney(100),
            s.betting.bet('a', 100),
        ]);
        expect(deposit).toBe(true);
        expect(wager).toBe(false);
        expect(s.stored()).toMatchObject({ money: 0, bankMoney: 5100 });
    });

    it('ignores spoofed hosts, changed seats and old state revisions', async () => {
        const s = await setup();
        const p = pool();
        s.receive(p, 'b-fighter');
        expect(s.betting.pool()).toBeNull();
        s.receive(p);
        await s.betting.bet('a', 100);
        s.receive({ ...p, revision: 1, phase: 'running', wagers: { 'd-bettor': s.wager() } });
        s.receive(p);
        s.receive({
            ...p,
            revision: 5,
            seats: ['b-fighter', 'd-bettor'],
            phase: 'settled',
            winner: 'a',
        });
        await s.drain();
        expect(s.betting.pool()?.phase).toBe('running');
        expect(s.stored().money).toBe(900);
    });

    it('refunds on host, fighter or local disconnect, including a reload', async () => {
        for (const peer of ['a-host', 'b-fighter', 'd-bettor']) {
            const s = await setup();
            s.receive(pool());
            await s.betting.bet('a', 100);
            s.session.onSparDisconnect?.(peer);
            await s.drain();
            expect(s.stored().money).toBe(1000);
        }
        const s = await setup();
        s.receive(pool());
        await s.betting.bet('a', 100);
        const reopened = await setup('d-bettor', s.stored());
        expect(reopened.stored().money).toBe(1000);
        expect(reopened.betting.receipt()?.status).toBe('refund');
    });

    it('refunds when the bounded pool lifetime expires', async () => {
        vi.useFakeTimers();
        const s = await setup();
        s.receive(pool());
        await s.betting.bet('a', 100);
        await vi.advanceTimersByTimeAsync(BALANCE.casino.sparPoolLifetimeMs);
        await s.drain();
        expect(s.stored().money).toBe(1000);
    });

    it('handles a write that succeeds before reporting an error without a duplicate debit', async () => {
        const s = await setup();
        s.receive(pool());
        const upsert = s.profile.upsert.bind(s.profile);
        vi.spyOn(s.profile, 'upsert').mockImplementationOnce(async row => {
            await upsert(row);
            throw new Error('lost acknowledgement');
        });
        await expect(s.betting.bet('a', 100)).rejects.toThrow('lost acknowledgement');
        expect(await s.betting.bet('a', 100)).toBe(false);
        s.betting.cancel();
        await s.drain();
        expect(s.stored().money).toBe(1000);
    });

    it('fails closed on corrupt receipts', async () => {
        const s = await setup('d-bettor', { settings: { 'casino.spar.v1': 'null' } });
        s.receive(pool());
        expect(s.betting.ready()).toBe(false);
        expect(s.betting.error()).toBe(true);
        expect(await s.betting.bet('a', 100)).toBe(false);
        expect(s.stored().money).toBe(1000);
    });
});

describe('host book and arena settlement', () => {
    it('accepts one wager per spectator only while open, and settles from its matching reduced arena', async () => {
        const s = await setup('a-host');
        expect(s.betting.open(pool().seats, rules)).toBe(true);
        const p = s.betting.pool()!;
        const message: SparBetMessage = {
            kind: 'bet',
            poolId: p.id,
            wager: { id: 'wager', amount: 100, team: 'a' },
        };
        s.session.onSparBetMessage?.(message, 'b-fighter');
        s.session.onSparBetMessage?.(message, 'a-host');
        s.session.onSparBetMessage?.(message, 'stranger');
        expect(s.betting.pool()?.wagers).toEqual({});
        s.session.onSparBetMessage?.(message, 'd-bettor');
        s.session.onSparBetMessage?.(
            { ...message, wager: { ...message.wager, team: 'b' } },
            'd-bettor',
        );
        expect(s.betting.pool()?.wagers['d-bettor'].team).toBe('a');
        expect(s.betting.lock(p.seats, rules)).toBe(p.id);
        s.session.onSparBetMessage?.(
            { ...message, wager: { ...message.wager, amount: 200 } },
            'd-bettor',
        );
        expect(s.betting.pool()?.wagers['d-bettor'].amount).toBe(100);
        const state = startSparringMatch(initialFloorState(1, 'a-host'), rules, p.seats);
        state.match!.result = { winnerTeam: 'a', reason: 'ko' };
        s.session.onSparArenaState?.('wrong-pool', state);
        expect(s.betting.pool()?.phase).toBe('running');
        s.session.onSparArenaState?.(p.id, state);
        expect(s.betting.pool()).toMatchObject({ phase: 'settled', winner: 'a' });
        expect(await s.betting.bet('a', 100)).toBe(false);
    });

    it('refunds draws, forfeits, changed authority, stopped floors and accepted-bettor departures', async () => {
        for (const scenario of ['draw', 'forfeit', 'host-change', 'stop', 'bettor-left']) {
            const s = await setup('a-host');
            s.betting.open(pool().seats, rules);
            const p = s.betting.pool()!;
            s.session.onSparBetMessage?.(
                { kind: 'bet', poolId: p.id, wager: { id: 'w', amount: 100, team: 'a' } },
                'd-bettor',
            );
            s.betting.lock(p.seats, rules);
            const state = startSparringMatch(
                initialFloorState(1, scenario === 'host-change' ? 'b-fighter' : 'a-host'),
                rules,
                p.seats,
            );
            state.match!.result = {
                winnerTeam: scenario === 'draw' ? null : 'a',
                reason: scenario === 'forfeit' ? 'forfeit' : 'ko',
            };
            if (scenario === 'bettor-left') s.session.onSparDisconnect?.('d-bettor');
            else s.session.onSparArenaState?.(p.id, scenario === 'stop' ? null : state);
            expect(s.betting.pool()?.phase).toBe('refunded');
        }
    });
});
