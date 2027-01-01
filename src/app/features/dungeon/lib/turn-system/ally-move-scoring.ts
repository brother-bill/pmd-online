/**
 * How a PARTNER picks its damaging move and where to aim it (#5608, part A).
 *
 * Enemies keep `EnemyAI.pickBestMove` (base power weighted by type, one
 * weighted draw) and its first-reaching ranged shot: that scorer is part of
 * a dungeon's difficulty and of every combat golden. A partner is the
 * player's teammate, and it used to fire the first ranged move in slot order
 * unscored, swing Normal moves at a Ghost at full weight and ignore STAB,
 * accuracy, the real stats and how much HP the foe had left. This file is
 * what it does instead, for `isScoredPartner` bodies only.
 *
 * - **Candidates.** Every damaging move the partner may use
 *   (`canEntityUseMove`: PP, switched-off moves, Taunt and the other locks)
 *   plus the typeless regular attack, aimed in each of the eight facings,
 *   wherever `RangeResolver.findAiTargetsInRange` catches a hostile from the
 *   tile the partner stands on. The caller's friendly-fire refusal
 *   (`hitsOwnSide`) drops a facing that would wash over its own side or a
 *   calm keeper, and the tactic's engagement set (`engages`, "Let's go
 *   together") limits the foes that count. Self-KO moves are never candidates (doc 83 §4.5: no order
 *   allows one today), and neither are the moves whose cast is not a strike
 *   (Counter, Bide, Shell Trap where its trap can be laid) or whose damage
 *   the resolver works out by name.
 * - **Expected damage.** The mean of `calculatePMDDamage`'s rolls with the
 *   strike's real inputs (`strikeDamageContext`, never a crit), through the
 *   layers the resolver lands it with (burn, screens, floor conditions:
 *   `landedDamage`), times the hit chance the accuracy roll would draw
 *   against (`strikeHitChance`). Multi-hit moves count their expected
 *   strikes, each with its own accuracy check; a variable-power move
 *   averages over its table. A foe that would take nothing (an immunity, an
 *   absorbing ability, Magnet Rise, Soundproof) is worth 0 to that move.
 * - **Value.** Per hostile caught: min(expected, HP left) / max HP, plus
 *   `BALANCE.allyKoBonus` × hit chance when a landed strike is enough to
 *   knock it out. Summed over every hostile the move catches, halved
 *   (`allyChargeMoveShare`) for a two-turn move, less recoil as a share of
 *   the partner's own max HP, and less `allySelfConfusionCost` for a rampage
 *   that would confuse a partner that can be. A move worth nothing (every
 *   foe immune) is dropped, so no PP goes to a cast that cannot do anything.
 * - **IQ.** Efficiency Expert and Exp. Go-Getter weigh each foe (a hurt one,
 *   a high-level one); Weak-Type Picker adds its lean on a super-effective
 *   hit. They are target WEIGHTS here; `EnemyAI.findTarget` still uses them
 *   to choose who to chase.
 * - **Pick.** The best value, no RNG drawn. Values within
 *   `BALANCE.allyPpTieShare` of the best tie, and a tie goes to the move with
 *   more PP left (the regular attack spends none), then to slot order.
 *
 * Status moves are not scored here: `EnemyAI` keeps their table and the
 * team-support shares, scored against this pick's value, and draws between
 * them and this pick with today's single weighted draw. It also drops a foe
 * whose ability turns a status move away (Good as Gold, Magic Bounce, a
 * flag immunity: `statusMoveTurnedAway`), so a partner never spends its
 * turn there; here the flag immunities already zero a damaging move.
 * Wonder Skin reaches both through `strikeMoveAccuracy`.
 *
 * Pure apart from the facing it borrows: each probe turns the partner to a
 * facing and back, as the AI's other probes do. Nothing here draws from the
 * gameplay RNG or writes to a body.
 */
