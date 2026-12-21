import type { TypeName } from '@pkmn/data';
import { vi } from 'vitest';

// The resolver's EventBus wraps a Phaser emitter; the shared stub, never an inline one.
vi.mock('phaser', async () =>
    (await import('../../../../testing/phaser.mock')).phaserModuleMock(),
);

import { BALANCE, applyEnemyDamageTuning } from '../../../shared/config/balance.config';
import {
    DEFAULT_PMD_STAT_STAGES,
    explainPMDDamage,
    offenseStageMultiplier,
    pmdGenerations,
    type PMDDamageExplanation,
    type PMDDamageModifierId,
} from '../../../shared/lib/pokemon-data';
import type { PMDDamageContext } from '../../../shared/lib/pokemon-data/pmd-types';
import { pmdWeatherScalar } from '../../../shared/lib/pokemon-data/pmd-damage';
import {
    PMD_ERRATIC_IMMUNE,
    PMD_ERRATIC_NOT_EFFECTIVE,
    PMD_ERRATIC_SUPER,
    PMD_IMMUNE,
    PMD_NOT_EFFECTIVE,
    PMD_SUPER_EFFECTIVE,
    calcPMDTypeEffectiveness,
    toPMDEffectiveness,
} from '../../../shared/lib/pokemon-data/pmd-type-effectiveness';
import { dexHitCount, rollHitCount } from '../../../shared/lib/pokemon-data/move-rules/multi-hit';
import { withGameplayRng } from '../../../shared/lib/util/rng';
import { describeStatus, type StatusSubject } from '../../dungeon/lib/status/describe-status';
import { CombatResolver } from '../../dungeon/lib/turn-system/combat-resolver';
import { createEntityStats } from '../../dungeon/lib/turn-system/entity-stats-factory';
import type { CombatResult } from '../../dungeon/lib/turn-system/combat-result';
import type { DungeonEntity, EntityStatus, TurnEngineContext } from '../../dungeon/lib/turn-system/entity-types';
import { iqCritBonus } from '../../dungeon/lib/turn-system/iq-skills';
import { landedDamage, type LandedDamageLayers } from '../../dungeon/lib/turn-system/landed-damage';
import { MOVE_BOOSTS } from '../../dungeon/lib/turn-system/move-support';
import { calculateMatchup, defaultInputs, type CalcInputs } from './damage-calculator';

/**
 * The damage path's claims, one `it` each, against what the code DOES
 * (#5448 area 3). Every claim names where it is made: a code comment, a
 * `BALANCE` docstring, the wiki's battle section (`wiki.content.ts`), the
 * damage calculator's step text (`story.wiki.calculator.step.*`), the
 * Status panel (`describe-status.ts`, `story.status.*`) or design docs 01,
 * 16 and 55. A claim the code does not keep is asserted the way the code
 * behaves, and the `it` says so ("CLAIM WRONG"): the correction is listed in
 * the pull request, not made here.
 *
 * Determinism: the damage function itself draws nothing. Every resolver
 * strike runs inside `withGameplayRng` on a stream this file owns, which
 * puts the previous stream back afterwards, so no shared draw is consumed.
 * Stat stage multipliers are #5447's and are not re-audited here.
 */

const LEVEL = 50;

function explain(
    attacker: string,
    defender: string,
    move: string,
    context: Partial<PMDDamageContext> = {},
): PMDDamageExplanation {
    return explainPMDDamage(attacker, defender, move, {
        attackerLevel: LEVEL,
        defenderLevel: LEVEL,
        ...context,
    });
}

/** The factor a named PMD modifier applied, or undefined when it was ×1 (not traced). */
function modifier(explanation: PMDDamageExplanation, id: PMDDamageModifierId): number | undefined {
    return explanation.trace.modifiers.find(entry => entry.id === id)?.factor;
}

function beforeSpread(explanation: PMDDamageExplanation): number {
    return explanation.trace.beforeSpread ?? Number.NaN;
}

// ─── A board for the resolver ───

function body(
    id: string,
    speciesName: string,
    x: number,
    flags: Partial<DungeonEntity> = {},
    ability?: string,
): DungeonEntity {
    const stats = createEntityStats(speciesName, LEVEL);
    // The named ability alone: the species' second (a body has both,
    // Explorers of Sky) would otherwise speak for it.
    if (ability !== undefined) {
        stats.ability = ability;
        delete stats.secondAbility;
    }
    return {
        id,
        speciesName,
        pokemonId: '0000',
        position: { x, y: 1 },
        direction: 'right',
        stats,
        statuses: [],
        moves: ['Tackle'],
        isPlayer: false,
        isAlly: false,
        waitForAction: () => Promise.resolve({ type: 'wait' as const }),
        executeAction: () => Promise.resolve(),
        destroy: () => undefined,
        ...flags,
    };
}

function board(entities: DungeonEntity[]): TurnEngineContext {
    return {
        getEntityAt: pos => entities.find(e => e.position.x === pos.x && e.position.y === pos.y),
        canMoveTo: () => true,
        isWalkable: () => true,
        getTurnNumber: () => 1,
        getPhase: () => 'player',
        addMessage: () => undefined,
        removeEntity: () => undefined,
        applyStatusToEntity: () => true,
    };
}

