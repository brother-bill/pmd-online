import type { ColosseumHit, ColosseumSide } from '../lib/colosseum-types';
import { planBout, type ColosseumBoutPlan } from '../services/colosseum-run.service';
import type { ShownEvent } from '../services/colosseum-shown';
import { topDamage } from './colosseum-top-damage';

/**
 * The result box's "did the most damage" line (doc 64 polish, finding 3):
 * the sum of a fighter's strike hits on the other side, for one side only.
 */

type Bout = Parameters<typeof topDamage>[0];

const strike = (id: string, ...hits: ColosseumHit[]): ShownEvent => ({ k: 'strike', id, move: 'Tackle', dir: 'right', hits });

/** A bout of `red` and `blue` species (ids `r0`, `b0`, ...) with these turns. */
function bout(red: string[], blue: string[], turns: ShownEvent[][]): Bout {
    const ids = (side: ColosseumSide, species: string[]) => species.map((speciesName, i) => ({ id: `${side[0]}${i}`, speciesName, side }));
    const all = [...ids('red', red), ...ids('blue', blue)];
    return {
        opening: all as unknown as ColosseumBoutPlan['opening'],
        sides: new Map(all.map(f => [f.id, f.side])),
        turns,
    };
}

describe('topDamage', () => {
    it('sums each fighter\'s hits over every turn and every target', () => {
        const fought = bout(['Machop', 'Pikachu'], ['Rattata', 'Zubat'], [
            [strike('r0', { id: 'b0', dmg: 30 }), strike('r1', { id: 'b0', dmg: 12 }, { id: 'b1', dmg: 9 })],
            [strike('r1', { id: 'b1', dmg: 14 }), { k: 'tick', id: 'b1', dmg: 50 }],
        ]);
        expect(topDamage(fought, 'red')).toEqual({ label: 'Pikachu', amount: 35 });
    });

    it('counts the asked side only', () => {
        const fought = bout(['Machop'], ['Rattata'], [[strike('r0', { id: 'b0', dmg: 5 }), strike('b0', { id: 'r0', dmg: 80 })]]);
        expect(topDamage(fought, 'red')).toEqual({ label: 'Machop', amount: 5 });
        expect(topDamage(fought, 'blue')).toEqual({ label: 'Rattata', amount: 80 });
    });

    it('leaves out a miss and a hit on itself or a teammate', () => {
        const fought = bout(['Voltorb', 'Pikachu'], ['Rattata'], [
            [
                strike('r0', { id: 'r0', dmg: 40 }, { id: 'r1', dmg: 40 }, { id: 'b0', dmg: 6 }),
                strike('r1', { id: 'b0', dmg: 0, miss: true }, { id: 'b0', dmg: 7 }),
            ],
        ]);
        expect(topDamage(fought, 'red')).toEqual({ label: 'Pikachu', amount: 7 });
    });

    it('a tie goes to the first in the army, whoever struck first', () => {
        const fought = bout(['Machop', 'Pikachu'], ['Rattata'], [[strike('r1', { id: 'b0', dmg: 20 }), strike('r0', { id: 'b0', dmg: 20 })]]);
        expect(topDamage(fought, 'red')).toEqual({ label: 'Machop', amount: 20 });
    });

    it('is null when nobody on the side did damage', () => {
        const fought = bout(['Machop', 'Pikachu'], ['Rattata'], [
            [strike('r0', { id: 'b0', dmg: 0, miss: true }), strike('r1', { id: 'b0', dmg: 0 }), strike('b0', { id: 'r0', dmg: 9 })],
        ]);
        expect(topDamage(fought, 'red')).toBeNull();
        expect(topDamage(bout(['Machop'], ['Rattata'], []), 'red')).toBeNull();
    });

    it('two of a species are told apart by the log\'s number', () => {
        const fought = bout(['Machop', 'Machop'], ['Rattata'], [[strike('r1', { id: 'b0', dmg: 20 })]]);
        expect(topDamage(fought, 'red')).toEqual({ label: 'Machop #2', amount: 20 });
    });

    it('reads a simulated bout\'s own events', () => {
        const plan = planBout(
            {
                id: 'spec',
                bout: 0,
                archetype: 'spec',
                red: [{ species: 'Machop', level: 30, moves: ['Karate Chop'] }],
                blue: [{ species: 'Rattata', level: 5, moves: ['Tackle'] }],
                pit: { w: 12, h: 8 },
            },
            7,
            {},
            'red',
        );
        const top = topDamage(plan, 'red')!;
        expect(top.label).toBe('Machop');
        expect(top.amount).toBeGreaterThan(0);
    });
});
