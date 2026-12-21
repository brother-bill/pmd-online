import { BALANCE } from '../../../config/balance.config';
import { getMoveMechanics, mechanicsOf, moveRuleInput } from '../pmd-move-mechanics';
import { PMD_MOVE_DATA } from '../pmd-move-data.generated';
import {
    EOS_NOT_STAGES,
    EOS_STAT_STAGES,
    nonEosStageSteps,
    resolveBoosts,
    resolveSelfBoosts,
    resolveStageEffect,
    resolveStageRider,
    STAGE_RIDER_MOVES,
    stageEffectChance,
    statStagesRule,
} from './stat-stages';

describe('move rules: stat stages', () => {
    it("reads an EoS status move's stages off EoS's own count, in steps", () => {
        expect(resolveBoosts(moveRuleInput('Swords Dance'))).toEqual({ value: { atk: 2 }, source: 'eos' });
        expect(resolveBoosts(moveRuleInput('Growl'))).toEqual({ value: { atk: -1 }, source: 'eos' });
        expect(resolveBoosts(moveRuleInput('Calm Mind')).value).toEqual({ spa: 1, spd: 1 });
        // Where EoS differs from the dex's count, EoS wins.
        expect(resolveBoosts(moveRuleInput('Tail Glow')).value).toEqual({ spa: 2 });
        expect(resolveBoosts(moveRuleInput('Metal Sound')).value).toEqual({ spd: -3 });
        expect(resolveSelfBoosts(moveRuleInput('Close Combat'))).toEqual({ value: { def: -1, spd: -1 }, source: 'eos' });
        expect(resolveBoosts(moveRuleInput('Tackle')).value).toBeNull();
    });

    it('doubles the dex for an EoS move whose EoS effect is not a stage', () => {
        expect(EOS_NOT_STAGES['screech']).toBeDefined();
        expect(resolveBoosts(moveRuleInput('Screech'))).toEqual({ value: { def: -4 }, source: 'dex' });
    });

    it('takes an override over EoS', () => {
        const input = { ...moveRuleInput('Swords Dance'), mechanics: { boosts: { atk: 1 } } };
        expect(resolveBoosts(input)).toEqual({ value: { atk: 1 }, source: 'override' });
    });

    it('holds a move EoS never had to one step a stage under the cap', () => {
        const { singleStatCap: single, multiStatCap: multi } = BALANCE.nonEosStages;
        expect(resolveBoosts(moveRuleInput('Quiver Dance'))).toEqual({
            value: { spa: multi, spd: multi, spe: multi },
            source: 'rule',
        });
        // Shell Smash holds each raise to the single-stat cap instead.
        expect(resolveBoosts(moveRuleInput('Shell Smash'))).toEqual({
            value: { def: -1, spd: -1, atk: single, spa: single, spe: single },
            source: 'rule',
        });
        expect(resolveBoosts(moveRuleInput('Cotton Guard')).value).toEqual({ def: single });
        expect(resolveBoosts(moveRuleInput('Work Up')).value).toEqual({ atk: 1, spa: 1 });
        // Tidy Up's stages are in the dex's onHit, read out by hand.
        expect(resolveBoosts(moveRuleInput('Tidy Up'))).toEqual({ value: { atk: 1, spe: 1 }, source: 'rule' });
    });

    it('caps a drop on a foe but never the user’s own price', () => {
        expect(nonEosStageSteps({ atk: -3 }, false)).toEqual({ atk: -2 });
        expect(nonEosStageSteps({ atk: -2, spa: -2 }, false)).toEqual({ atk: -1, spa: -1 });
        expect(nonEosStageSteps({ spa: -2 }, true)).toEqual({ spa: -2 });
        expect(nonEosStageSteps({ atk: 2, def: -2 }, false)).toEqual({ atk: 2, def: -2 });
    });

    it("rolls a stage secondary at EoS's chance, and a non-EoS one at the dex's", () => {
        expect(stageEffectChance(moveRuleInput('Metal Claw'), 10)).toEqual({ value: 0.2, source: 'eos' });
        expect(stageEffectChance(moveRuleInput('Triple Arrows'), 50)).toEqual({ value: 0.5, source: 'dex' });
    });

    it("replaces a secondary's stages with EoS's, and a non-EoS one's by the rule", () => {
        expect(resolveStageEffect(moveRuleInput('Ancient Power'), null, { atk: 1 })).toEqual({
            boosts: null,
            selfBoosts: { atk: 1, def: 1, spa: 1, spd: 1, spe: 1 },
            source: 'eos',
        });
        expect(resolveStageEffect(moveRuleInput('Lumina Crash'), { spd: -2 }, null)).toEqual({
            boosts: { spd: -2 },
            selfBoosts: null,
            source: 'rule',
        });
    });

    it('gives every EoS move the dex gives stages a row, or says why not', () => {
        const missing: string[] = [];
        for (const id of Object.keys(PMD_MOVE_DATA)) {
            const dex = moveRuleInput(id).dex;
            const staged = !!(dex?.boosts || dex?.self?.boosts || dex?.secondaries?.some(s => s.boosts || s.self?.boosts));
            if (staged && !(id in EOS_STAT_STAGES) && !(id in EOS_NOT_STAGES)) missing.push(id);
        }
        expect(missing).toEqual([]);
        for (const id of [...Object.keys(EOS_STAT_STAGES), ...Object.keys(EOS_NOT_STAGES)]) {
            expect(id in PMD_MOVE_DATA, `${id} is an EoS move`).toBe(true);
        }
    });

    it('takes Rapid Spin out of the category: EoS raises nothing', () => {
        expect(getMoveMechanics('Rapid Spin').categories).not.toContain('stat-stages');
    });

    it('holds stage moves, self drops and stage secondaries', () => {
        for (const name of ['Swords Dance', 'Growl', 'Close Combat', 'Metal Claw', 'Ancient Power', 'Tidy Up']) {
            const input = moveRuleInput(name);
            expect(statStagesRule.matches(input, mechanicsOf(input)), name).toBe(true);
        }
        const tackle = moveRuleInput('Tackle');
        expect(statStagesRule.matches(tackle, mechanicsOf(tackle))).toBe(false);
    });
});