/**
 * One strike of `attacker`'s move at the body beside it, every draw `r`
 * (`moveName` undefined: the regular attack). On this file's own stream.
 */
function strike(attacker: DungeonEntity, target: DungeonEntity, moveName: string | undefined, r: number): CombatResult {
    const results = withGameplayRng(() => r, () =>
        CombatResolver.resolve(attacker, { type: 'attack', ...(moveName ? { moveName } : {}) }, board([attacker, target])));
    expect(results).toHaveLength(1);
    return results[0];
}

function player(species: string, ability?: string, flags: Partial<DungeonEntity> = {}): DungeonEntity {
    return body('player', species, 1, { isPlayer: true, ...flags }, ability);
}

function foe(species: string, ability?: string, flags: Partial<DungeonEntity> = {}): DungeonEntity {
    return body('foe', species, 2, flags, ability);
}

const status = (type: EntityStatus['type']): EntityStatus => ({ type, turnsLeft: -1 });

const NO_LAYERS: LandedDamageLayers = {
    flat: false, burnWeakened: false, enemyTuning: null, screenScalar: 1, floorScalar: 1, wideOpenScalar: 1,
};

/** The strike count the resolver rolls: the dex's `multihit` read as a hit count, then `rollHitCount`. */
const rollMultihitCount = (multihit: number | number[]): number => rollHitCount(dexHitCount(multihit));

