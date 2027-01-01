import type { TypeName } from '@pkmn/data';

import { BALANCE, enemyDamageScalarFor, isMeleeRange } from '../../../shared/config/balance.config';
import { TYPE_LABEL_KEYS } from '../../../shared/config/type-labels.config';
import { getPMDMove, type PMDDamageModifierId } from '../../../shared/lib/pokemon-data';
import { landedDamage } from '../../dungeon/lib/turn-system/landed-damage';
import type { CalcWeather, MatchupResult, NoDamageReason } from './damage-calculator';

/**
 * The calculation as a player reads it: one line per step, each a language
 * pack key and its params. Every number comes off the `MatchupResult` (the
 * engine's own trace and the resolver's layers); nothing is worked out here
 * but the ranges of the 16 rolls after each layer.
 */

/** A param the component translates first: a type, a stat or a weather name. */
export interface StepTerm {
    term: string;
}
export type StepParam = string | number | StepTerm | readonly StepTerm[];
export interface CalcStep {
    key: string;
    params: Readonly<Record<string, StepParam>>;
}

/** The shared type names (`type-labels.config.ts`), under the name this file always used. */
export const TYPE_KEYS: Readonly<Record<TypeName, string>> = TYPE_LABEL_KEYS;

/** The combat log's own stat names. */
export const STAT_KEYS = {
    atk: 'dungeon.log.stat.name.atk',
    spa: 'dungeon.log.stat.name.spAtk',
    def: 'dungeon.log.stat.name.def',
    spd: 'dungeon.log.stat.name.spDef',
} as const;

/** The dungeon HUD's own weather names. */
export const WEATHER_KEYS: Readonly<Record<Exclude<CalcWeather, ''>, string>> = {
    sunny: 'dungeon.hud.weather.sunny',
    rain: 'dungeon.hud.weather.rain',
    sandstorm: 'dungeon.hud.weather.sandstorm',
    hail: 'dungeon.hud.weather.hail',
    snow: 'dungeon.hud.weather.snow',
    cloudy: 'dungeon.hud.weather.cloudy',
    fog: 'dungeon.hud.weather.fog',
};

const MODIFIER_KEYS: Readonly<Record<PMDDamageModifierId, string>> = {
    'not-team': 'story.wiki.calculator.step.mod.not-team',
    'typeless-stab': 'story.wiki.calculator.step.mod.typeless-stab',
    pinch: 'story.wiki.calculator.step.mod.pinch',
    guts: 'story.wiki.calculator.step.mod.guts',
    'huge-power': 'story.wiki.calculator.step.mod.huge-power',
    'marvel-scale': 'story.wiki.calculator.step.mod.marvel-scale',
    'iron-fist': 'story.wiki.calculator.step.mod.iron-fist',
    reckless: 'story.wiki.calculator.step.mod.reckless',
    sniper: 'story.wiki.calculator.step.mod.sniper',
    'dry-skin': 'story.wiki.calculator.step.mod.dry-skin',
    'thick-fat': 'story.wiki.calculator.step.mod.thick-fat',
    heatproof: 'story.wiki.calculator.step.mod.heatproof',
    download: 'story.wiki.calculator.step.mod.download',
    'highest-stat': 'story.wiki.calculator.step.mod.highest-stat',
    'field-stat': 'story.wiki.calculator.step.mod.field-stat',
    weather: 'story.wiki.calculator.step.mod.weather',
    intimidate: 'story.wiki.calculator.step.mod.intimidate',
    'plus-minus': 'story.wiki.calculator.step.mod.plus-minus',
    'supreme-overlord': 'story.wiki.calculator.step.mod.supreme-overlord',
    stakeout: 'story.wiki.calculator.step.mod.stakeout',
    'team-power': 'story.wiki.calculator.step.mod.team-power',
    'friend-guard': 'story.wiki.calculator.step.mod.friend-guard',
    'type-aura': 'story.wiki.calculator.step.mod.type-aura',
    'aura-break': 'story.wiki.calculator.step.mod.aura-break',
    ruin: 'story.wiki.calculator.step.mod.ruin',
    'attack-stage': 'story.wiki.calculator.step.mod.attack-stage',
    'defense-stage': 'story.wiki.calculator.step.mod.defense-stage',
    'move-rule': 'story.wiki.calculator.step.mod.move-rule',
    'move-rank': 'story.wiki.calculator.step.mod.move-rank',
};

/**
 * The sky or terrain a modifier read (`PMDDamageModifierAbout.when`), by
 * the HUD's weather names and the log's floor condition names.
 */
