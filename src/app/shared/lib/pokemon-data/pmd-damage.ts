import type { TypeName } from '@pkmn/data';
// The data-free entry: the main `@smogon/calc` entry `require`s its own
// bundled species/move/item tables (CommonJS, so esbuild keeps all of them)
// only to resolve a generation NUMBER. Every call here passes our own
// `pmdGenerations` generation instead, which the main entry hands straight
// through to these same classes. The `.js` is load-bearing: the package has
// no `exports` map, so plain Node ESM (the `scripts/` generators that reach
// this file, e.g. `validate:evolution-edges`) resolves a deep path only by
// its real filename, while the bundler and tsc accept either spelling.
import { calculate, Pokemon, Move, Field } from '@smogon/calc/dist/adaptable.js';
import type { Result } from '@smogon/calc/dist/adaptable.js';
// The calculator's own steps, read back for `explainPMDDamage`'s trace only:
// the same modules `calculate` runs (gen 9 dispatches to gen789), never a
// copy of their arithmetic.
import {
    calculateAttackSMSSSV, calculateBasePowerSMSSSV, calculateDefenseSMSSSV,
} from '@smogon/calc/dist/mechanics/gen789.js';
import { getBaseDamage, getStabMod } from '@smogon/calc/dist/mechanics/util.js';

import { BALANCE } from '../../config/balance.config';

import type { PMDBattleStats, PMDDamageContext, PMDDamageResult, PMDMove, PMDStatStages } from './pmd-types';
import { defenseStageMultiplier, offenseStageMultiplier } from './pmd-types';
import { isHalvedImmunity, pmdCompositeEffectiveness, PMD_NOT_EFFECTIVE, PMD_NEUTRAL } from './pmd-type-effectiveness';
import { pmdGenerations as gens } from './pmd-generations';
import { dexMove, getPMDMove } from './pmd-move-adapter';
import { formeMoveType } from './battle-formes';
import { resolveMovePower } from './pmd-move-power';
import { clampMoveRank, moveRankStep, rankedPower } from './move-ranks';
import { PMD_MOVE_OVERRIDES, PMD_VARIABLE_DAMAGE } from './pmd-move-overrides';
import { conditionIsTheTurnSystems } from './move-rules/conditional';
import { splitsRampagePower } from './move-rules/multi-hit';
import {
    abilityWeightScalar,
    convertedMoveType,
    convertsMoveType,
    firstMechanicOf,
    fieldStatBoost,
    getPMDAbilityMechanic,
    getPMDAbilityMechanics,
    highestStatBoost,
    type HitStat,
} from './pmd-ability-effects';

/**
 * The rankable moves whose power `@smogon/calc` works out from the move's
 * NAME and never reads from its base power (Stored Power's boosts, Dragon
 * Energy's HP, Triple Kick's hit count, Water Shuriken's forme, Tera
 * Blast's Tera type). A move rank (doc 87 §3.1) cannot reach them through
 * the power, so it scales their damage by the same step instead.
 * `pmd-damage-move-rank.spec.ts` sweeps every rankable move and fails on
 * one missing here, or one here that no longer needs it.
 */
export const CALC_OWN_POWER: ReadonlySet<string> = new Set([
    'dragonenergy',
    'powertrip',
    'storedpower',
    'terablast',
    'tripleaxel',
    'triplekick',
    'watershuriken',
]);

/**
 * Calculate PMD-style damage using @smogon/calc as the base engine.
 *
 * Strategy:
 * 1. Use @smogon/calc to compute mainline damage (handles abilities, items, weather, etc.)
 * 2. Adjust the result with PMD-specific modifiers:
 *    - Replace mainline type effectiveness with PMD multipliers (1.4x/0.7x)
 *    - Apply PMD damage variance (+/-12.5% instead of 85-100%)
 *    - Apply non-team penalty if applicable
 *
 * This preserves all the complex ability/item/move interactions from @smogon/calc
 * while giving PMD-flavored damage numbers.
 * A main-series immunity the PMD chart halves (Tackle into a Gastly, Earthquake
 * into a Pidgey) is real half damage: the calc rolls with that defender slot
 * swapped for a type the move hits neutrally, and the PMD loop then applies
 * the chart's ×0.5 (the resolver's "It had little effect" line,
 * `isLittleEffect`). Types never grant an immunity (owner 2026-12-10), so
 * every main-series ×0 pairing takes that path, Ghost into a Normal type and
 * Electric into a Ground type included. A 0 `typeEffectiveness` is never the
 * chart's: both callers still deal 0 for one (the combat resolver's "It
 * doesn't affect…", the wiki's damage calculator).
 */
export function calculatePMDDamage(
    attackerName: string,
    defenderName: string,
    moveName: string,
    context: Partial<PMDDamageContext> = {},
    genNum = 9,
): PMDDamageResult {
    return computePMDDamage(attackerName, defenderName, moveName, context, genNum, null);
}

/** A PMD multiplier the formula applied after the type swap, by name. */
export type PMDDamageModifierId =
    | 'not-team' | 'typeless-stab' | 'pinch' | 'guts' | 'marvel-scale'
    | 'huge-power' | 'iron-fist' | 'reckless' | 'sniper' | 'dry-skin' | 'thick-fat'
    | 'heatproof' | 'download' | 'highest-stat' | 'field-stat'
    | 'weather' | 'intimidate' | 'plus-minus' | 'supreme-overlord' | 'stakeout'
    | 'team-power' | 'friend-guard' | 'type-aura' | 'aura-break' | 'ruin'
    | 'attack-stage' | 'defense-stage'
    | 'move-rule' | 'move-rank';

/**
 * The numbers one `calculatePMDDamage` call worked with, in the order it
 * used them: what the wiki's damage calculator shows a player step by step.
 * Recorded by the same code that computes the damage (never recomputed
 * beside it), so the explanation cannot drift from the hit.
 */
export interface PMDDamageTrace {
    /** `formula`: the power formula below. `fixed`: a fixed-damage or one-hit-KO move. */
    path: 'formula' | 'fixed';
    /** The type this use hit with, which STAB and both type charts read. */
    moveType: string;
    /**
     * An ability that converted the move's type this use (Refrigerate's Ice
     * for a Normal move, `convertMoveType`): `moveType` is already the
     * converted one, and `power` carries the calc's fifth more.
     */
    typeConversion?: { ability: string; from: string; to: string };
    /**
     * A body whose abilities changed the weight a weight-keyed move read this
     * use (Heavy Metal, Light Metal): which, their factor together, and its
     * weight as read, in kg.
     */
    weights?: { side: 'attacker' | 'defender'; abilities: string[]; factor: number; kg: number }[];
    category: 'Physical' | 'Special' | 'Status';
    /** The attacker's level, the formula's first input. */
    level: number;
    /** `⌊2 × level ÷ 5⌋ + 2`, the first factor of the main-series base damage. */
    levelTerm?: number;
    /** The move's power for this use, as the main-series calculator read it. */
    power?: number;
    /**
     * Which stat attacked and which defended, and their values: the bodies'
     * live stats (`attackerStats` / `defenderStats`: vitamins, a held item,
     * IQ skills already in them), with the calc's abilities and items on
     * top. Stat stages are NOT in these: they are the
     * `attack-stage` / `defense-stage` modifiers, on EoS's offensive table
     * and its mirror (`offenseStageMultiplier`, `defenseStageMultiplier`).
     */
    attackStat?: 'atk' | 'spa' | 'def';
    attack?: number;
    defenseStat?: 'def' | 'spd';
    defense?: number;
    /** `getBaseDamage(level, power, attack, defense)`, before any modifier. */
    baseDamage?: number;
    /** The same-type bonus inside the main-series range (1 when none). */
    stab: number;
    /** The main-series calculator's range: random 85–100%, STAB, type, crit, weather and abilities in it. */
    mainlineRange?: readonly [number, number];
    /** The middle of that range, where PMD's adjustments start. */
    middle?: number;
    mainlineTypeFactor: number;
    pmdTypeFactor: number;
    /**
     * A main-series immunity the PMD chart halves: the main-series range was
     * rolled with that slot neutral (so `mainlineTypeFactor` counts it as ×1),
     * and `pmdTypeFactor` carries its ×0.5.
     */
    immunityHalved?: boolean;
    /** `middle × PMD factor ÷ main-series factor`. */
    afterType?: number;
    /**
     * Every other PMD multiplier that was not ×1, with the running value
     * after it. `about` says whose ability it was, for a step that names one
     * (`highest-stat`: Protosynthesis or Quark Drive, the stat it raised, and
     * the sky or terrain that switched it on; `team-power`, `friend-guard`,
     * `type-aura`, `aura-break`, `ruin`: the ability, and for a Ruin the stat
     * it lowered and whose).
     */
    modifiers: { id: PMDDamageModifierId; factor: number; value: number; about?: PMDDamageModifierAbout }[];
    /** The number the 16 rolls spread around. */
    beforeSpread?: number;
    /** A fixed-damage move's number, before its STAB and type (Magnitude only). */
    fixedDamage?: number;
}

/** Whose ability a traced modifier was, and what it read (`PMDDamageTrace.modifiers`). */
export interface PMDDamageModifierAbout {
    ability: string;
    /** The side of the hit the step is about: the stat's owner, or the one a teammate's ability helped. */
    side?: 'attacker' | 'defender';
    /** The stat the step changed (`highest-stat`, `field-stat`, `ruin`). */
    stat?: Exclude<HitStat, 'spe'>;
    /** The store's token for the sky or terrain it read ('sunny', 'electricTerrain'): `highest-stat` and `field-stat`. */
    when?: string;
}

export interface PMDDamageExplanation {
    result: PMDDamageResult;
    trace: PMDDamageTrace;
}

/**
 * `calculatePMDDamage`, plus the trace of how it got there. The same code
 * path: the result is the one `calculatePMDDamage` returns for these inputs.
 */
export function explainPMDDamage(
    attackerName: string,
    defenderName: string,
    moveName: string,
    context: Partial<PMDDamageContext> = {},
    genNum = 9,
): PMDDamageExplanation {
    const trace: PMDDamageTrace = {
        path: 'formula', moveType: 'Normal', category: 'Physical', level: 0,
        stab: 1, mainlineTypeFactor: 1, pmdTypeFactor: 1, modifiers: [],
    };
    const result = computePMDDamage(attackerName, defenderName, moveName, context, genNum, trace);
    return { result, trace };
}