import type { Direction8 } from '../../../../shared/types/grid';
import { BALANCE } from '../../../../shared/config/balance.config';
import {
    answersWithStrike,
    calculatePMDDamage,
    expectedHitCount,
    getMoveMechanics,
    getPMDMove,
    leavesOneHp,
    moveDamageRule,
    pmdGenerations,
    PMD_VARIABLE_DAMAGE,
    recoilDamage,
    strikeDamageFactor,
    weatherSkipsCharge,
} from '../../../../shared/lib/pokemon-data';
import type { MoveDamageRule, PMDMove } from '../../../../shared/lib/pokemon-data';
import { PMD_DIRECTIONS } from '../../../../shared/lib/grid/grid-util';
import {
    abilityAbsorbs,
    abilityBlocksCrit,
    abilityBlocksMoveFlag,
    abilityBlocksStatus,
    abilityIgnoresRecoil,
    abilityRollsPower,
    abilitySurvivesOHKO,
    abilityTeamAccuracyScalar,
    abilityWondersGuard,
    withAbilitiesSuppressed,
} from './ability-engine';
import { REGULAR_ATTACK_MOVE } from './regular-attack-move';
import { areHostile } from './entity-queries';
import type { DungeonEntity, TurnEngineContext } from './entity-types';
import { floorConditionDamageScale } from './floor-conditions';
import { iqBlocksCrit, iqDamageDealtScalar, iqEfficiencyExpert, iqExpGoGetter, iqNoCharger, iqWeakTypePicker } from './iq-skills';
import { burnWeakens, landedDamage, type LandedDamageLayers } from './landed-damage';
import { RangeResolver } from './range-resolver';
import { castFails } from './cast-fails';
import { targetSparedBy } from './move-conditions';
import { FLING_MOVE } from './move-support';
import {
    blocksIncomingCrits,
    floatsOverGround,
    hasStatus,
    isCharged,
    isEnduring,
    screenScalarFor,
    setDamageOf,
    wideOpenScalarFor,
} from './status-engine';
import { exclusiveDamageDealtScalar, exclusiveDamageTakenScalar } from '../exclusive/exclusive-mechanics';
import {
    strikeDamageContext,
    strikeHitChance,
    strikeMoveAccuracy,
    strikeMoveType,
    strikeSpeciesOf,
    type StrikeUse,
} from './strike-inputs';

/** One damaging option: a move (or the regular attack) aimed one way. */
export interface AllyDamageOption {
    /** The move, or undefined for the typeless regular attack. */
    moveName: string | undefined;
    direction: Direction8;
    /** What it is worth, in foes' worth of HP (see the file header). */
    value: number;
    /** The hostiles it catches that it can hurt. */
    targets: DungeonEntity[];
    /**
     * Whether a landed use knocks out at least one of them (its value carries
     * `BALANCE.allyKoBonus`). A partner holding such a pick spends no turn on
     * a status or setup move (#5608, `EnemyAI.addStatusCandidates`).
     */
    knocksOut: boolean;
}

/** What one strike of a move is expected to do to one foe. */
export interface StrikeEstimate {
    /** Damage a landed use deals: the mean roll, times the expected strikes. */
    landed: number;
    /** The odds one strike lands, in [0, 1]. */
    hitChance: number;
    /** `landed × hitChance`: what one use is expected to take off. */
    expected: number;
    /** The type multiplier of the hit (0 for an immunity). */
    effectiveness: number;
}

/**
 * The bodies this scorer speaks for: the player's own partners. Not an
 * enemy, not a Colosseum fighter (`neutralSides`: both sides are built as
 * allies there and the pit has its own weighting) and never a teammate's
 * mirror, whose owner decides for it.
 */
export function isScoredPartner(entity: DungeonEntity, context: TurnEngineContext): boolean {
    return entity.isAlly && context.neutralSides !== true && entity.isRemotePeer !== true;
}

function moveOrNull(moveName: string): PMDMove | null {
    try {
        return getPMDMove(moveName);
    } catch {
        return null;
    }
}

/** A self-KO move (Explosion, Memento, Final Gambit…): never the ally AI's choice (doc 83 §4.5). */
export function isSelfKoMove(moveName: string): boolean {
    return getMoveMechanics(moveName).selfKo !== null;
}

