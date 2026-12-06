import { mechanicsOf, moveRuleInput } from '../pmd-move-mechanics';
import { fixedDamageRule, resolveDamageRule } from './fixed-damage';

describe('move rules: fixed damage', () => {
    it("names the override row's damage rule, and none for the plain calc", () => {
        expect(resolveDamageRule(moveRuleInput('Fissure'))).toEqual({ value: 'ohko', source: 'override' });
        expect(resolveDamageRule(moveRuleInput('Flail')).value).toBe('user-hp');
        expect(resolveDamageRule(moveRuleInput('Tackle'))).toEqual({ value: null, source: 'dex' });
    });

    it('holds the fixed, level, one-hit KO and HP rules, the non-EoS moves on them, not the resolver ones', () => {
        for (const name of ['Sonic Boom', 'Fissure', 'Flail', 'Low Kick', 'Magnitude', 'Return', 'Eruption',
            'Electro Ball', 'Heavy Slam', 'Hard Press']) {
            const input = moveRuleInput(name);
            expect(fixedDamageRule.matches(input, mechanicsOf(input)), name).toBe(true);
        }
        for (const name of ['Beat Up', 'Tackle']) {
            const input = moveRuleInput(name);
            expect(fixedDamageRule.matches(input, mechanicsOf(input)), name).toBe(false);
        }
    });
});
