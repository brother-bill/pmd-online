/**
 * The numbers one strike is resolved with, as pure functions of the two
 * bodies and the floor: the hit chance the accuracy roll draws against, and
 * the context the damage calc reads.
 *
 * `CombatResolver` resolves every strike through these, and anything that
 * ESTIMATES a strike (the partner's expected-damage scorer) reads the same
 * ones, so an estimate and the hit it predicts cannot drift apart. Nothing
 * here draws from the gameplay RNG or writes to a body: the draws stay in
 * the resolver, in the order they always had.
 */
import {
    bodyMoveUser,
    formeItemBoosting,
    formeMoveType,
    oldFormeMoveType,
    getMoveMechanics,
    getPMDMove,
    hiddenPlaceOf,
    moveDamageRule,
    moveRankStep,
    ohkoAccuracy,
    ohkoRefusal,
    pmdGenerations,
    primalSpeciesOf,
    stageToMultiplier,
    variableMoveType,
} from '../../../../shared/lib/pokemon-data';
import type { MoveUser, PMDBattleStats, PMDDamageContext, PMDMove, StrikeUser } from '../../../../shared/lib/pokemon-data';
import type { TypeName } from '@pkmn/data';
import { getItemDef } from '../../../../shared/config/item-registry';
import { workingHeldItem } from './held-item-gate';
import { clamp01 } from '../../../../shared/lib/util/clamp';
import type { DungeonEntity, TurnEngineContext } from './entity-types';
import type { FloorConditionType } from './floor-condition-type';
import {
    countsAsAsleep,
    hasAfflictingStatus,
    hasStatus,
    hasSureShot,
    isExposed,
    isHeldDown,
    isPoisoned,
    isWideOpen,
    statusAccuracyStages,
} from './status-engine';
import {
    abilityAccuracyStageBonus,
    abilityEvasionStageBonus,
    abilityIgnoresAccuracyStages,
    abilityNormalizes,
    abilityConvertedMoveType,
    abilityStakesOut,
    abilityFieldAurasAround,
    abilityPairSpecialScalar,
    abilityTeamGuardsAround,
    abilityTeamPowerAround,
    abilityCountsFaintedTeam,
    abilityStatusMoveAccuracyScalar,
    abilityStrongWindsOnFloor,
    activeAbilities,
    activeAbility,
} from './ability-engine';
import { exclusiveExplosionGuard, exclusiveTypeMatchups } from '../exclusive/exclusive-mechanics';
import { genderOf } from './gender';
import { strikeMoveRank } from './body-move-ranks';
import {
    CHEERLEADER_ATK_STAGES,
    iqAccuracyMultiplier,
    iqAccuracyPenalty,
    iqCheerleader,
    iqErraticPlayer,
    iqSureHit,
} from './iq-skills';
import { activeTerrain, floorMoveType, wonderRoomActive } from './floor-conditions';
import { weatherAccuracyStages, weatherSureHit } from './weather-rules';
import { liveTypes, retypedContext } from './live-types';
import { chargingStages, conditionContext } from './move-conditions';

/** What one use of a move settled before it reached any target. */
export interface StrikeUse {
    /** Magnitude's level, rolled once on the resolving client. */
    magnitudeLevel?: number;
    /** Spit Up's stocks, already taken off the user. */
    stockpileCount?: number;
    /** Present's gift: a power, or 0 for the heal (`rollPresent`). */
    presentPower?: number;
    /** Psywave's share of the user's level, in 256ths (`rollPsywave`). */
    psywaveRatio?: number;
    /** Me First's factor on the called move's damage (`EntityAction.damageScale`). */
    damageScale?: number;
    /** Another move called this one (`EntityAction.calledMove`): it fights at rank 1 (doc 87 §4). */
    calledMove?: boolean;
    /**
     * A Magic Bounce or a bag item (Rainbow Veil, Chatot Scarf: doc 88 §8
     * EX-6c) turned this move back on its user, and it is not turned again.
     */
    bounced?: boolean;
}