/**
 * The mean strike count of a multi-hit move (`rollHitCount`'s odds), in
 * strikes of its own damage. `hitChance` is one strike's odds, which a
 * Rollout's count depends on (`expectedHitCount`).
 */
export function expectedStrikes(moveName: string | undefined, hitChance = 1): number {
    return moveName ? expectedHitCount(getMoveMechanics(moveName).hits, hitChance) : 1;
}

/** Five even points across Psywave's uniform 128-383 (in 256ths): its mean, at a fifth of the calcs. */
const PSYWAVE_SAMPLES: readonly number[] = (() => {
    const [min, max] = PMD_VARIABLE_DAMAGE.psywaveRatio256;
    return [0, 1, 2, 3, 4].map(i => Math.round(min + ((max - min) * i) / 4));
})();

/**
 * The variable inputs a use settles before it strikes, each with its odds:
 * Magnitude's levels, Present's gifts, Psywave's shares, Spit Up's stocks.
 * One entry (no variable input) for every other move.
 */
function useVariants(rule: MoveDamageRule | undefined, move: PMDMove, attacker: DungeonEntity): { use: StrikeUse; weight: number }[] {
    if (rule === 'magnitude') return PMD_VARIABLE_DAMAGE.magnitude.map(row => ({ use: { magnitudeLevel: row.level }, weight: row.weight }));
    if (rule === 'present') return PMD_VARIABLE_DAMAGE.present.map(row => ({ use: { presentPower: row.power }, weight: row.weight }));
    if (move.id === 'psywave') return PSYWAVE_SAMPLES.map(psywaveRatio => ({ use: { psywaveRatio }, weight: 1 }));
    if (rule === 'stockpile') return [{ use: { stockpileCount: attacker.stats.stockpile ?? 0 }, weight: 1 }];
    return [{ use: {}, weight: 1 }];
}

/** What the draws of a strike came to, for a reader that wants one case of them. */
interface StrikeLuck {
    isCritical: boolean;
    /** Huge Power / Pure Power's third (`abilityRollsPower`). */
    powerAbilityFired: boolean;
}

/** Everything one strike is worked out from, before any roll is picked. */
interface StrikeRead {
    /** The damage rolls of each variable input (`useVariants`), with its odds. */
    variants: { rolls: readonly number[]; weight: number }[];
    layers: LandedDamageLayers;
    /** The move's accuracy before stages (`strikeMoveAccuracy`). */
    accuracy: number;
    effectType: string | undefined;
    effectiveness: number;
}

/**
 * The inputs of `attacker`'s strike at `target`, as the resolver reads them:
 * `'immune'` when it turns the move away whatever it would have dealt, null
 * when this file cannot model the move. `luck` settles the draws that change
 * the damage calc (`estimateStrike` weighs neither).
 */
