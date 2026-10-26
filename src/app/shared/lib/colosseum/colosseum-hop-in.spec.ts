import { BALANCE } from '../../config/balance.config';
import type { EntityAction } from '../dungeon/turn-system/entity-types';
import {
    decideHopIn,
    hopInBell,
    hopInOffer,
    hopInsLeft,
    hopMoveChoices,
    isHop,
    orderAction,
    orderFor,
    recordHopOrder,
    type ColosseumHop,
} from './colosseum-hop-in';
import { buyIn, readColosseumReceipt, COLOSSEUM_RUN_KEY, type ColosseumDay, type ColosseumReceipt, type ColosseumStepResult } from './colosseum-receipt';
import { ColosseumSim } from './colosseum-sim';
import type { ColosseumEvent, ColosseumFighterSpec, ColosseumMatchup } from './colosseum-types';

const C = BALANCE.colosseum;
const TODAY: ColosseumDay = { dayKey: '2026-10-26', net: 0 };
const FINALE = C.hopInChance.length - 1;
const SEED = 4242;

function ok(result: ColosseumStepResult) {
    if (!result.ok) throw new Error(`refused: ${result.reason}`);
    return result.step.receipt;
}

/** A run with an open bet on `side` for bout `bout` (the Finale's bell always rings). */
function withBet(side: 'red' | 'blue' = 'red', bout = FINALE, seed = SEED): ColosseumReceipt {
    const r = ok(buyIn(null, 5000, 1000, TODAY, 99, 'v1'));
    return { ...r, bet: { bout, side, stake: 50, multiple: 2, seed, matchupId: 'm' } };
}

const f = (species: string, level: number, moves: string[]): ColosseumFighterSpec => ({ species, level, moves });
const DUEL: ColosseumMatchup = {
    id: 'spec',
    bout: 0,
    archetype: 'spec',
    red: [f('Machop', 20, ['Karate Chop', 'Low Kick', 'Leer', 'Focus Energy']), f('Machop', 20, ['Karate Chop', 'Low Kick', 'Leer', 'Focus Energy'])],
    blue: [f('Onix', 22, ['Tackle', 'Rock Throw', 'Bind', 'Screech'])],
    pit: { w: 16, h: 10 },
};

/** Play `m` to the end, ordering `id` with `pick(sim)` on each of its turns. */
function play(seed: number, id?: string, pick?: (sim: ColosseumSim) => EntityAction | null): ColosseumEvent[] {
    const sim = new ColosseumSim(DUEL, { seed, record: true, gates: 'redWest' });
    const out: ColosseumEvent[] = [];
    while (!sim.result) {
        if (id && pick && sim.actsNextTurn(id)) {
            const action = pick(sim);
            if (action) sim.order(id, action);
        }
        out.push(...sim.step());
    }
    return out;
}

beforeEach(() => {
    vi.spyOn(console, 'debug').mockImplementation(() => undefined);
});

describe('the hop-in bell', () => {
    it('is a function of the sealed seed and the bout, on its own stream', () => {
        for (let seed = 1; seed < 40; seed++) {
            expect(hopInBell(seed, 3)).toBe(hopInBell(seed, 3));
        }
        const rings = Array.from({ length: 200 }, (_, s) => hopInBell(s + 1, 3)).filter(b => b !== null);
        expect(rings.length).toBeGreaterThan(20);
        expect(rings.length).toBeLessThan(140);
    });

    it('never rings where its chance is 0, always rings in the Finale, inside the configured turns', () => {
        const [lo, hi] = C.hopInBellTurns;
        for (let seed = 1; seed < 60; seed++) {
            expect(hopInBell(seed, 0)).toBeNull();
            const bell = hopInBell(seed, FINALE)!;
            expect(bell).toBeGreaterThanOrEqual(lo);
            expect(bell).toBeLessThanOrEqual(hi);
        }
    });

    it('is offered only on an open bet while the run has a hop-in left, and replays once answered', () => {
        const r = withBet();
        expect(hopInOffer({ ...r, bet: null })).toBeNull();
        expect(hopInOffer(r)).toBe(hopInBell(SEED, FINALE));
        const spent = { ...r, hopIns: C.hopInPerRun };
        expect(hopInsLeft(spent)).toBe(0);
        expect(hopInOffer(spent)).toBeNull();
        const answered = { ...spent, bet: { ...spent.bet!, hop: { at: 4, id: 'r0', orders: [] } } };
        expect(hopInOffer(answered)).toBe(hopInBell(SEED, FINALE));
    });
});

