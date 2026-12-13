import { BALANCE } from '../../../config/balance.config';
import { getMoveMechanics, moveRuleInput } from '../pmd-move-mechanics';
import { ALLY_HEAL_MOVE_IDS, resolveAllyHeal } from './ally-heal';

/** Pollen Puff heals a teammate it reaches (Discord 2026-12-09, owner 2026-12-10). */
describe('move rules: the teammate heal', () => {
    it('holds Pollen Puff, at the BALANCE share', () => {
        expect(ALLY_HEAL_MOVE_IDS).toEqual(['pollenpuff']);
        expect(resolveAllyHeal(moveRuleInput('Pollen Puff'))).toEqual({
            value: BALANCE.pollenPuffAllyHealShare,
            source: 'rule',
        });
        expect(getMoveMechanics('Pollen Puff').allyHeal).toBe(0.5);
    });

    it('leaves every other move hurting whoever it hits, Present included (its gift is its damage rule)', () => {
        for (const name of ['Bug Buzz', 'Present', 'Heal Pulse', 'Tackle']) {
            expect(resolveAllyHeal(moveRuleInput(name)), name).toEqual({ value: null, source: 'dex' });
        }
    });

    it('takes an override over the table', () => {
        const input = { ...moveRuleInput('Pollen Puff'), mechanics: { allyHeal: null } };
        expect(resolveAllyHeal(input)).toEqual({ value: null, source: 'override' });
    });
});
