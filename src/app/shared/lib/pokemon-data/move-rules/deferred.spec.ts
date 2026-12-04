import { mechanicsOf, moveRuleInput } from '../pmd-move-mechanics';
import { deferredRule, resolveCharge, resolveRecharge } from './deferred';

describe('move rules: deferred', () => {
    it('reads the charge flag and the recharge volatile off the dex', () => {
        expect(resolveCharge(moveRuleInput('Solar Beam'))).toEqual({ value: true, source: 'dex' });
        expect(resolveCharge(moveRuleInput('Tackle')).value).toBe(false);
        expect(resolveRecharge(moveRuleInput('Hyper Beam'))).toEqual({ value: true, source: 'dex' });
        expect(resolveRecharge(moveRuleInput('Tackle')).value).toBe(false);
    });

    it('takes an override over the dex', () => {
        const input = { ...moveRuleInput('Solar Beam'), mechanics: { charge: false } };
        expect(resolveCharge(input)).toEqual({ value: false, source: 'override' });
    });

    it('holds charge, recharge and delayed moves', () => {
        for (const name of ['Solar Beam', 'Dig', 'Hyper Beam', 'Future Sight', 'Doom Desire']) {
            const input = moveRuleInput(name);
            expect(deferredRule.matches(input, mechanicsOf(input)), name).toBe(true);
        }
        const tackle = moveRuleInput('Tackle');
        expect(deferredRule.matches(tackle, mechanicsOf(tackle))).toBe(false);
    });
});
