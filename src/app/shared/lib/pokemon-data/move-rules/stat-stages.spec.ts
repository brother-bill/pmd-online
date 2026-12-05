import { mechanicsOf, moveRuleInput } from '../pmd-move-mechanics';
import { resolveBoosts, resolveSelfBoosts, stageEffectChance, statStagesRule } from './stat-stages';

describe('move rules: stat stages', () => {
    it("reads a status move's stages and a move's own self stages off the dex", () => {
        expect(resolveBoosts(moveRuleInput('Swords Dance'))).toEqual({ value: { atk: 2 }, source: 'dex' });
        expect(resolveSelfBoosts(moveRuleInput('Close Combat')).value).toEqual({ def: -1, spd: -1 });
        expect(resolveBoosts(moveRuleInput('Tackle')).value).toBeNull();
    });

    it('takes an override over the dex', () => {
        const input = { ...moveRuleInput('Swords Dance'), mechanics: { boosts: { atk: 1 } } };
        expect(resolveBoosts(input)).toEqual({ value: { atk: 1 }, source: 'override' });
    });

    it("rolls a stage secondary at the dex's chance", () => {
        expect(stageEffectChance(moveRuleInput('Metal Claw'), 10)).toEqual({ value: 0.1, source: 'dex' });
    });

    it('holds stage moves, self drops and stage secondaries', () => {
        for (const name of ['Swords Dance', 'Growl', 'Close Combat', 'Metal Claw', 'Ancient Power']) {
            const input = moveRuleInput(name);
            expect(statStagesRule.matches(input, mechanicsOf(input)), name).toBe(true);
        }
        const tackle = moveRuleInput('Tackle');
        expect(statStagesRule.matches(tackle, mechanicsOf(tackle))).toBe(false);
    });
});