describe('answering the bell and saving orders', () => {
    it('claims a fighter on the backed side only, once, and counts the hop-in', () => {
        const r = withBet('red');
        expect(decideHopIn(r, SEED, 'b0', TODAY)).toEqual({ ok: false, reason: 'phase' });
        expect(decideHopIn(r, SEED + 1, 'r0', TODAY)).toEqual({ ok: false, reason: 'mismatch' });
        const claimed = ok(decideHopIn(r, SEED, 'r0', TODAY));
        expect(claimed.bet!.hop).toEqual({ at: hopInBell(SEED, FINALE), id: 'r0', orders: [] });
        expect(claimed.hopIns).toBe(1);
        expect(claimed.rev).toBe(r.rev + 1);
        expect(decideHopIn(claimed, SEED, 'r1', TODAY)).toEqual({ ok: false, reason: 'stale' });
    });

    it('records a decline without spending a hop-in, and takes no orders after it', () => {
        const declined = ok(decideHopIn(withBet(), SEED, null, TODAY));
        expect(declined.bet!.hop!.id).toBeNull();
        expect(declined.hopIns ?? 0).toBe(0);
        expect(recordHopOrder(declined, SEED, { turn: 9, type: 'wait' }, TODAY)).toEqual({ ok: false, reason: 'phase' });
    });

    it('rings a test bell on a bout whose seed would not, while hop-ins are left', () => {
        const r = withBet('blue', 0);
        expect(hopInOffer(r)).toBeNull();
        expect(decideHopIn(r, SEED, 'b0', TODAY)).toEqual({ ok: false, reason: 'phase' });
        expect(ok(decideHopIn(r, SEED, 'b0', TODAY, 2)).bet!.hop!.at).toBe(2);
        expect(decideHopIn({ ...r, hopIns: C.hopInPerRun }, SEED, 'b0', TODAY, 2)).toEqual({ ok: false, reason: 'phase' });
    });

    it('saves orders forward only, from the bell on', () => {
        const claimed = ok(decideHopIn(withBet(), SEED, 'r0', TODAY));
        const at = claimed.bet!.hop!.at;
        expect(recordHopOrder(claimed, SEED, { turn: at - 1, type: 'wait' }, TODAY)).toEqual({ ok: false, reason: 'phase' });
        const one = ok(recordHopOrder(claimed, SEED, { turn: at, type: 'wait' }, TODAY));
        expect(recordHopOrder(one, SEED, { turn: at, auto: true }, TODAY)).toEqual({ ok: false, reason: 'stale' });
        const two = ok(recordHopOrder(one, SEED, { turn: at + 2, auto: true }, TODAY));
        expect(two.bet!.hop!.orders).toEqual([
            { turn: at, type: 'wait' },
            { turn: at + 2, auto: true },
        ]);
        expect(recordHopOrder(two, SEED, { turn: at + 3, type: 'attack' } as never, TODAY)).toEqual({ ok: false, reason: 'phase' });
    });

    it('survives the save: the receipt reads a hop back, and refuses a forged one', () => {
        // A bet the receipt itself would hold: bout 0 of the run, on a test bell.
        const claimed = ok(decideHopIn(withBet('red', 0), SEED, 'r0', TODAY, 2));
        const at = claimed.bet!.hop!.at;
        const saved = ok(recordHopOrder(claimed, SEED, { turn: at, type: 'attack', move: 'Karate Chop', dir: 'right' }, TODAY));
        expect(readColosseumReceipt({ [COLOSSEUM_RUN_KEY]: JSON.stringify(saved) })).toEqual(saved);
        const forged = { ...saved, bet: { ...saved.bet!, hop: { at, id: 'x9', orders: [] } } };
        expect(() => readColosseumReceipt({ [COLOSSEUM_RUN_KEY]: JSON.stringify(forged) })).toThrow();
    });

    it('reads a hop fail-closed', () => {
        const good: ColosseumHop = { at: 3, id: 'r0', orders: [{ turn: 3, type: 'move', dir: 'right', to: { x: 2, y: 3 } }] };
        expect(isHop(good)).toBe(true);
        expect(isHop({ at: 3, id: null, orders: [] })).toBe(true);
        expect(isHop({ at: 3, id: null, orders: [{ turn: 3, type: 'wait' }] })).toBe(false);
        expect(isHop({ ...good, orders: [{ turn: 4, type: 'wait' }, { turn: 4, type: 'wait' }] })).toBe(false);
        expect(isHop({ ...good, orders: [{ turn: 3, type: 'attack', dir: 'right' }] })).toBe(false);
        expect(isHop({ ...good, orders: [{ turn: 3, auto: true, type: 'wait' }] })).toBe(false);
        expect(isHop({ ...good, at: -1 })).toBe(false);
    });
});

