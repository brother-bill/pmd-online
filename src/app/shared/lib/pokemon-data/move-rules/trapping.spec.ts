import { mechanicsOf, moveRuleInput } from '../pmd-move-mechanics';
import { trapEffectChance, trappingRule } from './trapping';

describe('move rules: trapping', () => {
    it("rolls a trap secondary at the dex's chance, under an override row", () => {
        expect(trapEffectChance(moveRuleInput('Wrap'), 100)).toEqual({ value: 1, source: 'dex' });
        const input = { ...moveRuleInput('Wrap'), override: { pmdEffectChance: { immobilized: 50 } } };
        expect(trapEffectChance(input, 100)).toEqual({ value: 0.5, source: 'override' });
    });

    it('holds the binding moves and the status moves that immobilize', () => {
        for (const name of ['Wrap', 'Bind', 'Fire Spin', 'Mean Look', 'Block']) {
            const input = moveRuleInput(name);
            expect(trappingRule.matches(input, mechanicsOf(input)), name).toBe(true);
        }
        const tackle = moveRuleInput('Tackle');
        expect(trappingRule.matches(tackle, mechanicsOf(tackle))).toBe(false);
    });
});