describe('damage claims: the type chart (pmd-type-effectiveness.ts, wiki TYPE_FACTOR_TABLE)', () => {
    it('super effective ×1.4, not very effective ×0.7, and a main-series immunity ×0.5', () => {
        expect(toPMDEffectiveness(2)).toBe(PMD_SUPER_EFFECTIVE);
        expect(PMD_SUPER_EFFECTIVE).toBe(1.4);
        expect(toPMDEffectiveness(0.5)).toBe(PMD_NOT_EFFECTIVE);
        expect(PMD_NOT_EFFECTIVE).toBe(0.7);
        expect(toPMDEffectiveness(0)).toBe(PMD_IMMUNE);
        expect(PMD_IMMUNE).toBe(0.5);
    });

    it('types never grant an immunity: every main-series ×0 pairing is ×0.5 (owner 2026-12-10)', () => {
        const gen = pmdGenerations.get(9);
        const immunePairs: [TypeName, TypeName][] = [];
        for (const attack of gen.types) {
            for (const defend of gen.types) {
                if (attack.effectiveness[defend.name] === 0) immunePairs.push([attack.name, defend.name]);
            }
        }
        // The chart's eight: Normal and Fighting into Ghost, Ghost into Normal,
        // Electric into Ground, Ground into Flying, Psychic into Dark, Poison
        // into Steel, Dragon into Fairy.
        expect(immunePairs).toHaveLength(8);
        expect(immunePairs).toEqual(expect.arrayContaining([['Ghost', 'Normal'], ['Electric', 'Ground']]));
        for (const [attack, defend] of immunePairs) {
            expect(calcPMDTypeEffectiveness(attack, [defend], gen), `${attack} into ${defend}`).toBe(PMD_IMMUNE);
        }
    });

    it('Erratic Player: ×1.7 / ×0.5 / ×0.25, and no pairing is ×0', () => {
        expect(toPMDEffectiveness(2, true)).toBe(PMD_ERRATIC_SUPER);
        expect(PMD_ERRATIC_SUPER).toBe(1.7);
        expect(toPMDEffectiveness(0.5, true)).toBe(PMD_ERRATIC_NOT_EFFECTIVE);
        expect(PMD_ERRATIC_NOT_EFFECTIVE).toBe(0.5);
        expect(toPMDEffectiveness(0, true)).toBe(PMD_ERRATIC_IMMUNE);
        expect(PMD_ERRATIC_IMMUNE).toBe(0.25);
        const gen = pmdGenerations.get(9);
        expect(calcPMDTypeEffectiveness('Ghost', ['Normal'], gen, true)).toBe(PMD_ERRATIC_IMMUNE);
        expect(calcPMDTypeEffectiveness('Electric', ['Ground'], gen, true)).toBe(PMD_ERRATIC_IMMUNE);
    });

    it('Erratic Player swings only a real swing: a near-neutral composite counts as neutral (chat 2026-12-09)', () => {
        const gen = pmdGenerations.get(9);
        // Grass into Gyarados: ×1.4 on Water, ×0.7 on Flying.
        expect(calcPMDTypeEffectiveness('Grass', ['Water', 'Flying'], gen)).toBeCloseTo(0.98, 10);
        expect(calcPMDTypeEffectiveness('Grass', ['Water', 'Flying'], gen, true)).toBe(1);
        const erratic = explain('Bulbasaur', 'Gyarados', 'Vine Whip', { iqSkills: ['Erratic Player'] });
        expect(erratic.result.typeEffectiveness).toBe(1);
        // A real swing on two types still takes both Erratic slots.
        expect(calcPMDTypeEffectiveness('Electric', ['Water', 'Flying'], gen, true)).toBeCloseTo(1.7 * 1.7, 10);
        expect(calcPMDTypeEffectiveness('Fire', ['Water', 'Rock'], gen, true)).toBeCloseTo(0.5 * 0.5, 10);
        expect(calcPMDTypeEffectiveness('Ground', ['Fire', 'Flying'], gen, true)).toBeCloseTo(1.7 * 0.25, 10);
    });

    it('two weaknesses multiply to ×1.96 (Electric on Water/Flying)', () => {
        const { result } = explain('Pikachu', 'Wingull', 'Thunder Shock');
        expect(result.typeEffectiveness).toBeCloseTo(1.96, 10);
    });

    it('the type swap is middle × PMD factor ÷ main-series factor (wiki bullet, step text "type")', () => {
        const { trace } = explain('Pikachu', 'Wingull', 'Thunder Shock');
        const [low, high] = trace.mainlineRange!;
        expect(trace.middle).toBe((low + high) / 2);
        expect(trace.mainlineTypeFactor).toBe(4);
        expect(trace.afterType).toBeCloseTo(trace.middle! * 1.96 / 4, 10);
    });

    it('a main-series immunity listed as ×0.5 is real half damage, rolled as if neutral (wiki type-chart note, step "type-halved")', () => {
        // Earthquake (Ground) into Pidgey (Flying): the calc rolls the Flying
        // slot neutral, and the PMD factor halves it.
        const halved = explain('Sandshrew', 'Pidgey', 'Earthquake');
        const grounded = explain('Sandshrew', 'Pidgey', 'Earthquake', { gravity: true });
        expect(halved.trace.immunityHalved).toBe(true);
        expect(halved.trace.pmdTypeFactor).toBe(0.5);
        expect(halved.trace.mainlineTypeFactor).toBe(1);
        expect(halved.trace.middle).toBe(grounded.trace.middle);
        expect(halved.trace.afterType).toBeCloseTo(grounded.trace.afterType! / 2, 10);
        expect(halved.result.damage[0]).toBeGreaterThan(1);
        // Tackle into a Ghost, the same.
        const ghost = explain('Rattata', 'Gastly', 'Tackle');
        expect(ghost.result.typeEffectiveness).toBe(0.5);
        expect(ghost.trace.immunityHalved).toBe(true);
    });

    it('Ghost into a Normal type and Electric into a Ground type are real half damage (pmd-damage.ts header)', () => {
        for (const [attacker, defender, move] of [['Gastly', 'Rattata', 'Lick'], ['Pikachu', 'Geodude', 'Thunder Shock']] as const) {
            const halved = explain(attacker, defender, move);
            expect(halved.result.typeEffectiveness).toBe(PMD_IMMUNE);
            expect(halved.trace.immunityHalved).toBe(true);
            expect(halved.trace.mainlineTypeFactor).toBe(1);
            expect(halved.result.damage[0]).toBeGreaterThan(1);
        }
    });

    it('every former immunity lands in the dungeon with "It had little effect" (wiki type-chart note)', () => {
        for (const [attacker, defender, move] of [
            ['Gastly', 'Rattata', 'Lick'], ['Pikachu', 'Geodude', 'Thunder Shock'], ['Rattata', 'Gastly', 'Tackle'],
        ] as const) {
            const hit = strike(player(attacker), foe(defender), move, 0.5);
            expect(hit.damage, `${move} into ${defender}`).toBeGreaterThan(1);
            expect(hit.messages.some(line => line.key === 'dungeon.log.combat.little-effect')).toBe(true);
            expect(hit.messages.some(line => line.key === 'dungeon.log.combat.no-effect')).toBe(false);
        }
        // A foe's Ghost move into a Normal-type partner, the same.
        const foeLick = strike(foe('Gastly', undefined, { direction: 'left' }), player('Rattata'), 'Lick', 0.5);
        expect(foeLick.damage).toBeGreaterThan(0);
        expect(foeLick.messages.some(line => line.key === 'dungeon.log.combat.little-effect')).toBe(true);
    });

    it('an ability still grants an immunity: Levitate takes nothing from a Ground move', () => {
        const quake = strike(player('Sandshrew'), foe('Gastly', 'Levitate'), 'Earthquake', 0.5);
        expect(quake.damage).toBe(0);
        // The same body without Levitate takes the hit.
        expect(strike(player('Sandshrew'), foe('Gastly', 'Run Away'), 'Earthquake', 0.5).damage).toBeGreaterThan(0);
    });

    it('the damage calculator agrees with the dungeon: Ghost into a Normal type is half, not "does not affect"', () => {
        const inputs: CalcInputs = {
            ...defaultInputs(),
            attacker: { species: 'Gastly', level: LEVEL, ability: 'Levitate', item: '', stage: 0 },
            defender: { species: 'Rattata', level: LEVEL, ability: 'Run Away', item: '', stage: 0 },
            move: 'Lick',
        };
        const matchup = calculateMatchup(inputs);
        expect(matchup.noDamage).toBeNull();
        expect(matchup.range[0]).toBeGreaterThan(0);
    });

    it('the regular attack has no type: it hits a Ghost, neutral, with no STAB (wiki "STAB and the regular attack")', () => {
        const hit = strike(player('Rattata'), foe('Gastly'), undefined, 0.5);
        expect(hit.damage).toBeGreaterThan(0);
        const typeless = explain('Rattata', 'Gastly', 'Tackle', { typeless: true });
        expect(typeless.trace.pmdTypeFactor).toBe(1);
        expect(typeless.result.isSTAB).toBe(false);
        expect(modifier(typeless, 'typeless-stab')).toBeCloseTo(1 / 1.5, 10);
    });
});