/**
 * The move accuracy `attacker`'s `move` rolls against `target` with, before
 * stages: the move's own for every move but a one-hit KO, which takes its
 * level rule (`ohkoAccuracy`), and `null` when a one-hit KO has no effect on
 * `target` at all (a boss, or a higher level: `ohkoRefusal`, doc 83 §4.5).
 * No draw is made for a refused target. A weather that makes the move a
 * sure hit (Thunder in rain, Blizzard in hail: `weatherSureHit`) makes it
 * PMD's sure-hit accuracy, 0, so no draw is made for it either.
 *
 * The move's own accuracy carries the attacker's rank in it (doc 87 §3.2:
 * +1 a rank for a 70–95 move, never above 95, `strikeMoveRank`), and the
 * stages, weather and IQ skills apply after it as before. `use` says
 * whether another move called this one, which is rank 1.
 *
 * Wonder Skin on `target` scales a status move another Pokémon aims at it
 * (`abilityStatusMoveAccuracyScalar`), after the rank, and only when the
 * move can miss: PMD's sure hit (0) stays 0, so no draw is added.
 */
export function strikeMoveAccuracy(
    move: Pick<PMDMove, 'id' | 'accuracy' | 'category'> | null,
    attacker: DungeonEntity,
    target: DungeonEntity,
    weather?: string | null,
    use?: Pick<StrikeUse, 'calledMove'>,
): number | null {
    if (move && weatherSureHit(move.id, weather)) return 0;
    const accuracy = move?.accuracy ?? 100;
    if (!move) return accuracy;
    if (moveDamageRule(move.id) !== 'ohko') {
        const rank = strikeMoveRank(attacker, move.id, use);
        const ranked = rank === 1 ? accuracy : accuracy + moveRankStep(move.id, rank).accuracyBonus;
        return ranked > 0 && attacker.id !== target.id ? ranked * wonderSkinScalar(move, target) : ranked;
    }
    const user = { level: attacker.stats.level, boss: !!(attacker.isBoss || attacker.isRaidBoss) };
    const foe = { level: target.stats.level, boss: !!(target.isBoss || target.isRaidBoss) };
    if (ohkoRefusal(user, foe)) return null;
    return ohkoAccuracy(accuracy, user.level, foe.level);
}

/** Wonder Skin's scale on `move` aimed at `target` (1 for any other move or body). */
function wonderSkinScalar(move: Pick<PMDMove, 'id' | 'category'>, target: DungeonEntity): number {
    if (move.category !== 'Status') return 1;
    return abilityStatusMoveAccuracyScalar(target, pmdGenerations.get(9).moves.get(move.id));
}

/**
 * True when the strike cannot miss, so the resolver draws NO accuracy roll
 * for it: a PMD sure-hit move (accuracy 0), the Sure-Hit Attacker IQ skill,
 * Sure Shot (Lock-On, Mind Reader), or a Wide Open `target` (Glaive Rush,
 * doc 83 §3.11). Kept apart from `strikeHitChance` because the draw is
 * skipped only for these, never for a chance that the stages merely push to
 * 1 or above. Wide Open is the target's, so it skips the draw only for a
 * strike on its holder: every other strike keeps its draw.
 */
export function strikeIsSureHit(moveAccuracy: number, attacker: DungeonEntity, target: DungeonEntity): boolean {
    // "Sure hit" moves (accuracy === 0 means always hits in PMD)
    if (moveAccuracy === 0) return true;
    // Sure-Hit Attacker IQ skill — the holder's attacks never miss.
    if (iqSureHit(attacker)) return true;
    // Sure Shot (Lock-On, Mind Reader, EoS): the same, for a while.
    if (hasSureShot(attacker)) return true;
    // Wide Open (Glaive Rush): every strike on the holder hits.
    return isWideOpen(target);
}

/**
 * The probability, in [0, 1], that `attacker`'s move with `moveAccuracy`
 * (already scaled by any linked-chain tax) lands on `target`: 1 for a sure
 * hit (`strikeIsSureHit`), otherwise the PMD formula over accuracy and
 * evasion stages, the stage abilities and the accuracy IQ skills.
 *
 * `moveId` names the move for the weather's accuracy stages (Thunder in
 * sun: `weatherAccuracyStages`); without it the weather moves no stage.
 * `accuracyScalar` is a team ability's scale on the chance (Victory Star,
 * `abilityTeamAccuracyScalar`), read by the caller because who stands near
 * the attacker is the board's question; it is applied with or without No
 * Guard, since it is no stage.
 *
 * Held to 1 at the top. The roll is `rng() < p` with `rng()` in [0, 1), so a
 * chance above 1 and a chance of exactly 1 always hit alike.
 */