const CONDITION_KEYS: Readonly<Record<string, string>> = {
    ...WEATHER_KEYS,
    electricTerrain: 'dungeon.log.weather.condition.name.electricTerrain',
    grassyTerrain: 'dungeon.log.weather.condition.name.grassyTerrain',
    mistyTerrain: 'dungeon.log.weather.condition.name.mistyTerrain',
    psychicTerrain: 'dungeon.log.weather.condition.name.psychicTerrain',
};

const NO_DAMAGE_KEYS: Readonly<Record<NoDamageReason, string>> = {
    'no-effect': 'story.wiki.calculator.step.none.no-effect',
    absorbed: 'story.wiki.calculator.step.none.absorbed',
    'wonder-guard': 'story.wiki.calculator.step.none.wonder-guard',
    'smothered-rain': 'story.wiki.calculator.step.none.smothered-rain',
    'smothered-sunny': 'story.wiki.calculator.step.none.smothered-sunny',
};

const typeTerm = (type: string): StepTerm => ({ term: TYPE_KEYS[type as TypeName] ?? TYPE_KEYS['???'] });
const typeTerms = (types: readonly string[]): StepTerm[] => types.map(typeTerm);

/** Lowest and highest of a list. */
const span = (values: readonly number[]) => ({ min: Math.min(...values), max: Math.max(...values) });

