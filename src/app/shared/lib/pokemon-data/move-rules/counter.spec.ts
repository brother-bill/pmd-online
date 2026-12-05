import { mechanicsOf, moveRuleInput } from '../pmd-move-mechanics';
import { COUNTER_MOVE_IDS, counterRule } from './counter';

describe('move rules: counter', () => {
    it('holds the reactive moves, the stored and summoned hits and the callers', () => {
        for (const name of ['Counter', 'Mirror Coat', 'Metal Burst', 'Bide', 'Beat Up', 'Fling', 'Payback', 'Metronome']) {
            const input = moveRuleInput(name);
            expect(counterRule.matches(input, mechanicsOf(input)), name).toBe(true);
        }
        for (const name of ['Protect', 'Tackle']) {
            const input = moveRuleInput(name);
            expect(counterRule.matches(input, mechanicsOf(input)), name).toBe(false);
        }
    });

    it('keys its list by dex id', () => {
        for (const id of COUNTER_MOVE_IDS) expect(moveRuleInput(id).dex?.id, id).toBe(id);
    });
});