function computePMDDamage(
    attackerName: string,
    defenderName: string,
    moveName: string,
    context: Partial<PMDDamageContext>,
    genNum: number,
    trace: PMDDamageTrace | null,
): PMDDamageResult {
    const gen = gens.get(genNum);

    // Gender is Rivalry's, and it is handed to the CALC rather than applied
    // here on purpose. @smogon/calc's gen-9 mechanics really do implement
    // Rivalry (`attacker.hasAbility('Rivalry') && !gender.includes('N')`) —
    // the trap is that a Pokemon built without one inherits the SPECIES'
    // default gender, so a Rivalry holder was already collecting a silent
    // ×1.25 off two made-up genders. An explicit PMD modifier on top of that
    // would have doubled it; supplying the real genders instead makes the
    // calc's own rule correct and keeps this the single application.
    // 'N' is a real answer (Magnemite, the birds) and switches it off, which
    // is exactly what the mainline rule says.
    const calcGender = (g: 'M' | 'F' | null | undefined) => (g === undefined ? undefined : (g ?? 'N'));
    // The adaptable entry brands ability and item names. Ours are the same
    // display names the main entry took as plain strings; the calc looks
    // them up by id either way.
    const calcAbility = (name: string | undefined) => name as Pokemon['ability'];
    const calcItem = (name: string | undefined) => name as Pokemon['item'];

    // Both of a body's abilities work at once (Explorers of Sky), but the
    // calc's Pokemon holds one: it gets the one the calc itself applies, and
    // every ability this file applies by hand is read off the whole list.
    const attackerAbilities = abilityList(context.attackerAbilities, context.attackerAbility);
    const defenderAbilities = abilityList(context.defenderAbilities, context.defenderAbility);
    const attackerHas = (id: string) => attackerAbilities.some(a => normalizeAbility(a) === id);
    const defenderHas = (id: string) => defenderAbilities.some(a => normalizeAbility(a) === id);

    // Both sides roll with the stats the bodies really have (owner
    // 2026-12-07), or, with no body, the ones the game would build for that
    // species and level (`BALANCE.statIv`, never the calc's IV 31).
    const attacker = new BodyPokemon(gen, attackerName, {
        level: context.attackerLevel ?? 50,
        ability: calcAbility(calcAbilityFor(attackerAbilities, 'attacker', context.attackerAbilities, context.attackerAbility)),
        item: calcItem(context.attackerItem),
        gender: calcGender(context.attackerGender),
        ivs: PMD_IVS,
        evs: PMD_EVS,
    }, context.attackerStats, context.attackerRetyped);

    // Grounded (Smack Down, doc 83 §3.11) holds the defender down as Gravity
    // does, for this body alone. The calc's own Levitate check only knows
    // Gravity, so a held-down holder's Levitate is kept from it.
    const heldDown = context.defenderGrounded === true && !context.gravity;
    const defenderCalcAbilities = heldDown
        ? defenderAbilities.filter(a => normalizeAbility(a) !== 'levitate')
        : defenderAbilities;
    const defender = new BodyPokemon(gen, defenderName, {
        level: context.defenderLevel ?? context.attackerLevel ?? 50,
        ability: calcAbility(calcAbilityFor(defenderCalcAbilities, 'defender', context.defenderAbilities, context.defenderAbility)),
        item: calcItem(context.defenderItem),
        gender: calcGender(context.defenderGender),
        ivs: PMD_IVS,
        evs: PMD_EVS,
    }, context.defenderStats, context.defenderRetyped);

    // Real HP flows into the engine so ITS HP-dependent abilities behave
    // (Defeatist halves when hurt; Multiscale halves only at actual full
    // HP instead of always). Pinch-ability users are the exception: their
    // boost is PMD-authoritative below (2x under 25%) — giving the engine
    // their real HP would stack its mainline 1.5x-under-1/3 on top.
    const attackerIsPinch = attackerAbilities.some(a => PINCH_ABILITY_TYPES[normalizeAbility(a)] !== undefined);
    if (!attackerIsPinch && context.attackerHpFraction != null) {
        attacker.originalCurHP = scaledCurHP(attacker.maxHP(), context.attackerHpFraction);
    }
    if (context.defenderHpFraction != null) {
        defender.originalCurHP = scaledCurHP(defender.maxHP(), context.defenderHpFraction);
    }

    const adapted = getPMDMove(moveName, genNum);
    // Heavy Metal and Light Metal (#6486, part 14): the weight a
    // weight-keyed rule reads is the body's as its abilities make it.
    const attackerWeight = attacker.species.weightkg * abilityWeightScalar(attackerAbilities);
    const defenderWeight = defender.species.weightkg * abilityWeightScalar(defenderAbilities);
    // The live body's types when the caller has them (an explosion halves on
    // Fire), else the species'.
    const old = context.oldMoveTypes === true;
    // Revelation Dance's type is the attacker's first, so its types are asked
    // for the same way; a typeless body (`TYPELESS`) has none to give.
    const ownTypes = (attacker.types as TypeName[]).filter(type => type !== TYPELESS);
    const resolved = resolveMovePower(
        adapted,
        {
            ...context,
            defenderTypes: context.defenderTypes ?? [...defender.types],
            ...(old ? {} : { attackerTypes: context.attackerTypes ?? ownTypes }),
        },
        defenderWeight,
        attackerWeight,
    );
    const rule = PMD_MOVE_OVERRIDES[adapted.id]?.damageRule;
    // A move rank (doc 87 §3.1) scales the power this use resolved to, its
    // rule's for a variable move and each hit's for a multi-hit one, rounded
    // to a whole number. Rank 1 (and every move that does not rank) leaves
    // `power` the very number it was, so nothing below changes for it.
    const rank = clampMoveRank(context.moveRank);
    const rankStep = rank > 1 ? moveRankStep(adapted.id, rank) : null;
    // The few moves whose power the calc works out by name never see this
    // power; their rank is a factor on the damage instead (step 6 below).
    const calcOwnPower = CALC_OWN_POWER.has(adapted.id);
    const power = rankStep && !calcOwnPower && resolved.power !== undefined
        ? rankedPower(resolved.power, rankStep)
        : resolved.power;
    // A move with no rule is the calc's own (its name-keyed rules, Facade's
    // doubling among them, still apply), so it is handed only the power: a
    // rank's, or a damaging move's hand `pmdPower` (Fury Cutter's 20 a
    // strike, pmd-move-overrides.ts), or a rampage's share of its power
    // (`rampageStrikePower`, doc 83 §3.1). A Status row's `pmdPower: 0`
    // (Uproar, Future Sight) is the move card's, never the calc's.
    const handPower = adapted.category !== 'Status'
        && (PMD_MOVE_OVERRIDES[adapted.id]?.pmdPower !== undefined || splitsRampagePower(adapted.id));
    const powerOnly = !rule && power !== undefined && (power !== resolved.power || handPower);
    // The strikes asked for replace the dex's `multihit` in the overrides,
    // never only the calc's `hits` option: the calc ignores that option for a
    // move that always strikes the same number of times, and rolled all of
    // Double Kick's strikes into the one the dungeon asked for (2026-12-25,
    // doc 83 §3.1). `clone()` keeps the overrides too.
    const strikes = context.hitsOverride !== undefined ? { multihit: context.hitsOverride } : {};
    // The type this use strikes as, before an ability converts it: the
    // caller's answer (`strikeMoveType`), else what this call can settle
    // itself, by the same rules (the wiki's calculator names two species and
    // a sky). Undefined is the dex's own type.
    const settledType = old
        ? resolved.type ?? (rule && power !== undefined ? undefined : context.moveType)
        : context.moveType
          ?? (attackerHas('normalize') && !context.typeless ? 'Normal' : undefined)
          ?? resolved.type
          ?? formeMoveType(attackerName, undefined, adapted.id);
    // A move the calc's generation does not list (Cut) is handed the dex's row
    // and this game's numbers: with no data of its own the calc rolled it at
    // power 0, and every hit dealt 1. An old bout keeps that 1.
    const row = old || gen.moves.get(moveName) ? undefined : unlistedMoveRow(adapted, genNum);
    // Steel Roller, Poltergeist, Synchronoise and Sky Drop: the calc deals 0
    // where its own reading of their condition is not met. The turn system
    // fails such a use before any damage is asked for (`failsOnTarget`,
    // `castFails`), so here the move loses the name the calc asks by.
    const turnSystemsCondition = !old && conditionIsTheTurnSystems(adapted.id);
    const move = new StrikeMove(gen, moveName, {
        // A renamed override prevents Smogon's name-based variable-power
        // switch from replacing EoS power with the mainline rule. Store it in
        // overrides too: calculate() clones the Move before using it.
        ...(rule && power !== undefined ? {
            overrides: {
                ...row,
                name: RESOLVED_MOVE_NAME,
                basePower: power,
                category: adapted.category,
                // This use's type, which every type-keyed step below (STAB,
                // the PMD chart) then reads.
                ...(settledType ? { type: settledType } : {}),
                ...strikes,
            },
        } : row || turnSystemsCondition || settledType || powerOnly || context.hitsOverride !== undefined ? {
            overrides: {
                ...row,
                ...(turnSystemsCondition ? { name: RESOLVED_MOVE_NAME } : {}),
                ...(settledType ? { type: settledType } : {}),
                ...(powerOnly ? { basePower: power } : {}),
                ...strikes,
            },
        } : {}),
        isCrit: context.isCritical ?? false,
    });
    if (trace) traceWeights(trace, rule, attackerAbilities, defenderAbilities, attackerWeight, defenderWeight);

    // Refrigerate, Aerilate, Pixilate (#6486, part 14): the type this use
    // hits with, by the turn engine's own rule (`convertedMoveType`), so
    // every type step below reads the converted type. The calc converts
    // the move by itself and adds the fifth of power, so it is handed the
    // converting ability exactly when the rule converts: first, so a
    // partner ability cannot take its one slot, and never for a move the
    // rule leaves alone (one whose type comes from something else, which
    // the calc would convert under this file's rename, or the typeless
    // regular attack's borrowed Tackle). Normalize, which the engine reads
    // first, wins over a conversion.
    const typeConversion = context.typeless || attackerHas('normalize')
        ? undefined
        : convertedMoveType(attackerAbilities, adapted.id, move.type, old);
    const typeThisUse = (typeConversion?.type ?? move.type) as TypeName;
    // One type for the roll and the chart: the calculator works a few moves'
    // types out again by their name (Raging Bull, Terrain Pulse, Weather
    // Ball), without the floor or the body this use was settled with.
    if (!old) move.strikeAs(typeThisUse);
    const converts = (name: string): boolean => convertsMoveType(name, old);
    if (attackerAbilities.some(converts)) {
        const calcList = typeConversion
            ? [typeConversion.ability, ...attackerAbilities.filter(name => name !== typeConversion.ability)]
            : attackerAbilities.filter(name => !converts(name));
        attacker.ability = calcAbility(calcAbilityFor(calcList, 'attacker', context.attackerAbilities, context.attackerAbility));
    }
    if (trace && typeConversion?.stronger) trace.typeConversion = { ability: typeConversion.ability, from: move.type, to: typeConversion.type };

    // Typeless (the PMD regular attack): neutralize the DEFENDER's types
    // before the base roll rather than dividing the type factor out
    // afterwards. A mainline immunity — Tackle into a Ghost — makes
    // @smogon/calc return a flat 0, and no ratio recovers a 0. Retyping the
    // defender to something the move hits for exactly 1× gives a clean
    // neutral base instead. (The constructor ignores a `types` option, and
    // `calculate` clones from the species record, so `retype` writes both.
    // STAB is NOT fixable this way — see below.) EVERY slot is swapped: a
    // one-type list lost to the clone's merge by index, which kept a dual
    // type's second slot, so a Sableye (Dark/Ghost) still took 1.
    if (context.typeless) {
        const neutral = neutralDefenderType(t => moveSlotFactor(gen, move, t, false));
        retype(defender, () => neutral);
    }

    // Scrappy: Normal and Fighting reach Ghosts. Same substitution trick as
    // typeless above, and for the same reason — the Ghost immunity makes
    // @smogon/calc return a flat 0, and NO ratio applied afterwards recovers
    // a 0 (the roll floor would hand back 1 damage and call it a hit). Only
    // the Ghost slot is swapped, so a Gengar's Poison still resists Fighting.
    // Handing "Scrappy" to the calc by name would not help either way: the
    // PMD effectiveness loop below re-reads the type chart from scratch.
    //
    // Exposed (Foresight, Odor Sleuth) is the same rule from the other side:
    // an Exposed Ghost can be hit by Normal and Fighting moves (EoS). The
    // fixed-damage branches below read these same retyped `types`, which is
    // what lets Seismic Toss, Return and Frustration reach one too.
    if (
        !context.typeless &&
        (attackerHas('scrappy') || context.defenderExposed === true) &&
        (typeThisUse === 'Normal' || typeThisUse === 'Fighting')
    ) {
        const neutral = neutralDefenderType(t => moveSlotFactor(gen, move, t, false));
        retype(defender, t => (t === 'Ghost' ? neutral : t));
    }
    // The bag's `typeMatchupUp` items (doc 88 §8 EX-6c), the same swap for
    // the pair each names: Normal and Fighting into Ghost, or Psychic into
    // Dark, which EoS's Miracle Eye reads as neutral too.
    if (!context.typeless) {
        for (const { moveTypes, targetType } of context.attackerMatchups ?? []) {
            if (!moveTypes.includes(typeThisUse) || !defender.types.includes(targetType as TypeName)) continue;
            const neutral = neutralDefenderType(t => moveSlotFactor(gen, move, t, false));
            retype(defender, t => (t === targetType ? neutral : t));
        }
    }

    // The store's weather tokens are lowercase app words; @smogon/calc
    // matches its Weather union CASE-SENSITIVELY ('Sun' | 'Rain' | 'Sand' |
    // 'Hail'). The old `as any` passthrough meant weather NEVER modified
    // damage — sunny/rain floors and Sunny Day/Rain Dance were cosmetic.
    // fog and cloudy have no mainline counterpart at all; their EoS
    // modifiers are applied by hand below (doc 17). Snow is deliberately
    // NOT mapped to the calc's gen-9 'Snow' either: EoS snow modifies no
    // damage (it is the chip + visibility sky), while mainline Snow hands
    // every Ice defender +50% Def — a buff nothing in this game asked for.
    const SMOGON_WEATHER: Record<string, 'Sun' | 'Rain' | 'Sand' | 'Hail'> = {
        sunny: 'Sun',
        rain: 'Rain',
        sandstorm: 'Sand',
        hail: 'Hail',
    };
    const field = new Field({
        weather: context.weather ? SMOGON_WEATHER[context.weather] : undefined,
        // Gravity and Wonder Room (dungeon moves 2/2): the calc's own rules
        // ground the defender and trade its defenses. Gravity's half of the
        // type chart is the effectiveness loop below.
        ...(context.gravity ? { isGravity: true } : {}),
        ...(context.wonderRoom ? { isWonderRoom: true } : {}),
    });

    // Fixed damage bypasses the power formula, variance, crit and stat/ability
    // multipliers. Magnitude and Psywave alone apply their documented
    // type/STAB modifiers (EoS).
    // Levitate: an ABILITY's immunity, which is the only kind a type match-up
    // leaves (owner 2026-12-10: types never grant one). A Ground move does
    // nothing to its holder, whichever path the damage takes, unless Gravity
    // holds it down. Mold Breaker reaches it because the resolver suppresses
    // the target's abilities for the strike, so none arrive here. Reported as
    // a 0 effectiveness, the resolver's "It doesn't affect…".
    const levitating = !context.typeless && !context.gravity && !heldDown && typeThisUse === 'Ground' && defenderHas('levitate');

    // The fixed family (Seismic Toss, Night Shade, Sonic Boom, Super Fang …)
    // reads no type at all, as in Explorers of Sky: Seismic Toss hits a
    // Ghost in full (owner 2026-12-06, #5647). The one-hit-KO family applies
    // no multiplier either, but fails outright on a main-series immune
    // matchup (Fissure into a Flying type, Horn Drill into a Ghost), as EoS's
    // `DoMoveOhko` does; a damaging move is only halved there. Reported as a
    // 0 effectiveness, the resolver's "It doesn't affect…". Levitate stops
    // both families' Ground members (Fissure).
    if (resolved.fixedDamage !== undefined && (resolved.fixedImmunityOnly || resolved.fixedIgnoresType)) {
        const immune = levitating || (!!resolved.fixedImmunityOnly && !context.typeless && defender.types.some(type =>
            (gen.types.get(typeThisUse)?.effectiveness?.[type] ?? 1) === 0));
        const damage = immune ? 0 : resolved.fixedDamage;
        const factor = immune ? 0 : 1;
        if (trace) {
            Object.assign(trace, {
                path: 'fixed', moveType: typeThisUse, category: move.category, level: attacker.level,
                fixedDamage: resolved.fixedDamage, stab: 1,
                mainlineTypeFactor: factor, pmdTypeFactor: factor,
            });
        }
        return {
            damage: [damage, damage],
            damageRolls: Array.from({ length: 16 }, () => damage),
            typeEffectiveness: factor,
            isCritical: false,
            isSTAB: false,
            description: buildDescription(attacker.name, defender.name, adapted.name,
                damage, damage, immune ? 'immune' : '', false, false),
        };
    }
    if (resolved.fixedDamage !== undefined) {
        let effectiveness = 1;
        const stab = !!resolved.fixedTypeModifiers && !context.typeless &&
            attacker.types.includes(typeThisUse);
        if (resolved.fixedTypeModifiers && !context.typeless) {
            effectiveness = levitating ? 0 : pmdCompositeEffectiveness(
                defender.types.map(type => gen.types.get(typeThisUse)?.effectiveness?.[type] ?? 1),
                context.iqSkills?.includes('Erratic Player') ?? false);
        }
        const damage = Math.max(1, Math.floor(resolved.fixedDamage * effectiveness *
            (stab ? STANDARD_STAB : 1)));
        if (trace) {
            Object.assign(trace, {
                path: 'fixed', moveType: typeThisUse, category: move.category, level: attacker.level,
                fixedDamage: resolved.fixedDamage, stab: stab ? STANDARD_STAB : 1, pmdTypeFactor: effectiveness,
            });
        }
        return {
            damage: [damage, damage],
            damageRolls: Array.from({ length: 16 }, () => damage),
            typeEffectiveness: effectiveness,
            isCritical: false,
            isSTAB: stab,
            description: buildDescription(attacker.name, defender.name, adapted.name,
                damage, damage, getEffectivenessLabel(effectiveness), stab, false),
        };
    }

    // The types the PMD chart reads (after the typeless and Scrappy/Exposed
    // swaps above), kept before the swap below.
    const attackType = typeThisUse;
    const chartTypes = [...defender.types] as TypeName[];
    const hasErratic = context.iqSkills?.includes('Erratic Player') ?? false;
    // Each slot's main-series factor under the move's OWN rule, the one the
    // calc applies (Flying Press, Freeze-Dry, Thousand Arrows, Gravity), so
    // the ratio below swaps exactly what the calc rolled for the chart's.
    const chartFactor = (defType: TypeName): number =>
        moveSlotFactor(gen, move, defType, context.gravity === true || heldDown, typeThisUse);
    // Delta Stream's strong winds (#6486, part 16): a Flying slot the move
    // would hit super effectively is hit as a neutral one, in the calc's
    // roll (swapped below, as a halved immunity is) and on the PMD chart.
    const windSheltered = (defType: TypeName): boolean =>
        context.strongWinds === true && defType === 'Flying' && chartFactor(defType) > 1;
    const mainlineFactor = (defType: TypeName): number => (windSheltered(defType) ? 1 : chartFactor(defType));

    // A main-series immunity the PMD chart halves (Normal into a Ghost,
    // Ground into a Flying type): the same substitution as Scrappy above, so
    // the calc rolls that slot neutral instead of returning a flat 0 no ratio
    // can recover, and the PMD loop below applies the chart's ×0.5 from
    // `chartTypes`. Every main-series immunity is one (types never grant an
    // immunity, owner 2026-12-10). Thousand Arrows' Flying slot is swapped
    // too: the calc lifts its 0 for the WHOLE hit (a Moltres would take ×1,
    // not the Fire slot's ×2), where the move's rule is that one slot at ×1.
    const halvedSlots = chartTypes.map(t => isHalvedImmunity(mainlineFactor(t)));
    const immunityHalved = halvedSlots.some(Boolean);
    // A Grounded defender's Flying slot is swapped the same way: the calc
    // sees no Gravity, so it would return its 0 for the whole hit.
    const neutralSlots = chartTypes.map((t, i) =>
        halvedSlots[i] || (move.named('Thousand Arrows') && t === 'Flying') ||
        (heldDown && t === 'Flying' && typeThisUse === 'Ground') || windSheltered(t));
    if (neutralSlots.some(Boolean)) {
        const neutral = neutralDefenderType(chartFactor);
        retype(defender, (t, i) => (neutralSlots[i] ? neutral : t));
    }

    // Get base calculation from @smogon/calc
    const result = calculate(gen, attacker, defender, move, field);
    if (trace) traceMainline(trace, gen, result, context.isCritical ?? false, typeConversion?.stronger === true);

    // Extract the mainline damage range
    const [minDmg, maxDmg] = result.range();

    // Calculate the midpoint for applying PMD adjustments
    const midDamage = (minDmg + maxDmg) / 2;

    // --- Apply PMD-specific adjustments ---

    // 1. Compute type effectiveness ratio: PMD vs mainline. The main-series
    // factor is the one the calc applied: ×1 for a slot it rolled neutral
    // above. Each slot goes through the chart under the move's own rule, so
    // Freeze-Dry into a Water type is the chart's super effective (1.4), not
    // the main-series ×2 left on top of the chart's resist.
    const slotFactors = chartTypes.map(mainlineFactor);
    // A third type (Forest's Curse, Trick-or-Treat: doc 98) is the chart's
    // alone: the calc never rolled it, so there is nothing of it to undo.
    const mainlineTypeEff = slotFactors
        .slice(0, CALC_TYPE_SLOTS)
        .reduce((total, eff, i) => total * (neutralSlots[i] ? 1 : eff), 1);
    const pmdTypeEff = pmdCompositeEffectiveness(slotFactors, hasErratic);

    // Replace mainline type effectiveness. The calc rolled every halved slot
    // neutral, so the main-series factor here is never 0.
    const typeAdjustment = mainlineTypeEff > 0 ? pmdTypeEff / mainlineTypeEff : pmdTypeEff;
    const adjustedDamage = midDamage * typeAdjustment;
    if (trace) {
        Object.assign(trace, {
            mainlineRange: [minDmg, maxDmg], middle: midDamage,
            mainlineTypeFactor: mainlineTypeEff, pmdTypeFactor: pmdTypeEff, afterType: adjustedDamage,
            ...(immunityHalved ? { immunityHalved: true } : {}),
        });
    }
    // Each multiplier below that is not ×1 is named in the trace with the
    // running value after it. Called AFTER the multiplication it names.
    const traced = (id: PMDDamageModifierId, factor: number, about?: PMDDamageModifierAbout): void => {
        if (trace && factor !== 1) trace.modifiers.push({ id, factor, value: penalizedDamage, ...(about ? { about } : {}) });
    };

    // 2. Apply non-team penalty (Y divisor)
    const isTeamMember = context.isTeamMember ?? true;
    const teamPenalty = isTeamMember ? 1.0 : 340 / 256;
    let penalizedDamage = adjustedDamage / teamPenalty;
    traced('not-team', 1 / teamPenalty);

    // 2b. Typeless: undo the STAB the calc already applied. It reads STAB off
    // the ORIGINAL species types (`hasOriginalType`), which the instance-level
    // `types` override above cannot reach — and retyping `species` would
    // mutate the shared dex entry for every other lookup. Dividing it back out
    // is exact: STAB is a flat 1.5, or 2 under Adaptability.
    if (context.typeless && attacker.hasOriginalType(move.type)) {
        const undone = attackerHas('adaptability') ? ADAPTABILITY_STAB : STANDARD_STAB;
        penalizedDamage /= undone;
        traced('typeless-stab', 1 / undone);
    }

    // 3. PMD pinch abilities: below 25% HP, matching-type moves deal DOUBLE
    // damage (PMD rule — mainline is 1.5x below 1/3, which @smogon/calc
    // can't apply because a pinch holder's attacker is built without its
    // real HP, above; this explicit modifier is the single source of the
    // pinch behavior).
    if (
        attackerAbilities.some(a => PINCH_ABILITY_TYPES[normalizeAbility(a)] === attackType) &&
        (context.attackerHpFraction ?? 1) < PINCH_HP_FRACTION
    ) {
        penalizedDamage *= PINCH_MULTIPLIER;
        traced('pinch', PINCH_MULTIPLIER);
    }

    // 4. Status-gated abilities, PMD semantics. PMD statuses never reach
    // @smogon/calc (its Guts/Marvel Scale key off mainline status codes we
    // don't set), so these are the single application — no stacking.
    const isPhysical = move.category === 'Physical';
    if (
        isPhysical &&
        context.attackerHasStatus &&
        attackerHas('guts')
    ) {
        penalizedDamage *= GUTS_MULTIPLIER;
        traced('guts', GUTS_MULTIPLIER);
    }
    // Huge Power and Pure Power, Explorers of Sky's rule (`CalcDamage`):
    // a physical hit's Attack ×1.5 when the 33-in-100 roll lands, which the
    // resolver draws (`powerAbilityFired`). Not the calc's main-series ×2 on
    // every hit, which is why the calc never holds either (`APPLIED_HERE`).
    if (
        isPhysical &&
        context.powerAbilityFired === true &&
        (attackerHas('hugepower') || attackerHas('purepower'))
    ) {
        penalizedDamage *= ABILITY_TUNING.hugePowerScalar;
        traced('huge-power', ABILITY_TUNING.hugePowerScalar);
    }
    if (
        isPhysical &&
        context.defenderHasStatus &&
        defenderHas('marvelscale')
    ) {
        penalizedDamage /= MARVEL_SCALE_DEF_MULTIPLIER;
        traced('marvel-scale', 1 / MARVEL_SCALE_DEF_MULTIPLIER);
    }

    // 4a. Explorers of Sky's numbers for four abilities the calc also knows,
    // which is why the calc never holds them (`APPLIED_HERE`): Iron Fist and
    // Reckless are ×1.5 (the calc's ×1.2), Sniper makes a crit ×2 in all
    // (the calc's crit is ×1.5, so this is the rest of the way), and Dry
    // Skin takes Fire at ×1.5 (the calc's ×1.25). Its Water half is the
    // resolver's type absorb.
    if (!context.typeless) {
        if (attackerHas('ironfist') && move.flags.punch) {
            penalizedDamage *= ABILITY_TUNING.ironFistScalar;
            traced('iron-fist', ABILITY_TUNING.ironFistScalar);
        }
        if (attackerHas('reckless') && (move.recoil || move.hasCrashDamage)) {
            penalizedDamage *= ABILITY_TUNING.recklessScalar;
            traced('reckless', ABILITY_TUNING.recklessScalar);
        }
        if (defenderHas('dryskin') && attackType === 'Fire') {
            penalizedDamage *= ABILITY_TUNING.drySkinFireScalar;
            traced('dry-skin', ABILITY_TUNING.drySkinFireScalar);
        }
        // Thick Fat is applied here only so the calc's one ability slot is
        // free: Marill's line holds Thick Fat AND Huge Power, and the calc,
        // given the first, never applied the second (ability audit,
        // 2026-12-07). Same number as the calc's own rule.
        if (defenderHas('thickfat') && (attackType === 'Fire' || attackType === 'Ice')) {
            penalizedDamage *= ABILITY_TUNING.thickFatScalar;
            traced('thick-fat', ABILITY_TUNING.thickFatScalar);
        }
        // Heatproof likewise: Bronzor's line holds Levitate AND Heatproof,
        // both on the hits it takes, and the calc, given Levitate, never
        // halved a Fire hit (ability audit, #6486). The calc's own number.
        if (defenderHas('heatproof') && attackType === 'Fire') {
            penalizedDamage *= ABILITY_TUNING.heatproofFireScalar;
            traced('heatproof', ABILITY_TUNING.heatproofFireScalar);
        }
    }
    // Download, the calc's own rule by hand for the same reason: Porygon-Z
    // holds Adaptability AND Download, both on its own attacks, and the
    // calc, given Adaptability, never raised a thing (ability audit, #6486).
    // A stat, not a type, so a typeless swing gets it too.
    if (attackerHas('download') && downloadReaches(move, defender, context.wonderRoom ?? false)) {
        penalizedDamage *= ABILITY_TUNING.downloadScalar;
        traced('download', ABILITY_TUNING.downloadScalar);
    }
    if (attackerHas('sniper') && (context.isCritical ?? false)) {
        const sniper = ABILITY_TUNING.sniperCritScalar / CALC_CRIT_SCALAR;
        penalizedDamage *= sniper;
        traced('sniper', sniper);
    }

    // 4a'. Protosynthesis and Quark Drive (#6486, part 15): in sun, or on
    // Electric Terrain, a body's highest stat is ×1.3, so the hit it strikes
    // with that stat, or takes on it, is scaled by the stat's factor. Read
    // off the sky and the terrain the context carries, which the calc's own
    // rule never sees (`APPLIED_HERE`). Foul Play strikes with the target's
    // Attack, so neither side's raise reaches it. Speed is the turn
    // system's (`abilityHighestStatSpeed`).
    if (move.category === 'Physical' || move.category === 'Special') {
        const attackKey: Exclude<HitStat, 'spe'> = move.named('Body Press') ? 'def' : move.category === 'Special' ? 'spa' : 'atk';
        const defenseKey: Exclude<HitStat, 'spe'> = move.overrideDefensiveStat === 'def' || move.category === 'Physical' ? 'def' : 'spd';
        const raised = highestStatBoost(attackerAbilities, context.weather, context.terrain, fiveStats(attacker, context.attackerStats));
        if (raised?.stat === attackKey && !move.named('Foul Play')) {
            penalizedDamage *= raised.scalar;
            traced('highest-stat', raised.scalar, { side: 'attacker', ability: raised.ability, stat: attackKey, when: raised.when });
        }
        const guarded = highestStatBoost(defenderAbilities, context.weather, context.terrain, fiveStats(defender, context.defenderStats));
        if (guarded?.stat === defenseKey) {
            penalizedDamage /= guarded.scalar;
            traced('highest-stat', 1 / guarded.scalar, { side: 'defender', ability: guarded.ability, stat: defenseKey, when: guarded.when });
        }
    }

    // 4a''. Orichalcum Pulse and Hadron Engine (#6486, part 16): in sun the
    // holder's Attack, on Electric Terrain its Special Attack, is a third
    // higher, so the hit it strikes with that stat is too. Off the sky and
    // terrain the context carries, which the calc is never handed a terrain
    // for (`APPLIED_HERE`). Foul Play strikes with the target's Attack and
    // Body Press with the user's Defense, so neither is raised.
    if (move.category === 'Physical' || move.category === 'Special') {
        const raised = fieldStatBoost(attackerAbilities, context.weather, context.terrain);
        const strikesWith = move.category === 'Special' ? 'spa' : 'atk';
        if (raised?.stat === strikesWith && !move.named('Foul Play') && !move.named('Body Press')) {
            penalizedDamage *= raised.scalar;
            traced('field-stat', raised.scalar, { side: 'attacker', ability: raised.ability, stat: raised.stat, when: raised.when });
        }
    }

    // 4b. EoS-only weather (doc 17). `@smogon/calc` has no Field for these,
    // so this is their single application — and they are typed on the MOVE,
    // not the attacker, so a Normal-type firing Thunderbolt in fog is still
    // halved. Fog: Electric moves ×0.5. Cloudy: everything that is not
    // Normal ×0.75.
    const weatherScalar = pmdWeatherScalar(context.weather, attackType);
    penalizedDamage *= weatherScalar;
    traced('weather', weatherScalar);

    // 5. PMD Intimidate is a flat defender-side physical reduction (NOT the
    // mainline on-entry Attack drop — which @smogon/calc, being a single-
    // turn calculator, never applies at all). Guard Dog's hits are not cut
    // (#6486, part 12: its "immune to Intimidate", read against this flat
    // cut, since there is no drop here for it to turn away).
    const intimidateImmune = attackerAbilities.some(name =>
        getPMDAbilityMechanics(name).some(mechanic => mechanic.kind === 'intimidateImmunity'),
    );
    if (isPhysical && defenderHas('intimidate') && !intimidateImmune) {
        penalizedDamage *= INTIMIDATE_PHYS_MULTIPLIER;
        traced('intimidate', INTIMIDATE_PHYS_MULTIPLIER);
    }

    // (Rivalry is NOT here. It is applied by @smogon/calc, off the real
    // genders threaded into the two Pokemon above — see the note there.)

    // 5b. Plus / Minus: special moves deal `pairSpecialScalar` times their
    // damage while the pair is together on the floor. Special moves only — it is a Sp. Atk boost, not
    // a damage one — and the caller has already decided whether the partner
    // is really there (the calc cannot see a second Pokémon at all).
    if (move.category === 'Special') {
        penalizedDamage *= context.pairSpecialScalar ?? 1;
        traced('plus-minus', context.pairSpecialScalar ?? 1);
    }

    // 5b'. Supreme Overlord (#6486, part 9): a tenth more for each Pokémon
    // on the attacker's side that has fainted on this floor, up to five
    // (the row's `step` and `max`). The count is a question about the floor,
    // which the calc cannot ask, so the caller passes it
    // (`attackerFaintedTeammates`); the calc never holds the ability
    // (`APPLIED_HERE`), whose own rule reads a count it is never given.
    const fallen = context.attackerFaintedTeammates ?? 0;
    if (fallen > 0) {
        for (const name of attackerAbilities) {
            const power = getPMDAbilityMechanic(name);
            if (power?.kind !== 'faintedTeamPower') continue;
            const overlord = 1 + power.step * Math.min(power.max, fallen);
            penalizedDamage *= overlord;
            traced('supreme-overlord', overlord);
            break;
        }
    }

    // 5b''. Stakeout (#6486, part 14): the holder's hit on a target that
    // arrived where it stands this turn, a question about the board the
    // caller answers (`defenderArrivedThisTurn`). The calc never holds it
    // (`APPLIED_HERE`), whose own rule reads a switch-in it never sees.
    if (context.defenderArrivedThisTurn === true) {
        for (const name of attackerAbilities) {
            const fresh = getPMDAbilityMechanic(name);
            if (fresh?.kind !== 'freshTargetPower') continue;
            penalizedDamage *= fresh.scalar;
            traced('stakeout', fresh.scalar);
            break;
        }
    }

    // 5b'''. The damage auras (#6486, part 20): abilities of OTHER bodies
    // near the hit, a question about the board the caller answers
    // (`attackerTeamAbilities`, `defenderTeamAbilities`, `fieldAbilities`).
    // The calc never holds one (`APPLIED_HERE`): its Ruin and aura rules read
    // only the two sides, and it has no teammates at all.
    if (move.category === 'Physical' || move.category === 'Special') {
        applyDamageAuras({
            context, move, attackType, attackerAbilities, defenderAbilities,
            scale: factor => { penalizedDamage *= factor; },
            traced,
        });
    }

    // 5c. Stat stages, on Explorers of Sky's offensive table: the attacking
    // stage read straight (`offenseStageMultiplier`: +10 is ×1.85, −10 ×0.5)
    // and the defending stage read from the other end
    // (`defenseStageMultiplier`: −10 lets a hit through at ×1.85, +10
    // halves it), the same numbers the status panel and the wiki show. So
    // the most stages can do to one hit, a +10 attacker into a −10
    // defender, is ×3.4 (EoS's own formula gives ×2.4–3.9 on the match-ups
    // measured, more only where the defending stat dwarfs the attacking
    // one), where the table before 2026-12-07 gave ×9 (×2.25 ÷ 0.25).
    // The calc is built with NO boosts, so its mainline table (+6 is ×4)
    // never touches the damage; the two stages are folded in here as a
    // ratio instead, which scales the damage by exactly the table's factor.
    if (move.category === 'Physical' || move.category === 'Special') {
        const stageFactors = pmdStageFactors(context, resolved, move, attackerHas('unaware'), defenderHas('unaware'));
        penalizedDamage *= stageFactors.attack;
        traced('attack-stage', stageFactors.attack);
        penalizedDamage /= stageFactors.defense;
        traced('defense-stage', 1 / stageFactors.defense);
    }

    // (Vitamins, held items, IQ stat skills and the rest are not a step
    // here: they are in the live stats the calc already rolled with,
    // `BodyPokemon`, so each counts once.)

    // 6. The move's own rule (`resolved.scalar`), then the 16 rolls with
    // +/-12.5% variance.
    if (resolved.scalar !== 1) {
        penalizedDamage *= resolved.scalar;
        traced('move-rule', resolved.scalar);
    }
    // A rank on a move whose power the calc works out by name (above): the
    // rank's power scale, on the damage the calc gave.
    if (rankStep && calcOwnPower && rankStep.powerScale !== 1) {
        penalizedDamage *= rankStep.powerScale;
        traced('move-rank', rankStep.powerScale);
    }
    if (trace) trace.beforeSpread = penalizedDamage;
    const rolls = generatePMDRolls(penalizedDamage);
    const pmdMin = Math.max(1, Math.floor(rolls[0]));
    const pmdMax = Math.max(1, Math.floor(rolls[rolls.length - 1]));

    // Determine STAB (a typeless swing never earns it, whatever the attacker is)
    const attackerTypes = attacker.types as TypeName[];
    const isSTAB = !context.typeless && attackerTypes.includes(attackType);

    // Build description
    const effLabel = getEffectivenessLabel(levitating ? 0 : pmdTypeEff);
    const description = buildDescription(
        attacker.name,
        defender.name,
        adapted.name,
        pmdMin,
        pmdMax,
        effLabel,
        isSTAB,
        context.isCritical ?? false,
    );

    return {
        damage: [pmdMin, pmdMax],
        damageRolls: rolls.map(r => Math.max(1, Math.floor(r))),
        typeEffectiveness: levitating ? 0 : pmdTypeEff,
        isCritical: context.isCritical ?? false,
        isSTAB,
        description,
    };
}

