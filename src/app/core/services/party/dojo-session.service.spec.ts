import { TestBed } from '@angular/core/testing';
import { signal } from '@angular/core';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { DojoSessionService } from './dojo-session.service';
import { SparBettingService } from './spar-betting.service';
import { PartySessionService } from './party-session.service';
import { TownRecordsService } from '../town-records/town-records.service';
import { emptyDojoRecord } from '../../../shared/lib/economy/dojo-tickets';

function setup() {
    const pool = signal<{ id: string; host: string; phase: string } | null>(null);
    const active = signal(false);
    const calls: string[] = [];
    const betting = {
        pool,
        active,
        lock: vi.fn(() => {
            calls.push('lock');
            return 'pool';
        }),
    };
    const session = {
        selfId: 'host',
        isActive: () => true,
        peers: () => [{ peerId: 'peer' }],
        sendSparReady: vi.fn(),
        broadcastDojoStart: vi.fn(() => calls.push('start')),
    };
    const record = { ...emptyDojoRecord(), tickets: 2 };
    const records = {
        dojo: async () => record,
        spendDojoTickets: vi.fn(async () => ({ record, spent: true })),
    };
    TestBed.configureTestingModule({
        providers: [
            { provide: PartySessionService, useValue: session },
            { provide: SparBettingService, useValue: betting },
            { provide: TownRecordsService, useValue: records },
        ],
    });
    const dojo = TestBed.inject(DojoSessionService);
    dojo.listen();
    dojo.takeSeat('host');
    dojo.takeSeat('peer');
    dojo.setSelfReady(true);
    (session as unknown as PartySessionService).onSparReady?.(true, 'peer');
    return { dojo, pool, active, betting, session, records, calls };
}
afterEach(() => TestBed.resetTestingModule());

describe('betting freezes the spar lobby', () => {
    it('locks seats and rules and permits only the pool host to start once', async () => {
        const s = setup();
        await s.dojo.refreshTickets();
        const rules = s.dojo.ruleset();
        s.pool.set({ id: 'pool', host: 'host', phase: 'open' });
        s.active.set(true);
        s.dojo.leaveSeat('host');
        s.dojo.setRuleset({ mode: 'ffa' });
        expect(s.dojo.takeSeat('spectator')).toBe(false);
        expect(s.dojo.seats()).toEqual(['host', 'peer']);
        expect(s.dojo.ruleset()).toEqual(rules);
        const [first, duplicate] = await Promise.all([s.dojo.start(123), s.dojo.start(456)]);
        expect(first).toMatchObject({ seed: 123, bettingPoolId: 'pool', seats: ['host', 'peer'] });
        expect(duplicate).toBeNull();
        expect(s.calls).toEqual(['lock', 'start']);
        expect(s.records.spendDojoTickets).toHaveBeenCalledTimes(1);
        s.pool.set({ id: 'pool', host: 'peer', phase: 'open' });
        expect(await s.dojo.start(789)).toBeNull();
    });

    it('refuses foreign starts while a pool is active and preserves the accepted pool identity', () => {
        const s = setup();
        s.pool.set({ id: 'pool', host: 'peer', phase: 'running' });
        s.active.set(true);
        const payload = {
            seed: 12,
            ruleset: s.dojo.ruleset(),
            seats: ['host', 'peer'],
            bettingPoolId: 'pool',
        };
        const receive = (s.session as unknown as PartySessionService).onDojoStart!;
        receive(payload, 'impostor');
        expect(s.dojo.pendingStart()).toBeNull();
        receive({ ...payload, bettingPoolId: 'old' }, 'peer');
        expect(s.dojo.pendingStart()).toBeNull();
        receive(payload, 'peer');
        expect(s.dojo.consumePendingStart()).toEqual(payload);
    });
});
