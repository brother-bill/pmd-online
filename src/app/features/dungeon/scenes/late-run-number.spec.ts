import { TestBed } from '@angular/core/testing';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { PIT_ORDER_DAILY, type RunNumber } from '@singularity/pmd-contracts';
import { BALANCE } from '../../../shared/config/balance.config';
import { getDungeonById } from '../../../shared/config/dungeon-registry';
import type { NoRunNumber } from '../../../shared/lib/registry/run-number';
import type { LateNumberMessage } from '../../multiplayer/lib/protocol';
import { DungeonRunService } from '../services/dungeon-run.service';
import { LateRunNumber } from './late-run-number';

/** A run whose number was missed at the start asks again on a later floor (doc 28 §3.1.4), alone and as a party over a link that takes time. */
const DUNGEON = getDungeonById('tiny-woods')!;
const SEED = 4242;
const TODAY = '2027-01-04';
const NOON = new Date('2027-01-04T17:00:00Z');
const LINK_MS = 100;

type Answer = RunNumber | NoRunNumber;
interface Ask { by: string; fromFloor: number; answer: (answer: Answer) => Promise<void> }

const keys = Array.from({ length: 4 }, () => crypto.randomUUID());
const number = (fromFloor: number, at = 0): RunNumber & { fromFloor: number } =>
    ({ protocolVersion: 1, numberKey: keys[at], dungeonId: DUNGEON.id, coatNumber: 1000 + at, issuedAt: NOON.toISOString(), fromFloor });
const late = (fromFloor: number, at = 0) => ({ numberKey: keys[at], coatSalt: 1000 + at, fromFloor });

/** Everybody in one dungeon, each with a run of their own. The first is the host. */
function party(names: string[], { why = 'no-answer' as NoRunNumber, contents = 77 } = {}) {
    const asks: Ask[] = [];
    const sent: { from: string; to: string; message: LateNumberMessage }[] = [];
    const world = { host: names[0], knows: true, day: TODAY, cut: (_from: string, _to: string, _message: LateNumberMessage) => false };
    const here = new Set(names);
    const seats = new Map<string, ReturnType<typeof seat>>();

    const seat = (name: string) => {
        const run = TestBed.runInInjectionContext(() => new DungeonRunService());
        run.startRun(DUNGEON, SEED);
        run.setRunInstanceId('party-run');
        run.setContentsSalt(contents);
        run.setCoatSalt(null, null, why, { numberAskDay: why === 'no-answer' ? TODAY : undefined });
        const state = { hosts: false, leaving: false, arena: false, signedIn: true, floor: 1 };
        const kept = vi.fn();
        const errors: unknown[] = [];
        const ask = new LateRunNumber({
            run,
            running: () => run.isActive(),
            now: () => NOON,
            gameDay: () => world.day,
            signedIn: () => state.signedIn,
            asks: () => state.hosts || world.host === name,
            leavesAlone: () => state.arena,
            leaving: () => state.leaving,
            members: () => [...here].filter(other => other !== name),
            partyKnows: () => world.knows,
            request: fromFloor => new Promise(resolve => asks.push({
                by: name, fromFloor, answer: async answer => { resolve(answer); await vi.advanceTimersByTimeAsync(0); },
            })),
            send: (message, to) => {
                if (!here.has(name)) return;
                sent.push({ from: name, to, message });
                if (world.cut(name, to, message)) return;
                setTimeout(() => { if (here.has(to)) seats.get(to)?.ask.hear(message, name); }, LINK_MS);
            },
            keep: kept,
            report: error => errors.push(error),
        });
        ask.entered(1);
        return {
            run, ask, state, kept, errors,
            leave: () => ask.leave(state.floor + 1),
            down: () => { ask.leave(++state.floor); ask.cameDownTo(state.floor); },
        };
    };
    for (const name of names) seats.set(name, seat(name));
    const at = (name: string) => seats.get(name)!;
    return {
        asks, sent, world, at,
        /** Everybody takes the stairs. */
        down: () => { for (const name of here) at(name).down(); },
        gone: (name: string) => here.delete(name),
        joins: (name: string) => { here.add(name); seats.set(name, seat(name)); return at(name); },
        /** The number each of them has. */
        numbers: () => [...here].map(name => at(name).run.lateNumber()),
        coats: (floor: number) => [...here].map(name => at(name).run.coatSalt(floor)),
    };
}
const settle = (ms = 1_000) => vi.advanceTimersByTimeAsync(ms);