export function strikeHitChance(
    moveAccuracy: number,
    attacker: DungeonEntity,
    target: DungeonEntity,
    weather?: string | null,
    moveId?: string,
    accuracyScalar = 1,
): number {
    if (strikeIsSureHit(moveAccuracy, attacker, target)) return 1;

    // No Guard on either side (EoS): accuracy and evasion changes, good and
    // bad, count for nothing, and so do the holder's own accuracy and
    // dodging IQ skills. The move's own accuracy still decides.
    const attackerNoGuard = abilityIgnoresAccuracyStages(attacker);
    const targetNoGuard = abilityIgnoresAccuracyStages(target);
    if (attackerNoGuard || targetNoGuard) {
        return clamp01(
            (moveAccuracy / 100) *
                accuracyScalar *
                (attackerNoGuard ? 1 : iqAccuracyMultiplier(attacker)) *
                (targetNoGuard ? 1 : iqAccuracyPenalty(target)),
        );
    }

    // Compound Eyes: a permanent accuracy stage bonus (PMD +2). Whiffer
    // (doc 30 §1.1): the holder's own state takes stages OFF, in the same
    // units and at the same place — it never touches `statStages`, so it
    // ends with the state. Thunder's −2 in sun is the same kind of stage
    // (EoS's `MoveHitCheck` adds it beside Compound Eyes'). Clamped to the
    // 0–20 PMD stage range both ways.
    const accStage = Math.max(
        0,
        Math.min(
            20,
            (attacker.stats.statStages?.accuracy ?? 10) +
                abilityAccuracyStageBonus(attacker) +
                statusAccuracyStages(attacker) +
                weatherAccuracyStages(moveId, weather),
        ),
    );
    // Sand Veil (its weather) and Tangled Feet (its confusion) are
    // conditional evasion stages the holder carries but never OWNS in
    // `statStages` — see abilityEvasionStageBonus for why they are added
    // here instead of written into the stat.
    const evaStage = Math.min(
        20,
        (target.stats.statStages?.evasion ?? 10) +
            abilityEvasionStageBonus(target, weather, hasStatus(target, 'confusion')),
    );
    const accMultiplier = stageToMultiplier(accStage);
    const evaMultiplier = stageToMultiplier(evaStage);

    // PMD accuracy: moveAcc * (accMultiplier / evaMultiplier) / 100, then
    // the attacker's Concentrator raises it and the target's evasion IQ
    // skills (Quick Dodger / Clutch Performer / Concentrator) adjust it.
    return clamp01(
        ((moveAccuracy * accMultiplier) / evaMultiplier / 100) *
            accuracyScalar *
            iqAccuracyMultiplier(attacker) *
            iqAccuracyPenalty(target),
    );
}

/** The type a strike carries this use, and what it was worked out from. */
export interface StrikeMoveType {
    dungeonId: string | undefined;
    /** The attacker's held item by NAME, for Natural Gift. */
    naturalGiftItem: string | null;
    /** What Hidden Power / Natural Gift are this use (pmd-move-power.ts). */
    variableType: TypeName | undefined;
    conditions: readonly FloorConditionType[];
    /**
     * The type the calc is told this use has: the floor's retype (Ion
     * Deluge), or Normalize's Normal, when it applies.
     */
    floorType: TypeName | undefined;
    /**
     * An ability's conversion (Refrigerate's Ice for a Normal move), when it
     * applies. Never told to the calc, which converts the move itself off
     * the ability (pmd-damage hands it over exactly then), and comes before
     * the floor's retype, which then has no Normal move to retype.
     */
    abilityType: TypeName | undefined;
    /** The type every type-keyed reaction reads; none for a typeless swing. */
    effectType: TypeName | undefined;
    /**
     * What the damage calc is told this use's type is (`PMDDamageContext.moveType`),
     * so the roll, the type chart and every reaction read one type: the
     * floor's retype, else the variable type where it is not the dex's.
     * Absent when the move keeps its own type, and when an ability alone
     * converts it, which the calc works out itself (`abilityType`).
     */
    calcType?: TypeName;
}

/**
 * The species the damage roll reads for a body: the forme it fights in
 * (`DungeonEntity.formeSpecies`: Relic Song's Pirouette, Schooling's School
 * Form, Stance Change's Blade Forme), else its own. The roll takes the
 * same-type bonus and a weight-keyed move's weight off it, and the body's
 * live stats beside it are already the forme's (`reformStats`).
 *
 * A Primal rolls as its Primal (doc 109), so Primal Groudon is Ground and Fire
 * in the roll too. A Mega's species is not read here yet: Mega Charizard X
 * still rolls as a Fire/Flying Charizard.
 */