/** What `applyDamageAuras` reads, and how it changes the running damage. */
interface DamageAuraStep {
    context: Partial<PMDDamageContext>;
    move: Move;
    /** The type this use hits with (`typeThisUse`). */
    attackType: TypeName;
    attackerAbilities: readonly string[];
    defenderAbilities: readonly string[];
    /** Multiply the running damage by `factor`. */
    scale(factor: number): void;
    traced(id: PMDDamageModifierId, factor: number, about?: PMDDamageModifierAbout): void;
}

/**
 * Battery, Power Spot, Friend Guard, Dark Aura, Fairy Aura, Aura Break and
 * the Ruin four (#6486, part 20), each a step on a damaging hit:
 *   - Battery and Power Spot: the first `teamPower` among the attacker's
 *     nearby teammates' abilities that powers this hit (Battery a special
 *     move only). Two do not stack.
 *   - Friend Guard: the first `teamDamageScalar` among the defender's.
 *   - The auras: the first `typeAura` of the move's type held by either side
 *     or a body in reach, at the aura's factor, or Aura Break's when one is
 *     in reach. A typeless swing has no type for one to read.
 *   - The Ruins: the stat the hit strikes with (Body Press: the user's
 *     Defense; Foul Play: the target's Attack) and the one it strikes, each
 *     by the first `ruin` of that stat in reach whose ability its owner does
 *     not hold. A lowered stat to strike with scales the hit by the Ruin's
 *     factor, a lowered stat struck divides it.
 */
