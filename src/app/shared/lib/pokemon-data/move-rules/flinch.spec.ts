import { BALANCE } from '../../../config/balance.config';
import { PMD_MOVE_DATA } from '../pmd-move-data.generated';
import { mechanicsOf, moveRuleInput } from '../pmd-move-mechanics';
import { EOS_CRINGE_MOVES, EOS_CRINGE_PERCENT, flinchChance, flinchRule, flinchRuleChance } from './flinch';

describe('move rules: flinch', () => {
    it("rolls EoS's chance for an EoS flinch move, not the dex's", () => {
        expect(flinchChance(moveRuleInput('Fake Out'), 100)).toEqual({ value: 0.35, source: 'eos' });
        expect(flinchChance(moveRuleInput('Headbutt'), 30)).toEqual({ value: 0.25, source: 'eos' });
    });

    it('holds a move EoS never had to the cap, and leaves one under it alone', () => {
        const cap = BALANCE.nonEosCringeChanceCap;
        expect(flinchChance(moveRuleInput('Upper Hand'), 100)).toEqual({ value: cap, source: 'rule' });
        expect(flinchRuleChance(cap * 100)).toBeUndefined();
        expect(flinchChance(moveRuleInput('Zing Zap'), 30)).toEqual({ value: 0.3, source: 'dex' });
    });

    it('takes the override row over the EoS chance', () => {
        const input = { ...moveRuleInput('Fake Out'), override: { pmdEffectChance: { cringe: 10 } } };
        expect(flinchChance(input, 100)).toEqual({ value: 0.1, source: 'override' });
    });

    it('keys the EoS table by dex id, every one an EoS move', () => {
        for (const id of EOS_CRINGE_MOVES) {
            expect(id in PMD_MOVE_DATA, id).toBe(true);
            expect(EOS_CRINGE_PERCENT[id]).toBeGreaterThan(0);
        }
    });

    it('holds a dex flinch move and Quash, and not a plain hit', () => {
        for (const name of ['Fake Out', 'Fire Fang', 'Quash']) {
            const input = moveRuleInput(name);
            expect(flinchRule.matches(input, mechanicsOf(input)), name).toBe(true);
        }
        const tackle = moveRuleInput('Tackle');
        expect(flinchRule.matches(tackle, mechanicsOf(tackle))).toBe(false);
    });
});
