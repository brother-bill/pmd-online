import { mechanicsOf, moveRuleInput } from '../pmd-move-mechanics';
import { HP_COST_MOVE_IDS, resolveSelfKo, selfKoRule } from './self-ko';

describe('move rules: self-KO', () => {
    it("reads the dex's self-KO: always, if it works, or none", () => {
        expect(resolveSelfKo(moveRuleInput('Explosion'))).toEqual({ value: 'always', source: 'dex' });
        expect(resolveSelfKo(moveRuleInput('Memento')).value).toBe('ifHit');
        expect(resolveSelfKo(moveRuleInput('Final Gambit')).value).toBe('ifHit');
        expect(resolveSelfKo(moveRuleInput('Tackle')).value).toBeNull();
    });

    it('takes an override over the dex', () => {
        const input = { ...moveRuleInput('Explosion'), mechanics: { selfKo: null } };
        expect(resolveSelfKo(input)).toEqual({ value: null, source: 'override' });
    });

    it('holds the self-KOs, the HP costs and Mind Blown', () => {
        for (const name of ['Explosion', 'Self-Destruct', 'Memento', 'Belly Drum', 'Substitute', 'Mind Blown']) {
            const input = moveRuleInput(name);
            expect(selfKoRule.matches(input, mechanicsOf(input)), name).toBe(true);
        }
        const tackle = moveRuleInput('Tackle');
        expect(selfKoRule.matches(tackle, mechanicsOf(tackle))).toBe(false);
    });

    it('keys its list by dex id', () => {
        for (const id of HP_COST_MOVE_IDS) expect(moveRuleInput(id).dex?.id, id).toBe(id);
    });
});