function applyDamageAuras(step: DamageAuraStep): void {
    const { context, move, attackType, attackerAbilities, defenderAbilities } = step;
    const special = move.category === 'Special';
    const power = firstMechanicOf(context.attackerTeamAbilities ?? [], 'teamPower', m => !m.special || special);
    if (power) {
        step.scale(power.mechanic.scalar);
        step.traced('team-power', power.mechanic.scalar, { ability: power.ability, side: 'attacker' });
    }
    const guard = firstMechanicOf(context.defenderTeamAbilities ?? [], 'teamDamageScalar');
    if (guard) {
        step.scale(guard.mechanic.scalar);
        step.traced('friend-guard', guard.mechanic.scalar, { ability: guard.ability, side: 'defender' });
    }

    const inReach = [...attackerAbilities, ...defenderAbilities, ...(context.fieldAbilities ?? [])];
    if (!context.typeless) {
        const aura = firstMechanicOf(inReach, 'typeAura', m => m.type === attackType);
        if (aura) {
            const broken = firstMechanicOf(inReach, 'auraBreak');
            const factor = broken ? broken.mechanic.scalar : aura.mechanic.scalar;
            step.scale(factor);
            step.traced(broken ? 'aura-break' : 'type-aura', factor, { ability: aura.ability });
        }
    }

    const foulPlay = move.named('Foul Play');
    const attackStat: Exclude<HitStat, 'spe'> = move.named('Body Press') ? 'def' : special ? 'spa' : 'atk';
    const defenseStat: Exclude<HitStat, 'spe'> = move.overrideDefensiveStat === 'def' || move.category === 'Physical' ? 'def' : 'spd';
    const ruinOn = (stat: Exclude<HitStat, 'spe'>, owner: readonly string[]) =>
        firstMechanicOf(inReach, 'ruin', (m, ability) => m.stat === stat && !owner.includes(ability));
    const attackOwner = foulPlay ? 'defender' : 'attacker';
    const lowered = ruinOn(attackStat, foulPlay ? defenderAbilities : attackerAbilities);
    if (lowered) {
        step.scale(lowered.mechanic.scalar);
        step.traced('ruin', lowered.mechanic.scalar, { ability: lowered.ability, side: attackOwner, stat: attackStat });
    }
    const weakened = ruinOn(defenseStat, defenderAbilities);
    if (weakened) {
        step.scale(1 / weakened.mechanic.scalar);
        step.traced('ruin', 1 / weakened.mechanic.scalar, { ability: weakened.ability, side: 'defender', stat: defenseStat });
    }
}