describe('orders and the sim (the one hook on the sim side)', () => {
    it('round-trips an order through what is saved', () => {
        const attack: EntityAction = { type: 'attack', moveName: 'Low Kick', direction: 'left' };
        const step: EntityAction = { type: 'move', direction: 'up', targetPosition: { x: 4, y: 2 } };
        expect(orderAction(orderFor(5, attack))).toEqual(attack);
        expect(orderAction(orderFor(5, step))).toEqual(step);
        expect(orderAction(orderFor(5, { type: 'wait' }))).toEqual({ type: 'wait' });
        expect(orderFor(5, null)).toEqual({ turn: 5, auto: true });
        expect(orderAction(orderFor(5, null))).toBeNull();
        expect(orderAction(undefined)).toBeNull();
    });

    it('plays the same bout from the same seed and the same orders', () => {
        const first = (sim: ColosseumSim) => {
            const me = sim.entities.find(e => e.id === 'r0')!;
            const foes = sim.entities.filter(e => sim.sideOf(e.id) === 'blue');
            const choice = hopMoveChoices(me, foes, sim.context).find(m => m.usable && m.targets.length > 0);
            return choice?.targets[0]?.action ?? null;
        };
        expect(play(11, 'r0', first)).toEqual(play(11, 'r0', first));
    });

    it('obeys a legal order, and leaves an illegal one to the AI exactly as if none were given', () => {
        const waiting = play(11, 'r0', () => ({ type: 'wait' }));
        const ai = play(11);
        expect(waiting).not.toEqual(ai);
        expect(waiting.some(e => e.k === 'strike' && e.id === 'r0')).toBe(false);
        // A move the fighter does not know is never allowed: the AI's turn, draw for draw.
        expect(play(11, 'r0', () => ({ type: 'attack', moveName: 'Hyper Beam', direction: 'right' }))).toEqual(ai);
    });

    it('offers the four moves, each with every standing foe, nearest reachable first', () => {
        const sim = new ColosseumSim(DUEL, { seed: 3, gates: 'redWest' });
        const me = sim.entities.find(e => e.id === 'r0')!;
        const foes = sim.entities.filter(e => sim.sideOf(e.id) === 'blue');
        const choices = hopMoveChoices(me, foes, sim.context);
        expect(choices.map(c => c.move)).toEqual(DUEL.red[0]!.moves);
        for (const c of choices) {
            if (c.self) expect(c.targets).toEqual([]);
            else expect(c.targets.map(t => t.id)).toEqual(['b0']);
        }
        // At the gates nobody is in reach: the choice is a step toward the foe.
        const chop = choices.find(c => c.move === 'Karate Chop')!;
        expect(chop.targets[0]!.reach).toBe('step');
        expect(chop.targets[0]!.action.type).toBe('move');
    });
});
