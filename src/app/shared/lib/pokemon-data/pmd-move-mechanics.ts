import type { SecondaryEffect } from '@pkmn/data';
import { getPMDMove } from './pmd-move-adapter';
import { PMD_MOVE_DATA } from './pmd-move-data.generated';
import { PMD_MOVE_OVERRIDES } from './pmd-move-overrides';
import { pmdGenerations } from './pmd-generations';
import type { PMDMoveRange } from './pmd-types';
import { counterRule } from './move-rules/counter';
import { deferredRule, resolveCharge, resolveRecharge, resolveRepeatLockout } from './move-rules/deferred';
import { resolveSwapsBehind } from './move-rules/teammate-swap';
import { resolveAllyHeal } from './move-rules/ally-heal';
import { mapDexStatus } from './move-rules/dex-status';
import { fixedDamageRule, resolveDamageRule } from './move-rules/fixed-damage';
import { flinchChance, flinchRule } from './move-rules/flinch';
import {
    byId,
    copyBoosts,
    type MechanicSource,
    type MoveCategoryRule,
    type MoveEffect,
    type MoveMechanicCategory,
    type MoveMechanicFields,
    type MoveRuleInput,
    type Resolved,
} from './move-rules/move-rule';
import { multiHitRule, resolveConfusesUser, resolveHits } from './move-rules/multi-hit';
import { resolveHeldItemEffect } from './move-rules/held-item';
import { protectionRule, resolveBreaksGuard, resolveBreaksScreens, resolveGuard } from './move-rules/protection';
import { rangeRule, resolvePriority, resolveRange } from './move-rules/range';
import { recoilDrainRule, resolveCrash, resolveDrain, resolveRecoil } from './move-rules/recoil-drain';
import { resolveExplosion, resolveHpCost, resolveSelfKo, resolveTypeCost, selfKoRule } from './move-rules/self-ko';
import {
    dexVolatileStages,
    resolveBoosts,
    resolveSelfBoosts,
    resolveStageEffect,
    resolveStageRider,
    stageEffectChance,
    statStagesRule,
} from './move-rules/stat-stages';
import {
    eosStatusMoveAccuracy,
    randomStatusChoices,
    fixedStatusEffect,
    randomStatusEffectChance,
    resolveMovedTargetStatus,
    resolveSelfStatus,
    resolveStatus,
    resolveVolatileStatus,
    statusChanceRule,
    statusEffectChance,
    statsRoseStatus,
} from './move-rules/status-chance';
import { resolveFreesUser, resolveTrap, trapEffectChance, trappingRule } from './move-rules/trapping';

/**
 * One move's mechanics as the dungeon plays them (doc 83 §2): the record
 * combat reads instead of the dex. Every field is produced by its
 * category's file in `move-rules/`, which resolves it in one order: this
 * game's override row, then a committed Explorers of Sky fact, then the
 * category's balance rule, then the gen-9 dex. `sources` says which layer
 * each field came from.
 *
 * Nothing here draws: the hit count is a spec (`rollHitCount` draws for it,
 * once per use, where combat always has), and each effect's chance is still
 * one draw per secondary per landed strike. Stat stages come out in steps on
 * EoS's 0 to 20 scale (`StageSteps`), which combat applies as they stand.
 */
export interface MoveMechanics extends MoveMechanicFields {
    /** The dex id (for a move the dex does not know, the name lowercased and stripped). */
    readonly id: string;
    /** Whether the gen-9 dex has the move. An unknown move has no mechanics but its accuracy. */
    readonly known: boolean;
    /** Every category the move belongs to, in `MOVE_MECHANIC_CATEGORIES` order (doc 83 §3). */
    readonly categories: readonly MoveMechanicCategory[];
    /** The layer each field came from. An effect carries its own `source`. */
    readonly sources: Readonly<Record<MechanicField, MechanicSource>>;
}

/** The fields with one source each (the effects carry theirs). */
export type MechanicField = Exclude<keyof MoveMechanicFields, 'effects'>;

/** Every category's rule, in `MOVE_MECHANIC_CATEGORIES` order. */
export const MOVE_CATEGORY_RULES: readonly MoveCategoryRule[] = [
    multiHitRule,
    flinchRule,
    statusChanceRule,
    statStagesRule,
    recoilDrainRule,
    fixedDamageRule,
    rangeRule,
    deferredRule,
    trappingRule,
    protectionRule,
    counterRule,
    selfKoRule,
];

/** `@pkmn/data`'s id rule: lowercase, letters and digits only. */
function toMoveId(moveIdOrName: string): string {
    return moveIdOrName.toLowerCase().replace(/[^a-z0-9]/g, '');
}

const cache = new Map<string, MoveMechanics>();

/**
 * The mechanics profile for a move, by dex id or display name ("fakeout"
 * and "Fake Out" are one profile). Frozen and memoized: the tables it reads
 * are fixed at load.
 */
export function getMoveMechanics(moveIdOrName: string): MoveMechanics {
    const key = toMoveId(moveIdOrName);
    const cached = cache.get(key);
    if (cached) return cached;
    const built = mechanicsOf(moveRuleInput(moveIdOrName));
    cache.set(key, built);
    return built;
}