describe('damage claims: STAB and the critical hit', () => {
    it('a move of the attacker\'s own type gets ×1.5, ×2 with Adaptability (wiki, step text "stab")', () => {
        expect(explain('Pikachu', 'Rattata', 'Thunder Shock').trace.stab).toBe(1.5);
        expect(explain('Eevee', 'Rattata', 'Tackle', { attackerAbility: 'Adaptability' }).trace.stab).toBe(2);
        expect(explain('Pikachu', 'Rattata', 'Tackle').trace.stab).toBe(1);
    });

    it('a critical hit is about ×1.5, inside the main-series range (DAMAGE_STEPS, step text "critical")', () => {
        const normal = explain('Pikachu', 'Rattata', 'Thunderbolt');
        const critical = explain('Pikachu', 'Rattata', 'Thunderbolt', { isCritical: true });
        expect(critical.trace.mainlineRange![1] / normal.trace.mainlineRange![1]).toBeCloseTo(1.5, 1);
        expect(beforeSpread(critical) / beforeSpread(normal)).toBeCloseTo(1.5, 1);
        expect(critical.trace.modifiers.map(entry => entry.id)).toEqual(normal.trace.modifiers.map(entry => entry.id));
    });

    it(`the critical rate is BALANCE.critRate (${BALANCE.critRate}): one draw, under it is critical`, () => {
        expect(strike(player('Pikachu'), foe('Rattata'), 'Tackle', BALANCE.critRate - 0.001).isCritical).toBe(true);
        expect(strike(player('Pikachu'), foe('Rattata'), 'Tackle', BALANCE.critRate).isCritical).toBe(false);
    });

    it('CLAIM INCOMPLETE (wiki "Critical hits"): Super Luck adds BALANCE.abilities.superLuckCritBonus to the rate', () => {
        const r = BALANCE.critRate + BALANCE.abilities.superLuckCritBonus - 0.001;
        expect(strike(player('Pikachu', 'Super Luck'), foe('Rattata'), 'Tackle', r).isCritical).toBe(true);
        expect(strike(player('Pikachu'), foe('Rattata'), 'Tackle', r).isCritical).toBe(false);
    });

    it('Sharp Shooter adds 0.15, a literal in iq-skills.ts rather than a BALANCE knob (note only)', () => {
        const sharp = player('Pikachu');
        sharp.stats.iqSkills = ['Sharp Shooter'];
        expect(iqCritBonus(sharp, 'Electric', ['Normal'])).toBe(0.15);
        const r = BALANCE.critRate + 0.15 - 0.001;
        expect(strike(sharp, foe('Rattata'), 'Tackle', r).isCritical).toBe(true);
    });

    it('Type-Advantage Master adds 0.15 more only on a super-effective hit', () => {
        const master = player('Pikachu');
        master.stats.iqSkills = ['Type-Advantage Master'];
        expect(iqCritBonus(master, 'Electric', ['Water', 'Flying'])).toBe(0.15);
        expect(iqCritBonus(master, 'Electric', ['Normal'])).toBe(0);
    });

    it('Focus Energy makes it certain; Battle Armor, Shell Armor and Lucky Chant block it', () => {
        expect(strike(player('Pikachu', undefined, { statuses: [status('focusEnergy')] }), foe('Rattata'), 'Tackle', 0.99).isCritical)
            .toBe(true);
        expect(strike(player('Pikachu'), foe('Rattata', 'Battle Armor'), 'Tackle', 0.001).isCritical).toBe(false);
        expect(strike(player('Pikachu'), foe('Rattata', 'Shell Armor'), 'Tackle', 0.001).isCritical).toBe(false);
        expect(strike(player('Pikachu'), foe('Rattata', undefined, { statuses: [status('luckyChant')] }), 'Tackle', 0.001).isCritical)
            .toBe(false);
    });
});

