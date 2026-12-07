import { describe, expect, it } from 'vitest';
import type { StatID } from '@pkmn/data';
import { calculate, Field, Move, Pokemon } from '@smogon/calc/dist/adaptable.js';

import { BALANCE } from '../../config/balance.config';
import { pmdGenerations } from './pmd-generations';
import { calculatePMDDamage, explainPMDDamage, type PMDDamageExplanation } from './pmd-damage';
import type { PMDBattleStats, PMDDamageContext } from './pmd-types';

/**
 * Damage reads each body's ACTUAL stats (owner 2026-12-07). The calc is
 * handed the attacker's and the defender's live Attack, Defense, Sp. Atk and
 * Sp. Def (`attackerStats` / `defenderStats`) and rolls with them in place of
 * the species' own; a side with none gets the stats the game builds
 * (`BALANCE.statIv`, no EVs), never the calc's IV 31. Every number below is
 * read off the trace, which the calculator's own functions fill in from the
 * Pokémon `calculate` actually used: its CLONES.
 */

const LEVEL = 30;

/** The stats `createEntityStats` gives a species at a level (this folder may not import it). */
function builtStats(species: string, level = LEVEL): PMDBattleStats {
    const gen = pmdGenerations.get(9);
    const base = gen.species.get(species)!.baseStats;
    const at = (stat: StatID) => gen.stats.calc(stat, base[stat], BALANCE.statIv, BALANCE.statEv, level);
    return { atk: at('atk'), def: at('def'), spAtk: at('spa'), spDef: at('spd') };
}

function explain(
    attacker: string, defender: string, move: string, context: Partial<PMDDamageContext> = {},
): PMDDamageExplanation {
    return explainPMDDamage(attacker, defender, move, {
        attackerLevel: LEVEL, defenderLevel: LEVEL, isCritical: false, isTeamMember: true, ...context,
    });
}

const before = (e: PMDDamageExplanation): number => e.trace.beforeSpread ?? Number.NaN;

describe('the live stats reach the roll', () => {
    it('a written rawStats does NOT survive calculate()\'s clone on the library Pokemon (why BodyPokemon exists)', () => {
        const gen = pmdGenerations.get(9);
        const attacker = new Pokemon(gen, 'Machop', { level: LEVEL });
        attacker.rawStats.atk = 400;
        const result = calculate(gen, attacker, new Pokemon(gen, 'Rattata', { level: LEVEL }), new Move(gen, 'Tackle'), new Field());
        expect(result.attacker.rawStats.atk).not.toBe(400);
    });

    it('the attacker\'s live Attack is the Attack the clone hits with', () => {
        const live = { ...builtStats('Machop'), atk: 400 };
        const e = explain('Machop', 'Rattata', 'Tackle', { attackerStats: live });
        expect(e.trace.attack).toBe(400);
        expect(before(e)).toBeGreaterThan(before(explain('Machop', 'Rattata', 'Tackle')));
    });

    it('the defender\'s live Defense is the Defense the clone takes it on', () => {
        const live = { ...builtStats('Rattata'), def: 300 };
        const e = explain('Machop', 'Rattata', 'Tackle', { defenderStats: live });
        expect(e.trace.defense).toBe(300);
        expect(before(e)).toBeLessThan(before(explain('Machop', 'Rattata', 'Tackle')));
    });

    it('a special move reads Sp. Atk and Sp. Def, and leaves Attack and Defense alone', () => {
        const attacker = { ...builtStats('Pikachu'), spAtk: 150, atk: 999 };
        const defender = { ...builtStats('Rattata'), spDef: 60, def: 999 };
        const e = explain('Pikachu', 'Rattata', 'Thunder Shock', { attackerStats: attacker, defenderStats: defender });
        expect(e.trace.attackStat).toBe('spa');
        expect(e.trace.attack).toBe(150);
        expect(e.trace.defenseStat).toBe('spd');
        expect(e.trace.defense).toBe(60);
    });

    it('a critical hit reads the live stat too', () => {
        const live = { ...builtStats('Machop'), atk: 400 };
        expect(explain('Machop', 'Rattata', 'Tackle', { attackerStats: live, isCritical: true }).trace.attack).toBe(400);
    });

    it('stat stages still apply once, on top of the live stat, as a modifier', () => {
        const live = { ...builtStats('Machop'), atk: 120 };
        const raised = explain('Machop', 'Rattata', 'Tackle', {
            attackerStats: live,
            attackerStatStages: { atk: 12, spAtk: 10, def: 10, spDef: 10, accuracy: 10, evasion: 10, speed: 10 },
        });
        expect(raised.trace.attack).toBe(120);
        expect(raised.trace.modifiers.filter(m => m.id === 'attack-stage')).toHaveLength(1);
    });
});

describe('the moves that read another stat read the live one', () => {
    it('Body Press hits with the user\'s live Defense, not its Attack', () => {
        const base = builtStats('Machop');
        const e = explain('Machop', 'Rattata', 'Body Press', { attackerStats: { ...base, def: 250 } });
        expect(e.trace.attack).toBe(250);
        const atkOnly = explain('Machop', 'Rattata', 'Body Press', { attackerStats: { ...base, atk: 250 } });
        expect(before(atkOnly)).toBe(before(explain('Machop', 'Rattata', 'Body Press', { attackerStats: base })));
    });

    it('Foul Play hits with the target\'s live Attack, not the user\'s', () => {
        const user = builtStats('Sneasel');
        const target = builtStats('Machop');
        const plain = explain('Sneasel', 'Machop', 'Foul Play', { attackerStats: user, defenderStats: target });
        const strongTarget = explain('Sneasel', 'Machop', 'Foul Play', {
            attackerStats: user, defenderStats: { ...target, atk: 300 },
        });
        const strongUser = explain('Sneasel', 'Machop', 'Foul Play', {
            attackerStats: { ...user, atk: 300 }, defenderStats: target,
        });
        expect(strongTarget.trace.attack).toBe(300);
        expect(before(strongTarget)).toBeGreaterThan(before(plain));
        expect(before(strongUser)).toBe(before(plain));
    });

    it('Wonder Room trades the target\'s live Defense and Sp. Def', () => {
        const target = { ...builtStats('Rattata'), def: 40, spDef: 200 };
        const e = explain('Machop', 'Rattata', 'Tackle', { defenderStats: target, wonderRoom: true });
        expect(e.trace.defense).toBe(200);
    });
});

describe('a side with no body', () => {
    it('gets the stats the game builds (IV 15, no EVs), not the calc\'s IV 31', () => {
        const e = explain('Machop', 'Rattata', 'Tackle');
        expect(e.trace.attack).toBe(builtStats('Machop').atk);
        expect(e.trace.defense).toBe(builtStats('Rattata').def);
    });

    it('rolls exactly as a body built at those stats does', () => {
        for (const level of [5, 20, 50, 100]) {
            const context = { attackerLevel: level, defenderLevel: level, isCritical: false, isTeamMember: true };
            const bare = calculatePMDDamage('Charmander', 'Bulbasaur', 'Ember', context);
            const built = calculatePMDDamage('Charmander', 'Bulbasaur', 'Ember', {
                ...context,
                attackerStats: builtStats('Charmander', level),
                defenderStats: builtStats('Bulbasaur', level),
            });
            expect(built.damageRolls, `level ${level}`).toEqual(bare.damageRolls);
        }
    });
});
