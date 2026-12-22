import { mechanicsOf, moveRuleInput } from '../pmd-move-mechanics';
import {
    EOS_EXPLOSIONS,
    explosionDamage,
    HP_COST_MOVE_IDS,
    hpCostAmount,
    resolveExplosion,
    resolveHpCost,
    resolveSelfKo,
    resolveTypeCost,
    selfKoRule,
} from './self-ko';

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

    it('reads the EoS explosions, and makes a non-EoS blow-up Self-Destruct’s blast', () => {
        expect(resolveExplosion(moveRuleInput('Explosion'))).toEqual({ value: EOS_EXPLOSIONS.explosion, source: 'eos' });
        expect(EOS_EXPLOSIONS.explosion).toEqual({ radius: 2, foeDamage: 80 });
        expect(EOS_EXPLOSIONS.selfdestruct).toEqual({ radius: 1, foeDamage: 40 });
        expect(resolveExplosion(moveRuleInput('Misty Explosion'))).toEqual({
            value: { radius: 1, foeDamage: 40 },
            source: 'rule',
        });
        expect(resolveExplosion(moveRuleInput('Memento')).value).toBeNull();
    });

    it('reads the EoS prices first, then the rule for a move EoS never had', () => {
        expect(resolveHpCost(moveRuleInput('Memento'))).toEqual({
            value: { kind: 'to-one-hp', when: 'if-hit', warp: true },
            source: 'eos',
        });
        expect(resolveHpCost(moveRuleInput('Healing Wish')).value).toEqual({ kind: 'to-one-hp', when: 'always' });
        expect(resolveHpCost(moveRuleInput('Curse')).value).toEqual({ kind: 'current-hp', share: [1, 2] });
        expect(resolveHpCost(moveRuleInput('Final Gambit'))).toEqual({
            value: { kind: 'to-one-hp', when: 'if-hit' },
            source: 'rule',
        });
        expect(resolveHpCost(moveRuleInput('Mind Blown')).value).toEqual({ kind: 'max-hp', share: [1, 2], when: 'always' });
        expect(resolveHpCost(moveRuleInput('Clangorous Soul')).value).toEqual({
            kind: 'max-hp',
            share: [1, 3],
            when: 'up-front',
        });
        // EoS's Belly Drum costs Belly, and its Substitute nothing.
        expect(resolveHpCost(moveRuleInput('Belly Drum')).value).toBeNull();
        expect(resolveHpCost(moveRuleInput('Substitute')).value).toBeNull();
        // Explosion's price is its blast, not an HP cost.
        expect(resolveHpCost(moveRuleInput('Explosion')).value).toBeNull();
    });

    it("names the type Double Shock is paid for with, and no other move's (doc 98)", () => {
        expect(resolveTypeCost(moveRuleInput('Double Shock'))).toEqual({
            value: { type: 'Electric', status: 'discharged' },
            source: 'rule',
        });
        expect(resolveTypeCost(moveRuleInput('Thunderbolt'))).toEqual({ value: null, source: 'dex' });
        const taken = { ...moveRuleInput('Double Shock'), mechanics: { typeCost: null } };
        expect(resolveTypeCost(taken)).toEqual({ value: null, source: 'override' });
    });

    it('takes an override over EoS', () => {
        const input = { ...moveRuleInput('Memento'), mechanics: { hpCost: null } };
        expect(resolveHpCost(input)).toEqual({ value: null, source: 'override' });
    });

    it("bites a team member for half its current HP and anyone else for the blast's number, Fire halving", () => {
        const blast = EOS_EXPLOSIONS.explosion;
        expect(explosionDamage(blast, { hp: 101, onTeam: true, types: ['Normal'] })).toBe(50);
        expect(explosionDamage(blast, { hp: 1, onTeam: true, types: ['Normal'] })).toBe(1);
        expect(explosionDamage(blast, { hp: 101, onTeam: true, types: ['Fire'] })).toBe(25);
        expect(explosionDamage(blast, { hp: 999, onTeam: false, types: ['Rock'] })).toBe(80);
        expect(explosionDamage(blast, { hp: 999, onTeam: false, types: ['Fire'] })).toBe(40);
    });

    it('never takes a price below 1 HP, and refuses an up-front price the user cannot pay', () => {
        expect(hpCostAmount({ kind: 'to-one-hp', when: 'always' }, 40, 100)).toBe(39);
        expect(hpCostAmount({ kind: 'current-hp', share: [1, 2] }, 1, 100)).toBe(0);
        expect(hpCostAmount({ kind: 'max-hp', share: [1, 2], when: 'always' }, 20, 100)).toBe(19);
        expect(hpCostAmount({ kind: 'max-hp', share: [1, 3], when: 'up-front' }, 34, 100)).toBe(33);
        expect(hpCostAmount({ kind: 'max-hp', share: [1, 3], when: 'up-front' }, 33, 100)).toBeNull();
    });
});
