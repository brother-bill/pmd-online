import { BALANCE } from '../../config/balance.config';
import type { EntityAction } from '../dungeon/turn-system/entity-types';
import { DIR_ORDER } from '../dungeon/grid-util';
import {
    hopAimHits,
    hopFrontier,
    hopInBell,
    hopInOffer,
    hopInsLeft,
    hopMoveChoices,
    hopPilot,
    isHop,
    markHopSeen,
    openHopIn,
    orderAction,
    orderFighter,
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
    const sim = new ColosseumSim(DUEL, { seed, record: true });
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

describe('control from the bell on: take, switch, hand back, take again', () => {
    const opened = (side: 'red' | 'blue' = 'red', bout = FINALE) => ok(openHopIn(withBet(side, bout), SEED, TODAY));

    it('opens at the bell once, spending nothing', () => {
        const r = withBet('red');
        expect(openHopIn(r, SEED + 1, TODAY)).toEqual({ ok: false, reason: 'mismatch' });
        const open = ok(openHopIn(r, SEED, TODAY));
        const at = hopInBell(SEED, FINALE)!;
        expect(open.bet!.hop).toEqual({ at, id: null, orders: [], seen: at - 1 });
        expect(open.hopIns ?? 0).toBe(0);
        expect(open.rev).toBe(r.rev + 1);
        expect(openHopIn(open, SEED, TODAY)).toEqual({ ok: false, reason: 'stale' });
        expect(hopPilot(open.bet!.hop)).toBeNull();
    });

    it('rings a test bell on a bout whose seed would not, while hop-ins are left', () => {
        const r = withBet('blue', 0);
        expect(hopInOffer(r)).toBeNull();
        expect(openHopIn(r, SEED, TODAY)).toEqual({ ok: false, reason: 'phase' });
        expect(ok(openHopIn(r, SEED, TODAY, 2)).bet!.hop!.at).toBe(2);
        expect(openHopIn({ ...r, hopIns: C.hopInPerRun }, SEED, TODAY, 2)).toEqual({ ok: false, reason: 'phase' });
    });

    it('takes a fighter on the backed side at any later turn, and spends one hop-in for the bet', () => {
        const open = opened('red');
        const at = open.bet!.hop!.at;
        // The AI plays a few turns first (waiting until late works).
        let r = open;
        for (let turn = at; turn < at + 5; turn++) r = ok(markHopSeen(r, SEED, turn, TODAY));
        expect(hopFrontier(r.bet!.hop!)).toBe(at + 4);
        expect(recordHopOrder(r, SEED, { turn: at + 5, id: 'b0', type: 'wait' }, TODAY)).toEqual({ ok: false, reason: 'phase' });
        const took = ok(recordHopOrder(r, SEED, { turn: at + 5, id: 'r1', type: 'wait' }, TODAY));
        expect(took.hopIns).toBe(1);
        expect(took.bet!.hop!.id).toBe('r1');
        expect(hopPilot(took.bet!.hop)).toBe('r1');
        // Switching and taking again later spend nothing more.
        const switched = ok(recordHopOrder(took, SEED, { turn: at + 6, id: 'r0', type: 'wait' }, TODAY));
        expect(switched.hopIns).toBe(1);
        expect(hopPilot(switched.bet!.hop)).toBe('r0');
        const released = ok(recordHopOrder(switched, SEED, { turn: at + 7, release: true }, TODAY));
        expect(hopPilot(released.bet!.hop)).toBeNull();
        expect(recordHopOrder(released, SEED, { turn: at + 8, release: true }, TODAY)).toEqual({ ok: false, reason: 'phase' });
        const seen = ok(markHopSeen(released, SEED, at + 8, TODAY));
        const again = ok(recordHopOrder(seen, SEED, { turn: at + 9, id: 'r1', type: 'wait' }, TODAY));
        expect(again.hopIns).toBe(1);
        expect(hopPilot(again.bet!.hop)).toBe('r1');
    });

    it('never reaches back: an order or a seen turn must come after every turn already saved or played', () => {
        const open = opened();
        const at = open.bet!.hop!.at;
        expect(recordHopOrder(open, SEED, { turn: at - 1, id: 'r0', type: 'wait' }, TODAY)).toEqual({ ok: false, reason: 'phase' });
        const seen = ok(markHopSeen(open, SEED, at + 3, TODAY));
        expect(recordHopOrder(seen, SEED, { turn: at + 3, id: 'r0', type: 'wait' }, TODAY)).toEqual({ ok: false, reason: 'stale' });
        expect(recordHopOrder(seen, SEED, { turn: at + 1, id: 'r0', type: 'wait' }, TODAY)).toEqual({ ok: false, reason: 'stale' });
        expect(markHopSeen(seen, SEED, at + 2, TODAY)).toEqual({ ok: false, reason: 'stale' });
        const one = ok(recordHopOrder(seen, SEED, { turn: at + 4, id: 'r0', type: 'wait' }, TODAY));
        expect(markHopSeen(one, SEED, at + 4, TODAY)).toEqual({ ok: false, reason: 'stale' });
        expect(recordHopOrder(one, SEED, { turn: at + 5, type: 'attack' } as never, TODAY)).toEqual({ ok: false, reason: 'phase' });
    });

    it('takes no fighter once the run has no hop-in left, unless this bet already spent its own', () => {
        const open = opened();
        const at = open.bet!.hop!.at;
        const spent = { ...open, hopIns: C.hopInPerRun };
        expect(recordHopOrder(spent, SEED, { turn: at, id: 'r0', type: 'wait' }, TODAY)).toEqual({ ok: false, reason: 'phase' });
        const took = ok(recordHopOrder(open, SEED, { turn: at, id: 'r0', type: 'wait' }, TODAY));
        const later = { ...took, hopIns: C.hopInPerRun };
        expect(ok(recordHopOrder(later, SEED, { turn: at + 1, id: 'r1', type: 'wait' }, TODAY)).hopIns).toBe(C.hopInPerRun);
    });

    it('reads an older save (one fighter, no watermark) as that fighter under control', () => {
        const old: ColosseumHop = { at: 3, id: 'r0', orders: [{ turn: 3, type: 'wait' }, { turn: 4, auto: true }] };
        expect(isHop(old)).toBe(true);
        expect(hopPilot(old)).toBe('r0');
        expect(hopPilot({ at: 3, id: 'r0', orders: [] })).toBe('r0');
        expect(orderFighter(old, old.orders[0])).toBe('r0');
        expect(hopPilot({ at: 3, id: null, orders: [] })).toBeNull();
    });

    it('survives the save: the receipt reads a hop back, and refuses a forged one', () => {
        // A bet the receipt itself would hold: bout 0 of the run, on a test bell.
        const open = ok(openHopIn(withBet('red', 0), SEED, TODAY, 2));
        const at = open.bet!.hop!.at;
        const took = ok(recordHopOrder(open, SEED, { turn: at, id: 'r0', type: 'attack', move: 'Karate Chop', dir: 'right' }, TODAY));
        const saved = ok(recordHopOrder(took, SEED, { turn: at + 1, release: true }, TODAY));
        expect(readColosseumReceipt({ [COLOSSEUM_RUN_KEY]: JSON.stringify(saved) })).toEqual(saved);
        const forged = { ...saved, bet: { ...saved.bet!, hop: { at, id: 'x9', orders: [] } } };
        expect(() => readColosseumReceipt({ [COLOSSEUM_RUN_KEY]: JSON.stringify(forged) })).toThrow();
    });

    it('reads a hop fail-closed', () => {
        const good: ColosseumHop = { at: 3, id: 'r0', orders: [{ turn: 3, id: 'r0', type: 'move', dir: 'right', to: { x: 2, y: 3 } }], seen: 2 };
        expect(isHop(good)).toBe(true);
        expect(isHop({ at: 3, id: null, orders: [] })).toBe(true);
        expect(isHop({ at: 3, id: null, orders: [], seen: 9 })).toBe(true);
        expect(isHop({ at: 3, id: null, orders: [{ turn: 3, type: 'wait' }] })).toBe(false);
        expect(isHop({ ...good, orders: [{ turn: 4, type: 'wait' }, { turn: 4, type: 'wait' }] })).toBe(false);
        expect(isHop({ ...good, orders: [{ turn: 3, type: 'attack', dir: 'right' }] })).toBe(false);
        expect(isHop({ ...good, orders: [{ turn: 3, auto: true, type: 'wait' }] })).toBe(false);
        expect(isHop({ ...good, orders: [{ turn: 3, id: 'b1', type: 'wait' }] })).toBe(false);
        expect(isHop({ ...good, orders: [{ turn: 3, id: 'r1x', type: 'wait' }] })).toBe(false);
        expect(isHop({ ...good, orders: [{ turn: 3, release: true, type: 'wait' }] })).toBe(false);
        expect(isHop({ ...good, orders: [{ turn: 3, release: true, id: 'r0' }] })).toBe(false);
        expect(isHop({ ...good, seen: 1 })).toBe(false);
        expect(isHop({ ...good, seen: 2.5 })).toBe(false);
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
        const sim = new ColosseumSim(DUEL, { seed: 3 });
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

    it('aims a move by facing: the resolver reach that way, and the fighter keeps its own facing', () => {
        // Play until a foe is in reach of one of r0's moves, then aim that move at it and away.
        const sim = new ColosseumSim(DUEL, { seed: 3 });
        for (let turn = 0; turn < 40 && !sim.result; turn++) {
            const me = sim.entities.find(e => e.id === 'r0' && e.stats.hp > 0);
            const foes = sim.entities.filter(e => sim.sideOf(e.id) === 'blue' && e.stats.hp > 0);
            // A move that reaches the foe one way and not the other (a front
            // move, not a room-wide one).
            const facing = me?.direction;
            const hit =
                me &&
                hopMoveChoices(me, foes, sim.context)
                    .flatMap(c => c.targets.map(t => ({ c, t })))
                    .filter(x => x.c.usable && x.t.reach === 'hit' && x.t.action.direction)
                    .find(x => {
                        const dir = x.t.action.direction!;
                        const away = DIR_ORDER[(DIR_ORDER.indexOf(dir) + 4) % 8]!;
                        return hopAimHits(me, x.c.move, dir, sim.context).includes(x.t.id) && !hopAimHits(me, x.c.move, away, sim.context).includes(x.t.id);
                    });
            if (me) expect(me.direction).toBe(facing);
            if (hit) return;
            sim.step();
        }
        throw new Error('no foe came into reach');
    });

    it('moves the fighter each order names, and none on a release', () => {
        const hop: ColosseumHop = {
            at: 2,
            id: 'r0',
            orders: [
                { turn: 2, id: 'r0', type: 'wait' },
                { turn: 3, id: 'r1', type: 'wait' },
                { turn: 4, release: true },
            ],
            seen: 1,
        };
        expect(hop.orders.map(o => orderFighter(hop, o))).toEqual(['r0', 'r1', null]);
        expect(orderAction(hop.orders[2])).toBeNull();
    });
});