describe('move rules: stage riders (Clear Smog, Spectral Thief, Fell Stinger)', () => {
    it('gives each its rider from the table, none of them an EoS move', () => {
        expect(Object.keys(STAGE_RIDER_MOVES).sort()).toEqual(['clearsmog', 'fellstinger', 'spectralthief']);
        for (const id of Object.keys(STAGE_RIDER_MOVES)) expect(Object.hasOwn(PMD_MOVE_DATA, id), id).toBe(false);
        expect(resolveStageRider(moveRuleInput('Clear Smog'))).toEqual({ value: { kind: 'reset-target' }, source: 'rule' });
        expect(resolveStageRider(moveRuleInput('Spectral Thief'))).toEqual({ value: { kind: 'steal-raised' }, source: 'rule' });
    });

    it("turns Fell Stinger's +2 Attack into §4.9's steps: one a stage, a lone stat at most the single-stat cap", () => {
        const steps = Math.min(2 * BALANCE.nonEosStages.stepsPerMainlineStage, BALANCE.nonEosStages.singleStatCap);
        expect(resolveStageRider(moveRuleInput('Fell Stinger'))).toEqual({
            value: { kind: 'knockout-boost', selfBoosts: { atk: steps } },
            source: 'rule',
        });
        expect(steps).toBe(2);
    });

    it('puts the three in the category, and leaves every other move without a rider', () => {
        for (const name of ['Clear Smog', 'Spectral Thief', 'Fell Stinger']) {
            expect(getMoveMechanics(name).categories, name).toContain('stat-stages');
            expect(getMoveMechanics(name).sources.stageRider, name).toBe('rule');
        }
        for (const name of ['Tackle', 'Haze', 'Psych Up', 'Smog']) {
            expect(getMoveMechanics(name).stageRider, name).toBeNull();
        }
    });

    it('takes an override over the table', () => {
        const input = { ...moveRuleInput('Clear Smog'), mechanics: { stageRider: null } };
        expect(resolveStageRider(input)).toEqual({ value: null, source: 'override' });
    });
});
