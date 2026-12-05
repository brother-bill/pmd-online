import { BALANCE } from '../../../config/balance.config';
import { getMoveMechanics, mechanicsOf, moveRuleInput } from '../pmd-move-mechanics';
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

    it("gives a damaging EoS move EoS's chance, under an override row", () => {
        // THUNDERBOLT_PARALYZE_CHANCE is 15%; the dex says 10.
        expect(statusEffectChance(moveRuleInput('Thunderbolt'), 'paralysis', 10)).toEqual({ value: 0.15, source: 'eos' });
        const input = { ...moveRuleInput('Thunderbolt'), override: { pmdEffectChance: { paralysis: 20 } } };
        expect(statusEffectChance(input, 'paralysis', 10)).toEqual({ value: 0.2, source: 'override' });
        // An EoS move with no EoS figure keeps the dex's.
        expect(statusEffectChance(moveRuleInput('Zap Cannon'), 'paralysis', 100)).toEqual({ value: 1, source: 'dex' });
    });

    it('caps a turn-costing status on a move EoS never had, and leaves burn and poison alone', () => {
        const cap = BALANCE.nonEosStatusChanceCap;
        expect(statusEffectChance(moveRuleInput('Nuzzle'), 'paralysis', 100)).toEqual({ value: cap, source: 'rule' });
        expect(statusEffectChance(moveRuleInput('Barb Barrage'), 'poison', 50)).toEqual({ value: 0.5, source: 'dex' });
        expect(statusEffectChance(moveRuleInput('Mortal Spin'), 'poison', 100)).toEqual({ value: 1, source: 'dex' });
        // Under the cap, the dex chance stands.
        expect(statusEffectChance(moveRuleInput('Freeze-Dry'), 'freeze', 10)).toEqual({ value: 0.1, source: 'dex' });
    });

    it("gives Tri Attack EoS's 20% of one of three, and holds Dire Claw's 50% of one of three to the cap", () => {
        const triAttack = getMoveMechanics('Tri Attack').effects[0];
        expect(triAttack).toMatchObject({ lays: null, laysOneOf: ['paralysis', 'burn', 'freeze'], chance: 0.2, source: 'eos' });
        const direClaw = getMoveMechanics('Dire Claw').effects[0];
        expect(direClaw).toMatchObject({
            lays: null,
            laysOneOf: ['poison', 'paralysis', 'sleep'],
            chance: BALANCE.nonEosStatusChanceCap,
            source: 'rule',
        });
        expect(getMoveMechanics('Dire Claw').categories).toContain('status-chance');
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