beforeEach(() => void vi.useFakeTimers({ now: NOON }));
afterEach(() => vi.useRealTimers());

describe('alone', () => {
    it('asks on the next floor, never on the first, and rolls from the number on the floor after', async () => {
        const p = party(['me']);
        const me = p.at('me');
        await settle(5_000);
        expect(p.asks).toEqual([]);
        p.down();
        expect(p.asks.map(ask => ask.fromFloor)).toEqual([3]);
        // Nothing waits for it: the floor stands on the run's own coats
        expect(me.run.coatSalt(2)).toBe(77);
        await p.asks[0].answer(number(3));
        expect(me.run.lateNumber()).toEqual(late(3));
        expect([1, 2, 3, 9].map(floor => me.run.coatSalt(floor))).toEqual([77, 77, 1000, 1000]);
        expect([2, 3].map(floor => me.run.numberKey(floor))).toEqual([null, keys[0]]);
        expect(me.kept).toHaveBeenCalledExactlyOnceWith(late(3));
        // One number is enough
        p.down(); p.down();
        await settle(5_000);
        expect(p.asks).toHaveLength(1);
        expect(me.errors).toEqual([]);
    });

    it('with no answer it asks once more a floor, however long the floor takes', async () => {
        const p = party(['me']);
        for (const fromFloor of [3, 4, 5]) {
            p.down();
            expect(p.asks.at(-1)!.fromFloor).toBe(fromFloor);
            await p.asks.at(-1)!.answer(fromFloor === 4 ? 'busy' : 'no-answer');
            await settle(60_000);
        }
        expect(p.asks).toHaveLength(3);
        p.down();
        await p.asks[3].answer(number(6));
        expect(p.at('me').run.lateNumber()).toEqual(late(6));
    });

    it('an answer that comes once the floor is being left is dropped, and the next floor asks again', async () => {
        const p = party(['me']);
        const me = p.at('me');
        p.down();
        me.leave();
        await p.asks[0].answer(number(3));
        expect(me.run.lateNumber()).toBeNull();
        expect(me.run.coatSalt(3)).toBe(77);
        me.state.floor = 3;
        me.ask.cameDownTo(3);
        expect(p.asks.map(ask => ask.fromFloor)).toEqual([3, 4]);
        await p.asks[1].answer(number(4, 1));
        expect(me.run.lateNumber()).toEqual(late(4, 1));
        // …nor does the first one come through after all
        expect(me.kept).toHaveBeenCalledOnce();
    });

    it('a detour room and its way back are no new floor, and an answer on the way is still good', async () => {
        const p = party(['me']);
        p.down();
        p.at('me').ask.cameDownTo(2);
        expect(p.asks).toHaveLength(1);
        await p.asks[0].answer(number(3));
        expect(p.at('me').run.lateNumber()).toEqual(late(3));
    });

    it('a day whose runs are used up: not again until the next game day', async () => {
        const p = party(['me']);
        p.down();
        await p.asks[0].answer('day-cap');
        p.down();
        expect(p.asks).toHaveLength(1);
        p.world.day = '2027-01-05';
        p.down();
        expect(p.asks.at(-1)!.fromFloor).toBe(5);
        expect(p.asks).toHaveLength(2);
    });

    it.each(['refused', 'signed-out'] as const)('a server that says no (%s) is not asked again on this run', async why => {
        const p = party(['me']);
        p.down();
        await p.asks[0].answer(why);
        p.world.day = '2027-01-09';
        p.down(); p.down();
        expect(p.asks).toHaveLength(1);
    });

    it.each(['signed-out', 'refused'] as const)('a run that started %s never asks', async why => {
        const p = party(['me'], { why });
        p.down(); p.down();
        await settle(5_000);
        expect(p.asks).toEqual([]);
    });

    it('not while signed out, nor from a boss arena', async () => {
        const p = party(['me']);
        const me = p.at('me');
        me.state.signedIn = false;
        p.down();
        me.state.signedIn = true;
        me.state.arena = true;
        p.down();
        await settle(5_000);
        expect(p.asks).toEqual([]);
        me.state.arena = false;
        p.down();
        expect(p.asks).toHaveLength(1);
    });

    it('an answer for a run that is over does nothing', async () => {
        const p = party(['me']);
        const me = p.at('me');
        p.down();
        me.run.startRun(DUNGEON, SEED);
        await p.asks[0].answer(number(3));
        expect(me.run.lateNumber()).toBeNull();
        expect(me.kept).not.toHaveBeenCalled();
    });
});