/**
 * Heavy Metal and Light Metal in the trace: the weight each body's ability
 * changed, for a move whose rule reads it (`target-weight` the target's
 * alone, `weight-ratio` both). Nothing for any other move.
 */
function traceWeights(
    trace: PMDDamageTrace,
    rule: string | undefined,
    attackerAbilities: readonly string[],
    defenderAbilities: readonly string[],
    attackerKg: number,
    defenderKg: number,
): void {
    if (rule !== 'target-weight' && rule !== 'weight-ratio') return;
    const sides: { side: 'attacker' | 'defender'; abilities: readonly string[]; kg: number }[] = [
        { side: 'defender', abilities: defenderAbilities, kg: defenderKg },
    ];
    if (rule === 'weight-ratio') sides.unshift({ side: 'attacker', abilities: attackerAbilities, kg: attackerKg });
    const weights: NonNullable<PMDDamageTrace['weights']> = [];
    for (const { side, abilities, kg } of sides) {
        const changers = abilities.filter(ability => abilityWeightScalar([ability]) !== 1);
        if (changers.length > 0) weights.push({ side, abilities: changers, factor: abilityWeightScalar(changers), kg });
    }
    if (weights.length > 0) trace.weights = weights;
}

/**
 * The main-series half of the trace: the move's power, the two stats and the
 * base damage, read off the calculator's own functions over the very
 * Pokémon, move and field clones its `calculate` just used (`Result` keeps
 * them). The desc they write to is a scratch one: nothing here reaches the
 * damage, which is already computed.
 */
