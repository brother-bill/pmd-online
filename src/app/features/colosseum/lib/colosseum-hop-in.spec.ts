import { BALANCE } from '../../../shared/config/balance.config';
import type { EntityAction } from '../../dungeon/lib/turn-system/entity-types';
import { DIR_ORDER } from '../../../shared/lib/grid/grid-util';
import {
    boutHopOffer,
    hopAimHits,
    hopFrontier,
    hopInBell,
    hopInsLeft,
    hopMoveChoices,
    hopPilot,
    isHop,
    markBoutHopSeen,
    openBoutHop,
    orderAction,
    orderFighter,
    orderFor,
    recordBoutHopOrder,
    type ColosseumHop,
    type HopBoutRecord,
    type HopRunContext,
    type HopStep,
    type InputBoutRecord,
} from './colosseum-hop-in';
import { ColosseumSim } from './colosseum-sim';
import type { ColosseumEvent, ColosseumFighterSpec, ColosseumMatchup } from './colosseum-types';

const C = BALANCE.colosseum;
const FINALE = C.hopInChance.length - 1;
const SEED = 4242;

/** A step's record, spent hop-ins folded into the run context as the receipt does. */
interface Held {
    record: HopBoutRecord;
    hopIns: number;
}

function ok(held: Held, step: HopStep<HopBoutRecord>): Held {
    if (!step.ok) throw new Error(`refused: ${step.reason}`);
    return { record: step.record, hopIns: held.hopIns + (step.spent ? 1 : 0) };
}

/** `BALANCE` with other bell odds for one test (the shipped ones open control before turn 1 of every bout). */
function bell(chance: number, turns: [number, number]): void {
    const { hopInChance, hopInBellTurns } = C;
    onTestFinished(() => void Object.assign(C, { hopInChance, hopInBellTurns }));
    Object.assign(C, { hopInChance: hopInChance.map(() => chance), hopInBellTurns: turns });
}

/** An open bout on ladder row `row`, the army red. */
const sealed = (seed = SEED): Held => ({ record: { seed }, hopIns: 0 });
const ctx = (held: Held, row = FINALE, side: 'red' | 'blue' = 'red'): HopRunContext => ({ side, row, hopIns: held.hopIns });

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
    it('opens control before turn 1 of every bout, for as many bouts as a run has (owner, 2026-12-22)', () => {
        for (let row = 0; row < C.hopInChance.length; row++) {
            for (let seed = 1; seed < 60; seed++) expect(hopInBell(seed, row)).toBe(1);
        }
        expect(C.hopInChance).toHaveLength(C.ladder.length);
        expect(C.hopInPerRun).toBe(C.bouts);
    });

    it('is a function of the sealed seed and the bout, on its own stream', () => {
        bell(0.35, [3, 8]);
        for (let seed = 1; seed < 40; seed++) {
            expect(hopInBell(seed, 3)).toBe(hopInBell(seed, 3));
        }
        const rings = Array.from({ length: 200 }, (_, s) => hopInBell(s + 1, 3)).filter(b => b !== null);
        expect(rings.length).toBeGreaterThan(20);
        expect(rings.length).toBeLessThan(140);
    });

    it('never rings where its chance is 0, always rings where it is 1, inside the configured turns', () => {
        bell(1, [3, 8]);
        const at = Array.from({ length: 60 }, (_, s) => hopInBell(s + 1, FINALE)!);
        expect(Math.min(...at)).toBe(3);
        expect(Math.max(...at)).toBe(8);
        bell(0, [3, 8]);
        for (let seed = 1; seed < 60; seed++) expect(hopInBell(seed, FINALE)).toBeNull();
    });

    it('is offered only while the run has a hop-in left, and replays once answered', () => {
        const r = sealed();
        expect(boutHopOffer(r.record, ctx(r))).toBe(hopInBell(SEED, FINALE));
        const spent = { ...r, hopIns: C.hopInPerRun };
        expect(hopInsLeft(spent)).toBe(0);
        expect(boutHopOffer(spent.record, ctx(spent))).toBeNull();
        const answered = { ...spent, record: { ...spent.record, hop: { at: 4, id: 'r0', orders: [] } } };
        expect(boutHopOffer(answered.record, ctx(answered))).toBe(hopInBell(SEED, FINALE));
    });
});