function readStrike(
    attacker: DungeonEntity,
    target: DungeonEntity,
    moveName: string | undefined,
    context: TurnEngineContext,
    luck: StrikeLuck = { isCritical: false, powerAbilityFired: false },
): StrikeRead | 'immune' | null {
    const typeless = moveName === undefined;
    const name = moveName ?? REGULAR_ATTACK_MOVE;
    const move = moveOrNull(name);
    if (!move) return null;
    const rule = moveDamageRule(move.id);
    // Branched by name in the resolver (Beat Up, Fling, Bide…): no formula to read.
    if (rule === 'resolver') return null;

    const { effectType, conditions } = strikeMoveType(attacker, move, context, typeless);
    // What the resolver turns away before or after the roll, whatever it
    // would have dealt: an absorbing ability, Magnet Rise, Soundproof.
    if (!typeless) {
        if (abilityAbsorbs(target, effectType)) return 'immune';
        if (floatsOverGround(target, effectType) && !conditions.includes('gravity')) return 'immune';
        if (abilityBlocksMoveFlag(target, pmdGenerations.get(9).moves.get(name)?.flags)) return 'immune';
        // Dream Eater on a foe that is awake.
        if (targetSparedBy(name, attacker, target)) return 'immune';
    }

    // A one-hit KO's level and boss rule (doc 83 §4.5), read as the resolver reads it.
    const accuracy = typeless
        ? (move.accuracy ?? 100)
        : strikeMoveAccuracy(move, attacker, target, context.getWeather?.());
    if (accuracy === null) return 'immune';

    const layers: LandedDamageLayers = {
        flat: rule === 'fixed' || rule === 'ohko',
        burnWeakened: burnWeakens(attacker, move),
        enemyTuning: null,
        // A screen breaker (Brick Break, `breaksScreens`) takes the screens off
        // before its own hit lands, so it is never halved by them.
        screenScalar:
            !typeless && getMoveMechanics(name).breaksScreens ? 1 : screenScalarFor(target, move.category, attacker),
        floorScalar: floorConditionDamageScale(conditions, effectType, name, attacker, target),
        // Wide Open (Glaive Rush): the resolver's double on a strike at the holder.
        wideOpenScalar: wideOpenScalarFor(target),
        // The bag's exclusive items on either side (doc 88 §8 EX-6a).
        bagDealtScalar: exclusiveDamageDealtScalar(attacker, target),
        bagTakenScalar: exclusiveDamageTakenScalar(target, move.category),
        iqDealtScalar: iqDamageDealtScalar(attacker, target),
    };

    const variants: StrikeRead['variants'] = [];
    let effectiveness = 1;
    for (const { use, weight } of useVariants(rule, move, attacker)) {
        // Present's other gift heals the target: worth nothing as damage.
        if (rule === 'present' && use.presentPower === 0) {
            variants.push({ rolls: [], weight });
            continue;
        }
        try {
            const result = calculatePMDDamage(strikeSpeciesOf(attacker), strikeSpeciesOf(target), name, {
                ...strikeDamageContext(attacker, target, name, use, context, luck.isCritical, typeless),
                ...(luck.powerAbilityFired ? { powerAbilityFired: true } : {}),
            });
            if (result.typeEffectiveness === 0) return 'immune';
            effectiveness = result.typeEffectiveness;
            variants.push({ rolls: result.damageRolls, weight });
        } catch {
            return null;
        }
    }
    return { variants, layers, accuracy, effectType, effectiveness };
}

/**
 * What `attacker`'s `moveName` (undefined: the typeless regular attack) is
 * expected to do to `target` per use, or null when this scorer cannot
 * model the move. Reads the same inputs the resolver strikes with.
 */
export function estimateStrike(
    attacker: DungeonEntity,
    target: DungeonEntity,
    moveName: string | undefined,
    context: TurnEngineContext,
): StrikeEstimate | null {
    const read = readStrike(attacker, target, moveName, context);
    if (read === null) return null;
    if (read === 'immune') return { landed: 0, hitChance: 0, expected: 0, effectiveness: 0 };

    let total = 0;
    let weights = 0;
    for (const { rolls, weight } of read.variants) {
        weights += weight;
        if (rolls.length === 0) continue;
        let sum = 0;
        for (const roll of rolls) sum += landedDamage(roll, read.layers).landed;
        total += (sum / rolls.length) * weight;
    }
    const perStrike = weights > 0 ? total / weights : 0;
    const hitChance = strikeHitChance(
        read.accuracy,
        attacker,
        target,
        context.getWeather?.(),
        moveName === undefined ? undefined : moveOrNull(moveName)?.id,
        abilityTeamAccuracyScalar(attacker, context.getFloorBodies?.() ?? []),
    );
    let landed = perStrike * expectedStrikes(moveName, hitChance);
    // False Swipe stops at 1 HP: it is worth what it can take, never a knockout.
    if (moveName !== undefined && leavesOneHp(moveName)) landed = Math.min(landed, Math.max(0, target.stats.hp - 1));
    return { landed, hitChance, expected: landed * hitChance, effectiveness: read.effectiveness };
}

/**
 * The MOST one use of `moveName` (undefined: the regular attack) can deal to
 * `target`: the highest roll, a critical hit unless the target turns those
 * away, Huge Power's third, a spent Charged and every strike of a multi-hit
 * move. Read for what a Destiny Bond would pass on (`spare-bonded-foe.ts`),
 * so a hit is counted in full past the target's last HP, as the resolver
 * passes it on. Fling deals its own flat number. Infinity for a move whose
 * damage only the resolver works out (Comeuppance, Bide), which nobody can
 * bound here. The stages Spectral Thief steals as it strikes are not
 * counted. Draws no RNG.
 */