describe('damage claims: the PMD multipliers after the type swap (pmd-damage.ts, wiki bullets)', () => {
    it('a foe\'s hit is divided by 340/256 (about ×0.75)', () => {
        const foeHit = explain('Rattata', 'Pikachu', 'Tackle', { isTeamMember: false });
        expect(modifier(foeHit, 'not-team')).toBeCloseTo(256 / 340, 12);
        expect(modifier(explain('Rattata', 'Pikachu', 'Tackle'), 'not-team')).toBeUndefined();
    });

    it('Torrent, Blaze, Overgrow and Swarm double a matching move below 25% HP, and only below it', () => {
        expect(modifier(explain('Charmander', 'Rattata', 'Ember', { attackerAbility: 'Blaze', attackerHpFraction: 0.24 }), 'pinch')).toBe(2);
        expect(modifier(explain('Charmander', 'Rattata', 'Ember', { attackerAbility: 'Blaze', attackerHpFraction: 0.25 }), 'pinch'))
            .toBeUndefined();
        expect(modifier(explain('Charmander', 'Rattata', 'Scratch', { attackerAbility: 'Blaze', attackerHpFraction: 0.1 }), 'pinch'))
            .toBeUndefined();
        expect(modifier(explain('Squirtle', 'Rattata', 'Water Gun', { attackerAbility: 'Torrent', attackerHpFraction: 0.1 }), 'pinch')).toBe(2);
        expect(modifier(explain('Bulbasaur', 'Rattata', 'Vine Whip', { attackerAbility: 'Overgrow', attackerHpFraction: 0.1 }), 'pinch')).toBe(2);
        expect(modifier(explain('Beedrill', 'Rattata', 'Twineedle', { attackerAbility: 'Swarm', attackerHpFraction: 0.1 }), 'pinch')).toBe(2);
    });

    it('a pinch holder at low HP gets ×2 once: the main-series ×1.5 does not stack on it', () => {
        const low = explain('Charmander', 'Rattata', 'Ember', { attackerAbility: 'Blaze', attackerHpFraction: 0.1 });
        const full = explain('Charmander', 'Rattata', 'Ember', { attackerAbility: 'Blaze', attackerHpFraction: 1 });
        expect(low.trace.middle).toBe(full.trace.middle);
        expect(beforeSpread(low)).toBeCloseTo(beforeSpread(full) * 2, 10);
    });

    it('Guts doubles a physical move while its holder has a condition, and not a special one', () => {
        expect(modifier(explain('Machop', 'Rattata', 'Karate Chop', { attackerAbility: 'Guts', attackerHasStatus: true }), 'guts')).toBe(2);
        expect(modifier(explain('Machop', 'Rattata', 'Karate Chop', { attackerAbility: 'Guts' }), 'guts')).toBeUndefined();
        expect(modifier(explain('Machop', 'Rattata', 'Swift', { attackerAbility: 'Guts', attackerHasStatus: true }), 'guts')).toBeUndefined();
    });

    it('Marvel Scale divides incoming physical damage by 1.5 while its holder has a condition ("two-thirds")', () => {
        expect(modifier(explain('Rattata', 'Milotic', 'Tackle', { defenderAbility: 'Marvel Scale', defenderHasStatus: true }), 'marvel-scale'))
            .toBeCloseTo(1 / 1.5, 12);
        expect(modifier(explain('Rattata', 'Milotic', 'Swift', { defenderAbility: 'Marvel Scale', defenderHasStatus: true }), 'marvel-scale'))
            .toBeUndefined();
    });

    it(`fog: Electric moves ×${BALANCE.fogElectricScalar}; cloudy: every move that is not Normal ×${BALANCE.cloudyNonNormalScalar}`, () => {
        expect(modifier(explain('Pikachu', 'Rattata', 'Thunder Shock', { weather: 'fog' }), 'weather')).toBe(BALANCE.fogElectricScalar);
        expect(modifier(explain('Pikachu', 'Rattata', 'Tackle', { weather: 'fog' }), 'weather')).toBeUndefined();
        expect(modifier(explain('Charmander', 'Rattata', 'Ember', { weather: 'cloudy' }), 'weather')).toBe(BALANCE.cloudyNonNormalScalar);
        expect(modifier(explain('Charmander', 'Rattata', 'Scratch', { weather: 'cloudy' }), 'weather')).toBeUndefined();
    });

    it('sun: Fire ×1.5 and Water ×0.5, inside the main-series range (Status panel "sunny")', () => {
        const clearFire = explain('Charmander', 'Rattata', 'Ember');
        const sunFire = explain('Charmander', 'Rattata', 'Ember', { weather: 'sunny' });
        expect(sunFire.trace.mainlineRange![1] / clearFire.trace.mainlineRange![1]).toBeCloseTo(1.5, 1);
        const clearWater = explain('Squirtle', 'Rattata', 'Water Gun');
        const sunWater = explain('Squirtle', 'Rattata', 'Water Gun', { weather: 'sunny' });
        expect(sunWater.trace.mainlineRange![1] / clearWater.trace.mainlineRange![1]).toBeCloseTo(0.5, 1);
        expect(modifier(sunFire, 'weather')).toBeUndefined();
    });

    it('snow changes no damage (pmd-damage.ts: EoS snow is chip and sight only)', () => {
        const clear = explain('Squirtle', 'Sneasel', 'Water Gun');
        const snow = explain('Squirtle', 'Sneasel', 'Water Gun', { weather: 'snow' });
        expect(snow.result.damageRolls).toEqual(clear.result.damageRolls);
    });

    it('Intimidate multiplies incoming physical damage by 0.8, and leaves special moves alone', () => {
        expect(modifier(explain('Rattata', 'Growlithe', 'Tackle', { defenderAbility: 'Intimidate' }), 'intimidate')).toBe(0.8);
        expect(modifier(explain('Rattata', 'Growlithe', 'Swift', { defenderAbility: 'Intimidate' }), 'intimidate')).toBeUndefined();
    });

    it('Plus / Minus scale special moves only, by the scalar the caller passes', () => {
        const scalar = BALANCE.abilities.plusMinusSpecialScalar;
        expect(modifier(explain('Plusle', 'Rattata', 'Thunder Shock', { pairSpecialScalar: scalar }), 'plus-minus')).toBe(scalar);
        expect(modifier(explain('Plusle', 'Rattata', 'Quick Attack', { pairSpecialScalar: scalar }), 'plus-minus')).toBeUndefined();
    });

    it('held stat bonuses are in the stats the formula reads, not a multiplier after it', () => {
        const rattata = createEntityStats('Rattata', LEVEL);
        const pikachu = createEntityStats('Pikachu', LEVEL);
        const plain = explain('Rattata', 'Pikachu', 'Tackle', { attackerStats: rattata, defenderStats: pikachu });
        const held = explain('Rattata', 'Pikachu', 'Tackle', {
            attackerStats: { ...rattata, atk: rattata.atk + 10 },
            defenderStats: { ...pikachu, def: pikachu.def + 5 },
        });
        expect(plain.trace.attack).toBe(rattata.atk);
        expect(plain.trace.defense).toBe(pikachu.def);
        expect(held.trace.attack).toBe(rattata.atk + 10);
        expect(held.trace.defense).toBe(pikachu.def + 5);
        expect(held.trace.modifiers).toEqual(plain.trace.modifiers);
        expect(beforeSpread(held)).toBeGreaterThan(beforeSpread(plain));
    });

    it('Helping Hand is a stage boost, not a multiplier: +1 Attack and Sp. Atk, read as the attack-stage factor', () => {
        // In steps on the 0-20 scale, EoS's count (move-support.ts).
        expect(MOVE_BOOSTS['Helping Hand']).toEqual({ atk: 1, spa: 1 });
        const stage = DEFAULT_PMD_STAT_STAGES.atk + 1;
        const helped = explain('Rattata', 'Pikachu', 'Tackle', {
            attackerStatStages: { ...DEFAULT_PMD_STAT_STAGES, atk: stage },
        });
        expect(modifier(helped, 'attack-stage')).toBe(offenseStageMultiplier(stage));
        expect(helped.trace.modifiers.map(entry => entry.id)).toEqual(['attack-stage']);
    });

    it('16 rolls from 87.5% to 112.5% of the number, each rounded down, at least 1', () => {
        const { result, trace } = explain('Pikachu', 'Rattata', 'Thunderbolt');
        const base = trace.beforeSpread!;
        expect(result.damageRolls).toHaveLength(16);
        expect(result.damageRolls).toEqual(
            Array.from({ length: 16 }, (_, i) => Math.max(1, Math.floor(base * (0.875 + (i * 0.25) / 15)))));
        const weak = explain('Caterpie', 'Steelix', 'Tackle', { attackerLevel: 1, defenderLevel: 100 });
        expect(Math.min(...weak.result.damageRolls)).toBe(1);
    });
});