/** The lines of a matchup, in the order the game works them out. */
export function damageSteps(result: MatchupResult): CalcStep[] {
    const { inputs, trace, rolls, layers } = result;
    const attacker = inputs.attacker.species;
    const defender = inputs.defender.species;
    const move = inputs.move;
    const steps: CalcStep[] = [];
    const step = (key: string, params: Record<string, StepParam> = {}) => steps.push({ key, params });

    if (result.strikes) {
        step('story.wiki.calculator.step.strikes', { move, min: result.strikes[0], max: result.strikes[1] });
    }

    if (trace.path === 'fixed') {
        step('story.wiki.calculator.step.fixed', { move, damage: trace.fixedDamage ?? 0 });
    } else {
        // Heavy Metal and Light Metal: the weight a weight-keyed move read.
        for (const weight of trace.weights ?? []) {
            step('story.wiki.calculator.step.weight', {
                pokemon: weight.side === 'attacker' ? attacker : defender,
                ability: weight.abilities.join(' + '), factor: weight.factor, kg: weight.kg,
            });
        }
        // Refrigerate, Aerilate, Pixilate: the type the move hits with.
        if (trace.typeConversion) {
            step('story.wiki.calculator.step.type-conversion', {
                attacker, move, ability: trace.typeConversion.ability,
                from: typeTerm(trace.typeConversion.from), to: typeTerm(trace.typeConversion.to),
            });
        }
        step('story.wiki.calculator.step.power', { move, power: trace.power ?? 0 });
        step('story.wiki.calculator.step.stats', {
            attacker, defender,
            attackStat: { term: STAT_KEYS[trace.attackStat ?? 'atk'] },
            attack: trace.attack ?? 0,
            defenseStat: { term: STAT_KEYS[trace.defenseStat ?? 'def'] },
            defense: trace.defense ?? 0,
        });
        step('story.wiki.calculator.step.level', { level: trace.level, term: trace.levelTerm ?? 0 });
        step('story.wiki.calculator.step.base', {
            term: trace.levelTerm ?? 0, power: trace.power ?? 0,
            attack: trace.attack ?? 0, defense: trace.defense ?? 0, base: trace.baseDamage ?? 0,
        });
        if (trace.stab > 1) {
            step('story.wiki.calculator.step.stab', { move, type: typeTerm(trace.moveType), attacker, factor: trace.stab });
        } else {
            step('story.wiki.calculator.step.no-stab', { move, type: typeTerm(trace.moveType), attacker, types: typeTerms(result.attackerTypes) });
        }
        if (inputs.critical) step('story.wiki.calculator.step.critical');
        const [low, high] = trace.mainlineRange ?? [0, 0];
        step('story.wiki.calculator.step.mainline', { factor: trace.mainlineTypeFactor, min: low, max: high });
        step('story.wiki.calculator.step.middle', { middle: trace.middle ?? 0 });
        step(trace.immunityHalved ? 'story.wiki.calculator.step.type-halved' : 'story.wiki.calculator.step.type', {
            type: typeTerm(trace.moveType), types: typeTerms(result.defenderTypes),
            pmd: trace.pmdTypeFactor, mainline: trace.mainlineTypeFactor,
            middle: trace.middle ?? 0, after: trace.afterType ?? 0,
        });
        for (const modifier of trace.modifiers) {
            // Protosynthesis, Quark Drive, Orichalcum Pulse, Hadron Engine:
            // whose ability, which stat, and the sky or terrain that switched
            // it on. The damage auras (#6486, part 20): the ability, whose
            // side it helped or whose stat a Ruin lowered.
            const about = modifier.about;
            steps.push({
                key: MODIFIER_KEYS[modifier.id],
                params: {
                    factor: modifier.factor, value: modifier.value,
                    weather: inputs.weather ? { term: WEATHER_KEYS[inputs.weather] } : '',
                    ...(about ? { ability: about.ability } : {}),
                    ...(about?.side ? { pokemon: about.side === 'attacker' ? attacker : defender } : {}),
                    ...(about?.stat ? { stat: { term: STAT_KEYS[about.stat] } } : {}),
                    ...(about?.when ? { condition: { term: CONDITION_KEYS[about.when] ?? about.when } } : {}),
                },
            });
        }
        const before = trace.beforeSpread ?? 0;
        step('story.wiki.calculator.step.spread', {
            base: before, low: before * 0.875, high: before * 1.125,
            ...span(rolls.map(roll => roll.roll)),
        });
    }

    if (trace.path === 'fixed' && trace.pmdTypeFactor === 0) {
        // A fixed move that does nothing: a Ground move into Levitate, or a
        // one-hit KO into a main-series immune matchup. Nothing else applies.
    } else {
        if (!layers.flat && layers.burnWeakened) {
            // EoS's own fraction (204/256) beside the two-place factor the
            // step prints, so the rounded rolls can be checked by hand.
            step('story.wiki.calculator.step.burn', {
                numerator: Math.round(BALANCE.burnDamageScalar * 256),
                factor: BALANCE.burnDamageScalar,
                ...span(rolls.map(roll => roll.afterBurn)),
            });
        }
        const tuning = layers.flat ? null : layers.enemyTuning;
        if (tuning) {
            const after = span(rolls.map(roll => roll.afterTuning));
            if (tuning.isRaidBoss) {
                step('story.wiki.calculator.step.tuning.raid', { factor: BALANCE.raidBossDamageScalar, ...after });
            } else if (tuning.isBoss) {
                step('story.wiki.calculator.step.tuning.boss', { factor: BALANCE.bossDamageScalar, ...after });
            } else if (!isMeleeRange(getPMDMove(move).range)) {
                step('story.wiki.calculator.step.tuning.ranged', { factor: enemyDamageScalarFor(inputs.attacker.level), ranged: BALANCE.enemyRangedPenalty, ...after });
            } else {
                step('story.wiki.calculator.step.tuning.wild', { factor: enemyDamageScalarFor(inputs.attacker.level), ...after });
            }
        }
        // The screen, Wide Open and Giant Toppler are one product, floored
        // once (`landedDamage`): each line shows the hit without the ones
        // after it, and the last one the hit that lands.
        if (layers.screenScalar !== 1) {
            const screened = rolls.map(roll => landedDamage(roll.roll, { ...layers, wideOpenScalar: 1, iqDealtScalar: 1 }).landed);
            step(result.category === 'Physical' ? 'story.wiki.calculator.step.reflect' : 'story.wiki.calculator.step.light-screen', {
                defender, factor: layers.screenScalar, ...span(screened),
            });
        }
        if (!layers.flat && layers.wideOpenScalar !== 1) {
            step('story.wiki.calculator.step.wide-open', {
                defender, factor: layers.wideOpenScalar,
                ...span(rolls.map(roll => landedDamage(roll.roll, { ...layers, iqDealtScalar: 1 }).landed)),
            });
        }
        const giant = layers.flat ? 1 : (layers.iqDealtScalar ?? 1);
        if (giant !== 1) {
            step('story.wiki.calculator.step.giant-toppler', {
                attacker, defender, factor: giant, ...span(rolls.map(roll => roll.landed)),
            });
        }
    }

    if (result.noDamage) {
        step(NO_DAMAGE_KEYS[result.noDamage], { defender, ability: inputs.defender.ability, move });
    } else if (layers.flat) {
        step('story.wiki.calculator.step.flat', { min: result.range[0], max: result.range[1] });
    }
    // Parental Bond: the second strike, on the same rolls.
    if (result.secondStrike) {
        step('story.wiki.calculator.step.second-strike', {
            attacker, move, ability: result.secondStrike.ability, factor: result.secondStrike.scale,
            min: result.secondStrike.range[0], max: result.secondStrike.range[1],
        });
    }
    return steps;
}