export function highestStrike(
    attacker: DungeonEntity,
    target: DungeonEntity,
    moveName: string | undefined,
    context: TurnEngineContext,
): number {
    if (moveName === FLING_MOVE) return BALANCE.flingDamage;
    const move = moveOrNull(moveName ?? REGULAR_ATTACK_MOVE);
    if (!move || move.category === 'Status') return 0;
    if (moveDamageRule(move.id) === 'resolver') return Infinity;
    // A Mold Breaker's strike meets no Sturdy, no Battle Armor and no absorber.
    return withAbilitiesSuppressed(attacker, target, () => highestUse(attacker, target, move, moveName, context), moveName);
}

function highestUse(
    attacker: DungeonEntity,
    target: DungeonEntity,
    move: PMDMove,
    moveName: string | undefined,
    context: TurnEngineContext,
): number {
    const typeless = moveName === undefined;
    const hits = typeless ? null : getMoveMechanics(moveName).hits;
    const strikes = Array.from({ length: hits?.max ?? 1 }, (_, strike) => strikeDamageFactor(hits, strike));
    /** Each strike of the use at its hardest. */
    let landed: number[] = strikes.map(() => 0);

    const setDamage = setDamageOf(attacker);
    if (setDamage !== null) {
        landed = strikes.map(() => setDamage);
    } else {
        const powerAbilityFired = (typeless || move.category === 'Physical') && abilityRollsPower(attacker);
        const critable = !abilityBlocksCrit(target) && !iqBlocksCrit(target) && !blocksIncomingCrits(target);
        for (const isCritical of critable ? [false, true] : [false]) {
            const read = readStrike(attacker, target, moveName, context, { isCritical, powerAbilityFired });
            if (read === null) return Infinity;
            if (read === 'immune' || abilityWondersGuard(target, read.effectiveness, typeless)) return 0;
            const rolls = read.variants.flatMap(variant => variant.rolls);
            if (rolls.length === 0) continue;
            const charge = isCharged(attacker) && read.effectType === 'Electric' ? BALANCE.abilities.chargedPowerScalar : 1;
            landed = landed.map((most, strike) => {
                const floorScalar = read.layers.floorScalar * charge * strikes[strike];
                return Math.max(most, landedDamage(Math.max(...rolls), { ...read.layers, floorScalar }).landed);
            });
        }
    }

    const total = landed.reduce((sum, one) => sum + one, 0);
    const left = Math.max(0, target.stats.hp - 1);
    // False Swipe stops at 1 HP, and so does one hit at a Sturdy or Enduring foe.
    if (!typeless && leavesOneHp(moveName)) return Math.min(total, left);
    const holdsOn =
        (abilitySurvivesOHKO(target) && target.stats.hp === target.stats.maxHp) || (isEnduring(target) && left > 0);
    if (landed.length === 1) return holdsOn ? Math.min(total, left) : total;
    // A use ends at the strike that fells the target, which counts in full.
    return Math.min(total, left + Math.max(...landed));
}

/** How much more this partner cares about `target` than any other foe (its IQ). */
function targetWeight(entity: DungeonEntity, target: DungeonEntity): number {
    let weight = 1;
    if (iqEfficiencyExpert(entity)) {
        const hpShare = target.stats.maxHp > 0 ? target.stats.hp / target.stats.maxHp : 1;
        weight *= 1 + BALANCE.allyIqTargetLean * (1 - hpShare);
    }
    if (iqExpGoGetter(entity)) {
        weight *= 1 + BALANCE.allyIqTargetLean * (target.stats.level / Math.max(1, entity.stats.level));
    }
    return weight;
}

/**
 * The value of one use of `moveName` against the hostiles it catches (see
 * the file header), or 0 when it can hurt none of them. `memo` holds the
 * per-target estimates across facings: a foe's estimate does not depend on
 * where the partner is facing.
 */