describe('damage claims: Rivalry (pmd-damage.ts, pmd-ability-effects.ts, doc 30)', () => {
    const rivalry = (attackerGender: 'M' | 'F' | null | undefined, defenderGender: 'M' | 'F' | null | undefined) =>
        beforeSpread(explain('Nidoking', 'Wingull', 'Tackle', { attackerAbility: 'Rivalry', attackerGender, defenderGender }));
    const without = beforeSpread(explain('Nidoking', 'Wingull', 'Tackle', { attackerAbility: 'Sheer Force' }));

    it('is live: ×1.25 on the same gender, ×0.75 on the other, nothing when either side is genderless', () => {
        expect(rivalry('M', 'M') / without).toBeCloseTo(1.25, 1);
        expect(rivalry('M', 'F') / without).toBeCloseTo(0.75, 1);
        expect(rivalry('M', null)).toBe(without);
    });

    it('CALC DIFFERS: the damage calculator passes no genders, so the calc\'s species default (male) is a same-gender ×1.25', () => {
        const inputs: CalcInputs = {
            ...defaultInputs(),
            attacker: { species: 'Nidoking', level: LEVEL, ability: 'Rivalry', item: '', stage: 0 },
            defender: { species: 'Wingull', level: LEVEL, ability: 'Keen Eye', item: '', stage: 0 },
            move: 'Tackle',
        };
        const calculator = calculateMatchup(inputs).trace.beforeSpread!;
        expect(calculator).toBe(rivalry('M', 'M'));
        // A female Wingull in a dungeon (`genderOf`) takes ×0.75 instead.
        expect(calculator).not.toBe(rivalry('M', 'F'));
    });
});

