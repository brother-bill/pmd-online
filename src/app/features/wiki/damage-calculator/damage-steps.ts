import type { TypeName } from '@pkmn/data';

import { BALANCE, isMeleeRange } from '../../../shared/config/balance.config';
import { getPMDMove, type PMDDamageModifierId } from '../../../shared/lib/pokemon-data';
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

export const TYPE_KEYS: Readonly<Record<TypeName, string>> = {
    Normal: 'story.wiki.calculator.type.normal',
    Fire: 'story.wiki.calculator.type.fire',
    Water: 'story.wiki.calculator.type.water',
    Electric: 'story.wiki.calculator.type.electric',
    Grass: 'story.wiki.calculator.type.grass',
    Ice: 'story.wiki.calculator.type.ice',
    Fighting: 'story.wiki.calculator.type.fighting',
    Poison: 'story.wiki.calculator.type.poison',
    Ground: 'story.wiki.calculator.type.ground',
    Flying: 'story.wiki.calculator.type.flying',
    Psychic: 'story.wiki.calculator.type.psychic',
    Bug: 'story.wiki.calculator.type.bug',
    Rock: 'story.wiki.calculator.type.rock',
    Ghost: 'story.wiki.calculator.type.ghost',
    Dragon: 'story.wiki.calculator.type.dragon',
    Dark: 'story.wiki.calculator.type.dark',
    Steel: 'story.wiki.calculator.type.steel',
    Fairy: 'story.wiki.calculator.type.fairy',
    Stellar: 'story.wiki.calculator.type.stellar',
    '???': 'story.wiki.calculator.type.unknown',
};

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
    'marvel-scale': 'story.wiki.calculator.step.mod.marvel-scale',
    weather: 'story.wiki.calculator.step.mod.weather',
    intimidate: 'story.wiki.calculator.step.mod.intimidate',
    'plus-minus': 'story.wiki.calculator.step.mod.plus-minus',
    'attack-bonus': 'story.wiki.calculator.step.mod.attack-bonus',
    'defense-bonus': 'story.wiki.calculator.step.mod.defense-bonus',
    'move-rule': 'story.wiki.calculator.step.mod.move-rule',
};

const NO_DAMAGE_KEYS: Readonly<Record<NoDamageReason, string>> = {
    'no-effect': 'story.wiki.calculator.step.none.no-effect',
    absorbed: 'story.wiki.calculator.step.none.absorbed',
    'wonder-guard': 'story.wiki.calculator.step.none.wonder-guard',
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
        step('story.wiki.calculator.step.type', {
            type: typeTerm(trace.moveType), types: typeTerms(result.defenderTypes),
            pmd: trace.pmdTypeFactor, mainline: trace.mainlineTypeFactor,
            middle: trace.middle ?? 0, after: trace.afterType ?? 0,
        });
        for (const modifier of trace.modifiers) {
            steps.push({
                key: MODIFIER_KEYS[modifier.id],
                params: {
                    factor: modifier.factor, value: modifier.value,
                    weather: inputs.weather ? { term: WEATHER_KEYS[inputs.weather] } : '',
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
        // A fixed move into a main-series immunity: nothing else applies.
    } else {
        if (!layers.flat && layers.burnWeakened) {
            step('story.wiki.calculator.step.burn', { factor: BALANCE.burnPhysicalScalar, ...span(rolls.map(roll => roll.afterBurn)) });
        }
        const tuning = layers.flat ? null : layers.enemyTuning;
        if (tuning) {
            const after = span(rolls.map(roll => roll.afterTuning));
            if (tuning.isRaidBoss) {
                step('story.wiki.calculator.step.tuning.raid', { factor: BALANCE.raidBossDamageScalar, ...after });
            } else if (tuning.isBoss) {
                step('story.wiki.calculator.step.tuning.boss', { factor: BALANCE.bossDamageScalar, ...after });
            } else if (!isMeleeRange(getPMDMove(move).range)) {
                step('story.wiki.calculator.step.tuning.ranged', { factor: BALANCE.enemyDamageScalar, ranged: BALANCE.enemyRangedPenalty, ...after });
            } else {
                step('story.wiki.calculator.step.tuning.wild', { factor: BALANCE.enemyDamageScalar, ...after });
            }
        }
        if (layers.screenScalar !== 1) {
            step(result.category === 'Physical' ? 'story.wiki.calculator.step.reflect' : 'story.wiki.calculator.step.light-screen', {
                defender, factor: layers.screenScalar, ...span(rolls.map(roll => roll.landed)),
            });
        }
    }

    if (result.noDamage) {
        step(NO_DAMAGE_KEYS[result.noDamage], { defender, ability: inputs.defender.ability, move });
    } else if (layers.flat) {
        step('story.wiki.calculator.step.flat', { min: result.range[0], max: result.range[1] });
    }
    return steps;
}