/**
 * The move switches off its target's abilities for its own hit, as a Mold
 * Breaker holder's every move does (the dex's `ignoreAbility`: Moongeist
 * Beam, Sunsteel Strike, Photon Geyser). No Mystery Dungeon game has these
 * moves, so the main series' rule takes the dungeon's Mold Breaker path.
 */
export function moveIgnoresAbilities(moveIdOrName: string): boolean {
    return pmdGenerations.get(9).moves.get(moveIdOrName)?.ignoreAbility === true;
}

/**
 * The adapter's accuracy and range, as combat reads them through
 * `getPMDMove`. An adapter that throws (a damaging move with no power and no
 * rule, which `assertMovePower` refuses) leaves combat on its own fallbacks:
 * the dex's accuracy and a melee range.
 */
function adapterFields(moveIdOrName: string, dexAccuracy: number | true | undefined): {
    accuracy: number;
    range: PMDMoveRange;
} {
    try {
        const move = getPMDMove(moveIdOrName);
        return { accuracy: move.accuracy, range: move.range };
    } catch {
        return { accuracy: dexAccuracy === true || dexAccuracy === undefined ? 100 : dexAccuracy, range: 'front-1' };
    }
}

function accuracySource(id: string): MechanicSource {
    if (byId(PMD_MOVE_OVERRIDES, id)?.pmdAccuracy !== undefined) return 'override';
    if (byId(PMD_MOVE_DATA, id)?.pmdAccuracy !== undefined) return 'eos';
    if (eosStatusMoveAccuracy(id) !== undefined) return 'eos';
    return 'dex';
}

/** One dex secondary with the dungeon's chance, from the rule file that owns what it lays. */
function effectOf(input: MoveRuleInput, secondary: SecondaryEffect): MoveEffect {
    // A volatile that is a stage change in all but name (Syrup Bomb's syrup)
    // is read as those stages and lays nothing.
    const volatileStages = dexVolatileStages(secondary.volatileStatus ? String(secondary.volatileStatus) : undefined);
    if (volatileStages) {
        return effectOf(input, { chance: secondary.chance, boosts: volatileStages } as SecondaryEffect);
    }
    const lays = secondary.volatileStatus ?? secondary.status;
    const dexChance = secondary.chance ?? 100;
    // A secondary with nothing to lay but a chance is the dex's `onHit`
    // laying a status (Throat Chop), picking one (Tri Attack, Dire Claw), or
    // laying one only on a target whose stats rose this turn (Alluring Voice,
    // Burning Jealousy), which combat never runs; the status rule file names
    // the state, or the list it picks from.
    const bare = !lays && !secondary.boosts && !secondary.self?.boosts;
    const whenRaised = bare ? statsRoseStatus(input.id) : null;
    if (whenRaised) {
        const effect = effectOf(input, { chance: secondary.chance, ...whenRaised } as SecondaryEffect);
        return Object.freeze({ ...effect, whenStatsRose: true });
    }
    const fixed = bare ? fixedStatusEffect(input.id) : null;
    const laid = fixed ?? (lays ? mapDexStatus(String(lays)) : null);
    const laysOneOf = bare && !fixed ? randomStatusChoices(input.id) : null;
    let resolved: Resolved<number>;
    if (laysOneOf) resolved = randomStatusEffectChance(input, laysOneOf, dexChance);
    else if (laid === 'cringe') resolved = flinchChance(input, dexChance);
    else if (laid === 'immobilized') resolved = trapEffectChance(input, dexChance);
    else if (laid === null) resolved = stageEffectChance(input, dexChance);
    else resolved = statusEffectChance(input, laid, dexChance);
    const dexBoosts = copyBoosts(secondary.boosts);
    const dexSelfBoosts = copyBoosts(secondary.self?.boosts);
    const stages = dexBoosts || dexSelfBoosts ? resolveStageEffect(input, dexBoosts, dexSelfBoosts) : null;
    return Object.freeze({
        lays: laid,
        status: secondary.status ?? null,
        volatileStatus: secondary.volatileStatus ? String(secondary.volatileStatus) : null,
        laysOneOf: laysOneOf ? Object.freeze([...laysOneOf]) : null,
        whenStatsRose: false,
        boosts: stages?.boosts ?? null,
        selfBoosts: stages?.selfBoosts ?? null,
        stagesSource: stages?.source ?? null,
        chance: resolved.value,
        dexChance,
        source: resolved.source,
    });
}

/**
 * What every rule file reads for one move, before any rule runs. Exported
 * for the rule files' specs, which patch a layer onto a real move's input.
 */
export function moveRuleInput(moveIdOrName: string): MoveRuleInput {
    const dex = pmdGenerations.get(9).moves.get(moveIdOrName);
    const id = dex?.id ?? toMoveId(moveIdOrName);
    const override = byId(PMD_MOVE_OVERRIDES, id);
    const adapter = adapterFields(moveIdOrName, dex?.accuracy);
    return {
        id,
        dex,
        override,
        mechanics: override?.mechanics,
        isEos: Object.hasOwn(PMD_MOVE_DATA, id),
        accuracy: adapter.accuracy,
        range: adapter.range,
        damageRule: override?.damageRule,
    };
}