export function strikeSpeciesOf(entity: DungeonEntity): string {
    return entity.formeSpecies ?? primalSpeciesOf(entity.speciesName, entity.megaForme) ?? entity.speciesName;
}

/**
 * The held item that makes a forme's moves stronger (doc 109: the Adamant
 * Crystal's Steel and Dragon, every move in one of Ogerpon's masks), by the
 * name the damage calculator applies its own 20% rule under, which is the
 * only place the 20% is. Klutz silences it (`workingHeldItem`), as it
 * does every held bonus. Written only for such a holder, so every other
 * strike's context is what it always was. The enemy AI's estimate reads it too.
 */
export function formeItemOf(attacker: DungeonEntity): Pick<PMDDamageContext, 'attackerItem'> {
    const attackerItem = formeItemBoosting(strikeSpeciesOf(attacker), workingHeldItem(attacker));
    return attackerItem ? { attackerItem } : {};
}

/**
 * The type `attacker`'s `move` has on this floor. Hidden Power, Natural
 * Gift and Weather Ball take theirs from the dungeon, the held item and the
 * floor's weather; Ion Deluge then
 * retypes a Normal move (after the variable types, so a Hidden Power that
 * rolled Normal is caught too). A typeless regular attack has no type at
 * all, so Volt Absorb can't drink it and Type-Advantage Master can't sharpen
 * it — Tackle's Normal typing is an implementation detail of the damage
 * roll, not a property of the swing.
 */
export function strikeMoveType(
    attacker: DungeonEntity,
    move: PMDMove | null | undefined,
    context: TurnEngineContext,
    typeless = false,
): StrikeMoveType {
    const dungeonId = context.getDungeonId?.();
    // Natural Gift reads the held berry through the Klutz gate: a Klutz
    // holder's berry gives it nothing, as if it held none.
    const giftItem = workingHeldItem(attacker);
    const naturalGiftItem = giftItem ? (getItemDef(giftItem)?.name ?? null) : null;
    // Weather Ball's type is the floor's sky (EoS's `GetMoveTypeForMonster`),
    // so every type-keyed reaction (Flash Fire, Volt Absorb) reads that too.
    const weather = context.getWeather?.() ?? undefined;
    const attackerTypes = [...liveTypes(attacker)];
    // Aura Wheel's type follows Morpeko's mode (#6486, part 18), Ivy
    // Cudgel's Ogerpon's mask (doc 109 §11) and Raging Bull's the Tauros breed.
    const old = attacker.oldMoveTypes === true;
    const formeTypeOf = old ? oldFormeMoveType : formeMoveType;
    const formeType = move && !typeless ? formeTypeOf(attacker.speciesName, attacker.formeSpecies, move.id) : undefined;
    const variableType = move
        ? (variableMoveType(move.id, { dungeonId, naturalGiftItem, weather, attackerTypes }) ?? formeType)
        : undefined;
    const conditions = context.getFloorConditions?.() ?? [];
    // Normalize: every move the holder uses is Normal-type (its regular
    // attack stays typeless), read where Ion Deluge's floor retype is.
    // Refrigerate, Aerilate and Pixilate (#6486, part 14) are its sibling:
    // a Normal move is their type, before the floor can retype it.
    const normalizes = !typeless && !!move && abilityNormalizes(attacker);
    const abilityType = typeless || !move || normalizes
        ? undefined
        : abilityConvertedMoveType(attacker, move.id, variableType ?? move.type);
    const floorType = typeless || abilityType
        ? undefined
        : normalizes
          ? 'Normal'
          : floorMoveType(variableType ?? move?.type, conditions, move?.name, attacker);
    const effectType = typeless ? undefined : (floorType ?? abilityType ?? variableType ?? move?.type);
    const ownType = old ? formeType : variableType;
    const calcType = floorType ?? (ownType !== move?.type ? ownType : undefined);
    return {
        dungeonId,
        naturalGiftItem,
        variableType,
        conditions,
        floorType,
        abilityType,
        effectType,
        ...(calcType ? { calcType } : {}),
    };
}

/**
 * `attacker` as the user of `move` this use, for the effect it draws
 * (`userMoveEffect`): with the type the strike has. A status move strikes
 * nobody, so only the user's form speaks for it.
 */
