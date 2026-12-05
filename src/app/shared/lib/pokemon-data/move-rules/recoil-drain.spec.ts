import { mechanicsOf, moveRuleInput } from '../pmd-move-mechanics';
import { recoilDrainRule, resolveDrain, resolveRecoil } from './recoil-drain';

describe('move rules: recoil and drain', () => {
    it('reads the dex shares', () => {
        expect(resolveRecoil(moveRuleInput('Brave Bird'))).toEqual({ value: [33, 100], source: 'dex' });
        expect(resolveDrain(moveRuleInput('Giga Drain'))).toEqual({ value: [1, 2], source: 'dex' });
        expect(resolveRecoil(moveRuleInput('Tackle')).value).toBeNull();
        expect(Object.isFrozen(resolveRecoil(moveRuleInput('Brave Bird')).value)).toBe(true);
    });

    it('takes an override over the dex', () => {
        const input = { ...moveRuleInput('Brave Bird'), mechanics: { recoil: null } };
        expect(resolveRecoil(input)).toEqual({ value: null, source: 'override' });
    });

    it('holds recoil, drain and the HP-share recoils', () => {
        for (const name of ['Brave Bird', 'Giga Drain', 'Mind Blown', 'Struggle']) {
            const input = moveRuleInput(name);
            expect(recoilDrainRule.matches(input, mechanicsOf(input)), name).toBe(true);
        }
        const tackle = moveRuleInput('Tackle');
        expect(recoilDrainRule.matches(tackle, mechanicsOf(tackle))).toBe(false);
    });
});