function traceMainline(
    trace: PMDDamageTrace,
    gen: Result['gen'],
    result: Result,
    isCritical: boolean,
    /** The calc converted the move's type by ability, which adds its fifth of power. */
    typeConverted: boolean,
): void {
    const { attacker, defender, move, field } = result;
    const desc = { attackerName: attacker.name, defenderName: defender.name, moveName: move.name };
    const power = calculateBasePowerSMSSSV(gen, attacker, defender, move, field, typeConverted, desc);
    const attack = calculateAttackSMSSSV(gen, attacker, defender, move, field, desc, isCritical);
    const defense = calculateDefenseSMSSSV(gen, attacker, defender, move, field, desc, isCritical);
    Object.assign(trace, {
        path: 'formula',
        moveType: move.type,
        category: move.category,
        level: attacker.level,
        // getBaseDamage's first factor, named so a player can follow it.
        levelTerm: Math.floor((2 * attacker.level) / 5 + 2),
        power,
        attackStat: move.named('Body Press') ? 'def' : move.category === 'Special' ? 'spa' : 'atk',
        attack,
        defenseStat: move.overrideDefensiveStat === 'def' || move.category === 'Physical' ? 'def' : 'spd',
        defense,
        baseDamage: getBaseDamage(attacker.level, power, attack, defense),
        stab: getStabMod(attacker, move, desc) / 4096,
    } satisfies Partial<PMDDamageTrace>);
}

/**
 * The 18 canon types, in dex order — the search space for the typeless
 * substitutions below. Deliberately a literal rather than an iteration over
 * `gen.types`: that also yields '???' and 'Stellar', which are not valid
 * defending types and whose effectiveness tables are empty.
 */
const CANON_TYPES: readonly TypeName[] = [
    'Normal', 'Fighting', 'Flying', 'Poison', 'Ground', 'Rock',
    'Bug', 'Ghost', 'Steel', 'Fire', 'Water', 'Grass',
    'Electric', 'Psychic', 'Ice', 'Dragon', 'Dark', 'Fairy',
];

/**
 * A defending type the move hits for exactly 1× under its own rule (`factor`,
 * `moveSlotFactor`) — the typeless base. Under the rule, not the type alone:
 * Flying Press's Fighting-neutral Fighting is ×2 once Flying's factor is
 * multiplied in, so a slot swapped to it would leak a super-effective roll.
 */
function neutralDefenderType(factor: (defType: TypeName) => number): TypeName {
    return CANON_TYPES.find(t => factor(t) === 1) ?? 'Normal';
}

/**
 * One defending slot's main-series factor for `move`, by the move's own rule
 * as @smogon/calc's `getMoveEffectiveness` applies it: Flying Press multiplies
 * Flying's factor into Fighting's, Freeze-Dry is ×2 into a Water type, and
 * Thousand Arrows (or any Ground move under Gravity) reaches a Flying type at
 * ×1. Every other move is its type's row of the chart. Read by name off the
 * calc's own `Move`, so a renamed override (`PMD resolved move`) loses the
 * rule here exactly when the calc does.
 */
function moveSlotFactor(
    gen: { types: { get(name: string): { effectiveness?: Record<string, number> } | undefined } },
    move: Move,
    defType: TypeName,
    gravity: boolean,
    /** The type this use hits with, when an ability converted it (`convertMoveType`). */
    type: TypeName = move.type,
): number {
    const chart = (of: string): number => gen.types.get(of)?.effectiveness?.[defType] ?? 1;
    if (defType === 'Flying' && type === 'Ground' && (gravity || move.named('Thousand Arrows'))) return 1;
    if (defType === 'Water' && move.named('Freeze-Dry')) return 2;
    if (move.named('Flying Press')) return chart('Fighting') * chart('Flying');
    return chart(type);
}

/**
 * The two EoS skies with no mainline equivalent (doc 17). Returns the
 * multiplier to apply to a move of `moveType` under `weather` — exactly 1
 * for every other weather, so the goldens are bit-identical.
 */
export function pmdWeatherScalar(
    weather: string | null | undefined,
    moveType: TypeName | string,
): number {
    if (weather === 'fog') return moveType === 'Electric' ? BALANCE.fogElectricScalar : 1;
    if (weather === 'cloudy') return moveType === 'Normal' ? 1 : BALANCE.cloudyNonNormalScalar;
    return 1;
}

const ABILITY_TUNING = BALANCE.abilities;
/** The calc's critical-hit multiplier (gen 6 on), which Sniper's total is measured against. */
const CALC_CRIT_SCALAR = 1.5;

/** STAB multipliers the calc bakes in, for the typeless path to divide back out. */
const STANDARD_STAB = 1.5;
const ADAPTABILITY_STAB = 2;

/** PMD pinch abilities: <25% HP doubles matching-type move damage. */
const PINCH_ABILITY_TYPES: Record<string, TypeName> = {
    torrent: 'Water',
    blaze: 'Fire',
    overgrow: 'Grass',
    swarm: 'Bug',
};
const PINCH_HP_FRACTION = 0.25;
const PINCH_MULTIPLIER = 2;
/** Guts: a statused attacker's physical damage is DOUBLED. */
const GUTS_MULTIPLIER = 2;
/** Marvel Scale: a statused defender's Defense is 50% higher. */
const MARVEL_SCALE_DEF_MULTIPLIER = 1.5;
/** Intimidate: physical attackers deal 80% damage to the holder. */
const INTIMIDATE_PHYS_MULTIPLIER = 0.8;

function normalizeAbility(ability?: string): string {
    return (ability ?? '').toLowerCase().replace(/[^a-z]/g, '');
}

/** Every stat at `BALANCE.statIv` / `statEv`, as `createEntityStats` builds a body. */
const PMD_IVS = {
    hp: BALANCE.statIv, atk: BALANCE.statIv, def: BALANCE.statIv,
    spa: BALANCE.statIv, spd: BALANCE.statIv, spe: BALANCE.statIv,
};
const PMD_EVS = {
    hp: BALANCE.statEv, atk: BALANCE.statEv, def: BALANCE.statEv,
    spa: BALANCE.statEv, spd: BALANCE.statEv, spe: BALANCE.statEv,
};

/**
 * The calc's Pokemon with a body's live battle stats in place of the ones
 * it works out from species, level, IVs and EVs. `calculate` CLONES both
 * sides before it reads a stat (and clones the attacker again for a second
 * strike), and the library's clone rebuilds every stat from scratch, so the
 * override is kept on the instance and laid back on in `clone` too: a
 * Pokemon whose `rawStats` were merely written would hit with its species'
 * numbers again (`pmd-damage-live-stats.spec.ts` proves it reaches the
 * roll). HP and Speed stay the species' (HP only ever reaches the calc as a
 * fraction; Speed is the turn system's, `attackerFaster`).
 *
 * Everything the calc does with a stat then reads the live one: Body Press
 * the user's Defense, Foul Play the target's Attack, Wonder Room swapping
 * the two defenses on its clone, Download comparing them, a critical hit
 * reading the stat itself.
 *
 * Its types are the body's too when a state (doc 98) or a bag item (doc 88
 * §8 EX-6g) changed them (`retyped`). The library's clone merges the species
 * record by index, so a shorter list would get the species' second type
 * back: `clone` lays them again.
 */