export function strikeUser(attacker: DungeonEntity, move: PMDMove, context: TurnEngineContext): StrikeUser | undefined {
    const user = bodyMoveUser(attacker);
    if (!user || move.category === 'Status') return user;
    // An old Colosseum bout rolled a breed's Raging Bull as the breed's type and read
    // it as Normal (`oldMoveTypes`): it is drawn as it rolled.
    const rolled = attacker.oldMoveTypes ? formeMoveType(attacker.speciesName, attacker.formeSpecies, move.id) : undefined;
    const strikeType = rolled ?? strikeMoveType(attacker, move, context).effectType;
    return strikeType ? { ...user, strikeType } : user;
}

/** What a screen knows of the floor that a move's type is read off (`DungeonTurnStore.strikeFloor`). */
export interface StrikeFloor {
    readonly weather: string | null;
    readonly conditions: readonly FloorConditionType[];
    readonly dungeonId?: string;
}

/**
 * A dungeon body, live or as the HUD's snapshot, as the user of its moves on
 * `floor`: every list, card and box that is handed it shows the type its next
 * strike would have (`userMoveDetails`), by the rule the strike itself reads
 * (`strikeMoveType`). A status move strikes nobody and keeps its own. For a
 * choice that outlasts the floor (a move to learn or forget) hand
 * `bodyMoveUser` instead: this sky is not the move's.
 */
export function liveMoveUser(
    body: Pick<DungeonEntity, 'speciesName' | 'formeSpecies' | 'stats' | 'statuses' | 'heldItem' | 'neutralizingGas'> | null | undefined,
    floor: StrikeFloor,
): MoveUser | undefined {
    const user = bodyMoveUser(body);
    if (!user || !body?.stats) return user;
    const context = {
        getWeather: () => floor.weather,
        getFloorConditions: () => floor.conditions,
        getDungeonId: () => floor.dungeonId,
    } as Partial<TurnEngineContext> as TurnEngineContext;
    return {
        ...user,
        typeNow: moveName => {
            const move = moveOrNull(moveName);
            // `strikeMoveType` reads the fields picked above and no others.
            return move && move.category !== 'Status' ? strikeMoveType(body as DungeonEntity, move, context).effectType : undefined;
        },
    };
}

/**
 * The attacker's stat stages, raised for the Cheerleader IQ aura: if a
 * living SAME-SIDE ally on one of the 8 neighbouring tiles holds Cheerleader,
 * Attack & Sp. Atk go up CHEERLEADER_ATK_STAGES. Returns the original object
 * when there's no boost (no clone, so the common path is allocation-free and
 * a Cheerleader-less fight — e.g. the combat goldens — is byte-identical).
 */
export function cheerleaderAdjustedStages(
    attacker: DungeonEntity,
    context: TurnEngineContext,
): DungeonEntity['stats']['statStages'] {
    const stages = attacker.stats.statStages;
    const attackerIsTeam = attacker.isPlayer || attacker.isAlly;
    for (let dx = -1; dx <= 1; dx++) {
        for (let dy = -1; dy <= 1; dy++) {
            if (dx === 0 && dy === 0) continue;
            const ally = context.getEntityAt({
                x: attacker.position.x + dx,
                y: attacker.position.y + dy,
            });
            if (
                ally &&
                ally.id !== attacker.id &&
                ally.stats.hp > 0 &&
                (ally.isPlayer || ally.isAlly) === attackerIsTeam &&
                iqCheerleader(ally)
            ) {
                return {
                    ...stages,
                    atk: Math.min(20, stages.atk + CHEERLEADER_ATK_STAGES),
                    spAtk: Math.min(20, stages.spAtk + CHEERLEADER_ATK_STAGES),
                };
            }
        }
    }
    return stages;
}

/**
 * Who counts as "an ally on the floor" for `entity` — the Plus/Minus
 * pairing, and nothing else so far. Floor-WIDE (the pair's lines say "on
 * its side of the floor", not "next to it"), so it asks the context for the whole side
 * rather than walking the eight neighbours the way Cheerleader does.
 *
 * A hostile's companions are the other hostiles; a team member's are the
 * party — the LEADER included, which is why the leader is asked for
 * separately: `getAllAllies` deliberately excludes them, so without this
 * a Minus ally would never find the Plus on the Pokémon walking in front
 * of it while the leader found the ally fine. Returns an empty list when
 * the context offers neither hook, which is the right answer for a bare
 * spec harness: no partner, no boost.
 */