function useValue(
    entity: DungeonEntity,
    moveName: string | undefined,
    hostiles: readonly DungeonEntity[],
    context: TurnEngineContext,
    memo: Map<string, StrikeEstimate | null>,
): { value: number; hurt: DungeonEntity[]; knocksOut: boolean } {
    const hurt: DungeonEntity[] = [];
    let value = 0;
    let knocksOut = false;
    // How many of the caught foes the strike is expected to land on: combat
    // charges one recoil for each target a hit took HP from.
    let recoilHits = 0;
    // The best odds one strike lands on a caught foe: a rampage confuses
    // its user once any strike of the use lands.
    let bestHitChance = 0;
    const weakTypePicker = iqWeakTypePicker(entity);
    for (const target of hostiles) {
        const key = `${moveName ?? ''}|${target.id}`;
        let estimate = memo.get(key);
        if (estimate === undefined) {
            estimate = estimateStrike(entity, target, moveName, context);
            memo.set(key, estimate);
        }
        if (!estimate || estimate.expected <= 0 || target.stats.maxHp <= 0) continue;
        const hp = Math.max(1, target.stats.hp);
        let worth = Math.min(estimate.expected, hp) / target.stats.maxHp;
        if (estimate.landed >= hp) {
            worth += BALANCE.allyKoBonus * estimate.hitChance;
            knocksOut = true;
        }
        if (weakTypePicker && estimate.effectiveness > 1) worth *= 1 + BALANCE.allyWeakTypePickerLean;
        value += worth * targetWeight(entity, target);
        recoilHits += estimate.hitChance;
        bestHitChance = Math.max(bestHitChance, estimate.hitChance);
        hurt.push(target);
    }
    if (value <= 0 || !moveName) return { value, hurt, knocksOut };

    const dex = pmdGenerations.get(9).moves.get(moveName);
    // A two-turn move spends a turn charging, unless the weather (Solar Beam
    // in sun, the resolver's `weatherSkipsCharge`) or No-Charger skips it.
    const skipsCharge = weatherSkipsCharge(moveName, context.getWeather?.()) || iqNoCharger(entity);
    if (getMoveMechanics(moveName).charge && !skipsCharge) value *= BALANCE.allyChargeMoveShare;
    // Recoil, as a share of the partner's own max HP. Combat charges the
    // move's max-HP share for every landed hit (`recoilDamage`, doc 83
    // §3.7), not a share of the damage, so a hard hit costs no more.
    if (entity.stats.maxHp > 0 && !abilityIgnoresRecoil(entity)) {
        let recoil = 0;
        const recoilShare = getMoveMechanics(moveName).recoil;
        if (recoilShare) recoil += recoilHits * recoilDamage(recoilShare, entity.stats.maxHp);
        if (dex?.mindBlownRecoil) recoil += entity.stats.maxHp / 2;
        value -= (BALANCE.allyRecoilWeight * recoil) / entity.stats.maxHp;
    }
    // A rampage's price (`confusesUser`): the partner is confused after the
    // use, unless it cannot be (Own Tempo) or already is.
    if (
        getMoveMechanics(moveName).confusesUser &&
        !hasStatus(entity, 'confusion') &&
        !abilityBlocksStatus(entity, 'confusion', context.getWeather?.())
    ) {
        value -= BALANCE.allySelfConfusionCost * bestHitChance;
    }
    return { value, hurt, knocksOut };
}

/** PP left of `moveName` (the regular attack has no PP to spend: Infinity). */
function ppLeft(entity: DungeonEntity, moveName: string | undefined, context: TurnEngineContext): number {
    if (!moveName) return Infinity;
    const share = context.movePpFraction?.(entity, moveName) ?? 1;
    return share * (moveOrNull(moveName)?.pp ?? 0);
}

