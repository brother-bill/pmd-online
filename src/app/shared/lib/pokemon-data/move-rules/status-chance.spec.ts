import { mechanicsOf, moveRuleInput } from '../pmd-move-mechanics';
import {
    isStatusChanceStatus,
    resolveStatus,
    resolveVolatileStatus,
    statusChanceRule,
    statusEffectChance,
} from './status-chance';

describe('move rules: status chance', () => {
    it("reads a status move's own status and volatile off the dex", () => {
        expect(resolveStatus(moveRuleInput('Thunder Wave'))).toEqual({ value: 'par', source: 'dex' });
        expect(resolveVolatileStatus(moveRuleInput('Confuse Ray'))).toEqual({ value: 'confusion', source: 'dex' });
        expect(resolveVolatileStatus(moveRuleInput('Wrap')).value).toBe('partiallytrapped');
        expect(resolveStatus(moveRuleInput('Tackle')).value).toBeNull();
    });

    it("keeps a damaging move's secondary at the dex chance, under an override row", () => {
        expect(statusEffectChance(moveRuleInput('Thunderbolt'), 'paralysis', 10)).toEqual({ value: 0.1, source: 'dex' });
        const input = { ...moveRuleInput('Thunderbolt'), override: { pmdEffectChance: { paralysis: 20 } } };
        expect(statusEffectChance(input, 'paralysis', 10)).toEqual({ value: 0.2, source: 'override' });
    });

    it('leaves cringe to flinch and immobilize to trapping', () => {
        expect(isStatusChanceStatus('cringe')).toBe(false);
        expect(isStatusChanceStatus('immobilized')).toBe(false);
        expect(isStatusChanceStatus(null)).toBe(false);
        expect(isStatusChanceStatus('burn')).toBe(true);
    });

    it('holds a status move and a damaging move with a status secondary', () => {
        for (const name of ['Thunder Wave', 'Leech Seed', 'Thunderbolt', 'Fire Fang']) {
            const input = moveRuleInput(name);
            expect(statusChanceRule.matches(input, mechanicsOf(input)), name).toBe(true);
        }
        for (const name of ['Fake Out', 'Wrap', 'Protect', 'Tackle']) {
            const input = moveRuleInput(name);
            expect(statusChanceRule.matches(input, mechanicsOf(input)), name).toBe(false);
        }
    });
});
