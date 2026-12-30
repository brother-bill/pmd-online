import { heldAim } from '../../dungeon/lib/turn-system/held-aim';
import { ColosseumSim } from './colosseum-sim';
import type { ColosseumFighterSpec, ColosseumMatchup } from './colosseum-types';

/**
 * In a dungeon a body that cannot act loses the two-turn move it was charging
 * (owner 2026-12-30, doc 83 §3.8). The Colosseum keeps the rule it had, a
 * charge that waits, because the new one changes bouts already sealed.
 */

const f = (species: string, level: number, moves: string[]): ColosseumFighterSpec => ({ species, level, moves });

const MATCHUP: ColosseumMatchup = {
    id: 'kept-charge',
    bout: 0,
    archetype: 'spec',
    red: [f('Venusaur', 30, ['Solar Beam'])],
    blue: [f('Snorlax', 30, ['Tackle'])],
    pit: { w: 16, h: 10 },
};

it('a frozen Colosseum fighter keeps its charge, and it goes off once it can act', () => {
    vi.spyOn(console, 'debug').mockImplementation(() => undefined);
    const sim = new ColosseumSim(MATCHUP, { seed: 1 });
    const venusaur = sim.context.getAllCombatants!().find(e => e.speciesName === 'Venusaur')!;
    venusaur.stats.charging = { moveName: 'Solar Beam', direction: 'right' };
    venusaur.statuses = [{ type: 'freeze', turnsLeft: 9 }];
    sim.step();
    expect(heldAim(venusaur)).toBe('right');

    venusaur.statuses = [];
    sim.step();
    expect(heldAim(venusaur)).toBeNull();
});