/** Supreme Overlord's count for a holder's strike, or nothing (`attackerFaintedTeammates`). */
function faintedTeamOf(attacker: DungeonEntity, context: TurnEngineContext): Pick<PMDDamageContext, 'attackerFaintedTeammates'> {
    if (!abilityCountsFaintedTeam(attacker)) return {};
    const fallen = context.faintedTeammates?.(attacker) ?? 0;
    return fallen > 0 ? { attackerFaintedTeammates: fallen } : {};
}

/**
 * The abilities of the other bodies on the floor that reach this hit
 * (#6486, part 20): Battery and Power Spot of the attacker's teammates near
 * it, Friend Guard of the target's, and the auras and Ruins of any body in
 * reach of either. Each field is written only when it names one.
 */
function damageAurasOf(
    attacker: DungeonEntity,
    target: DungeonEntity,
    context: TurnEngineContext,
): Pick<PMDDamageContext, 'attackerTeamAbilities' | 'defenderTeamAbilities' | 'fieldAbilities'> {
    const bodies = context.getFloorBodies?.() ?? [];
    if (bodies.length === 0) return {};
    const power = abilityTeamPowerAround(attacker, bodies);
    const guards = abilityTeamGuardsAround(attacker, target, bodies);
    const field = abilityFieldAurasAround(attacker, target, bodies);
    return {
        ...(power.length > 0 ? { attackerTeamAbilities: power } : {}),
        ...(guards.length > 0 ? { defenderTeamAbilities: guards } : {}),
        ...(field.length > 0 ? { fieldAbilities: field } : {}),
    };
}

export function floorCompanionsOf(
    entity: DungeonEntity,
    context: TurnEngineContext,
): readonly DungeonEntity[] {
    if (!entity.isPlayer && !entity.isAlly) return context.getAllEnemies?.() ?? [];
    const leader = context.getTeamLeader?.();
    const allies = context.getAllAllies?.() ?? [];
    return leader ? [leader, ...allies] : allies;
}

/**
 * On the player's team, as Explorers of Sky's explosion reads it
 * (`!is_not_team_member`): the player, its allies and every peer's body.
 * A team member caught in a blast loses half its current HP; anyone else
 * takes the blast's flat number (`move-rules/self-ko.ts`).
 */
export function onPlayerTeam(body: DungeonEntity): boolean {
    return body.isPlayer === true || body.isAlly === true || body.isRemotePeer === true;
}

/** A bag item's guard against explosions (doc 88 §8 EX-6f), written only for a body with one. */
function explosionGuardOf(target: DungeonEntity): Pick<PMDDamageContext, 'defenderExplosionGuard'> {
    const held = exclusiveExplosionGuard(target.stats);
    return held ? { defenderExplosionGuard: held.guard } : {};
}

/** `getPMDMove`, with an unknown move as `null` the way the resolver reads it. */
function moveOrNull(moveName: string): PMDMove | null {
    try {
        return getPMDMove(moveName);
    } catch {
        return null;
    }
}

/**
 * The four stats a hit reads off a body, as it has them now. Every caller of
 * the damage calc that has a body passes these (`strikeDamageContext`, the
 * enemy AI's knockout estimate), so the roll and the estimate read one
 * number.
 */
export function battleStatsOf(entity: DungeonEntity): PMDBattleStats {
    const { atk, def, spAtk, spDef, speed } = entity.stats;
    return { atk, def, spAtk, spDef, speed };
}

/**
 * The damage context's `terrain`: the floor's terrain when one is on it,
 * else nothing, so a strike on a floor without one keeps the context it
 * always had. The enemy AI's estimate reads it too.
 */
export function terrainOf(conditions: readonly FloorConditionType[]): Pick<PMDDamageContext, 'terrain'> {
    const terrain = activeTerrain(conditions);
    return terrain ? { terrain } : {};
}

/**
 * The damage context's `strongWinds`: Delta Stream's holder stands on the
 * floor (#6486, part 16), read off every body this game knows there, the
 * two in the hit when the context lists none. Written only when one does,
 * so every other strike keeps the context it always had. The enemy AI's
 * estimate reads it too.
 */
export function strongWindsOf(
    context: TurnEngineContext,
    attacker: DungeonEntity,
    target: DungeonEntity,
): Pick<PMDDamageContext, 'strongWinds'> {
    return abilityStrongWindsOnFloor(context.getFloorBodies?.() ?? [attacker, target]) ? { strongWinds: true } : {};
}

/**
 * The attacker's `typeMatchupUp` items (doc 88 §8 EX-6c), written only when
 * the bag gives one, so every other strike's context is what it always was.
 * The enemy AI's estimate for a partner reads it too.
 */