describe('the Pit', () => {
    it.each([
        ['on the day it began, in the order of the day', { pitDay: TODAY, pitRule: PIT_ORDER_DAILY }, 1],
        ['on another day, in the order of the day', { pitDay: '2027-01-03', pitRule: PIT_ORDER_DAILY }, 0],
        ['on any day, in the main quest\'s order', {}, 1],
    ])('asks %s: %j', async (_when, order, times) => {
        const p = party(['me']);
        const me = p.at('me');
        me.run.startPitRun(SEED, order);
        me.run.setCoatSalt(null, null, 'no-answer', { numberAskDay: '2027-01-03' });
        me.ask.entered(1);
        p.down();
        expect(p.asks).toHaveLength(times);
    });
});

describe('a party', () => {
    it('only the host asks, and everybody rolls from the number from the same floor on', async () => {
        const p = party(['host', 'ann', 'bob']);
        p.down();
        await settle();
        expect(p.asks.map(ask => ask.by)).toEqual(['host']);
        await p.asks[0].answer(number(3));
        // Told is not agreed: nobody uses it before everybody can
        expect(p.numbers()).toEqual([null, null, null]);
        await settle();
        expect(p.numbers()).toEqual([late(3), late(3), late(3)]);
        expect(p.coats(2)).toEqual([77, 77, 77]);
        expect(p.coats(3)).toEqual([1000, 1000, 1000]);
        for (const name of ['host', 'ann', 'bob']) expect(p.at(name).kept).toHaveBeenCalledExactlyOnceWith(late(3));
        // Once everybody has said so, nothing more is sent
        await settle();
        const sent = p.sent.length;
        await settle(10_000);
        expect(p.sent).toHaveLength(sent);
    });

    it('one older build in the party, and nothing is asked for; it plays on without a number', async () => {
        const p = party(['host', 'old']);
        p.world.knows = false;
        p.down();
        await settle(5_000);
        expect(p.asks).toEqual([]);
        expect(p.sent).toEqual([]);
        // It goes home: the same floor asks now
        p.gone('old');
        p.world.knows = true;
        await settle();
        expect(p.asks).toHaveLength(1);
    });

    it('an older build that comes in before everybody agreed: nobody takes it', async () => {
        const p = party(['host', 'ann']);
        p.world.cut = (_from, _to, message) => message.step === 'ready';
        p.down();
        await p.asks[0].answer(number(3));
        await settle();
        p.world.knows = false;
        p.world.cut = () => false;
        await settle(5_000);
        expect(p.numbers()).toEqual([null, null]);
    });

    it('a member who does not answer before the floor is left: nobody switches, and the next floor asks again', async () => {
        const p = party(['host', 'ann', 'bob']);
        p.world.cut = (from) => from === 'bob';
        p.down();
        await p.asks[0].answer(number(3));
        await settle(5_000);
        expect(p.numbers()).toEqual([null, null, null]);
        p.world.cut = () => false;
        p.down();
        await settle();
        expect(p.asks.map(ask => ask.fromFloor)).toEqual([3, 4]);
        await p.asks[1].answer(number(4, 1));
        await settle();
        expect(p.numbers()).toEqual([late(4, 1), late(4, 1), late(4, 1)]);
        expect(p.coats(3)).toEqual([77, 77, 77]);
    });

    it('while the way down is open nothing is settled any more', async () => {
        const p = party(['host', 'ann']);
        p.down();
        await p.asks[0].answer(number(3));
        p.at('host').state.leaving = true;
        await settle(5_000);
        expect(p.numbers()).toEqual([null, null]);
        p.at('host').state.leaving = false;
        p.down();
        await settle();
        expect(p.numbers()).toEqual([null, null]);
        expect(p.asks.at(-1)!.fromFloor).toBe(4);
    });

    it('a member already past the floor it is for does not take it', async () => {
        const p = party(['host', 'ann']);
        p.at('ann').down();
        p.down();
        await p.asks[0].answer(number(3));
        await settle(3_000);
        expect(p.numbers()).toEqual([null, null]);
    });

    it('one a floor behind takes it, and rolls from it on the floor everybody does', async () => {
        const p = party(['host', 'ann']);
        p.at('host').down();
        await p.asks[0].answer(number(3));
        await settle();
        expect(p.numbers()).toEqual([late(3), late(3)]);
        expect(p.coats(3)).toEqual([1000, 1000]);
    });

    it('the host goes offline halfway through telling: whoever heard it tells the others', async () => {
        const p = party(['host', 'ann', 'bob']);
        p.down();
        p.world.cut = (from, to, message) => from === 'host' && to === 'bob' && message.step === 'go';
        await p.asks[0].answer(number(3));
        await settle(2 * LINK_MS + 1);
        p.gone('host');
        p.world.host = 'bob';
        await settle();
        expect(p.numbers()).toEqual([late(3), late(3)]);
    });

    it('the host goes before anybody took it: the new host asks for one of its own', async () => {
        const p = party(['host', 'ann', 'bob']);
        p.down();
        await settle();
        p.gone('host');
        p.world.host = 'ann';
        await settle();
        expect(p.asks.map(ask => ask.by)).toEqual(['host', 'ann']);
        await p.asks[1].answer(number(3, 1));
        await settle();
        expect(p.numbers()).toEqual([late(3, 1), late(3, 1)]);
    });

    it('two who both take themselves for the host agree on neither, then on one', async () => {
        const p = party(['host', 'ann']);
        p.at('ann').state.hosts = true;
        p.down();
        await p.asks[0].answer(number(3, 0));
        await p.asks[1].answer(number(3, 1));
        await settle(3_000);
        expect(p.numbers()).toEqual([null, null]);
        p.at('ann').state.hosts = false;
        await settle(3_000);
        expect(p.numbers()).toEqual([late(3), late(3)]);
    });

    it('a new host that has none is told by a member that does, and asks no more', async () => {
        const p = party(['host', 'ann']);
        p.at('ann').run.setLateNumber(late(2, 3));
        p.down();
        await p.asks[0].answer(number(3));
        await settle();
        // It stands on a floor already built on its own coats: from the next one on
        expect(p.numbers()).toEqual([late(3, 3), late(2, 3)]);
        p.down();
        await settle();
        expect(p.asks).toHaveLength(1);
        expect(p.coats(3)).toEqual([1003, 1003]);
    });

    it('whoever comes in later is told until it has it, and never rolls it on a floor already built', async () => {
        const p = party(['host', 'ann']);
        p.down();
        await p.asks[0].answer(number(3));
        await settle();
        p.down(); p.down();
        const cat = p.joins('cat');
        cat.state.floor = 4;
        cat.ask.entered(4);
        p.world.cut = (_from, to) => to === 'cat';
        await settle(3_000);
        expect(cat.run.lateNumber()).toBeNull();
        p.world.cut = () => false;
        await settle(2_000);
        expect(cat.run.lateNumber()).toEqual(late(5));
        const sent = p.sent.length;
        await settle(10_000);
        expect(p.sent).toHaveLength(sent);
    });

    it('a message of another run is not ours', async () => {
        const p = party(['me']);
        p.at('me').ask.hear({ step: 'go', runId: 'another', ...late(3) }, 'x');
        expect(p.at('me').run.lateNumber()).toBeNull();
    });

    it('a run with a number from its start keeps it, whatever it is told', async () => {
        const p = party(['host', 'ann']);
        p.at('ann').run.setCoatSalt(9, keys[2]);
        p.at('ann').ask.hear({ step: 'go', runId: 'party-run', ...late(3) }, 'host');
        expect(p.at('ann').run.lateNumber()).toBeNull();
        expect(p.at('ann').run.coatSalt(3)).toBe(9);
    });

    it('is settled well inside the wait at the stairs', () => {
        expect(BALANCE.lateRunNumberTickMs * 3).toBeLessThan(BALANCE.stairsVoteMs);
    });
});
