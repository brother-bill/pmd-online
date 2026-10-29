import { ColosseumSim } from '../../../shared/lib/colosseum/colosseum-sim';
import type { ColosseumEvent, ColosseumFighterSpec, ColosseumMatchup } from '../../../shared/lib/colosseum/colosseum-types';
import { annotateTurn, type ShownEvent } from './colosseum-shown';

const f = (species: string, level: number, moves: string[]): ColosseumFighterSpec => ({ species, level, moves });
const times = (n: number, spec: ColosseumFighterSpec) => Array.from({ length: n }, () => ({ ...spec, moves: [...spec.moves] }));
const MACHOP = f('Machop', 20, ['Karate Chop', 'Low Kick', 'Leer', 'Focus Energy']);
const m = (red: ColosseumFighterSpec[], blue: ColosseumFighterSpec[]): ColosseumMatchup => ({ id: 'spec', bout: 0, archetype: 'spec', red, blue, pit: { w: 16, h: 10 } });

const body = (id: string, hp: number, maxHp = 50) => ({ id, stats: { hp, maxHp } as never, statuses: [] });

beforeEach(() => vi.spyOn(console, 'debug').mockImplementation(() => undefined));

describe('annotateTurn (what the screen shows, beside the sim)', () => {
    it('leaves the sim log itself untouched and ends every turn on the sim\'s own HP', () => {
        const matchup = m(times(4, MACHOP), [...times(2, f('Geodude', 20, ['Tackle', 'Rock Throw', 'Defense Curl', 'Magnitude'])), f('Zubat', 20, ['Leech Life', 'Supersonic', 'Bite', 'Wing Attack'])]);
        for (const seed of [3, 11]) {
            const plain = new ColosseumSim(matchup, { seed, record: true });
            const shown = new ColosseumSim(matchup, { seed, record: true });
            while (!plain.result) {
                const raw = plain.step();
                const before = new Map(shown.entities.map(e => [e.id, Math.max(0, e.stats.hp)] as const));
                const events = annotateTurn(shown.step(), before, shown.entities);
                expect(events.length).toBe(raw.length);
                // Replaying the annotated HP reaches the sim's truth.
                const hp = new Map(before);
                for (const e of events) {
                    if (e.k === 'strike') {
                        for (const h of e.hits) if (h.hp !== undefined) hp.set(h.id, h.hp);
                        if (e.self !== undefined) hp.set(e.id, e.self);
                    }
                    if (e.k === 'tick') hp.set(e.id, Math.max(0, hp.get(e.id)! - e.dmg + (e.healed ?? 0)));
                }
                for (const ent of shown.entities) expect(hp.get(ent.id)).toBe(Math.max(0, ent.stats.hp));
                const mark = events.find(e => e.k === 'turn') as Extract<ShownEvent, { k: 'turn' }> | undefined;
                if (mark) for (const ent of shown.entities.filter(e => e.stats.hp > 0)) expect(mark.hp?.[ent.id]).toBe(ent.stats.hp);
            }
        }
    });

    it('puts an unexplained change (recoil, drain) on the attacker\'s last strike', () => {
        const events: ColosseumEvent[] = [
            { k: 'strike', id: 'r0', move: 'Take Down', dir: 'right', hits: [{ id: 'b0', dmg: 10 }] },
            { k: 'turn', n: 1, hash: 0 },
        ];
        const out = annotateTurn(events, new Map([['r0', 40], ['b0', 30]]), [body('r0', 37), body('b0', 20)]);
        const strike = out[0] as Extract<ShownEvent, { k: 'strike' }>;
        expect(strike.hits[0]!.hp).toBe(20);
        expect(strike.self).toBe(37);
    });

    it('counts a seed or an orb\'s HP before the blows that follow it', () => {
        const events: ColosseumEvent[] = [
            { k: 'item', item: 'blast_seed', side: 'red', at: { x: 9, y: 4 }, targets: ['b0'], effects: [{ id: 'b0', dmg: 12 }] },
            { k: 'item', item: 'heal_seed', side: 'blue', at: { x: 9, y: 5 }, targets: ['b1'], effects: [{ id: 'b1', healed: 6 }] },
            { k: 'strike', id: 'r0', move: 'Tackle', dir: 'right', hits: [{ id: 'b0', dmg: 5 }] },
            { k: 'turn', n: 1, hash: 0 },
        ];
        const out = annotateTurn(events, new Map([['r0', 40], ['b0', 30], ['b1', 20]]), [body('r0', 40), body('b0', 13), body('b1', 26)]);
        const strike = out[2] as Extract<ShownEvent, { k: 'strike' }>;
        expect(strike.hits[0]!.hp).toBe(13);
        // No residual: the seed explained the drop, so nothing rides on r0.
        expect(strike.self).toBeUndefined();
    });

    it('gives a multi-hit\'s HP only on the target\'s last hit, and skips misses', () => {
        const events: ColosseumEvent[] = [
            { k: 'strike', id: 'r0', move: 'Double Kick', dir: 'right', hits: [{ id: 'b0', dmg: 4 }, { id: 'b0', dmg: 5 }, { id: 'b1', dmg: 0, miss: true }] },
        ];
        const out = annotateTurn(events, new Map([['r0', 40], ['b0', 30], ['b1', 30]]), [body('r0', 40), body('b0', 21), body('b1', 30)]);
        const hits = (out[0] as Extract<ShownEvent, { k: 'strike' }>).hits;
        expect(hits.map(h => h.hp)).toEqual([undefined, 21, undefined]);
    });
});