describe('damage claims: the resolver\'s layers (combat-resolver.ts, landed-damage.ts, BALANCE)', () => {
    it('a 2–5 hit move: 2 or 3 strikes 35% each, 4 or 5 strikes 15% each, from one draw', () => {
        let draws = 0;
        const count = (r: number) => withGameplayRng(() => (draws++, r), () => rollMultihitCount([2, 5]));
        expect([0, 0.3499, 0.35, 0.6999, 0.7, 0.8499, 0.85, 0.9999].map(count)).toEqual([2, 2, 3, 3, 4, 4, 5, 5]);
        expect(draws).toBe(8);
        draws = 0;
        expect(withGameplayRng(() => (draws++, 0.5), () => rollMultihitCount(2))).toBe(2);
        expect(draws).toBe(0);
    });

    it(`burn: a hit ×${BALANCE.burnDamageScalar}, rounded down, at least 1; flat moves untouched`, () => {
        expect(landedDamage(10, { ...NO_LAYERS, burnWeakened: true }).landed).toBe(Math.floor(10 * BALANCE.burnDamageScalar));
        expect(landedDamage(1, { ...NO_LAYERS, burnWeakened: true }).landed).toBe(1);
        expect(landedDamage(10, { ...NO_LAYERS, burnWeakened: true, flat: true }).landed).toBe(10);
    });

    it('burn does not weaken a Guts holder (Guts\' description, wiki burn bullet)', () => {
        const burned = { statuses: [status('burn')] };
        const guts = strike(player('Machop', 'Guts', burned), foe('Rattata'), 'Karate Chop', 0.5);
        const noGuts = strike(player('Machop', 'No Guard', burned), foe('Rattata'), 'Karate Chop', 0.5);
        const clean = strike(player('Machop', 'No Guard'), foe('Rattata'), 'Karate Chop', 0.5);
        expect(noGuts.damage).toBe(Math.max(1, Math.floor(clean.damage * BALANCE.burnDamageScalar)));
        // Guts: its own ×2 and no burn cut.
        expect(guts.damage).toBeGreaterThan(clean.damage);
    });

    it('burn cuts a special hit too, and a Guts holder\'s special hit not at all (EoS BURN_DAMAGE_MULTIPLIER, owner 2026-12-20)', () => {
        const burned = { statuses: [status('burn')] };
        const clean = strike(player('Squirtle', 'Torrent'), foe('Rattata'), 'Water Gun', 0.5);
        const cut = strike(player('Squirtle', 'Torrent', burned), foe('Rattata'), 'Water Gun', 0.5);
        expect(cut.damage).toBe(Math.max(1, Math.floor(clean.damage * BALANCE.burnDamageScalar)));
        expect(cut.damage).toBeLessThan(clean.damage);
        // Guts doubles only physical hits, so its special hit shows the exemption bare.
        const gutsClean = strike(player('Squirtle', 'Guts'), foe('Rattata'), 'Water Gun', 0.5);
        const gutsBurned = strike(player('Squirtle', 'Guts', burned), foe('Rattata'), 'Water Gun', 0.5);
        expect(gutsBurned.damage).toBe(gutsClean.damage);
    });

    it('a Gastro Acid-suppressed Guts holder takes the burn cut like anyone (fixed: the resolver read stats.ability)', () => {
        const suppressed = { statuses: [status('burn'), status('gastroAcid')] };
        const gutsSuppressed = strike(player('Machop', 'Guts', suppressed), foe('Rattata'), 'Karate Chop', 0.5);
        const burnedPlain = strike(player('Machop', 'Pickup', { statuses: [status('burn')] }), foe('Rattata'), 'Karate Chop', 0.5);
        // No Guts ×2 (suppressed), and the burn cut lands as on anyone.
        expect(gutsSuppressed.damage).toBe(burnedPlain.damage);
    });

    it(`enemy tuning: ×0.9 / ×1.2 / ×1.5 / ×1.4 by the attacker's level, ×${BALANCE.enemyRangedPenalty} more at range, ROUNDED (doc 01 says 0.8/0.7 and round down)`, () => {
        // The retune after Explorers of Sky's move draw (docs/audit/wild-move-variance.md §8).
        expect(BALANCE.enemyDamageScalarByLevel).toEqual([
            { maxLevel: 15, scalar: 0.9 },
            { maxLevel: 35, scalar: 1.2 },
            { maxLevel: 50, scalar: 1.5 },
            // Lv 51 and up: halfway between the 0.9 it kept on 2026-12-13
            // (option B) and the sims' ×2 (owner 2026-12-20).
            { maxLevel: Infinity, scalar: 1.4 },
        ]);
        // 10 × 1.5 at Lv 40; 10 × 1.4 at Lv 60; 10 × 1.2 × 0.85 = 10.2 at Lv 20, ranged.
        expect(applyEnemyDamageTuning(10, { range: 'front-1', attackerLevel: 40 })).toBe(15);
        expect(applyEnemyDamageTuning(10, { range: 'front-1', attackerLevel: 60 })).toBe(14);
        expect(applyEnemyDamageTuning(10, { range: 'front-10', attackerLevel: 20 })).toBe(10);
        expect(BALANCE.bossDamageScalar).toBe(0.8);
        expect(applyEnemyDamageTuning(10, { range: 'front-1' })).toBe(9);
        // 5 × 0.9 × 0.85 = 3.825: rounding gives 4, rounding down would give 3.
        expect(applyEnemyDamageTuning(5, { range: 'front-10' })).toBe(4);
        expect(applyEnemyDamageTuning(1, { range: 'front-10' })).toBe(BALANCE.enemyMinDamage);
    });

    it(`a story boss ×${BALANCE.bossDamageScalar} and a raid boss ×${BALANCE.raidBossDamageScalar}, neither with the ranged penalty; the raid enrages`, () => {
        expect(applyEnemyDamageTuning(10, { range: 'front-10', isBoss: true })).toBe(Math.round(10 * BALANCE.bossDamageScalar));
        expect(applyEnemyDamageTuning(10, { range: 'front-10', isRaidBoss: true })).toBe(Math.round(10 * BALANCE.raidBossDamageScalar));
        expect(applyEnemyDamageTuning(10, { range: 'front-1', isRaidBoss: true, attackerHpFraction: 0.2 }))
            .toBe(Math.round(10 * BALANCE.raidBossDamageScalar * BALANCE.raidBossEnrageDamage));
        // The raid scalar is ABOVE the story boss's, which is 0.8, not the 0.7 its docstring says.
        expect(BALANCE.raidBossDamageScalar).toBeGreaterThan(BALANCE.bossDamageScalar);
    });

    it('the order: burn, then the enemy tuning, then the screen and the floor (rounded down, at least 1)', () => {
        const tuned = landedDamage(10, { ...NO_LAYERS, enemyTuning: { range: 'front-1' }, screenScalar: BALANCE.screenDamageScalar });
        expect(tuned.afterTuning).toBe(9);
        expect(tuned.landed).toBe(Math.floor(9 * BALANCE.screenDamageScalar));
        expect(landedDamage(1, { ...NO_LAYERS, screenScalar: BALANCE.screenDamageScalar }).landed).toBe(1);
        expect(landedDamage(10, { ...NO_LAYERS, floorScalar: 0.5, screenScalar: 0.5 }).landed).toBe(2);
        // Wide Open (Glaive Rush) doubles, in the same product as the screen.
        expect(landedDamage(10, { ...NO_LAYERS, wideOpenScalar: BALANCE.wideOpenDamageScalar }).landed).toBe(20);
        expect(landedDamage(7, { ...NO_LAYERS, screenScalar: 0.5, wideOpenScalar: 2 }).landed).toBe(7);
    });

    it('the fixed-damage and one-hit-KO families skip every layer', () => {
        expect(landedDamage(20, {
            flat: true, burnWeakened: true, enemyTuning: { range: 'front-10' }, screenScalar: 0.5, floorScalar: 0.5,
            wideOpenScalar: 2,
        }).landed).toBe(20);
    });

    it('a critical hit still meets the screen (no claim says otherwise; pinned)', () => {
        const shielded = foe('Rattata', undefined, { statuses: [status('reflect')] });
        const critical = strike(player('Pikachu'), shielded, 'Tackle', 0.01);
        expect(critical.isCritical).toBe(true);
        const open = strike(player('Pikachu'), foe('Rattata'), 'Tackle', 0.01);
        expect(critical.damage).toBe(Math.max(1, Math.floor(open.damage * BALANCE.screenDamageScalar)));
    });
});