export function bagMatchupsOf(attacker: DungeonEntity): Pick<PMDDamageContext, 'attackerMatchups'> {
    const attackerMatchups = exclusiveTypeMatchups(attacker.stats);
    return attackerMatchups.length > 0 ? { attackerMatchups } : {};
}

/**
 * Everything `calculatePMDDamage` reads about this strike beyond the two
 * species and the move: the real bodies' HP, level, stats, stages and abilities,
 * the floor's weather and conditions, the variable-power inputs `use`
 * settled, and the type this use carries (`strikeMoveType`). `isCritical`
 * is the crit roll's outcome, which the resolver draws before asking.
 */
export function strikeDamageContext(
    attacker: DungeonEntity,
    target: DungeonEntity,
    moveName: string,
    use: StrikeUse,
    context: TurnEngineContext,
    isCritical: boolean,
    /** This is the typeless regular attack wearing Tackle's stats. */
    typeless = false,
): Partial<PMDDamageContext> {
    const move = moveOrNull(moveName);
    const rule = move ? moveDamageRule(move.id) : undefined;
    const { dungeonId, naturalGiftItem, conditions, calcType } = strikeMoveType(attacker, move, context, typeless);
    const { hits } = getMoveMechanics(moveName);
    // The regular attack wears Tackle's stats but is not Tackle: it never ranks.
    const moveRank = typeless || !move ? 1 : strikeMoveRank(attacker, move.id, use);
    return {
        // Variable-power context (pmd-move-power.ts). Each field is
        // read only by the moves whose rule names it.
        magnitudeLevel: use.magnitudeLevel,
        stockpileCount: use.stockpileCount,
        presentPower: use.presentPower,
        psywaveRatio: use.psywaveRatio,
        dungeonId,
        naturalGiftItem,
        // The real bodies' HP, for the fixed-damage family — the
        // calc's own Pokemon has species HP, never these.
        attackerHp: attacker.stats.hp,
        defenderHp: target.stats.hp,
        // An explosion's bite reads the body's side and live types.
        defenderOnTeam: onPlayerTeam(target),
        defenderTypes: [...liveTypes(target)],
        ...explosionGuardOf(target),
        // Both sides' types, when a state or a bag item changed them (docs 98, 88).
        ...retypedContext(attacker, target),
        // Where a two-turn move's charge turn hid the target (Dig's
        // underground, Fly's sky): read by the moves that double there.
        defenderHiddenIn: hiddenPlaceOf(target.stats.charging?.moveName) ?? undefined,
        attackerHalfSpeed: (attacker.stats.travelSpeed ?? 1) < 1,
        attackerFaster: (attacker.stats.travelSpeed ?? 1) > (target.stats.travelSpeed ?? 1),
        // Stomping Tantrum: the record the user's previous use left
        // (`move-outcome.ts`), not yet overwritten by this one.
        attackerLastMoveFailed: attacker.stats.lastMoveFailed === true,
        // Rage Fist: the hits the user has taken on this floor.
        attackerHitsTaken: attacker.stats.hitsTaken ?? 0,
        // Acrobatics doubles only for an empty hand.
        attackerHoldsItem: !!attacker.heldItem,
        // Poltergeist is damage only on a target that holds one.
        defenderHoldsItem: !!target.heldItem,
        // The regular attack is no move, and a mask strengthens moves.
        ...(typeless ? {} : formeItemOf(attacker)),
        // A body with no roster IQ (a wild Pokémon, an escort) has 0.
        attackerIq: attacker.stats.iq ?? 0,
        movePpFraction: rule === 'pp' ? context.movePpFraction?.(attacker, moveName) : undefined,
        // Facade, Wake-Up Slap, Smelling Salts (doc 83 §3.18).
        ...(typeless ? {} : conditionContext(rule, attacker, target)),
        hitsOverride: hits ? 1 : undefined,
        attackerLevel: attacker.stats.level,
        defenderLevel: target.stats.level,
        // Cheerleader IQ: an adjacent ally raises the attacker's offenses.
        attackerStatStages: cheerleaderAdjustedStages(attacker, context),
        defenderStatStages: chargingStages(target),
        // Gastro Acid (dungeon moves 2/2): a suppressed ability is
        // no ability to the calc either.
        attackerAbility: activeAbility(attacker),
        defenderAbility: activeAbility(target),
        // Both abilities, as Explorers of Sky gives them.
        attackerAbilities: activeAbilities(attacker),
        defenderAbilities: activeAbilities(target),
        // Foresight / Odor Sleuth: an Exposed Ghost takes Normal and
        // Fighting moves at the type chart's own value.
        ...(isExposed(target) ? { defenderExposed: true } : {}),
        ...bagMatchupsOf(attacker),
        // Live HP + status state: pinch abilities (Torrent etc.),
        // engine-side HP gates (Defeatist/Multiscale), and the PMD
        // Guts/Marvel Scale modifiers all read these — the full-HP/
        // no-status defaults kept them permanently inert (or, for
        // Multiscale, permanently ON)
        attackerHpFraction: attacker.stats.maxHp > 0 ? attacker.stats.hp / attacker.stats.maxHp : 1,
        defenderHpFraction: target.stats.maxHp > 0 ? target.stats.hp / target.stats.maxHp : 1,
        // Guts / Marvel Scale want "is something WRONG with it" —
        // the defensive half lives in the same array, and a Reflect
        // is not a burn to profit from. A Comatose target counts as
        // asleep, so Hex hits it as it hits a sleeper.
        attackerHasStatus: hasAfflictingStatus(attacker),
        defenderHasStatus: hasAfflictingStatus(target) || countsAsAsleep(target),
        // Venoshock's rule: poison alone, not any affliction.
        defenderPoisoned: isPoisoned(target),
        isCritical,
        isTeamMember: context.neutralSides === true || attacker.isPlayer || attacker.isAlly,
        weather: context.getWeather?.() ?? undefined,
        // Quark Drive's terrain (#6486, part 15), as the sky above is
        // Protosynthesis's. Written only when a terrain is on the floor.
        ...terrainOf(conditions),
        // Delta Stream's winds (#6486, part 16), off the floor's bodies.
        ...strongWindsOf(context, attacker, target),
        // The bodies' stats as they are (owner 2026-12-07): vitamins, a
        // held item, Aggressor / Defender, an outlaw's edge, a Mega forme,
        // a level cap and a Colosseum kit are all already in them. Foul
        // Play's and Body Press's stat comes off these too.
        attackerStats: battleStatsOf(attacker),
        defenderStats: battleStatsOf(target),
        // Erratic Player IQ sharpens type match-ups in the damage roll.
        iqSkills: iqErraticPlayer(attacker) ? ['Erratic Player'] : [],
        typeless,
        // Rivalry's gender term (doc 16). Derived, never rolled —
        // `genderOf` reads the id, so asking costs no seeded draw
        // and every peer gets the same answer for the same mob.
        attackerGender: genderOf(attacker),
        defenderGender: genderOf(target),
        // Plus / Minus: live only while the other half of the pair is
        // on the floor, which is a board question the calc can't ask.
        pairSpecialScalar: abilityPairSpecialScalar(attacker, floorCompanionsOf(attacker, context)),
        // Supreme Overlord (#6486, part 9): its side's fallen on this floor,
        // a count only the engine keeps. Written only for a holder with a
        // count, so every other strike's context is what it always was.
        ...faintedTeamOf(attacker, context),
        // Stakeout (#6486, part 14): written only for a holder whose target
        // arrived this turn, so every other strike's context is unchanged.
        ...(abilityStakesOut(attacker) && context.arrivedThisTurn?.(target) === true
            ? { defenderArrivedThisTurn: true }
            : {}),
        // Battery, Power Spot, Friend Guard and the auras and Ruins of the
        // bodies near the hit (#6486, part 20). Written only when one is in
        // reach, so every other strike's context is what it always was.
        ...damageAurasOf(attacker, target, context),
        // The floor conditions the calc has to know (floor-conditions.ts).
        ...(conditions.includes('gravity') ? { gravity: true } : {}),
        // Smack Down's Grounded (doc 83 §3.11): Gravity for the target alone.
        // Written only for a held-down target, so every other strike's
        // context is what it always was.
        ...(isHeldDown(target) ? { defenderGrounded: true } : {}),
        ...(wonderRoomActive(conditions) ? { wonderRoom: true } : {}),
        ...(calcType ? { moveType: calcType } : {}),
        ...(attacker.oldMoveTypes ? { oldMoveTypes: true } : {}),
        // The attacker's rank in this move (doc 87 §3.1). Only a rank above
        // 1 is written, so a rankless strike's context is what it always was.
        ...(moveRank > 1 ? { moveRank } : {}),
    };
}