class BodyPokemon extends Pokemon {
    constructor(
        gen: ConstructorParameters<typeof Pokemon>[0],
        name: string,
        options: ConstructorParameters<typeof Pokemon>[2],
        private readonly live?: PMDBattleStats,
        retyped?: readonly TypeName[],
    ) {
        super(gen, name, options);
        layLiveStats(this, live);
        if (retyped) layTypes(this, retyped);
    }

    override clone(): BodyPokemon {
        const copy = Object.setPrototypeOf(super.clone(), BodyPokemon.prototype) as BodyPokemon;
        (copy as unknown as { live?: PMDBattleStats }).live = this.live;
        layLiveStats(copy, this.live);
        layTypes(copy, this.types);
        return copy;
    }
}

/** What a move is called in the calc when none of the calc's own rules for its name may run. */
const RESOLVED_MOVE_NAME = 'PMD resolved move' as Move['name'];

/** Every field the calc's `Move` copies off its generation's row, but the four `unlistedMoveRow` takes from the game's. */
const CALC_MOVE_FIELDS = [
    'id', 'flags', 'multihit', 'multiaccuracy', 'self', 'secondaries', 'target', 'recoil', 'hasCrashDamage',
    'mindBlownRecoil', 'struggleRecoil', 'willCrit', 'drain', 'priority', 'ignoreDefensive', 'overrideOffensiveStat',
    'overrideDefensiveStat', 'overrideOffensivePokemon', 'overrideDefensivePokemon', 'breaksProtect',
] as const;

/**
 * The row the calc is handed for a move its generation does not list: the
 * dex's fields, with the power, category and type this game gives the move.
 * A name no game has is the Tackle `getPMDMove` makes of it.
 */
export function unlistedMoveRow(move: PMDMove, genNum = 9): NonNullable<Move['overrides']> {
    const dex = dexMove(move.name, genNum) as unknown as Record<string, unknown> | undefined;
    const fields = CALC_MOVE_FIELDS.flatMap(field => (dex?.[field] == null ? [] : [[field, dex[field]]]));
    return {
        flags: {},
        ...Object.fromEntries(fields),
        name: move.name as Move['name'],
        basePower: move.basePower,
        category: move.category,
        type: move.type,
    };
}

/**
 * The calc's `Move` held to one type. `calculate` clones the move it is given
 * and writes over its type the one it works out from the move's NAME, without
 * the floor or the body this use was settled with: Raging Bull was rolled as
 * the breed's and read on the chart as Normal. After `strikeAs`, that write
 * lands as the type this use strikes as, whatever it says. Until it, the move
 * reads as its type before an ability converts it, which the calc asks to add
 * a conversion's fifth of power. Never told (an old Colosseum bout, a move the
 * calc has no type for), it is the calc's own move.
 */
class StrikeMove extends Move {
    private settled?: TypeName;

    strikeAs(type: TypeName | undefined): void {
        if (type === undefined) return;
        this.settled = type;
        let now = this.type;
        Object.defineProperty(this, 'type', { configurable: true, enumerable: true, get: () => now, set: () => { now = type; } });
    }

    override clone(): StrikeMove {
        const copy = Object.setPrototypeOf(super.clone(), StrikeMove.prototype) as StrikeMove;
        copy.strikeAs(this.settled);
        return copy;
    }
}

/**
 * A body's five stats for `highestStatOf`: the four the calc rolls with
 * (the live ones `layLiveStats` wrote, else the species' build) and its
 * Speed, the body's own when the caller gave one, else the build's. Never
 * the calc's boosts: the highest stat is read without stages.
 */
function fiveStats(pokemon: Pokemon, live: PMDBattleStats | undefined): Record<HitStat, number> {
    const speed = live?.speed;
    return {
        atk: pokemon.rawStats.atk,
        def: pokemon.rawStats.def,
        spa: pokemon.rawStats.spa,
        spd: pokemon.rawStats.spd,
        spe: speed !== undefined && Number.isFinite(speed) && speed >= 1 ? Math.round(speed) : pokemon.rawStats.spe,
    };
}

/** Write a body's four battle stats over the calc's own (both stat records). */
function layLiveStats(pokemon: Pokemon, live: PMDBattleStats | undefined): void {
    if (!live) return;
    const values = { atk: live.atk, def: live.def, spa: live.spAtk, spd: live.spDef };
    for (const [stat, value] of Object.entries(values) as [keyof typeof values, number][]) {
        // A body's stat is a whole number of at least 1; anything else (a
        // stand-in body with a 0) keeps the species' own.
        if (!Number.isFinite(value) || value < 1) continue;
        pokemon.rawStats[stat] = Math.round(value);
        pokemon.stats[stat] = Math.round(value);
    }
}

/**
 * Give the calc's defender new types for this hit, slot by slot: `swap`
 * maps each of its current types to the one it rolls as. `calculate` CLONES
 * both Pokemon, and a clone rebuilds `types` from its `species` record, so
 * a write to `types` alone never reached the calc: the regular attack and
 * Scrappy both dealt 1 to a Ghost (player report, 2026-12-04). The species
 * record is the instance's own deep copy (the constructor `extend`s the dex
 * entry), so writing it touches no other lookup.
 *
 * The slot count never changes, which is why this takes a mapper and not a
 * list. The clone deep-merges the species record, arrays BY INDEX, so a
 * shorter list keeps the old tail: the typeless regular attack wrote one
 * type, a Dark/Ghost Sableye was still Normal/Ghost to the calc, and it
 * took 1 (owner report, 2026-12-07).
 */
function retype(defender: Pokemon, swap: (type: TypeName, slot: number) => TypeName): void {
    layTypes(defender, defender.types.map(swap));
}

/** The calc's own name for no type: no chart row, so neutral, and no same-type bonus. */
const TYPELESS = '???' as TypeName;

/** Write a body's types over the calc's own, on the instance and its own copy of the species record. */
function layTypes(pokemon: Pokemon, types: readonly TypeName[]): void {
    const laid = (types.length > 0 ? [...types] : [TYPELESS]) as Pokemon['types'];
    pokemon.types = laid;
    (pokemon.species as { types: Pokemon['types'] }).types = laid;
}

/** The calc rolls a defender's first two types and reads no third (`gen789`). */
const CALC_TYPE_SLOTS = 2;

/** A side's abilities: the list when the caller gave one, else the single name. */
function abilityList(list: readonly string[] | undefined, single: string | undefined): readonly string[] {
    if (list) return list;
    return single ? [single] : [];
}

/**
 * Abilities this file applies by hand, off the whole list, or the combat
 * resolver applies before a hit is rolled: the calc never needs to hold one
 * of them, so the one ability it holds is another.
 */
const APPLIED_HERE: ReadonlySet<string> = new Set([
    'blaze', 'torrent', 'overgrow', 'swarm', 'guts', 'marvelscale', 'intimidate',
    'scrappy', 'unaware', 'plus', 'minus', 'hugepower', 'purepower',
    // EoS's numbers differ from the calc's own rule for these, so the calc
    // must never hold one (it would stack its rule under this file's).
    'ironfist', 'reckless', 'sniper', 'dryskin', 'normalize',
    // Applied by the combat resolver (`abilityWondersGuard`), which lets a
    // typeless swing through, as its text says. The calc's own Wonder Guard
    // zeroes every hit that is not super effective, the neutral regular
    // attack included, so Shedinja took 1 from it (owner report, 2026-12-07).
    'wonderguard',
    // Same number as the calc's own rule, applied here so the step shows in
    // the wiki's calculator and the calc's one slot stays free for a
    // partner ability (ability audit, 2026-12-07).
    'thickfat',
    // The same again for two more pairs on ONE side of a hit, where the slot
    // could not be shared: Porygon-Z's Download behind Adaptability, and
    // Bronzor's and Bronzong's Heatproof behind Levitate (#6486).
    'download', 'heatproof',
    // Turned away by the combat resolver (`abilityTurnsQuickMove`, #6486):
    // a quick move a foe aims at the holder or a teammate near it does
    // nothing at all. The calc's own rule zeroed only the damage of a
    // priority hit into the holder, and left the rest of the move to land.
    'armortail',
    'dazzling',
    'queenlymajesty',
    // Changed for real by the combat resolver when a hit lands
    // (`hitStatChange`, #6486 part 8). The calc's own rule changed the
    // stat between the strikes of one multi-strike roll, which the dungeon
    // never asks for (each strike is its own roll, `hitsOverride`), and
    // Wind Rider's zeroed wind hit is turned away before any roll.
    'weakarmor',
    'stamina',
    'watercompaction',
    'windrider',
    // Applied here off the floor's count of fallen teammates (#6486, part
    // 9), which the calc's own rule reads off a field it is never given.
    'supremeoverlord',
    // Raised for real as the holder arrives on a floor (`floorEntryStatRise`,
    // #6486 part 10), one stage on the stage path, which this file reads in
    // its stat-stage step. The calc's own rule added that stage to every
    // hit, before the floor began and after a Wonder Tile took it away.
    'intrepidsword',
    'dauntlessshield',
    // Struck again by the turn engine (`moveStrikesAgain`, #6486 part 14),
    // a second strike at a quarter of the damage. The calc's own rule folded
    // both strikes into this one roll.
    'parentalbond',
    // Applied here (#6486, part 14): the weight the weight-keyed rules read,
    // and Stakeout's step off the turn engine's arrival.
    'heavymetal',
    'lightmetal',
    'stakeout',
    // Applied here off the floor's sky and terrain (#6486, part 15). The
    // calc's own rule fires only for a stat it is told to raise, which it
    // never is, and would raise it on the main series' terms.
    'protosynthesis',
    'quarkdrive',
    // Applied here off the bodies near the hit (#6486, part 20). The calc's
    // own Ruin and aura rules read only the two sides of the hit, and would
    // stack under this file's; it never sees a teammate's Battery, Power
    // Spot or Friend Guard at all, but none of the three is its to hold.
    'darkaura',
    'fairyaura',
    'aurabreak',
    'beadsofruin',
    'swordofruin',
    'tabletsofruin',
    'vesselofruin',
    'battery',
    'powerspot',
    'friendguard',
    // Applied here off the floor's sky and terrain (#6486, part 16): the
    // calc's rule for Hadron Engine needs a terrain in its field, and the
    // terrain's own rules are the combat resolver's floor scale here.
    'orichalcumpulse',
    'hadronengine',
    // Set the sky or the terrain for real when a hit lands (`hitSetsField`,
    // #6486 part 16). The calc's own rule changed its field between the
    // strikes of one multi-strike roll, which the dungeon never asks for.
    'sandspit',
    'seedsower',
]);