describe('damage claims: the Status panel (describe-status.ts)', () => {
    function subject(over: Partial<StatusSubject> = {}): StatusSubject {
        const stats = createEntityStats('Pikachu', LEVEL);
        return { speciesName: 'Pikachu', stats, statuses: [], ...over };
    }

    it('its stage multipliers are the table the damage applies (doc comment: "the same table the damage calc indexes")', () => {
        const stats = createEntityStats('Pikachu', LEVEL);
        stats.statStages = { ...DEFAULT_PMD_STAT_STAGES, atk: 13 };
        const row = describeStatus({ speciesName: 'Pikachu', stats }).stages.find(entry => entry.stat === 'atk')!;
        const factor = modifier(explain('Pikachu', 'Rattata', 'Tackle', { attackerStatStages: { ...DEFAULT_PMD_STAT_STAGES, atk: 13 } }), 'attack-stage')!;
        expect(row.multiplier).toBe(Math.round(factor * 100) / 100);
    });

    it('the burn row\'s scalar is the one the burn layer applies, to two places', () => {
        const row = describeStatus(subject({ statuses: [status('burn')] })).modifiers.find(entry => entry.id === 'status.burn')!;
        const scalar = (row.effect.params as Record<string, unknown>)['scalar'];
        // EoS's 204/256 printed as the stage rows print theirs ("about x0.8").
        expect(scalar).toBe(Math.round(BALANCE.burnDamageScalar * 100) / 100);
        expect(landedDamage(256, { ...NO_LAYERS, burnWeakened: true }).landed).toBe(Math.round(BALANCE.burnDamageScalar * 256));
    });

    it('the Reflect and Light Screen rows\' scalar is the one the screen layer applies', () => {
        for (const screen of ['reflect', 'lightScreen'] as const) {
            const row = describeStatus(subject({ statuses: [status(screen)] })).modifiers.find(entry => entry.id === `status.${screen}`)!;
            const scalar = (row.effect.params as Record<string, unknown>)['scalar'];
            expect(scalar).toBe(BALANCE.screenDamageScalar);
            expect(landedDamage(100, { ...NO_LAYERS, screenScalar: scalar as number }).landed).toBe(100 * (scalar as number));
        }
    });

    it('the fog and cloudy rows\' scalars are the ones the damage applies', () => {
        for (const weather of ['fog', 'cloudy'] as const) {
            const row = describeStatus(subject(), weather).modifiers.find(entry => entry.source === 'weather')!;
            const scalar = (row.effect.params as Record<string, unknown>)['scalar'];
            const moveType = weather === 'fog' ? 'Electric' : 'Fire';
            expect(scalar).toBe(pmdWeatherScalar(weather, moveType));
        }
    });
});