describe('control from the bell on: take, switch, hand back, take again', () => {
    const opened = (row = FINALE) => {
        const r = sealed();
        return ok(r, openBoutHop(r.record, ctx(r, row), SEED));
    };
    const seen = (r: Held, turn: number) => ok(r, markBoutHopSeen(r.record, SEED, turn));
    const order = (r: Held, o: Parameters<typeof recordBoutHopOrder>[3]) => recordBoutHopOrder(r.record, ctx(r), SEED, o);

    it('opens at the bell once, spending nothing', () => {
        const r = sealed();
        expect(openBoutHop(r.record, ctx(r), SEED + 1)).toEqual({ ok: false, reason: 'mismatch' });
        const open = ok(r, openBoutHop(r.record, ctx(r), SEED));
        const at = hopInBell(SEED, FINALE)!;
        expect(open.record.hop).toEqual({ at, id: null, orders: [], seen: at - 1 });
        expect(open.hopIns).toBe(0);
        expect(openBoutHop(open.record, ctx(open), SEED)).toEqual({ ok: false, reason: 'stale' });
        expect(hopPilot(open.record.hop)).toBeNull();
    });

    it('keeps what an older save already watched behind the watermark, the turn of its last use left open', () => {
        // Sealed when the bell rang later, and reopened with no hop on it.
        const r = sealed();
        const hopOf = (watched: Partial<InputBoutRecord>) =>
            ok(r, openBoutHop({ ...r.record, ...watched }, ctx(r), SEED)).record.hop!;
        expect(hopOf({ seen: 3 })).toEqual({ at: 1, id: null, orders: [], seen: 3 });
        expect(hopOf({ uses: [{ turn: 0, item: 'blast_seed', target: 'b0' }] }).seen).toBe(0);
        expect(hopOf({ seen: 2, uses: [{ turn: 4, item: 'blast_seed', target: 'b0' }] }).seen).toBe(3);
        const open = { ...r, record: { ...r.record, seen: 3, hop: hopOf({ seen: 3 }) } };
        expect(order(open, { turn: 3, id: 'r0', type: 'wait' })).toEqual({ ok: false, reason: 'stale' });
        expect(order(open, { turn: 4, id: 'r0', type: 'wait' }).ok).toBe(true);
    });

    it('rings a test bell on a bout whose seed would not, while hop-ins are left', () => {
        bell(0, [1, 1]);
        const r = sealed();
        expect(boutHopOffer(r.record, ctx(r, 0))).toBeNull();
        expect(openBoutHop(r.record, ctx(r, 0), SEED)).toEqual({ ok: false, reason: 'phase' });
        expect(ok(r, openBoutHop(r.record, ctx(r, 0), SEED, 2)).record.hop!.at).toBe(2);
        const spent = { ...r, hopIns: C.hopInPerRun };
        expect(openBoutHop(spent.record, ctx(spent, 0), SEED, 2)).toEqual({ ok: false, reason: 'phase' });
    });

    it('takes a fighter on the army at any later turn, and spends one hop-in for the bout', () => {
        const open = opened();
        const at = open.record.hop!.at;
        // The AI plays a few turns first (waiting until late works).
        let r = open;
        for (let turn = at; turn < at + 5; turn++) r = seen(r, turn);
        expect(hopFrontier(r.record.hop!)).toBe(at + 4);
        expect(order(r, { turn: at + 5, id: 'b0', type: 'wait' })).toEqual({ ok: false, reason: 'phase' });
        const took = ok(r, order(r, { turn: at + 5, id: 'r1', type: 'wait' }));
        expect(took.hopIns).toBe(1);
        expect(took.record.hop!.id).toBe('r1');
        expect(hopPilot(took.record.hop)).toBe('r1');
        // Switching and taking again later spend nothing more.
        const switched = ok(took, order(took, { turn: at + 6, id: 'r0', type: 'wait' }));
        expect(switched.hopIns).toBe(1);
        expect(hopPilot(switched.record.hop)).toBe('r0');
        const released = ok(switched, order(switched, { turn: at + 7, release: true }));
        expect(hopPilot(released.record.hop)).toBeNull();
        expect(order(released, { turn: at + 8, release: true })).toEqual({ ok: false, reason: 'phase' });
        const watched = seen(released, at + 8);
        const again = ok(watched, order(watched, { turn: at + 9, id: 'r1', type: 'wait' }));
        expect(again.hopIns).toBe(1);
        expect(hopPilot(again.record.hop)).toBe('r1');
    });

    it('never reaches back: an order or a seen turn must come after every turn already saved or played', () => {
        const open = opened();
        const at = open.record.hop!.at;
        expect(order(open, { turn: at - 1, id: 'r0', type: 'wait' })).toEqual({ ok: false, reason: 'phase' });
        const watched = seen(open, at + 3);
        expect(order(watched, { turn: at + 3, id: 'r0', type: 'wait' })).toEqual({ ok: false, reason: 'stale' });
        expect(order(watched, { turn: at + 1, id: 'r0', type: 'wait' })).toEqual({ ok: false, reason: 'stale' });
        expect(markBoutHopSeen(watched.record, SEED, at + 2)).toEqual({ ok: false, reason: 'stale' });
        const one = ok(watched, order(watched, { turn: at + 4, id: 'r0', type: 'wait' }));
        expect(markBoutHopSeen(one.record, SEED, at + 4)).toEqual({ ok: false, reason: 'stale' });
        expect(order(one, { turn: at + 5, type: 'attack' } as never)).toEqual({ ok: false, reason: 'phase' });
    });

    it('takes no fighter once the run has no hop-in left, unless this bout already spent its own', () => {
        const open = opened();
        const at = open.record.hop!.at;
        const spent = { ...open, hopIns: C.hopInPerRun };
        expect(order(spent, { turn: at, id: 'r0', type: 'wait' })).toEqual({ ok: false, reason: 'phase' });
        const took = ok(open, order(open, { turn: at, id: 'r0', type: 'wait' }));
        const later = { ...took, hopIns: C.hopInPerRun };
        expect(ok(later, order(later, { turn: at + 1, id: 'r1', type: 'wait' })).hopIns).toBe(C.hopInPerRun);
    });

    it('reads an older save (one fighter, no watermark) as that fighter under control', () => {
        const old: ColosseumHop = { at: 3, id: 'r0', orders: [{ turn: 3, type: 'wait' }, { turn: 4, auto: true }] };
        expect(isHop(old)).toBe(true);
        expect(hopPilot(old)).toBe('r0');
        expect(hopPilot({ at: 3, id: 'r0', orders: [] })).toBe('r0');
        expect(orderFighter(old, old.orders[0])).toBe('r0');
        expect(hopPilot({ at: 3, id: null, orders: [] })).toBeNull();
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