/**
 * The calc abilities that act on ONE side of a hit only: the holder's own
 * attacks, or the hits it takes. One the calc holds on the other side does
 * nothing there. Anything not listed (Flower Gift, Levitate, an ability
 * the table does not know) counts for both sides.
 */
const CALC_ABILITY_SIDE: Readonly<Record<string, 'attacker' | 'defender'>> = {
    hugepower: 'attacker', purepower: 'attacker', hustle: 'attacker', adaptability: 'attacker',
    download: 'attacker', technician: 'attacker', tintedlens: 'attacker', rivalry: 'attacker',
    solarpower: 'attacker', defeatist: 'attacker',
    thickfat: 'defender', filter: 'defender', solidrock: 'defender', heatproof: 'defender',
    prismarmor: 'defender', shadowshield: 'defender', furcoat: 'defender',
};

/**
 * The one ability handed to @smogon/calc's Pokemon on `side` of a hit: the
 * first in slot order that the calc applies itself (a `smogonDamage` row
 * not applied here, or an ability the table does not list, whose damage
 * effect only the calc knows) AND that acts on that side, one the ability
 * table describes before one it does not (Bruxish's Strong Jaw over its
 * Dazzling); else the first the calc applies, else the first this file
 * does not apply, else none.
 *
 * A body has two abilities at once, the calc's Pokemon one, so the side
 * decides which: the first in slot order alone handed an Azumarill's
 * attacks Thick Fat over Huge Power (player report, 2026-12-05). Huge Power
 * and Pure Power have since left the calc (`APPLIED_HERE`: Explorers of
 * Sky's 33% roll at ×1.5, applied by hand off the whole list), and so has
 * Thick Fat, Download and Heatproof, so their rows below are never
 * consulted; the side rule still decides between any other calc pair. Two
 * calc abilities on the SAME side would still lose the second. None is left
 * (Porygon-Z's Download and Bronzong's Heatproof were the last, #6486);
 * `pmd-damage-abilities.spec.ts` lists every such species, and
 * `pnpm run audit:abilities` reports them.
 */
export function calcAbilityOf(
    abilities: readonly string[],
    side?: 'attacker' | 'defender',
): string | undefined {
    const actsOnSide = (name: string) => !side || calcAbilityActsOn(name, side);
    const described = (name: string) => getPMDAbilityMechanic(name) !== undefined;
    return (
        abilities.find(name => isCalcAbility(name) && actsOnSide(name) && described(name)) ??
        abilities.find(name => isCalcAbility(name) && actsOnSide(name)) ??
        abilities.find(isCalcAbility) ??
        abilities.find(name => !APPLIED_HERE.has(normalizeAbility(name)))
    );
}

/** Does this calc ability act on `side` of a hit (`CALC_ABILITY_SIDE`)? */
export function calcAbilityActsOn(name: string, side: 'attacker' | 'defender'): boolean {
    return (CALC_ABILITY_SIDE[normalizeAbility(name)] ?? side) === side;
}

/**
 * What the calc's Pokemon holds: `calcAbilityOf` the side's abilities, and
 * when none is the calc's, the dex's effect-free "No Ability". Left empty,
 * @smogon/calc fills in the species' FIRST ability (`options.ability ||
 * species.abilities[0]`), so a Mega Mawile (Huge Power alone) would have
 * hit with the main series' ×2 on top of the rule above, and a Gastro
 * Acid'd Wooloo kept Fluffy (doc 01, row 15). A caller that names no
 * abilities at all still gets the calc's species default.
 */
function calcAbilityFor(
    abilities: readonly string[],
    side: 'attacker' | 'defender',
    list: readonly string[] | undefined,
    single: string | undefined,
): string | undefined {
    const held = calcAbilityOf(abilities, side);
    if (held !== undefined) return held;
    return list !== undefined || single !== undefined ? NO_ABILITY : undefined;
}

/** The dex's ability with no effect, which the calc holds as a real name. */
const NO_ABILITY = 'No Ability';

/** An ability whose damage effect only @smogon/calc applies. */
export function isCalcAbility(name: string): boolean {
    if (APPLIED_HERE.has(normalizeAbility(name))) return false;
    const kind = getPMDAbilityMechanic(name)?.kind;
    return kind === undefined || kind === 'smogonDamage' || kind === 'none';
}

/**
 * Does Download raise the stat `move` strikes with against `target`? The
 * calc's own rule (`checkDownload`): Sp. Atk when the target's Sp. Def is no
 * higher than its Defense, Attack otherwise, the two traded under Wonder
 * Room, and the target's stats are the body's live ones (`BodyPokemon`).
 * Body Press strikes with the user's Defense and Foul Play with the
 * target's Attack, so a raise of the user's own reaches neither.
 */
function downloadReaches(move: Move, target: Pokemon, wonderRoom: boolean): boolean {
    if (move.category === 'Status' || move.named('Body Press', 'Foul Play')) return false;
    const [def, spd] = wonderRoom ? [target.stats.spd, target.stats.def] : [target.stats.def, target.stats.spd];
    const raised = spd <= def ? 'Special' : 'Physical';
    return move.category === raised;
}

/** HP fraction → @smogon/calc curHP (clamped, at least 1). */
function scaledCurHP(maxHP: number, fraction: number): number {
    const clamped = Math.max(0, Math.min(1, fraction));
    return Math.max(1, Math.round(maxHP * clamped));
}

/**
 * Generate 16 damage rolls with PMD's +/-12.5% variance.
 * PMD uses a wider, symmetric variance vs mainline's 85-100%.
 */
function generatePMDRolls(baseDamage: number): number[] {
    const rolls: number[] = [];
    for (let i = 0; i < 16; i++) {
        // Spread from 87.5% to 112.5% (symmetric around 100%)
        const multiplier = 0.875 + (i * 0.25) / 15;
        rolls.push(baseDamage * multiplier);
    }
    return rolls.sort((a, b) => a - b);
}

/**
 * The attacker's and the defender's stat-stage multipliers for one hit:
 * EoS's offensive table for the attacking stage, its mirror for the
 * defending one (`offenseStageMultiplier`, `defenseStageMultiplier`, stages
 * 0–20 with 10 neutral; the hit is divided by the defending one). Which
 * stage counts, and when one is ignored, is what the main-series calculator
 * decided while it was handed the stages (before 2026-12-03, as mainline
 * boosts), kept rule for rule:
 *   - the attacking stage is Attack for a physical move and Sp. Atk for a
 *     special one (Body Press: the user's Defense; Foul Play: the target's
 *     Attack), plus Punishment's `attackStageBonus`, capped at 20;
 *   - the defending stage is Defense when the move hits Defense (physical,
 *     or a special move that targets it), Sp. Def otherwise. Wonder Room
 *     swaps the two STATS, never the stages, so it changes nothing here;
 *   - a critical hit ignores the attacker's drops and the defender's raises;
 *   - `ignoreDefenseBoosts` (Punishment) ignores the defender's raises, and
 *     a move that ignores the defender's stat changes (Chip Away) ignores
 *     its drops too;
 *   - Unaware on the defender ignores the attacking stage, and on the
 *     attacker the defending stage.
 * Simple and Contrary act when a stage CHANGES (the turn system scales the
 * change), so the stored stage already carries them.
 */
function pmdStageFactors(
    context: Partial<PMDDamageContext>,
    resolved: { attackStageBonus?: number; ignoreDefenseBoosts?: boolean },
    move: Move,
    attackerUnaware: boolean,
    defenderUnaware: boolean,
): { attack: number; defense: number } {
    const neutral = PMD_VARIABLE_DAMAGE.neutralStatStage;
    const critical = context.isCritical ?? false;
    const attackSide = move.named('Foul Play') ? context.defenderStatStages : context.attackerStatStages;
    const attackKey: keyof PMDStatStages = move.named('Body Press') ? 'def'
        : move.category === 'Special' ? 'spAtk' : 'atk';
    let attackStage = attackSide?.[attackKey] ?? neutral;
    if (resolved.attackStageBonus !== undefined) {
        attackStage = Math.min(PMD_VARIABLE_DAMAGE.maxStatStage, attackStage + resolved.attackStageBonus);
    }
    if (critical) attackStage = Math.max(neutral, attackStage);
    if (defenderUnaware) attackStage = neutral;

    const hitsDefense = move.overrideDefensiveStat === 'def' || move.category === 'Physical';
    let defenseStage = context.defenderStatStages?.[hitsDefense ? 'def' : 'spDef'] ?? neutral;
    if (critical || resolved.ignoreDefenseBoosts) defenseStage = Math.min(neutral, defenseStage);
    if (move.ignoreDefensive || attackerUnaware) defenseStage = neutral;

    return { attack: offenseStageMultiplier(attackStage), defense: defenseStageMultiplier(defenseStage) };
}

function getEffectivenessLabel(eff: number): string {
    if (eff > PMD_NEUTRAL) return 'super effective';
    if (eff < PMD_NOT_EFFECTIVE) return 'immune';
    if (eff < PMD_NEUTRAL) return 'not very effective';
    return '';
}

function buildDescription(
    attackerName: string,
    defenderName: string,
    moveName: string,
    min: number,
    max: number,
    effLabel: string,
    isSTAB: boolean,
    isCrit: boolean,
): string {
    let desc = `${attackerName}'s ${moveName}: ${min}-${max} damage to ${defenderName}`;
    const modifiers: string[] = [];
    if (effLabel) modifiers.push(effLabel);
    if (isSTAB) modifiers.push('STAB');
    if (isCrit) modifiers.push('critical hit');
    if (modifiers.length > 0) {
        desc += ` (${modifiers.join(', ')})`;
    }
    return desc;
}
