import { describe, expect, it } from 'vitest';

import { getMoveMechanics, moveIgnoresAbilities } from './pmd-move-mechanics';
import { getPMDMove } from './pmd-move-adapter';
import { moveDamageRule, raisedUserSteps, resolveMovePower, variableMoveType } from './pmd-move-power';
import { calculatePMDDamage } from './pmd-damage';
import { DEFAULT_PMD_STAT_STAGES } from './pmd-types';
import { BALANCE } from '../../config/balance.config';
import { EOS_SHADOW_HOLD_TURNS } from './move-rules/trapping';

/**
 * The moves doc 83a's audit listed as unchecked (#6320) that this pass gave
 * a dungeon rule. Each reading, and the page it was read off, is the move's
 * row in `scripts/audit-move-mechanics.reference.ts`.
 */

const stages = DEFAULT_PMD_STAT_STAGES;
const base = { attackerLevel: 30, defenderLevel: 30, attackerStatStages: stages, defenderStatStages: stages };

describe('the unchecked moves the audit settled with a rule', () => {
    it.each([
        ['Dragon Energy', 'user-hp-falloff'], ['Bolt Beak', 'moves-first'], ['Fishious Rend', 'moves-first'],
        ['Stored Power', 'raised-user'], ['Power Trip', 'raised-user'], ['Revelation Dance', 'user-type'],
    ])('%s is on the %s rule', (name, rule) => {
        expect(moveDamageRule(getPMDMove(name).id)).toBe(rule);
    });

    it('Dragon Energy takes Eruption\'s EoS falloff on the user\'s HP, on the dex\'s 150', () => {
        const at = (attackerHpFraction: number) => resolveMovePower(getPMDMove('Dragon Energy'), { attackerHpFraction }, 10);
        expect([1, 0.75, 0.5, 0.25].map(at)).toEqual(
            [1, 0.5, 51 / 256, 25 / 256].map(scalar => ({ power: 150, scalar })),
        );
        expect([1, 0.6, 0.3].map(at)).toEqual(
            [1, 0.6, 0.3].map(attackerHpFraction => resolveMovePower(getPMDMove('Eruption'), { attackerHpFraction }, 10)),
        );
    });

    it.each(['Bolt Beak', 'Fishious Rend'])('%s doubles when the user\'s travel speed is above the target\'s', name => {
        const move = getPMDMove(name);
        expect(resolveMovePower(move, {}, 10)).toEqual({ power: 85, scalar: 1 });
        expect(resolveMovePower(move, { attackerFaster: true }, 10)).toEqual({ power: 85, scalar: 2 });
    });

    it('Bolt Beak: the calc\'s own species-Speed doubling never runs, so a slower foe alone does not double it', () => {
        // Dracozolt (Speed 75) on Slowpoke (Speed 15): the calc's species
        // stats would call that moving first and double it on its own.
        const plain = calculatePMDDamage('Dracozolt', 'Slowpoke', 'Bolt Beak', { ...base, attackerFaster: false });
        const first = calculatePMDDamage('Dracozolt', 'Slowpoke', 'Bolt Beak', { ...base, attackerFaster: true });
        first.damageRolls.forEach((roll, i) => expect(Math.abs(roll - 2 * plain.damageRolls[i])).toBeLessThanOrEqual(1));
    });

    it('Stored Power and Power Trip: +20 power a raised step, each stat counted to +6, travel speed left out', () => {
        expect(raisedUserSteps(undefined)).toBe(0);
        expect(raisedUserSteps(stages)).toBe(0);
        expect(raisedUserSteps({ ...stages, spAtk: 12, def: 11, atk: 8 })).toBe(3);
        expect(raisedUserSteps({ ...stages, atk: 20, speed: 20 })).toBe(6);
        const power = (move: string, attackerStatStages = stages) =>
            resolveMovePower(getPMDMove(move), { attackerStatStages }, 10);
        expect(power('Stored Power')).toEqual({ power: 20, scalar: 1 });
        expect(power('Stored Power', { ...stages, spAtk: 12, spDef: 11 })).toEqual({ power: 80, scalar: 1 });
        expect(power('Power Trip', { ...stages, atk: 12, def: 12 })).toEqual({ power: 100, scalar: 1 });
    });

    it('Stored Power reaches the calc at its raised power (the calc itself is built with no stages)', () => {
        const plain = calculatePMDDamage('Munna', 'Rattata', 'Stored Power', base);
        // +2 Sp. Def raises no stat the hit reads, so the power alone moves the damage.
        const raised = calculatePMDDamage('Munna', 'Rattata', 'Stored Power', {
            ...base, attackerStatStages: { ...stages, spDef: 12 },
        });
        expect(Math.max(...raised.damageRolls)).toBeGreaterThan(2.5 * Math.max(...plain.damageRolls));
    });

    it('Revelation Dance is the user\'s primary type, in the damage and for every type-keyed reaction', () => {
        expect(variableMoveType('revelationdance', { attackerTypes: ['Fire', 'Flying'] })).toBe('Fire');
        expect(variableMoveType('revelationdance', {})).toBeUndefined();
        expect(resolveMovePower(getPMDMove('Revelation Dance'), { attackerTypes: ['Electric', 'Flying'] }, 10))
            .toEqual({ power: 90, scalar: 1, type: 'Electric' });
        const fire = calculatePMDDamage('Oricorio', 'Bulbasaur', 'Revelation Dance', {
            ...base, attackerTypes: ['Fire', 'Flying'], defenderTypes: ['Grass', 'Poison'],
        });
        const electric = calculatePMDDamage('Oricorio', 'Bulbasaur', 'Revelation Dance', {
            ...base, attackerTypes: ['Electric', 'Flying'], defenderTypes: ['Grass', 'Poison'],
        });
        expect(fire.typeEffectiveness).toBeGreaterThan(1);
        expect(electric.typeEffectiveness).toBeLessThan(1);
    });

    it('Jaw Lock lays Anchor Shot\'s Shadow Hold at the capped chance', () => {
        const trap = getMoveMechanics('Jaw Lock').trap;
        expect(trap).toEqual(getMoveMechanics('Anchor Shot').trap);
        expect(trap).toEqual({ kind: 'hold', chance: Math.min(1, BALANCE.nonEosStatusChanceCap), turns: EOS_SHADOW_HOLD_TURNS });
        expect(getMoveMechanics('Jaw Lock').categories).toContain('trapping');
    });

    it('Syrup Bomb lowers the target one speed level on every hit, and lays nothing else', () => {
        const [effect] = getMoveMechanics('Syrup Bomb').effects;
        expect(effect.chance).toBe(1);
        expect(effect.boosts).toEqual({ spe: -1 });
        expect(effect.lays).toBeNull();
        expect(effect.volatileStatus).toBeNull();
        expect(getMoveMechanics('Syrup Bomb').categories).toContain('stat-stages');
    });

    it('Moongeist Beam, Sunsteel Strike and Photon Geyser ignore abilities; ordinary moves do not', () => {
        for (const name of ['Moongeist Beam', 'Sunsteel Strike', 'Photon Geyser']) expect(moveIgnoresAbilities(name), name).toBe(true);
        for (const name of ['Shadow Ball', 'Iron Head', 'Tackle', 'not a move']) expect(moveIgnoresAbilities(name), name).toBe(false);
    });
});