/** May the scorer offer this move at all (before any facing is tried)? */
export function damagingCandidate(entity: DungeonEntity, moveName: string, context: TurnEngineContext): boolean {
    if (context.canEntityUseMove?.(entity.id, moveName) === false) return false;
    const move = moveOrNull(moveName);
    if (!move || move.category === 'Status') return false;
    // The reactive states (Counter, Mirror Coat, Metal Burst), Bide, Beat Up,
    // Fling and Comeuppance are all `'resolver'` moves: the resolver works
    // them out by name, `estimateStrike` declines them, and so they are
    // never an option here.
    if (moveDamageRule(move.id) === 'resolver') return false;
    // Shell Trap is a strike only where no trap can be laid (doc 83 §3.15);
    // on a solo floor its cast is the trap, which the status scorer weighs.
    if (answersWithStrike(moveName) && context.trapsSpring?.() === true) return false;
    if (isSelfKoMove(moveName)) return false;
    // A move whose own condition is not met fails (`castFails`): Double Shock
    // with no Electric left, Last Resort before the others are used.
    if (castFails(entity, moveName, context)) return false;
    return true;
}

/**
 * Every damaging option worth something from where the partner stands, one
 * per move (and the regular attack) in its best facing, in slot order with
 * the regular attack last.
 *
 * `hitsOwnSide` is the caller's friendly-fire refusal: true when the move,
 * fired that way, would also catch the partner's own side or a calm keeper.
 * `engages`, when given, is the tactic's engagement set ("Let's go
 * together": the foes beside the partner or the leader): only the foes it
 * accepts are worth anything, so a facing that catches none of them is no
 * option at all.
 */
export function allyDamageOptions(
    entity: DungeonEntity,
    context: TurnEngineContext,
    hitsOwnSide: (moveName: string, direction: Direction8) => boolean,
    engages?: (foe: DungeonEntity) => boolean,
): AllyDamageOption[] {
    const names: (string | undefined)[] = entity.moves.filter(name => damagingCandidate(entity, name, context));
    // The regular attack (typeless, no PP): refused only by fright, which
    // the resolver turns away for this swing alone.
    if (!hasStatus(entity, 'terrified')) names.push(undefined);
    const memo = new Map<string, StrikeEstimate | null>();
    const options: AllyDamageOption[] = [];
    const origDir = entity.direction;
    try {
        for (const moveName of names) {
            const name = moveName ?? REGULAR_ATTACK_MOVE;
            let best: AllyDamageOption | null = null;
            const seen = new Set<string>();
            for (const direction of PMD_DIRECTIONS) {
                entity.direction = direction;
                const hostiles = RangeResolver.findAiTargetsInRange(entity, name, context).filter(
                    t => t.id !== entity.id && t.stats.hp > 0 && areHostile(entity, t) && (!engages || engages(t)),
                );
                entity.direction = origDir;
                if (hostiles.length === 0 || hitsOwnSide(name, direction)) continue;
                // A facing-free range (a room, around the user) catches the
                // same bodies every way: one estimate is enough.
                const caught = hostiles.map(t => t.id).sort().join(',');
                if (seen.has(caught)) continue;
                seen.add(caught);
                const { value, hurt, knocksOut } = useValue(entity, moveName, hostiles, context, memo);
                if (value > 0 && (!best || value > best.value)) {
                    best = { moveName, direction, value, targets: hurt, knocksOut };
                }
            }
            if (best) options.push(best);
        }
    } finally {
        entity.direction = origDir;
    }
    return options;
}

/**
 * The partner's damaging pick (see the file header), or null when nothing
 * it may use can hurt a foe from here. Draws no RNG.
 */
export function bestAllyDamageOption(
    entity: DungeonEntity,
    context: TurnEngineContext,
    hitsOwnSide: (moveName: string, direction: Direction8) => boolean,
    engages?: (foe: DungeonEntity) => boolean,
): AllyDamageOption | null {
    const options = allyDamageOptions(entity, context, hitsOwnSide, engages);
    if (options.length === 0) return null;
    const top = Math.max(...options.map(o => o.value));
    const floor = top * (1 - BALANCE.allyPpTieShare);
    let pick: AllyDamageOption | null = null;
    let pickPp = -1;
    for (const option of options) {
        if (option.value < floor) continue;
        const pp = ppLeft(entity, option.moveName, context);
        if (!pick || pp > pickPp) {
            pick = option;
            pickPp = pp;
        }
    }
    return pick;
}
