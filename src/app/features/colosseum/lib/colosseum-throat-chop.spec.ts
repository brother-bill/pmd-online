import { ColosseumSim } from './colosseum-sim';
import type { ColosseumFighterSpec, ColosseumMatchup } from './colosseum-types';

/**
 * The Colosseum keeps its own copy of the dungeon's move gate
 * (`ColosseumSim.canUseMove`), so Throat Chop's refusal (doc 83 §3.11,
 * #7114) is held here too: a Throat Chopped fighter cannot pick a sound
 * move, and every other move stays open.
 */

const f = (species: string, level: number, moves: string[]): ColosseumFighterSpec => ({ species, level, moves });

const MATCHUP: ColosseumMatchup = {
    id: 'throat-chop',
    bout: 0,
    archetype: 'spec',
    red: [f('Exploud', 30, ['Hyper Voice', 'Growl', 'Tackle'])],
    blue: [f('Snorlax', 30, ['Throat Chop', 'Tackle'])],
    pit: { w: 16, h: 10 },
};

describe('the Colosseum move gate under Throat Chop', () => {
    it('refuses a Throat Chopped fighter its sound moves and leaves the rest', () => {
        vi.spyOn(console, 'debug').mockImplementation(() => undefined);
        const sim = new ColosseumSim(MATCHUP, { seed: 1 });
        const gate = sim as never as { canUseMove(id: string, moveName: string): boolean };
        const exploud = sim.context.getAllCombatants!().find(e => e.speciesName === 'Exploud')!;
        expect(gate.canUseMove(exploud.id, 'Hyper Voice')).toBe(true);

        exploud.statuses = [{ type: 'throatChop', turnsLeft: 2 }];
        expect(gate.canUseMove(exploud.id, 'Hyper Voice')).toBe(false);
        expect(gate.canUseMove(exploud.id, 'Growl')).toBe(false);
        expect(gate.canUseMove(exploud.id, 'Tackle')).toBe(true);
    });
});