/** The profile for one input: every rule file's fields, then every category that holds the move. */
export function mechanicsOf(input: MoveRuleInput): MoveMechanics {
    const { id, dex } = input;

    const resolved = {
        hits: resolveHits(input),
        confusesUser: resolveConfusesUser(input),
        boosts: resolveBoosts(input),
        selfBoosts: resolveSelfBoosts(input),
        stageRider: resolveStageRider(input),
        status: resolveStatus(input),
        volatileStatus: resolveVolatileStatus(input),
        selfStatus: resolveSelfStatus(input),
        recoil: resolveRecoil(input),
        drain: resolveDrain(input),
        crash: resolveCrash(input),
        priority: resolvePriority(input),
        range: resolveRange(input),
        damageRule: resolveDamageRule(input),
        selfKo: resolveSelfKo(input),
        explosion: resolveExplosion(input),
        hpCost: resolveHpCost(input),
        typeCost: resolveTypeCost(input),
        charge: resolveCharge(input),
        recharge: resolveRecharge(input),
        repeatLockout: resolveRepeatLockout(input),
        trap: resolveTrap(input),
        guard: resolveGuard(input),
        breaksScreens: resolveBreaksScreens(input),
        breaksGuard: resolveBreaksGuard(input),
        freesUser: resolveFreesUser(input),
        heldItem: resolveHeldItemEffect(input),
        swapsBehind: resolveSwapsBehind(input),
        allyHeal: resolveAllyHeal(input),
        movedTargetStatus: resolveMovedTargetStatus(input),
    };
    const fields: MoveMechanicFields = {
        accuracy: input.accuracy,
        effects: Object.freeze((dex?.secondaries ?? []).map(secondary => effectOf(input, secondary))),
        hits: resolved.hits.value,
        confusesUser: resolved.confusesUser.value,
        boosts: resolved.boosts.value,
        selfBoosts: resolved.selfBoosts.value,
        stageRider: resolved.stageRider.value,
        status: resolved.status.value,
        volatileStatus: resolved.volatileStatus.value,
        selfStatus: resolved.selfStatus.value,
        recoil: resolved.recoil.value,
        drain: resolved.drain.value,
        crash: resolved.crash.value,
        priority: resolved.priority.value,
        range: resolved.range.value,
        damageRule: resolved.damageRule.value,
        selfKo: resolved.selfKo.value,
        explosion: resolved.explosion.value,
        hpCost: resolved.hpCost.value,
        typeCost: resolved.typeCost.value,
        charge: resolved.charge.value,
        recharge: resolved.recharge.value,
        repeatLockout: resolved.repeatLockout.value,
        trap: resolved.trap.value,
        guard: resolved.guard.value,
        breaksScreens: resolved.breaksScreens.value,
        breaksGuard: resolved.breaksGuard.value,
        freesUser: resolved.freesUser.value,
        heldItem: resolved.heldItem.value,
        swapsBehind: resolved.swapsBehind.value,
        allyHeal: resolved.allyHeal.value,
        movedTargetStatus: resolved.movedTargetStatus.value,
    };
    const sources: Readonly<Record<MechanicField, MechanicSource>> = Object.freeze({
        accuracy: accuracySource(id),
        hits: resolved.hits.source,
        confusesUser: resolved.confusesUser.source,
        boosts: resolved.boosts.source,
        selfBoosts: resolved.selfBoosts.source,
        stageRider: resolved.stageRider.source,
        status: resolved.status.source,
        volatileStatus: resolved.volatileStatus.source,
        selfStatus: resolved.selfStatus.source,
        recoil: resolved.recoil.source,
        drain: resolved.drain.source,
        crash: resolved.crash.source,
        priority: resolved.priority.source,
        range: resolved.range.source,
        damageRule: resolved.damageRule.source,
        selfKo: resolved.selfKo.source,
        explosion: resolved.explosion.source,
        hpCost: resolved.hpCost.source,
        typeCost: resolved.typeCost.source,
        charge: resolved.charge.source,
        recharge: resolved.recharge.source,
        repeatLockout: resolved.repeatLockout.source,
        trap: resolved.trap.source,
        guard: resolved.guard.source,
        breaksScreens: resolved.breaksScreens.source,
        breaksGuard: resolved.breaksGuard.source,
        freesUser: resolved.freesUser.source,
        heldItem: resolved.heldItem.source,
        swapsBehind: resolved.swapsBehind.source,
        allyHeal: resolved.allyHeal.source,
        movedTargetStatus: resolved.movedTargetStatus.source,
    });

    return Object.freeze({
        ...fields,
        id,
        known: dex !== undefined,
        categories: Object.freeze(
            MOVE_CATEGORY_RULES.filter(rule => rule.matches(input, fields)).map(rule => rule.category),
        ),
        sources,
    });
}
