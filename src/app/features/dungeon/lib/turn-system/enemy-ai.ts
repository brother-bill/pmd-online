import type { TypeName } from '@pkmn/data';
import { movementCornersClear, movementWallBlocker, reachFor } from './movement-corners';
import type { Direction8 } from '../../../../shared/types/grid';
import {
    answersWithStrike,
    calculatePMDDamage,
    calcPMDTypeEffectiveness,
    eosMoveAiWeight,
    fewestHitCount,
    oldFormeMoveType,
    getMoveMechanics,
    getPMDMove,
    leavesOneHp,
    moveDamageRule,
    pmdGenerations,
} from '../../../../shared/lib/pokemon-data';
import { BALANCE, isMoveBpAllowedForEnemy } from '../../../../shared/config/balance.config';
import { chance, pick, shuffleInPlace, weightedIndex } from '../../../../shared/lib/util/rng';
import { ALL_OFFSETS, chebyshev, DIRECTION_OFFSETS, isAdjacent, PMD_DIRECTIONS } from '../../../../shared/lib/grid/grid-util';
import { areHostile, isEnemy, isNeutralToAi, isWalkingPartyAlly, swapsPastShopkeeper } from './entity-queries';
import type { DungeonEntity, EntityAction, TurnEngineContext } from './entity-types';
import { bagMatchupsOf, battleStatsOf, formeItemOf, strikeMoveAccuracy, strikeMoveType, strikeSpeciesOf, strongWindsOf, terrainOf } from './strike-inputs';
import type { StatusType } from '../../../../shared/types/status';
import type { GridPosition } from '../../../../shared/types/grid';
import { DungeonPathfinder } from './dungeon-pathfinder';
import { traversalOf } from './terrain-traversal';
import { RangeResolver, liveMoveReach, passesWallCorner } from './range-resolver';
import {
    iqEfficiencyExpert,
    iqExpGoGetter,
    iqWeakTypePicker,
    iqErraticPlayer,
    iqTrapAvoider,
    iqLavaEvader,
    iqHouseAvoider,
    iqDedicatedTraveler,
    iqEscapistFleeing,
} from './iq-skills';
import {
    AURORA_VEIL_MOVE,
    CURSE_MOVE,
    DECOY_MOVE,
    BEAT_UP_MOVE,
    DEFENSIVE_STATUS_MOVES,
    FLING_MOVE,
    HEALING_WISH_MOVE,
    INGRAIN_MOVE,
    FLOOR_CONDITION_MOVES,
    HAZE_MOVE,
    isCallableMove,
    MOVE_CALLERS,
    MOVE_HEALS,
    MOVE_INFLICTED_STATUSES,
    NAPPING_MOVE,
    PAIN_SPLIT_MOVE,
    POISONED_ONLY_BOOSTS,
    PSYCH_UP_MOVE,
    PSYCH_UP_STAGES,
    PSYCHO_SHIFT_MOVE,
    PURIFY_MOVE,
    SELF_ATTACK_BOOSTS,
    SOURCELESS_INFLICTED,
    SPITE_MOVE,
    STAGE_SWAP_MOVES,
    STRENGTH_SAP_MOVE,
    strikesOnCast,
    TEAM_CURE_MOVES,
    TOPSY_TURVY_MOVE,
    UPROAR_MOVE,
    WEATHER_SETTING_MOVES,
    type StageKey,
} from './move-support';
import {
    drawsAttacks,
    countsAsAsleep,
    sleepsUntilRoused,
    hasAfflictingStatus,
    hasStatus,
    isBlinded,
    isExposed,
    isInvisibleToEnemies,
    isPoisoned,
    mapDexStatus,
    statusRefused,
    walkBlocker,
} from './status-engine';
import { isOppositeGender } from './gender';
import { weatherSightRange } from './weather-rules';
import { allyTacticRules, type AllyTacticRules } from './ally-tactics';
import {
    allyDamageOptions,
    bestAllyDamageOption,
    isScoredPartner,
    isSelfKoMove,
    type AllyDamageOption,
} from './ally-move-scoring';
import { crowdSafeStep, lowHpStepBack } from './ally-positioning';
import { bondedOnFloor, leavesBondedFoe } from './spare-bonded-foe';
import {
    abilityBlocksMoveFlag,
    abilityMoveType,
    abilityTurnsStatusMove,
    activeAbilities,
    activeAbility,
    isAimedStatusMove,
    withAbilitiesSuppressed,
} from './ability-engine';
import { explosionFizzles } from './explosion-blast';
import { heldBonuses } from './held-item-gate';
import { castFails } from './cast-fails';
import { chargingStages, conditionContext, moveFailsOn, targetSparedBy, wastedOn } from './move-conditions';
import { hasLiveType, liveTypes, retypedContext, typeStateChangesNothing, typesUnder } from './live-types';

/**
 * PMD-faithful enemy AI.
 *
 * Behavior modeled after Pokemon Mystery Dungeon: Red/Blue Rescue Team:
 * - Room/corridor awareness affects sight range and wander patterns
 * - Enemies remember the player's last known position for up to 4 turns
 * - Diagonal-first movement when pursuing a target
 * - Corridor wandering follows the corridor instead of random movement
 * - Action priority: ranged attack → melee attack → pursue → track memory → wander
 *
 * How a move is chosen depends on who is choosing:
 * - A WILD Pokémon on a dungeon floor draws as Explorers of Sky's AI does
 *   (`eosMoveDraw`, owner 2026-12-09, docs/audit/wild-move-variance.md):
 *   one weighted draw over its moves and the regular attack, then a check
 *   that the drawn move reaches; one that cannot is the regular attack
 *   beside the target and no attack further off.
 * - A BOSS (and a Colosseum fighter, and a teammate's mirror) keeps the
 *   tuned picker: it fires the first ranged damaging move in slot order
 *   that reaches its target, and in melee makes one weighted draw over its
 *   moves (`pickBestMove`: base power ×1.5 super-effective, ×0.5 resisted,
 *   status moves as shares of the best). That table is part of a guardian's
 *   difficulty, so it stays as it is.
 * - A PARTNER (`isScoredPartner`: the player's own ally outside the
 *   Colosseum) scores every usable damaging move and the typeless regular
 *   attack in every facing from where it stands, by expected damage on the
 *   real stats (type, STAB, accuracy, HP left, knock-outs, multi-hit,
 *   charge turns, recoil) through `ally-move-scoring.ts`, and takes the
 *   best with no draw. Its status and team-support moves get their shares
 *   of that pick and one weighted draw decides (`pickPartnerMove`), at
 *   range as in melee; at range a move is offered only where its own range
 *   reaches, and a self attack boost joins them. With no damaging move that
 *   reaches, a status move whose range does still competes with closing in
 *   (`partnerRangedSupport`, owner 2026-12-09). It never casts at a target
 *   its move cannot touch, and never a self-KO move.
 *   When nothing reaches and its order lets it step toward a foe, the step
 *   goes past the crowd rule (`avoidCrowd`, `crowdSafeStep` in
 *   `ally-positioning.ts`): no tile `BALANCE.allyCrowdFoes` foes could
 *   strike while another step gives it a ranged shot, or holding keeps it
 *   beside the leader. A shot that already reaches is fired, with no look
 *   ahead at what a step would score.
 */


/** What the AI is looking at when it scores a status move. */
interface StatusMoveSituation {
    /** The foes being scored against. */
    targets: DungeonEntity[];
    /** Chebyshev distance to the nearest of them (Infinity if none). */
    nearest: number;
    /** The entity doing the scoring — the G4b rows are about it as much as them. */
    user: DungeonEntity;
    /** The board, for the rows that have to look at a tile (the decoy's). */
    context?: TurnEngineContext;
}

function situationFor(
    user: DungeonEntity,
    targets: DungeonEntity[],
    context?: TurnEngineContext,
): StatusMoveSituation {
    return {
        user,
        targets,
        context,
        nearest: targets.reduce(
            (min, t) => Math.min(min, chebyshev(user.position, t.position)),
            Infinity,
        ),
    };
}

/**
 * The state a status move grants. `'decoy'` is the odd one out: Substitute
 * stands a BODY up rather than putting anything in a `statuses` array, but it
 * is the same kind of decision to the AI ("is spending this turn on setup
 * worth it?"), so it gets a pseudo-state and a row in the table below rather
 * than a branch of its own.
 */
type GrantedState = StatusType | 'decoy';

/**
 * What does casting this move actually put on the board? Defensive table
 * first (the Protect family collapses five names onto one state), then the
 * moves the dex can't describe, then the dex's own volatile/status —
 * which is how G4b (Leech Seed, Taunt, Encore, Attract) and G4c's Ingrain,
 * Torment and Disable are known here without being named here.
 */
/**
 * The self-cast state a defensive or reactive move lays on this board
 * (`DEFENSIVE_STATUS_MOVES`), or undefined. Shell Trap lays its trap only
 * where one can be sprung (`trapsSpring`, doc 83 §3.15); anywhere else (a
 * party floor, the Colosseum, no board) it is the strike it casts as.
 */
function selfStateOnBoard(moveName: string, context: TurnEngineContext | undefined): StatusType | undefined {
    const state = DEFENSIVE_STATUS_MOVES[moveName];
    if (state && answersWithStrike(moveName) && context?.trapsSpring?.() !== true) return undefined;
    return state;
}

function grantedStateOf(moveName: string): GrantedState | null {
    const defensive = DEFENSIVE_STATUS_MOVES[moveName];
    if (defensive) return defensive;
    if (moveName === DECOY_MOVE) return 'decoy';
    if (moveName === CURSE_MOVE) return 'curse';
    const inflicted = MOVE_INFLICTED_STATUSES[moveName];
    if (inflicted) return inflicted;
    const dex = pmdGenerations.get(9).moves.get(moveName);
    if (!dex) return null;
    if (dex.volatileStatus) return mapDexStatus(String(dex.volatileStatus));
    return dex.status ? mapDexStatus(dex.status) : null;
}

/**
 * What laying a type change on one of the foes is worth: a status turn when
 * it raises the most one of the user's own damaging moves does to a foe,
 * nothing otherwise. Reads each foe as it would be with the state on it.
 */
function typeChangeShare(s: StatusMoveSituation, state: StatusType): number {
    const gen = pmdGenerations.get(9);
    const best = (types: readonly TypeName[]): number =>
        s.user.moves.reduce((max, name) => {
            try {
                const move = getPMDMove(name);
                if (move.category === 'Status') return max;
                const type = abilityMoveType(s.user, move);
                return Math.max(max, types.length > 0 ? calcPMDTypeEffectiveness(type, [...types], gen) : 1);
            } catch {
                return max;
            }
        }, 0);
    const helps = s.targets.some(
        t => !hasStatus(t, state) && !typeStateChangesNothing(t, state) && best(typesUnder(t, state)) > best(liveTypes(t)),
    );
    return helps ? BALANCE.aiStatusMoveScore : 0;
}

/**
 * Situational weights for the states the engine models specifically (doc 30
 * §1.1 — G4a's defensive half and G4b's utility half), as a share of the best
 * damaging move's score: the same currency every other status move is scored
 * in. A row that answers 0 is simply not a candidate this turn.
 *
 * This is the scoring table, not a special case. Everything a row needs is on
 * the `situation`, so a new state is a new row and nothing else — and the
 * afflictions that want no special reasoning (`undefined`) fall through to
 * the generic "is the target already suffering something" heuristic.
 */
const STATUS_MOVE_SCORING: Record<GrantedState, ((s: StatusMoveSituation) => number) | undefined> =
    {
        // ─── G4a: states the user puts on ITSELF ───
        // A guard is a read on an incoming hit: worth a turn only with
        // somebody actually next to you, near-worthless across the room.
        protect: s =>
            s.nearest <= 1 ? BALANCE.aiProtectScoreAdjacent : BALANCE.aiProtectScoreDistant,
        // Screens are worth a turn only against a foe of the matching
        // category — Reflect against a Machop, Light Screen against a Gastly.
        reflect: s =>
            hasMoveOfCategory(s.targets, 'Physical')
                ? BALANCE.aiScreenScoreMatched
                : BALANCE.aiScreenScoreUnmatched,
        lightScreen: s =>
            hasMoveOfCategory(s.targets, 'Special')
                ? BALANCE.aiScreenScoreMatched
                : BALANCE.aiScreenScoreUnmatched,
        safeguard: () => BALANCE.aiDefensiveUtilityScore,
        mist: () => BALANCE.aiDefensiveUtilityScore,
        // The reactive states pay out only on hits of their own kind.
        counter: s =>
            hasMoveOfCategory(s.targets, 'Physical')
                ? BALANCE.aiReactiveScoreMatched
                : BALANCE.aiReactiveScoreUnmatched,
        mirrorCoat: s =>
            hasMoveOfCategory(s.targets, 'Special')
                ? BALANCE.aiReactiveScoreMatched
                : BALANCE.aiReactiveScoreUnmatched,
        metalBurst: () => BALANCE.aiReactiveScoreMatched,
        // Shell Trap's trap holds until the user's next turn, and only a foe
        // next to it can spring it, by any physical move or the regular
        // attack, which every foe has (doc 83 §3.15).
        shellTrap: s => (s.nearest <= 1 ? BALANCE.aiReactiveScoreMatched : BALANCE.aiReactiveScoreUnmatched),
        // Vital Throw answers what Counter answers. Rage pays on any hurt, so
        // it wants only a foe to be hurt by.
        vitalThrow: s =>
            hasMoveOfCategory(s.targets, 'Physical')
                ? BALANCE.aiReactiveScoreMatched
                : BALANCE.aiReactiveScoreUnmatched,
        enraged: s => (s.targets.length > 0 ? BALANCE.aiReactiveScoreMatched : BALANCE.aiReactiveScoreUnmatched),
        // A free body between you and the foe — worth most when the foe is
        // already on top of you, still worth something while it closes.
        decoy: s =>
            s.nearest <= 1 ? BALANCE.aiDecoyScoreAdjacent : BALANCE.aiDecoyScoreDistant,

        // ─── G4b: states laid on the FOE ───
        // Each asks the same question: is there a target this actually costs
        // something? Re-seeding the seeded, re-taunting the taunted, or
        // charming somebody who can't be charmed are all wasted turns.
        leechSeed: s => scoreIfAnyTargetLacks(s, 'leechSeed', BALANCE.aiLeechSeedScore),
        curse: s =>
            // Non-Ghost Curse is the self-cast stat trade, not a bleed — it
            // is steady utility and costs no HP, so it scores like one.
            !hasLiveType(s.user, 'Ghost')
                ? BALANCE.aiDefensiveUtilityScore
                : scoreIfAnyTargetLacks(s, 'curse', BALANCE.aiCurseScore),
        taunt: s =>
            s.targets.some(t => !hasStatus(t, 'taunt') && carriesStatusMove(t))
                ? BALANCE.aiTauntScoreMatched
                : BALANCE.aiLockScoreUnmatched,
        encore: s =>
            s.targets.some(t => !hasStatus(t, 'encore') && !!t.stats.lastMoveUsed)
                ? BALANCE.aiEncoreScoreMatched
                : BALANCE.aiLockScoreUnmatched,
        infatuation: s =>
            s.targets.some(t => !hasStatus(t, 'infatuation') && isOppositeGender(s.user, t))
                ? BALANCE.aiInfatuationScore
                : BALANCE.aiLockScoreUnmatched,

        // ─── G4c: the four the dex could already describe ───
        // Ingrain roots the user, so it is the one state here whose cost
        // falls on the caster: only worth a turn with nothing adjacent and
        // HP to win back. Rooting yourself next to a Machop is a free hit
        // for the Machop, every turn, and the AI must never choose it.
        ingrain: s =>
            s.nearest > 1 && s.user.stats.hp < s.user.stats.maxHp * BALANCE.aiIngrainHpFraction
                ? BALANCE.aiIngrainScore
                : 0,
        // The song reaches the floor, so its `targets` are the floor's foes
        // as RangeResolver answers them (`statusMoveTargets`), the bodies the
        // resolver will roll against: a Ghost inside a wall is not one.
        perishSong: s => scoreIfAnyTargetLacks(s, 'perishSong', BALANCE.aiPerishSongScore),
        // Taunt and Encore's shape: a foe with nothing cast yet has no last
        // move to take away, so there is nothing for either lock to shut.
        torment: s =>
            s.targets.some(t => !hasStatus(t, 'torment') && !!t.stats.lastMoveUsed)
                ? BALANCE.aiTormentScoreMatched
                : BALANCE.aiLockScoreUnmatched,
        disable: s =>
            s.targets.some(t => !hasStatus(t, 'disable') && !!t.stats.lastMoveUsed)
                ? BALANCE.aiDisableScoreMatched
                : BALANCE.aiLockScoreUnmatched,

        // ─── G4d: the exotics a move can actually reach ───
        // Rest is Ingrain's shape with the stakes raised: the user is asleep
        // for it, not merely rooted, so it needs BOTH nothing adjacent and
        // real HP to win back — at a lower fraction than Ingrain's, because
        // the downside is worse. Napping in front of a Machop is a free kill
        // and the AI must never choose it.
        napping: s =>
            s.nearest > 1 && s.user.stats.hp < s.user.stats.maxHp * BALANCE.aiNappingHpFraction
                ? BALANCE.aiNappingScore
                : 0,
        // Sleep plus a bleed, so it outscores a plain sleep — and, like every
        // other lock here, it is worth nothing against a floor already dreaming.
        nightmare: s => scoreIfAnyTargetLacks(s, 'nightmare', BALANCE.aiNightmareScore),
        // Foresight / Odor Sleuth do nothing at all to a non-Ghost, and
        // `apply` refuses those outright — so the score has to ask the same
        // question or the AI would spend turns being refused.
        exposed: s =>
            s.targets.some(t => !hasStatus(t, 'exposed') && hasLiveType(t, 'Ghost'))
                ? BALANCE.aiExposedScoreMatched
                : BALANCE.aiLockScoreUnmatched,
        // Magnet Rise is a self-cast type immunity: worth a turn only against
        // something that actually carries Ground.
        magnetRise: s =>
            hasMoveOfType(s.targets, 'Ground')
                ? BALANCE.aiMagnetRiseScoreMatched
                : BALANCE.aiLockScoreUnmatched,

        // The four G4d states no MOVE produces — a Blinker Seed, an Invisify
        // Orb, Grimy Food, Run Away and Stench are their only sources, so
        // there is no cast for a weight to apply to. `undefined` is the
        // honest entry: if one ever gets a move, it gets a row here.
        // (What a blinkered Pokémon DOES is `blinkeredTurn`'s, not a score.)
        blinker: undefined,
        terrified: undefined,
        muzzled: undefined,
        invisible: undefined,
        // The lookalike seeds' two (doc 06 §3.12): a Dropeye Seed and a Slip
        // Seed are their only sources, so the same honest `undefined`.
        dropeye: undefined,
        slip: undefined,
        // Charged (#6486, part 21): Wind Power and Electromorphosis lay it,
        // never a move (the move Charge only raises a stage here).
        charged: undefined,
        // Wide Open (doc 83 §3.11): Glaive Rush lays it on its own user as
        // the price of a damaging move, never a cast there is a weight for.
        wideOpen: undefined,
        // Grounded (doc 83 §3.11): Smack Down and Thousand Arrows lay it as
        // a damaging move's rider, never a cast there is a weight for.
        grounded: undefined,

        // The type changes laid on a foe (doc 98): worth a turn only when
        // the foe's new types take more from one of the user's own moves. A
        // Soak from a body with no Electric or Grass move helps nobody.
        soaked: s => typeChangeShare(s, 'soaked'),
        magicPowdered: s => typeChangeShare(s, 'magicPowdered'),
        forestCursed: s => typeChangeShare(s, 'forestCursed'),
        trickOrTreated: s => typeChangeShare(s, 'trickOrTreated'),
        // Laid on the user by Double Shock and Roost, never a cast of its own.
        discharged: undefined,
        roosting: undefined,
        // Laid by eating a berry (doc 07 §6), never by a cast.
        poisonGuard: undefined,
        paralysisGuard: undefined,
        sleepGuard: undefined,
        burnGuard: undefined,
        freezeGuard: undefined,
        lumGuard: undefined,

        // The last three (doc 30 §1.1). Smokescreen, Worry Seed and Embargo
        // are plain afflictions aimed at a foe, and scored as the plain ones
        // are — by the generic "is the target already suffering" read, the
        // same heuristic Smokescreen's old stat drop was scored by. Uproar,
        // the other Sleepless producer, is kept out of the AI's hands
        // altogether (see `pickBestMove`), so this row never scores it.
        whiffer: undefined,
        sleepless: undefined,
        embargo: undefined,

        // ─── Dungeon moves 1/2: the self states (SELF_SETUP_MOVES) ───
        // Endure is a read on a lethal hit, like Protect but with HP low.
        enduring: s =>
            s.nearest <= 1 && s.user.stats.hp < s.user.stats.maxHp * BALANCE.aiEnduringHpFraction
                ? BALANCE.aiEnduringScore
                : 0,
        // Sure crits and sure hits pay off only with a foe to swing at.
        focusEnergy: s => (s.targets.length > 0 ? BALANCE.aiFocusEnergyScore : 0),
        sureShot: s => (s.targets.length > 0 ? BALANCE.aiSureShotScore : 0),
        // A set 30 a hit is worth a turn with a foe to hit, and only while
        // the user does not already hold it.
        setDamage: s =>
            s.targets.length > 0 && !hasStatus(s.user, 'setDamage') ? BALANCE.aiSureShotScore : 0,
        // The slow heals: worth a turn only with HP to win back. Wish rides
        // natural recovery, which only the team has — a wild Pokémon's Wish
        // would heal nothing, so it never casts one.
        aquaRing: s => (s.user.stats.hp < s.user.stats.maxHp ? BALANCE.aiAquaRingScore : 0),
        wish: s =>
            (s.user.isPlayer || s.user.isAlly) && s.user.stats.hp < s.user.stats.maxHp
                ? BALANCE.aiAquaRingScore
                : 0,
        // Drawing the foes' fire is a body between them and the team.
        followMe: s => (s.targets.length > 0 ? BALANCE.aiFollowMeScore : 0),
        // Lucky Chant covers the team in the room: steady utility.
        luckyChant: () => BALANCE.aiDefensiveUtilityScore,

        // ─── Dungeon moves 2/2: the foe states ───
        // A pause is worth a turn on a foe not already paused; Gastro Acid
        // only on one whose ability is still working; Destiny Bond on one
        // not yet linked. Heal Block is the plain affliction it looks like.
        paused: s => scoreIfAnyTargetLacks(s, 'paused', BALANCE.aiStatusMoveScore),
        gastroAcid: s =>
            s.targets.some(t => activeAbilities(t).length > 0)
                ? BALANCE.aiStatusMoveScore
                : 0,
        destinyBond: s => scoreIfAnyTargetLacks(s, 'destinyBond', BALANCE.aiStatusMoveScore),
        healBlock: undefined,
        // Throat Chop rides a damaging move only; no status move lays it.
        throatChop: undefined,

        // ─── Doc 83 §3.14: the team guards ───
        // Each turns one kind of move from the team in the room, so each is
        // worth a turn only against a foe that could throw that kind: Wide
        // and Mat Block with one at hand, Quick Guard with one standing off,
        // Crafty Shield with one in sight at all.
        wideGuard: s => (s.nearest <= 1 ? BALANCE.aiDefensiveUtilityScore : 0),
        matBlock: s => (s.nearest <= 1 ? BALANCE.aiDefensiveUtilityScore : 0),
        quickGuard: s => (s.targets.length > 0 && s.nearest > 1 ? BALANCE.aiDefensiveUtilityScore : 0),
        craftyShield: s => (s.targets.length > 0 ? BALANCE.aiDefensiveUtilityScore : 0),

        // The plain afflictions are scored by the generic heuristic, not here.
        sleep: undefined,
        poison: undefined,
        badPoison: undefined,
        burn: undefined,
        paralysis: undefined,
        freeze: undefined,
        confusion: undefined,
        yawn: undefined,
        cringe: undefined,
        recharging: undefined,
        petrified: undefined,
        immobilized: undefined,
    };

/**
 * Self-cast setup moves that are NOT in `DEFENSIVE_STATUS_MOVES`: the decoy's
 * body (no status at all) and Ingrain's roots. Kept beside that table rather
 * than folded into it, because that one is the resolver's source of truth for
 * "which guard does this move grant" and neither of these grants a guard.
 */
const SELF_SETUP_MOVES: Record<string, GrantedState> = {
    [DECOY_MOVE]: 'decoy',
    [INGRAIN_MOVE]: 'ingrain',
    // Rest, for the same reason Ingrain is here: the resolver branches it by
    // name (NAPPING_MOVE) rather than reading a state off its dex entry, so
    // the setup picker cannot find it any other way. Magnet Rise needs no row
    // — its dex volatile maps, so `grantedStateOf` already names it.
    [NAPPING_MOVE]: 'napping',
    // Dungeon moves 1/2's self states. Each is cast on the user and scored
    // by its STATUS_MOVE_SCORING row, so the setup picker is the one that
    // weighs them, as it does Ingrain.
    Endure: 'enduring',
    'Focus Energy': 'focusEnergy',
    'Laser Focus': 'focusEnergy',
    'Aqua Ring': 'aquaRing',
    Wish: 'wish',
    'Lock-On': 'sureShot',
    'Mind Reader': 'sureShot',
    'Future Sight': 'setDamage',
    'Doom Desire': 'setDamage',
    'Follow Me': 'followMe',
    'Rage Powder': 'followMe',
};

/**
 * A team cure or a tabled heal (move-support's TEAM_CURE_MOVES and
 * MOVE_HEALS) is about the user's OWN side, which the foe-facing heuristic
 * below cannot see. Scored by whether anyone it reaches needs it: an
 * afflicted body for a cure, one under `aiTeamHealHpFraction` for a heal.
 * Swallow with nothing stored is a failed turn, so it scores 0.
 */
function isTeamSupportMove(moveName: string): boolean {
    return TEAM_CURE_MOVES.has(moveName) || moveName in MOVE_HEALS || isTeamDexHeal(moveName);
}

/**
 * A dex heal aimed at the user's side (Life Dew, Soft-Boiled, Heal Pulse):
 * worth a turn only when someone it reaches is hurt. Filed with the status
 * moves it was cast at full HP whenever a foe stood unafflicted (#chat
 * 2026-12-05).
 */
function isTeamDexHeal(moveName: string): boolean {
    if (!isDexHeal(moveName)) return false;
    let target;
    try {
        target = getPMDMove(moveName).target;
    } catch {
        return false;
    }
    return target === 'party' || target === 'ally' || target === 'allies-only';
}

/**
 * A status move aimed at the one teammate in front that is neither a heal
 * nor a team cure: Decorate and Coaching raise its stats, Purify cures it.
 * Worth a turn only where such a teammate stands (`mateFacing`), and cast
 * facing it, not the foe the turn is about (`EnemyAI.castFacing`).
 */
function isMateMove(moveName: string): boolean {
    if (isTeamSupportMove(moveName)) return false;
    try {
        const move = getPMDMove(moveName);
        return move.category === 'Status' && move.target === 'ally' && move.range === 'front-1';
    } catch {
        return false;
    }
}

/**
 * Would this teammate gain from `moveName` (`isMateMove`)? Purify: it is
 * afflicted. A stat raise: a stage it raises is under
 * `BALANCE.allyBuffMaxStage`, the partner's own cap for its self boosts.
 */
function mateGains(moveName: string, mate: DungeonEntity): boolean {
    if (moveName === PURIFY_MOVE) return hasAfflictingStatus(mate);
    const boosts = pmdGenerations.get(9).moves.get(moveName)?.boosts ?? {};
    const stages = mate.stats.statStages as Record<StageKey, number>;
    return Object.entries(boosts).some(([id, delta]) => {
        const key = DEX_STAGE_KEYS[id];
        return !!key && (delta ?? 0) > 0 && (stages[key] ?? 10) < BALANCE.allyBuffMaxStage;
    });
}

/**
 * The facing that puts a teammate `moveName` (`isMateMove`) helps in front
 * of `user`, its own facing first, or null when none does. A calm keeper is
 * nobody's teammate. Draws no RNG.
 */
function mateFacing(user: DungeonEntity, moveName: string, context: TurnEngineContext): Direction8 | null {
    const facing = user.direction;
    try {
        for (const direction of [facing, ...PMD_DIRECTIONS]) {
            user.direction = direction;
            const reached = RangeResolver.findAiTargetsInRange(user, moveName, context);
            if (reached.some(t => t.stats.hp > 0 && !t.isDecoy && !isNeutralToAi(t) && mateGains(moveName, t))) {
                return direction;
            }
        }
        return null;
    } finally {
        user.direction = facing;
    }
}

function teamSupportShare(
    user: DungeonEntity,
    moveName: string,
    context: TurnEngineContext,
): number {
    if (isMateMove(moveName)) {
        if (!mateFacing(user, moveName, context)) return 0;
        return moveName === PURIFY_MOVE ? BALANCE.aiTeamCureScore : BALANCE.aiStatusMoveScore;
    }
    let reach: DungeonEntity[];
    try {
        const move = getPMDMove(moveName);
        reach = move.range === 'self' || move.target === 'self'
            ? [user]
            : RangeResolver.findAiTargetsInRange(user, moveName, context);
    } catch {
        return 0;
    }
    const heal = MOVE_HEALS[moveName];
    if (heal?.kind === 'stockpile' && !(user.stats.stockpile ?? 0)) return 0;
    if ((heal || isTeamDexHeal(moveName)) && reach.some(t => t.stats.hp < t.stats.maxHp * BALANCE.aiTeamHealHpFraction)) {
        return BALANCE.aiTeamHealScore;
    }
    if (TEAM_CURE_MOVES.has(moveName) && reach.some(t => hasAfflictingStatus(t))) {
        return BALANCE.aiTeamCureScore;
    }
    return 0;
}

/** The net of a body's stat stages over `keys`, neutral = 0. */
function stageNet(body: DungeonEntity, keys: readonly StageKey[]): number {
    const stages = body.stats.statStages as Record<StageKey, number>;
    return keys.reduce((sum, key) => sum + (stages[key] ?? 10) - 10, 0);
}

/**
 * Positive Attack plus Sp. Atk stages over neutral: what a teammate stacked
 * with Helping Hand and attack boosts carries. A lowered stat counts 0, so a
 * debuffed Attack never hides a boosted Sp. Atk.
 */
function attackBoostTotal(body: DungeonEntity): number {
    const stages = body.stats.statStages as Record<StageKey, number>;
    return Math.max(0, (stages.atk ?? 10) - 10) + Math.max(0, (stages.spAtk ?? 10) - 10);
}

/**
 * Dungeon moves 2/2's foe-facing moves that are not a state, scored by the
 * one thing that makes each worth a turn (a share of the best damaging
 * move, like every status move), or null for a move that is none of them,
 * which the generic heuristic scores.
 *
 *  - Haze, Topsy-Turvy: a foe is boosted.
 *  - Psych Up and the stage swaps: a foe's stages beat the user's.
 *  - Pain Split, Strength Sap, Psycho Shift: the user is hurt, or afflicted.
 *  - Spite and Copycat / Mimic: a foe has a last move to answer.
 *  - Venom Drench: a foe is poisoned. Me First: a foe has a damaging move.
 *  - Metronome and Assist are self-range, so the picker never reaches them.
 */
function foeTabledShare(user: DungeonEntity, moveName: string, targets: DungeonEntity[]): number | null {
    const yes = (worth: boolean) => (worth ? BALANCE.aiStatusMoveScore : 0);
    const swapped = STAGE_SWAP_MOVES[moveName];
    if (swapped) return yes(targets.some(t => stageNet(t, swapped) > stageNet(user, swapped)));
    if (moveName === PSYCH_UP_MOVE) {
        return yes(targets.some(t => stageNet(t, PSYCH_UP_STAGES) > stageNet(user, PSYCH_UP_STAGES)));
    }
    if (moveName === HAZE_MOVE || moveName === TOPSY_TURVY_MOVE) {
        return yes(targets.some(t => stageNet(t, PSYCH_UP_STAGES) > 0));
    }
    if (moveName === PAIN_SPLIT_MOVE) return yes(targets.some(t => t.stats.hp > user.stats.hp));
    if (moveName === STRENGTH_SAP_MOVE) return yes(user.stats.hp < user.stats.maxHp * BALANCE.aiTeamHealHpFraction);
    if (moveName === PSYCHO_SHIFT_MOVE) return yes(hasAfflictingStatus(user));
    if (moveName === SPITE_MOVE) return yes(targets.some(t => !!t.stats.lastMoveUsed && !t.isRemotePeer));
    if (POISONED_ONLY_BOOSTS[moveName]) {
        return yes(targets.some(isPoisoned));
    }
    const caller = MOVE_CALLERS[moveName];
    if (caller === 'copycat') {
        return yes(targets.some(t => !!t.stats.lastMoveUsed && isCallableMove(t.stats.lastMoveUsed)));
    }
    if (caller === 'meFirst') return yes(targets.some(t => t.moves.some(strikesOnCast)));
    return null;
}

/**
 * The power a move counts as against the enemy BP cap. A one-hit KO's dex
 * power is 0, which would put Guillotine in a DL-1 Krabby's hands; a knockout
 * is above every finite cap instead, so wild Pokémon reach for one only where
 * the cap is gone.
 */
function capPower(move: { id: string; basePower: number }): number {
    return moveDamageRule(move.id) === 'ohko' ? Infinity : move.basePower || 0;
}

/**
 * May this enemy pick `move` at this dungeon level? The mob or boss cap
 * (`isMoveBpAllowedForEnemy`), except for a boss whose registry row names
 * its attacks (`DungeonEntity.ignoresPowerCap`: Deoxys at Meteor Cave).
 */
function withinPowerCap(entity: DungeonEntity, move: { id: string; basePower: number }, dungeonLevel: number): boolean {
    return !!entity.ignoresPowerCap || isMoveBpAllowedForEnemy(capPower(move), dungeonLevel, entity.isBoss);
}

/** Is this a foe the partner leaves alone this turn (`leavesAlone`)? */
type LeavesAlone = (foe: DungeonEntity) => boolean;

/**
 * The foes this body leaves alone this turn because a hit on one could knock
 * a teammate out through Destiny Bond (`spare-bonded-foe.ts`), or null when
 * no foe on the floor has linked anybody: then nothing below is asked and
 * every decision reads as it did before. Each foe is worked out once a
 * decision.
 */
function leavesAlone(entity: DungeonEntity, context: TurnEngineContext): LeavesAlone | null {
    if (!isScoredPartner(entity, context)) return null;
    const bodies = context.getAllCombatants?.() ?? [];
    if (!bodies.some(body => areHostile(entity, body) && bondedOnFloor(body, context, entity).length > 0)) return null;
    const known = new Map<string, boolean>();
    return foe => {
        let alone = known.get(foe.id);
        if (alone === undefined) {
            alone = leavesBondedFoe(entity, foe, context);
            known.set(foe.id, alone);
        }
        return alone;
    };
}

// ─── Partner status gate (#5608) ───

/**
 * Is this one of the player's partners (`isScoredPartner`)? The partner-only
 * rules below read this; the Colosseum (`neutralSides`) has sides but no
 * partners, and an enemy never gets here, so neither scores a move
 * differently than before.
 */
function isPartner(entity: DungeonEntity, context?: TurnEngineContext): boolean {
    return !!context && isScoredPartner(entity, context);
}

/**
 * Does this body choose its move by Explorers of Sky's draw (`eosMoveDraw`)?
 * A wild Pokémon on a dungeon floor: not the team, not a boss (a guardian
 * keeps its tuned picker and approach rule), not on a `neutralSides`
 * board (the Colosseum, the Pit), whose sides score what an area move
 * catches, and not where the context asks for the tuned picker
 * (`TurnEngineContext.enemyMovePicker`).
 */
function drawsLikeEos(entity: DungeonEntity, context: TurnEngineContext): boolean {
    return (
        isEnemy(entity) &&
        !entity.isBoss &&
        context.neutralSides !== true &&
        context.enemyMovePicker !== 'tuned'
    );
}

/**
 * Is this foe still worth a partner's status or setup turn? Not under
 * `BALANCE.allyStatusMinTargetHp` of its max HP: that foe is a hit or two
 * from gone, and the turn is better spent on the hit.
 */
function worthAStatusTurn(foe: DungeonEntity): boolean {
    return foe.stats.hp >= foe.stats.maxHp * BALANCE.allyStatusMinTargetHp;
}

/**
 * The state a FOE-facing status move lays on the body it hits, or null for
 * a move cast on the user, its team or the floor (Protect, Ingrain, a
 * non-Ghost's Curse, a weather) and for a move that lays no state at all (a
 * plain stat drop). `apply`'s refusal rule is only a question for the first.
 */
function foeFacingState(user: DungeonEntity, moveName: string): StatusType | null {
    if (SELF_SETUP_MOVES[moveName] || DEFENSIVE_STATUS_MOVES[moveName]) return null;
    if (moveName === CURSE_MOVE && !hasLiveType(user, 'Ghost')) return null;
    let move;
    try {
        move = getPMDMove(moveName);
    } catch {
        return null;
    }
    if (move.range === 'self' || (move.target !== 'enemy' && move.target !== 'all')) return null;
    const state = grantedStateOf(moveName);
    return state && state !== 'decoy' ? state : null;
}

/**
 * The type rule a partner reads off the MOVE rather than the state: a powder
 * (Stun Spore, Sleep Powder, Spore) on a Grass type. `StatusEngine.apply`
 * does not refuse that cast today, so this is the partner's own caution and
 * not a copy of the engine's rule; the engine's is `statusRefused`. A move's
 * TYPE shields nothing: no type is immune to another (owner 2026-12-10), so
 * Thunder Wave lands on a Ground type.
 */
function statusMoveTypeShielded(moveName: string, target: DungeonEntity): boolean {
    const dex = pmdGenerations.get(9).moves.get(moveName);
    if (dex?.category !== 'Status') return false;
    // Overcoat's powder immunity is `statusMoveTurnedAway`'s.
    return !!dex.flags.powder && hasLiveType(target, 'Grass');
}

/**
 * Would an ability of `target`'s turn `user`'s status move away before it
 * did anything there? Soundproof, Bulletproof and Overcoat (the move's dex
 * flag), Good as Gold (it fails) and Magic Bounce (it comes back on the
 * user): the resolver's own rules (`abilityBlocksMoveFlag`,
 * `abilityTurnsStatusMove`), asked as the resolver asks them, so a Mold
 * Breaker or a move that ignores abilities walks through. Only a move aimed
 * at the target is asked: a Reflect or a weather the AI scores against the
 * foes it faces is never turned away by them. Reads no RNG.
 */
function statusMoveTurnedAway(user: DungeonEntity, moveName: string, target: DungeonEntity): boolean {
    if (target.id === user.id) return false;
    const dex = pmdGenerations.get(9).moves.get(moveName);
    if (!dex || !isAimedStatusMove(dex)) return false;
    return withAbilitiesSuppressed(
        user,
        target,
        () => abilityBlocksMoveFlag(target, dex.flags) || !!abilityTurnsStatusMove(target, dex),
        moveName,
    );
}

/**
 * Could `moveName`, laying `state`, actually land on `target`? Asks the
 * engine's own refusal rule (`statusRefused`: type and ability immunity,
 * Safeguard, the same state or another major already up) with the source
 * and payload the resolver would pass, the floor's sky (Leaf Guard in
 * sun) and the bodies on the floor (a veiling teammate near the target), after the move's own type rule (`statusMoveTypeShielded`). An Encore
 * or Disable with nothing cast yet names no move, and the resolver fails it
 * before it asks.
 */
function statusCanLand(
    user: DungeonEntity,
    moveName: string,
    state: StatusType,
    target: DungeonEntity,
    weather: string | null | undefined,
    floorBodies: readonly DungeonEntity[],
): boolean {
    if (statusMoveTypeShielded(moveName, target)) return false;
    const named = target.stats.lastMoveUsed;
    if ((state === 'encore' || state === 'disable') && !named) return false;
    const sourceless = !!MOVE_INFLICTED_STATUSES[moveName] && SOURCELESS_INFLICTED.has(state);
    return !statusRefused(
        target,
        state,
        sourceless ? undefined : user,
        named ? { moveName: named } : undefined,
        weather,
        floorBodies,
    );
}

/**
 * Who a partner's status or setup move is scored against (#5608): the foes
 * in `reach` still worth the turn (`worthAStatusTurn`; for a stat drop, only
 * those with a stage left to drop, `stagesLeftToDrop`) and, for a move that
 * lays a state on them, only those it can land on. Null when nobody is
 * left, so the move is not a candidate at all.
 */
function partnerStatusReach(
    user: DungeonEntity,
    moveName: string,
    reach: DungeonEntity[],
    weather: string | null | undefined,
    floorBodies: readonly DungeonEntity[] = [],
): DungeonEntity[] | null {
    const drops = foeStageDrops(moveName);
    const worth = reach.filter(t => worthAStatusTurn(t) && (!drops || stagesLeftToDrop(t, drops)));
    if (worth.length === 0) return null;
    const state = foeFacingState(user, moveName);
    if (!state) return worth;
    const landable = worth.filter(t => statusCanLand(user, moveName, state, t, weather, floorBodies));
    return landable.length > 0 ? landable : null;
}

/** The dex's boost ids onto the 0–20 stage keys (Speed is a travel level, not a stage). */
const DEX_STAGE_KEYS: Readonly<Record<string, StageKey>> = {
    atk: 'atk',
    def: 'def',
    spa: 'spAtk',
    spd: 'spDef',
    accuracy: 'accuracy',
    evasion: 'evasion',
};

/**
 * The stages a foe-facing status move only LOWERS on the bodies it hits
 * (Growl, Leer, Tail Whip, Screech, Tickle, Sand Attack…), or null for any
 * other move. Read off the dex's own `boosts`, as the resolver applies
 * them, so a new stat drop needs no row.
 */
function foeStageDrops(moveName: string): StageKey[] | null {
    const dex = pmdGenerations.get(9).moves.get(moveName);
    if (dex?.category !== 'Status' || !dex.boosts || dex.target === 'self') return null;
    const entries = Object.entries(dex.boosts as Record<string, number>);
    if (entries.length === 0 || entries.some(([, delta]) => delta >= 0)) return null;
    const keys = entries.map(([id]) => DEX_STAGE_KEYS[id]).filter((key): key is StageKey => !!key);
    return keys.length > 0 ? keys : null;
}

/**
 * Has this foe a stage left that a partner's stat drop is still worth a
 * turn on? Above `BALANCE.allyDebuffMinStage` (two Growls), and after
 * that the partner attacks rather than call the same drop again.
 */
function stagesLeftToDrop(foe: DungeonEntity, keys: readonly StageKey[]): boolean {
    const stages = foe.stats.statStages as Record<StageKey, number>;
    return keys.some(key => (stages[key] ?? 10) > BALANCE.allyDebuffMinStage);
}

/** `score` when at least one target doesn't already have `state` up, else 0. */
function scoreIfAnyTargetLacks(
    situation: StatusMoveSituation,
    state: StatusType,
    score: number,
): number {
    return situation.targets.some(t => !hasStatus(t, state)) ? score : 0;
}

/** Does this entity carry anything a Taunt would actually shut? */
function carriesStatusMove(entity: DungeonEntity): boolean {
    return (
        entity.moves?.some(name => {
            try {
                return getPMDMove(name).category === 'Status';
            } catch {
                return false;
            }
        }) ?? false
    );
}

/** Does any of these entities carry a move of the given damage category? */
function hasMoveOfCategory(entities: DungeonEntity[], category: 'Physical' | 'Special'): boolean {
    return entities.some(e =>
        e.moves?.some(name => {
            try {
                return getPMDMove(name).category === category;
            } catch {
                return false;
            }
        }),
    );
}

/**
 * Does any of these entities carry a move of the given TYPE, and one that
 * could actually land it? Magnet Rise's question, and deliberately a
 * different one from `hasMoveOfCategory`: a Status move of the right type
 * (Sand Attack is Ground) is not something a levitation saves you from, so
 * only the damaging ones count.
 */
function hasMoveOfType(entities: DungeonEntity[], type: string): boolean {
    return entities.some(e =>
        e.moves?.some(name => {
            try {
                const move = getPMDMove(name);
                return abilityMoveType(e, move) === type && move.category !== 'Status';
            } catch {
                return false;
            }
        }),
    );
}

function directionFromOffset(dx: number, dy: number): Direction8 {
    if (dy < 0) {
        if (dx < 0) return 'up-left';
        if (dx > 0) return 'up-right';
        return 'up';
    }
    if (dy > 0) {
        if (dx < 0) return 'down-left';
        if (dx > 0) return 'down-right';
        return 'down';
    }
    if (dx < 0) return 'left';
    if (dx > 0) return 'right';
    return 'down';
}

/**
 * Are `a` and `b` adjacent for a strike: one tile apart, and on a diagonal
 * only when neither shared cardinal tile is blocked (the corner rule).
 */
function strikeAdjacent(a: GridPosition, b: GridPosition, blocks: (pos: GridPosition) => boolean): boolean {
    if (chebyshev(a, b) !== 1) return false;
    return movementCornersClear(a, b, blocks);
}

function getAdjacentPositions(pos: GridPosition): { pos: GridPosition; dir: Direction8 }[] {
    const result: { pos: GridPosition; dir: Direction8 }[] = [];
    for (const [dir, offset] of Object.entries(DIRECTION_OFFSETS)) {
        result.push({
            pos: { x: pos.x + offset.x, y: pos.y + offset.y },
            dir: dir as Direction8,
        });
    }
    return result;
}

/** Is this body alive and at or under `share` of its max HP? */
function isAtOrUnder(body: DungeonEntity, share: number): boolean {
    return body.stats.hp > 0 && body.stats.hp <= body.stats.maxHp * share;
}

/**
 * Is this partner low enough on HP to stop trading blows (#5608)? At or
 * under `BALANCE.allyLowHpFraction`, or `allyLowHpFightFraction` under an
 * order that fights on ("Go after foes").
 */
function lowOnHp(entity: DungeonEntity, orders: AllyTacticRules): boolean {
    return isAtOrUnder(entity, orders.fightsLow ? BALANCE.allyLowHpFightFraction : BALANCE.allyLowHpFraction);
}

/** A move the dex heals with: Recover and Roost on the user, Milk Drink on the team. */
function isDexHeal(moveName: string): boolean {
    return !!pmdGenerations.get(9).moves.get(moveName)?.heal;
}

/**
 * The least one use of `moveName` would deal `foe` with every strike landing:
 * the lowest of a strike's sixteen damage rolls, times the fewest strikes the
 * move makes, from the inputs the resolver's damage calc reads off the two
 * bodies (no crit, no variable-power context). 0 when the calc cannot answer,
 * so a move it cannot price is never counted as a knockout.
 */
function sureDamage(
    attacker: DungeonEntity,
    foe: DungeonEntity,
    moveName: string,
    context: TurnEngineContext,
): number {
    const { hits } = getMoveMechanics(moveName);
    try {
        const result = calculatePMDDamage(strikeSpeciesOf(attacker), strikeSpeciesOf(foe), moveName, {
            hitsOverride: hits ? 1 : undefined,
            attackerHp: attacker.stats.hp,
            defenderHp: foe.stats.hp,
            attackerLevel: attacker.stats.level,
            defenderLevel: foe.stats.level,
            attackerStatStages: attacker.stats.statStages,
            defenderStatStages: chargingStages(foe),
            ...conditionContext(moveDamageRule(getPMDMove(moveName).id), attacker, foe),
            attackerAbility: activeAbility(attacker),
            defenderAbility: activeAbility(foe),
            attackerAbilities: activeAbilities(attacker),
            defenderAbilities: activeAbilities(foe),
            ...(isExposed(foe) ? { defenderExposed: true } : {}),
            ...bagMatchupsOf(attacker),
            attackerHpFraction: attacker.stats.maxHp > 0 ? attacker.stats.hp / attacker.stats.maxHp : 1,
            defenderHpFraction: foe.stats.maxHp > 0 ? foe.stats.hp / foe.stats.maxHp : 1,
            attackerHasStatus: hasAfflictingStatus(attacker),
            // Comatose counts as asleep, as `strikeDamageContext` reads it.
            defenderHasStatus: hasAfflictingStatus(foe) || countsAsAsleep(foe),
            defenderPoisoned: isPoisoned(foe),
            isCritical: false,
            isTeamMember: true,
            weather: context.getWeather?.() ?? undefined,
            ...terrainOf(context.getFloorConditions?.() ?? []),
            ...strongWindsOf(context, attacker, foe),
            ...formeItemOf(attacker),
            ...(attacker.oldMoveTypes
                ? { moveType: oldFormeMoveType(attacker.speciesName, attacker.formeSpecies, moveName), oldMoveTypes: true }
                : { moveType: strikeMoveType(attacker, getPMDMove(moveName), context).calcType }),
            attackerStats: battleStatsOf(attacker),
            defenderStats: battleStatsOf(foe),
            ...retypedContext(attacker, foe),
            attackerIq: attacker.stats.iq ?? 0,
            attackerHoldsItem: !!attacker.heldItem,
        });
        return Math.min(...result.damageRolls, result.damage[0]) * fewestHitCount(hits);
    } catch {
        return 0;
    }
}

export class EnemyAI {
    /**
     * Main decision entry point. Called once per enemy OR ally per turn —
     * targeting is side-relative (doc 03 §3: recruited allies reuse this AI
     * retargeted at hostile entities).
     *
     * Priority order (matching PMD):
     * 1. If a hostile is visible → try ranged attack → put a defensive state
     *    up while the gap closes → try melee → pursue
     * 2. If a hostile was recently seen (memory) → move toward last position
     * 3. Allies: follow the leader; enemies: wander (corridor-aware)
     *
     * The ranged and melee rungs pick the move differently for a partner
     * and an enemy (see the class header): a partner's is the best expected
     * damage over every facing, worked out once for both rungs.
     *
     * An ALLY's standing order (doc 30 §1.5) overlays gates on that ladder —
     * whether it may engage at all, chase, flee, hold its tile or regroup —
     * without changing a rung of it. Enemies carry no orders, so for them
     * every gate below reads exactly as it did before tactics existed.
     */
    /**
     * Could this AI ever spend a turn on `moveName`? False for a self-cast
     * status move outside the setup tables and the team cures and heals
     * (Double Team, Swords Dance, Recover: neither the setup picker nor the
     * move picker models them; a PARTNER's Swords Dance is `tryAllyBuff`'s,
     * which no Colosseum fighter reaches, so it is not counted here and the
     * moveset builder's answer stays the same), for the moves the picker
     * declines by name (Healing Wish among them), and for an unknown move.
     * Static: it reads the tables, not a board. The Colosseum's moveset
     * builder skips what this refuses (doc 64 §2.3).
     */
    static mayChoose(moveName: string): boolean {
        let move;
        try {
            move = getPMDMove(moveName);
        } catch {
            return false;
        }
        if (move.category !== 'Status') return true;
        if (moveName === BEAT_UP_MOVE || moveName === FLING_MOVE || moveName === UPROAR_MOVE) return false;
        if (moveName === HEALING_WISH_MOVE) return false;
        if (SELF_SETUP_MOVES[moveName] || DEFENSIVE_STATUS_MOVES[moveName] || moveName === CURSE_MOVE) return true;
        if (isTeamSupportMove(moveName)) return true;
        return move.range !== 'self';
    }

    static decide(
        entity: DungeonEntity,
        context: TurnEngineContext,
        movementOnly = false,
    ): EntityAction {
        // Blinker (#6643): it cannot see, so nothing below — no target, no
        // leader, no orders — reaches it. It walks straight and swings at
        // whatever stops it.
        if (isBlinded(entity)) return this.blinkeredTurn(entity, context, movementOnly);
        if (entity.blinkerSwung) entity.blinkerSwung = undefined;

        // Per-entity terrain rules (water/lava/ghost-walls) when available —
        // a Magikarp paths through pools, a Geodude paths around them.
        const isWalkable = (pos: GridPosition) =>
            context.isWalkableFor?.(entity, pos) ?? context.isWalkable(pos);
        // Movement-only overlay: the Trap Avoider / Lava Evader IQ skills, and
        // a partner's own care around a trap it can see, steer an ally's
        // PATHING around hazards without blinding its sight/room checks (those
        // keep the plain isWalkable, so it still sees past a trap).
        const hazards = this.buildHazardAvoider(entity, context);
        const moveWalkable = hazards
            ? (pos: GridPosition) => isWalkable(pos) && !hazards.avoid(pos)
            : isWalkable;
        // What a walk back to the leader may still use when the overlay leaves
        // it no route at all: the seen trap, never an IQ skill's hazard.
        const lastResortAvoid = hazards?.lastResortAvoid;
        const lastResortWalkable = lastResortAvoid
            ? (pos: GridPosition) => isWalkable(pos) && !lastResortAvoid(pos)
            : null;
        const inRoom = this.isInRoom(entity.position, isWalkable);
        // Fog, the Colosseum's pit: `sightRangeAt`.
        const sightRange = this.sightRangeAt(entity, context, inRoom);

        // Standing orders (doc 30 §1.5). Enemies carry none, so `orders` is
        // null for them and every gate below reads exactly as it did before
        // tactics existed — this is an overlay on the table, not a fork.
        // Colosseum fighters carry no orders and follow no leader on EITHER
        // side, or the side built as allies would fight to a different ladder.
        const orders: AllyTacticRules | null =
            entity.isAlly && !context.neutralSides
                ? allyTacticRules(context.getAllyTactic?.(entity.id))
                : null;
        // Who it follows: the leader, except a shared mission escort on a
        // co-op host, which follows the teammate `followTargetFor` names
        // (the host's leader or a peer's mirror). Undefined everywhere else.
        const leader =
            entity.isAlly && !context.neutralSides
                ? (context.followTargetFor?.(entity) ?? context.getEntitiesById?.('player'))
                : undefined;

        // The leash (owner 2026-12-06): a partner that has lost the leader,
        // too far off or out of its sight, walks back along his route before
        // anything else, foes included. "Go after foes" is the order to
        // leave him, so it keeps its hunt here; once nothing is left to hunt
        // it finds him the same way (`holdStation`). "Wait there" stays put.
        if (orders?.roam && !orders.pursue && leader) {
            const back = this.leashStep(entity, context, leader, moveWalkable, lastResortWalkable);
            if (back) return back;
        }

        // "Group safety": rejoining the leader outranks everything, foes
        // included — decided before we even look for a target.
        if (
            orders?.regroup &&
            orders.roam &&
            leader &&
            !this.isEffectivelyAdjacent(entity.position, leader.position, movementWallBlocker(entity, context))
        ) {
            return this.pursueTarget(entity, leader.position, context, moveWalkable, lastResortWalkable);
        }

        // "Let's go together" (`nearOnly`): the ally fights only its
        // engagement set, the foes beside it or beside the leader, and a
        // foe in that set outranks a nearer one outside it. Null for every
        // other order and for anyone without orders.
        // Pinned to the tile the ally decides on, so a probe that borrows
        // another tile (`avoidCrowd`) still asks about the same set.
        const decidedAt = { ...entity.position };
        const engages =
            orders?.nearOnly
                ? (foe: DungeonEntity) => this.inEngagementSet(entity, foe, leader, context, isWalkable, decidedAt)
                : null;

        // A foe whose Destiny Bond would pass a knockout on to a teammate is
        // left alone (owner 2027-01-01): any other foe in sight comes first.
        const alone = leavesAlone(entity, context);
        const seek = (accept?: (foe: DungeonEntity) => boolean) =>
            this.findTarget(entity, context, isWalkable, sightRange, accept);

        // Try to detect the nearest hostile target
        const player = alone
            ? ((engages && seek(foe => engages(foe) && !alone(foe))) || seek(foe => !alone(foe)) || seek())
            : ((engages && seek(engages)) || seek());

        // Terrified (doc 30 §1.1, G4d): it cannot attack, so it does not try.
        //
        // The refusals are already in place without this — `canEntityUseMove`
        // shuts every damaging move and the resolver shuts the swing — but a
        // Pokémon that picks an attack it cannot make spends the turn printing
        // "too terrified to attack!" and nothing else, once per turn for the
        // whole duration. Reusing Wary Fighter's retreat step turns that into
        // the behaviour the state is named for: it backs away from what
        // frightened it. Cornered (no retreat step) it falls through and takes
        // its turn normally, which is the same concession `orders.flee` makes.
        if (player && !movementOnly && hasStatus(entity, 'terrified')) {
            const away = this.retreatStep(entity, player.position, context, moveWalkable);
            if (away) {
                this.updateMemory(entity, player.position, true);
                return away;
            }
        }

        // A wild Pokémon marked as a runner (`EntityStats.runsFromFoes`) backs
        // away from the foe it sees, over tiles that foe could stand on too:
        // free to cross water or enter walls, a flyer circled a pool and a
        // Ghost sat in the rock, and a melee team never reached either
        // (`runs-from-foes.spec.ts`). Cornered, it falls through to its normal
        // turn and fights, the same concession as above. Draws nothing.
        if (player && entity.stats.runsFromFoes && isEnemy(entity)) {
            const followable = (pos: GridPosition) =>
                moveWalkable(pos) && (context.isWalkableFor?.(player, pos) ?? context.isWalkable(pos));
            const away = this.retreatStep(entity, player.position, context, followable);
            if (away) {
                this.updateMemory(entity, player.position, true);
                return away;
            }
        }

        // Wary Fighter IQ: a fresh miss makes the holder back off a square this
        // turn (once) instead of pressing the attack. Flag is set in combat.
        if (entity.stats.waryRetreat) {
            entity.stats.waryRetreat = false;
            if (player && !movementOnly && orders?.roam !== false) {
                const away = this.retreatStep(entity, player.position, context, moveWalkable);
                if (away) return away;
            }
        }

        // "Avoid trouble": the foe is seen and deliberately ignored. Memory
        // still updates (the ally knows it is there) — it simply never buys
        // a turn with it.
        if (player && orders && !orders.engage) {
            this.updateMemory(entity, player.position, true);
            return this.holdStation(entity, context, moveWalkable, orders, leader, lastResortWalkable);
        }

        // Absolute Mover (owner 2026-12-06): a foe beside the ally but inside
        // a wall it cannot hit (`findTarget` passes it over, `reachFor`)
        // is a wall to break. Its turn; the next swing reaches. Only while no
        // foe it CAN hit stands beside it, and never for an ally told to keep
        // out of fights, running away, too hurt to trade blows or terrified.
        if (
            orders?.engage &&
            !movementOnly &&
            !orders.flee &&
            !iqEscapistFleeing(entity) &&
            !lowOnHp(entity, orders) &&
            !hasStatus(entity, 'terrified') &&
            (!player || chebyshev(entity.position, player.position) > 1)
        ) {
            const opening = this.breakToWalledFoe(entity, context, alone);
            if (opening) return opening;
        }

        if (player) {
            // Update memory — we can see the player right now
            this.updateMemory(entity, player.position, true);

            const dist = chebyshev(entity.position, player.position);

            // "Get away from here": break off from every visible foe — but a
            // CORNERED ally (no retreat step available) falls through and
            // fights normally. Escapist IQ is the same retreat, taken by the
            // holder itself once its HP runs low; "Wait there" still holds it
            // to its tile, and a Pokémon with no orders (an enemy) has none
            // to forbid it.
            const fleeing = orders?.flee || iqEscapistFleeing(entity);
            if (fleeing && orders?.roam !== false && !movementOnly) {
                const away = this.retreatStep(entity, player.position, context, moveWalkable);
                if (away) return away;
            }

            // Low HP (#5608): a heal that reaches the partner (or the hurt
            // leader) outranks a swing, and with none it steps back beside
            // the leader rather than trade blows. Orders are null for an
            // enemy and in the Colosseum, so neither reaches this.
            if (orders && !movementOnly) {
                const low = this.lowHpAction(entity, context, orders, leader, isWalkable, moveWalkable, alone);
                if (low) return low;
            }

            // The only foe in sight is one it leaves alone: it keeps to the
            // leader, and does not walk back to where it saw the foe later.
            if (orders && alone?.(player)) {
                this.clearMemory(entity);
                return this.followLeader(entity, context, moveWalkable, orders, leader, lastResortWalkable);
            }

            // "Let's go together": a foe outside the engagement set is seen
            // (memory above) and left alone. The ally walks with the leader
            // instead — no chase, no Dedicated Traveler gap-closing and no
            // setup-state turn against it (owner report 2026-12-04: the
            // partner left a retreating leader to fight a foe a tile or two
            // off), and no shot at range but the one below.
            if (orders && engages && !engages(player)) {
                // While the leader stands, a move that reaches a foe from
                // here is used (owner 2026-12-24: partners stood and were
                // sniped from afar).
                if (!movementOnly) {
                    const shot = this.standingShot(entity, leader, context, alone);
                    if (shot) return shot;
                }
                // The one turn it may spend on that foe without leaving the
                // leader: a self stat boost, cast standing beside a leader
                // who did not step away this round (#5608). Casting moves
                // nobody, so the partner is still beside him after it.
                if (!movementOnly && this.staysWithLeader(entity, leader, context)) {
                    const buff = this.tryAllyBuff(entity, player, context, true);
                    if (buff) return buff;
                }
                return this.followLeader(entity, context, moveWalkable, orders, leader, lastResortWalkable);
            }

            // A wild Pokémon chooses as Explorers of Sky's does (`eosMoveDraw`):
            // one draw over its moves and the regular attack, and no attack
            // at all when the draw cannot reach. It skips the three rungs
            // below and, without an attack, walks on to the pursue rung.
            const eosDraw = !movementOnly && drawsLikeEos(entity, context);
            if (eosDraw) {
                const drawn = this.eosMoveDraw(entity, player, context, isWalkable);
                if (drawn) return drawn;
            }

            if (!movementOnly && !eosDraw) {
                // A raid boss answers a stacked teammate before anything
                // else (owner 2026-12-03): Haze's effect, on a cooldown.
                const reset = this.raidStageReset(entity, context);
                if (reset) return reset;

                // "Avoid the front": fire from where it stands, and refuse to
                // share a tile edge with anything. Tried BEFORE the ranged
                // attack so backing off wins over a point-blank shot.
                if (orders?.keepBack && dist <= 1 && orders.roam) {
                    const away = this.retreatStep(entity, player.position, context, moveWalkable);
                    if (away) return away;
                }

                // Dedicated Traveler [Ally] closes the gap rather than sniping —
                // it "moves before attacking" when not already adjacent. Orders
                // that forbid closing the gap outrank the IQ skill.
                if (
                    entity.isAlly &&
                    dist > 1 &&
                    iqDedicatedTraveler(entity) &&
                    orders?.pursue !== false &&
                    !(orders && lowOnHp(entity, orders))
                ) {
                    // Into a crowd (#5608) it does not go: the turn falls
                    // through to the ladder, which fires what reaches and
                    // otherwise takes the pursue rung's crowd-safe step.
                    const approach = this.pursueTarget(entity, player.position, context, moveWalkable);
                    if (!this.landsInCrowd(entity, approach, context, isWalkable, leader)) return approach;
                }
                // 1. Try ranged attack. A partner scores every move and the
                // regular attack in every facing (`ally-move-scoring.ts`) and
                // fires the best at range; an enemy fires the first ranged
                // move that reaches, as it always has.
                const partner = isScoredPartner(entity, context);
                // Under "Let's go together" only the engagement set is
                // worth a strike (`engages`): a shot at a foe outside it is
                // the drift that order exists to stop.
                const damagePick = partner
                    ? bestAllyDamageOption(
                          entity,
                          context,
                          (moveName, dir) => this.wouldHitOwnSide(entity, moveName, dir, context, alone),
                          engages ?? undefined,
                      )
                    : null;
                // A partner's shot from range still weighs its status and
                // support moves whose own range reaches (owner 2026-12-09),
                // as it does beside a foe.
                const towardFoe = directionFromOffset(
                    player.position.x - entity.position.x,
                    player.position.y - entity.position.y,
                );
                let rangedAttack: EntityAction | null = null;
                if (!partner) {
                    rangedAttack = this.tryRangedAttack(entity, player, context);
                } else if (dist > 1 && damagePick) {
                    const choice = this.pickPartnerMove(entity, [player], context, towardFoe, damagePick, true);
                    rangedAttack = {
                        type: 'attack',
                        direction: choice.direction,
                        moveName: this.allyMoveChoice(entity, choice.moveName, context),
                    };
                }
                if (rangedAttack) {
                    // Boss variety (doc 03 §1): a legendary that can snipe from
                    // here but ALSO carries moves it can't use yet (melee /
                    // shorter range) sometimes closes the gap instead of
                    // spamming the same long-range attack. When every move
                    // already reaches, there's nothing to gain — it just fires.
                    if (
                        entity.isBoss &&
                        dist > 1 &&
                        this.hasUnreachableMove(entity, player, context) &&
                        chance(BALANCE.bossApproachChance)
                    ) {
                        return this.pursueTarget(entity, player.position, context, moveWalkable);
                    }
                    return rangedAttack;
                }

                // 2. A foe is visible but nothing reaches it yet — this is
                // the turn PMD spends putting a screen (or a decoy) up.
                //
                // A "Let's go together" ally only gets here for a foe in its
                // engagement set (the gate above walked it back to the
                // leader for any other), so a screen is never bought against
                // something it has decided not to fight. An ally that holds
                // its ground ("Wait there", "Group safety") IS going to fight
                // whatever arrives, so it buffs like anyone else.
                if (dist > 1) {
                    const guard = this.trySetupState(entity, [player], context);
                    if (guard) return guard;
                    const buff = this.tryAllyBuff(entity, player, context);
                    if (buff) return buff;
                    // …and a partner's Growl, Thunder Wave or team heal that
                    // reaches from here though no hit does (owner 2026-12-09).
                    if (partner) {
                        const support = this.partnerRangedSupport(entity, player, context, towardFoe);
                        if (support) return support;
                    }
                }

                // 3. Try melee attack (adjacent)
                if (dist === 1) {
                    const dx = player.position.x - entity.position.x;
                    const dy = player.position.y - entity.position.y;
                    if (partner) {
                        // The damaging pick above, against the status moves'
                        // shares of it. Nothing that reaches at all means a
                        // wall corner stands between them: close in or hold,
                        // as the corner rule below does.
                        if (damagePick) {
                            const choice = this.pickPartnerMove(
                                entity,
                                [player],
                                context,
                                directionFromOffset(dx, dy),
                                damagePick,
                            );
                            return {
                                type: 'attack',
                                direction: choice.direction,
                                moveName: this.allyMoveChoice(entity, choice.moveName, context),
                            };
                        }
                        // A low partner with no heal holds as well (#5608,
                        // the pursue rung below). "Let's go together" may
                        // still take its one step to strike a foe beside
                        // the leader, as the corner rule below does.
                        if (orders && (!orders.pursue || lowOnHp(entity, orders))) {
                            const strike = orders.nearOnly && !lowOnHp(entity, orders)
                                ? this.strikeStep(entity, player, leader, context, moveWalkable, isWalkable)
                                : null;
                            if (strike) return this.avoidCrowd(entity, strike, context, moveWalkable, isWalkable, leader, engages, alone);
                            return this.holdStation(entity, context, moveWalkable, orders, leader, lastResortWalkable);
                        }
                        return this.avoidCrowd(
                            entity,
                            this.pursueTarget(entity, player.position, context, isWalkable),
                            context,
                            moveWalkable,
                            isWalkable,
                            leader,
                            engages,
                            alone,
                        );
                    }
                    const bestMove = this.pickBestMove(
                        entity,
                        [player],
                        context,
                        directionFromOffset(dx, dy),
                    );

                    // PMD corner-cutting rule: diagonal melee attacks can't hit through wall corners
                    if (dx !== 0 && dy !== 0) {
                        let moveCutsCorners = false;
                        try {
                            moveCutsCorners = passesWallCorner(liveMoveReach(bestMove, getPMDMove(bestMove), entity, context), 'ai');
                        } catch {
                            /* default false */
                        }

                        if (!moveCutsCorners) {
                            const c1 = { x: entity.position.x + dx, y: entity.position.y };
                            const c2 = { x: entity.position.x, y: entity.position.y + dy };
                            if (!isWalkable(c1) || !isWalkable(c2)) {
                                // Can't melee through corner — pursue instead
                                // (orders that forbid closing the gap hold it
                                // in place rather than walking it round, bar
                                // the one step "Let's go together" may take
                                // to strike a foe beside the leader).
                                if (orders && !orders.pursue) {
                                    const strike = orders.nearOnly
                                        ? this.strikeStep(entity, player, leader, context, moveWalkable, isWalkable)
                                        : null;
                                    if (strike) return strike;
                                    return this.holdStation(
                                        entity,
                                        context,
                                        moveWalkable,
                                        orders,
                                        leader,
                                        lastResortWalkable,
                                    );
                                }
                                return this.pursueTarget(
                                    entity,
                                    player.position,
                                    context,
                                    isWalkable,
                                );
                            }
                        }
                    }

                    return {
                        type: 'attack',
                        direction: this.castFacing(entity, bestMove, directionFromOffset(dx, dy), context),
                        moveName: this.allyMoveChoice(entity, bestMove, context),
                    };
                }
            }

            // 4. Pursue — move toward player with diagonal preference.
            // Orders decide whether the gap may be closed at all.
            // A low partner with no heal (#5608: `lowHpAction` already cast
            // any it had) does not walk into the trade it just stepped out
            // of; it stays by the leader and lets the foe come.
            if (orders && (!this.mayChase(orders) || lowOnHp(entity, orders))) {
                // "Let's go together" may take ONE step to strike a foe
                // beside the leader (its engagement set, checked above).
                if (orders.nearOnly && !lowOnHp(entity, orders)) {
                    const strike = this.strikeStep(entity, player, leader, context, moveWalkable, isWalkable);
                    if (strike) return this.avoidCrowd(entity, strike, context, moveWalkable, isWalkable, leader, engages, alone);
                }
                return this.holdStation(
                    entity,
                    context,
                    moveWalkable,
                    orders,
                    leader,
                    lastResortWalkable,
                );
            }
            // A partner's step toward the foe goes past the crowd rule
            // (#5608); an enemy's, and a step under no order, as before.
            return this.avoidCrowd(
                entity,
                this.pursueTarget(entity, player.position, context, moveWalkable),
                context,
                moveWalkable,
                isWalkable,
                leader,
                engages,
                alone,
            );
        }

        // Player not visible — check memory
        this.updateMemory(entity, undefined, false);
        const mem = this.getMemoryTarget(entity);

        if (mem && (!orders || this.mayChase(orders))) {
            // Move toward last known position
            const atTarget = entity.position.x === mem.x && entity.position.y === mem.y;
            if (atTarget) {
                // Reached last known position but player not here — clear memory
                this.clearMemory(entity);
            } else {
                return this.pursueTarget(entity, mem, context, moveWalkable);
            }
        }

        // Allies with nothing to fight stay with the leader (PMD follow)
        if (entity.isAlly) {
            return this.followLeader(
                entity,
                context,
                moveWalkable,
                orders ?? allyTacticRules(undefined),
                leader,
                lastResortWalkable,
            );
        }

        // A guard stays by what it guards
        if (entity.holdsPost) return { type: 'wait' };

        // No target — wander (corridor-aware)
        return this.wander(entity, context, moveWalkable);
    }

    /**
     * The raid boss's counterplay to stacked boosts (owner 2026-12-03): co-op
     * teams pile Helping Hand and Attack / Sp. Atk boosts on one teammate and
     * one-shot the boss. Boosts are not nerfed. Instead, when a foe Haze
     * reaches carries `BALANCE.raidBossResetStageThreshold` positive attack
     * stages or more, the boss casts Haze, through the resolver's one Haze
     * path (`resolveHaze`: the room and the boss itself back to neutral, one
     * "stat changes were removed" line per body, replicated like any strike).
     *
     * A raid-only behavior, not a fifth move: the boss keeps its real kit
     * (`getBossMoveset`), Haze costs no PP (the PP tracker does not hold it),
     * and the generic Haze scoring, which fires on any +1, never reads it.
     * Raid bosses only: a story guardian, a Pit trial and every ordinary foe
     * return null at the first line. A Taunt shuts it like any status move
     * (`canEntityUseMove`), and it waits out
     * `BALANCE.raidBossResetCooldownTurns` engine turns after each cast.
     */
    private static raidStageReset(entity: DungeonEntity, context: TurnEngineContext): EntityAction | null {
        if (!entity.isRaidBoss || entity.isAlly) return null;
        const now = context.getTurnNumber();
        const last = entity.stats.stageResetTurn;
        if (last !== undefined && now - last < BALANCE.raidBossResetCooldownTurns) return null;
        if (context.canEntityUseMove?.(entity.id, HAZE_MOVE) === false) return null;
        let reach: DungeonEntity[];
        try {
            reach = RangeResolver.findAiTargetsInRange(entity, HAZE_MOVE, context);
        } catch {
            return null;
        }
        const threshold = Math.max(1, BALANCE.raidBossResetStageThreshold);
        const stacked = reach.some(
            foe => foe.stats.hp > 0 && areHostile(entity, foe) && attackBoostTotal(foe) >= threshold,
        );
        if (!stacked) return null;
        entity.stats.stageResetTurn = now;
        return { type: 'attack', direction: entity.direction, moveName: HAZE_MOVE };
    }

    /**
     * May this ally spend the turn closing on a foe, or on where one was
     * last seen? Only an order that pursues ("Go after foes"): the others
     * fight what comes to them, and "Let's go together" strikes only its
     * engagement set (`strikeStep` is its one step).
     */
    private static mayChase(orders: AllyTacticRules): boolean {
        return orders.roam && orders.pursue;
    }

    /**
     * Is `foe` in a "Let's go together" ally's ENGAGEMENT SET: alive,
     * hostile, and adjacent to the ally or to the leader?
     *
     * Adjacency keeps the corner rule. Beside the ally it is the melee
     * check's own (a diagonal counts when both shared cardinals are open to
     * the ally), and a diagonal through a corner still counts when the ally
     * carries a move that cuts corners. Beside the leader it is the
     * leader's movement corners (walls only): a foe tucked round a corner
     * from the leader is not standing next to him. Leaderless (the context
     * cannot resolve one) the set is the ally's own neighbors.
     */
    private static inEngagementSet(
        entity: DungeonEntity,
        foe: DungeonEntity,
        leader: DungeonEntity | undefined,
        context: TurnEngineContext,
        isWalkable: (pos: GridPosition) => boolean,
        from: GridPosition = entity.position,
    ): boolean {
        if (foe.stats.hp <= 0 || !areHostile(entity, foe)) return false;
        if (strikeAdjacent(from, foe.position, pos => !isWalkable(pos))) return true;
        if (chebyshev(from, foe.position) === 1 && this.hasCornerCutter(entity, context)) return true;
        return this.besideLeader(foe, leader, entity, context);
    }

    /** Is `foe` adjacent to the leader, by the leader's movement corners? */
    private static besideLeader(
        foe: DungeonEntity,
        leader: DungeonEntity | undefined,
        entity: DungeonEntity,
        context: TurnEngineContext,
    ): boolean {
        if (!leader || leader.id === entity.id) return false;
        return strikeAdjacent(leader.position, foe.position, movementWallBlocker(leader, context));
    }

    /** Does the ally carry a usable move that hits diagonally past a corner? */
    private static hasCornerCutter(entity: DungeonEntity, context: TurnEngineContext): boolean {
        return entity.moves.some(moveName => {
            if (context.canEntityUseMove?.(entity.id, moveName) === false) return false;
            try {
                return passesWallCorner(liveMoveReach(moveName, getPMDMove(moveName), entity, context), 'ai');
            } catch {
                return false;
            }
        });
    }

    /**
     * The ONE step a "Let's go together" ally may take to strike a foe
     * beside the leader: a legal step to a tile the foe is then adjacent to
     * (by the melee corner rule). Preferred, in order: a tile that keeps the
     * ally beside the leader, then one square-on to the foe; ties keep the
     * neighbor scan's first, so no RNG is drawn. Null when the foe is not
     * beside the leader or no such step exists.
     */
    private static strikeStep(
        entity: DungeonEntity,
        foe: DungeonEntity,
        leader: DungeonEntity | undefined,
        context: TurnEngineContext,
        moveWalkable: (pos: GridPosition) => boolean,
        isWalkable: (pos: GridPosition) => boolean,
    ): EntityAction | null {
        if (!leader || !this.besideLeader(foe, leader, entity, context)) return null;
        const from = entity.position;
        const blocker = movementWallBlocker(entity, context);
        const attackBlocker = (pos: GridPosition) => !isWalkable(pos);
        let best: GridPosition | null = null;
        let bestScore = -1;
        for (const { pos } of getAdjacentPositions(from)) {
            if (!moveWalkable(pos) || !context.canMoveTo(entity, pos)) continue;
            if (!movementCornersClear(from, pos, blocker)) continue;
            if (!strikeAdjacent(pos, foe.position, attackBlocker)) continue;
            const score =
                (chebyshev(pos, leader.position) <= 1 ? 2 : 0) +
                (pos.x === foe.position.x || pos.y === foe.position.y ? 1 : 0);
            if (score > bestScore) {
                best = pos;
                bestScore = score;
            }
        }
        if (!best) return null;
        return {
            type: 'move',
            direction: directionFromOffset(best.x - from.x, best.y - from.y),
            targetPosition: best,
        };
    }

    /**
     * How many living foes of `entity` could strike a body standing on
     * `pos` that the leader is not already fighting: hostile, beside it
     * (on a diagonal only past open corners, the melee corner rule as
     * `strikeAdjacent` reads it everywhere here), and not beside the leader.
     *
     * A foe beside the leader is left out because the leader is already in
     * that fight: a partner stepping in beside him shares those blows, it
     * does not walk into a pocket alone. Counting them held the partner back
     * while two foes beat on the leader (the sim's `low-hp-finisher` under
     * "Go after foes": leader faints 1 → 8 in 200 runs). It is also why
     * "Let's go together"'s strike step, always at a foe beside the leader,
     * is refused only for OTHER foes around its tile.
     */
    private static foesBeside(
        entity: DungeonEntity,
        pos: GridPosition,
        context: TurnEngineContext,
        isWalkable: (pos: GridPosition) => boolean,
        leader: DungeonEntity | undefined,
    ): number {
        const blocks = (p: GridPosition) => !isWalkable(p);
        let count = 0;
        for (const offset of ALL_OFFSETS) {
            const at = { x: pos.x + offset.x, y: pos.y + offset.y };
            const body = context.getEntityAt(at);
            if (
                body &&
                body.id !== entity.id &&
                body.stats.hp > 0 &&
                areHostile(entity, body) &&
                strikeAdjacent(at, pos, blocks) &&
                !this.besideLeader(body, leader, entity, context)
            ) {
                count++;
            }
        }
        return count;
    }

    /** Is `action` a partner's step onto a tile `BALANCE.allyCrowdFoes` foes could strike (`foesBeside`)? */
    private static landsInCrowd(
        entity: DungeonEntity,
        action: EntityAction,
        context: TurnEngineContext,
        isWalkable: (pos: GridPosition) => boolean,
        leader: DungeonEntity | undefined,
    ): boolean {
        if (action.type !== 'move' || !action.targetPosition || !isScoredPartner(entity, context)) return false;
        return this.foesBeside(entity, action.targetPosition, context, isWalkable, leader) >= BALANCE.allyCrowdFoes;
    }

    /**
     * A partner's step toward a foe, through the crowd rule (#5608,
     * `crowdSafeStep`). Every other action, and anyone who is not a scored
     * partner (an enemy, a Colosseum fighter, a teammate's mirror), passes
     * through unchanged. Only the call sites where the order already lets
     * the partner step toward a foe come here ("Go after foes"' pursuit and
     * "Let's go together"'s one strike step), so "Avoid the front" and
     * "Wait there" never gain a step from it.
     *
     * A replacement step is one that gives a ranged shot at a foe in the
     * order's engagement set, scored by `allyDamageOptions` from that tile;
     * under "Let's go together" it must also stay beside the leader.
     */
    private static avoidCrowd(
        entity: DungeonEntity,
        step: EntityAction,
        context: TurnEngineContext,
        moveWalkable: (pos: GridPosition) => boolean,
        isWalkable: (pos: GridPosition) => boolean,
        leader: DungeonEntity | undefined,
        engages: ((foe: DungeonEntity) => boolean) | null,
        alone: LeavesAlone | null,
    ): EntityAction {
        if (step.type !== 'move' || !step.targetPosition || !isScoredPartner(entity, context)) return step;
        const from = { ...entity.position };
        const blocker = movementWallBlocker(entity, context);
        const leaderAt = leader && leader.id !== entity.id ? leader.position : undefined;
        const pos = crowdSafeStep(from, step.targetPosition, {
            crowd: BALANCE.allyCrowdFoes,
            foesBeside: at => this.foesBeside(entity, at, context, isWalkable, leader),
            canStep: at =>
                moveWalkable(at) && context.canMoveTo(entity, at) && movementCornersClear(from, at, blocker),
            rangedValueFrom: at => this.rangedValueFrom(entity, at, context, engages, alone),
            holdKeepsLeader: !!leaderAt && this.isEffectivelyAdjacent(from, leaderAt, blocker),
            allows: engages && leaderAt ? at => chebyshev(at, leaderAt) <= 1 : undefined,
        });
        if (!pos) return { type: 'wait' };
        if (pos.x === step.targetPosition.x && pos.y === step.targetPosition.y) return step;
        return {
            type: 'move',
            direction: directionFromOffset(pos.x - from.x, pos.y - from.y),
            targetPosition: pos,
        };
    }

    /**
     * The best value of a RANGED option the partner's scorer would find
     * standing on `pos` (one that catches a foe more than a tile from it),
     * or 0. The scorer sums every foe a move catches, so an area move that
     * would catch two is worth both. Borrows the partner's tile for the
     * probe and puts it back, as the scorer borrows its facing.
     */
    private static rangedValueFrom(
        entity: DungeonEntity,
        pos: GridPosition,
        context: TurnEngineContext,
        engages: ((foe: DungeonEntity) => boolean) | null,
        alone: LeavesAlone | null,
    ): number {
        const was = entity.position;
        entity.position = { ...pos };
        try {
            let best = 0;
            const options = allyDamageOptions(
                entity,
                context,
                (moveName, dir) => this.wouldHitOwnSide(entity, moveName, dir, context, alone),
                engages ?? undefined,
            );
            for (const option of options) {
                if (option.value > best && option.targets.some(t => chebyshev(pos, t.position) > 1)) best = option.value;
            }
            return best;
        } finally {
            entity.position = was;
        }
    }

    /**
     * An ally's turn spent with the leader: trail in his footsteps when it
     * can, otherwise `holdStation`.
     */
    private static followLeader(
        entity: DungeonEntity,
        context: TurnEngineContext,
        moveWalkable: (pos: GridPosition) => boolean,
        orders: AllyTacticRules,
        leader: DungeonEntity | undefined,
        lastResortWalkable: ((pos: GridPosition) => boolean) | null,
    ): EntityAction {
        const trail =
            leader && !this.isRouteLeader(leader, context)
                ? null
                : this.trailLeader(entity, context, moveWalkable, orders);
        if (trail) return trail;
        return this.holdStation(entity, context, moveWalkable, orders, leader, lastResortWalkable);
    }

    /**
     * What an ally does with a turn it refuses to spend fighting: close on
     * the leader if it has drifted, otherwise stand. "Wait there" does not
     * even do that — it holds the tile it was left on, which is the whole
     * point of the order. `lastResortWalkable` is the overlay the walk back
     * may fall back on when `moveWalkable` leaves no route (see `pursueTarget`).
     */
    private static holdStation(
        entity: DungeonEntity,
        context: TurnEngineContext,
        moveWalkable: (pos: GridPosition) => boolean,
        orders: AllyTacticRules,
        leader: DungeonEntity | undefined,
        lastResortWalkable: ((pos: GridPosition) => boolean) | null = null,
    ): EntityAction {
        if (!orders.roam) return { type: 'wait' };
        if (
            leader &&
            !this.isEffectivelyAdjacent(entity.position, leader.position, movementWallBlocker(entity, context))
        ) {
            return (
                this.leashStep(entity, context, leader, moveWalkable, lastResortWalkable) ??
                this.pursueTarget(entity, leader.position, context, moveWalkable, lastResortWalkable)
            );
        }
        return { type: 'wait' };
    }

    /**
     * The leash (owner 2026-12-06, dec7 review): the step back to a leader
     * this ally has lost, or null when it has not lost him or finds no step.
     *
     * Lost is more than `BALANCE.allyLeashTiles` away, or out of the ally's
     * own sight of him: past its sight range (`corridorSight` in a corridor,
     * `roomSight` in a room) or with no clear line to him. Before, a
     * partner closed on him with `pursueTarget`'s greedy step, which in a
     * winding corridor walks into a dead end that points at him, then out
     * again by A*, then back in (Discord pass dec7: the partner "loses
     * track of the leader in corridors"), and under "Let's go together" it fought a foe beside it
     * while he walked out of sight.
     *
     * The way back, first that gives a step:
     *  1. the newest tile of his route (`leaderRoute`) one legal step away
     *     and further along it than the ally stands, so it walks where he
     *     walked and cuts the loops he made;
     *  2. A* to him (the ally is off his route, or the route is blocked),
     *     widened to a floor-sized search (`farPathStep`) when the usual one
     *     runs out, so a room or two away and a winding corridor between
     *     still give a step;
     *  3. both again over `lastResortWalkable`, the overlay without the
     *     soft seen-trap layer, when every way crosses a trap it can see.
     * Null leaves the turn to the rest of the ladder (a foe blocking the
     * corridor is fought, not waited behind).
     */
    private static leashStep(
        entity: DungeonEntity,
        context: TurnEngineContext,
        leader: DungeonEntity,
        moveWalkable: (pos: GridPosition) => boolean,
        lastResortWalkable: ((pos: GridPosition) => boolean) | null,
    ): EntityAction | null {
        if (leader.id === entity.id || leader.stats.hp <= 0) return null;
        const from = entity.position;
        const dist = chebyshev(from, leader.position);
        if (dist <= 1) return null;
        const inView = dist <= BALANCE.allyLeashTiles && this.seesTeammate(entity, leader, context);
        if (inView) return null;
        // The route is the host's leader's walk: a teammate the escort
        // follows instead (`followTargetFor`) has none here, so it is found
        // by the floor-sized search alone.
        const onRoute = this.isRouteLeader(leader, context);
        for (const walkable of lastResortWalkable ? [moveWalkable, lastResortWalkable] : [moveWalkable]) {
            // `routeStep` has checked its own step.
            const routed = onRoute ? this.routeStep(entity, context, walkable) : null;
            const step = routed ?? this.farPathStep(entity, leader.position, context, walkable);
            if (step && (routed || context.canMoveTo(entity, step))) {
                return {
                    type: 'move',
                    direction: directionFromOffset(step.x - from.x, step.y - from.y),
                    targetPosition: step,
                };
            }
            const past = this.stepPastClient(entity, leader.position, context, walkable);
            if (past) return past;
        }
        return null;
    }

    /**
     * Does `entity` see `mate` from where it stands: within its sight range
     * (`corridorSight` in a corridor, `roomSight` in a room, as fog and
     * weather leave it) and down a clear line? The leash's sight, and what
     * keeps a co-op escort on the teammate it follows
     * (`EscortFollowTargets`).
     */
    static seesTeammate(entity: DungeonEntity, mate: DungeonEntity, context: TurnEngineContext): boolean {
        const isWalkable = (pos: GridPosition) => context.isWalkableFor?.(entity, pos) ?? context.isWalkable(pos);
        const from = entity.position;
        return (
            chebyshev(from, mate.position) <= this.sightRangeAt(entity, context, this.isInRoom(from, isWalkable)) &&
            DungeonPathfinder.hasLineOfSight(from, mate.position, isWalkable)
        );
    }

    /**
     * Steps from `entity` to `mate` by the leash's own walk (`farPathStep`'s
     * step rule: the other bodies in the way, corners by
     * `movementWallBlocker`, a floor-sized search), 0 when they stand on
     * one tile, or Infinity when there is no way. How a co-op escort picks
     * the nearest teammate (`EscortFollowTargets`).
     */
    static teammatePathLength(entity: DungeonEntity, mate: DungeonEntity, context: TurnEngineContext): number {
        const from = entity.position;
        const to = mate.position;
        if (from.x === to.x && from.y === to.y) return 0;
        const isWalkable = (pos: GridPosition) => context.isWalkableFor?.(entity, pos) ?? context.isWalkable(pos);
        const pathWalkable = this.pathWalkable(entity, to, context, isWalkable);
        if (!pathWalkable(to)) return Infinity;
        const blocker = movementWallBlocker(entity, context);
        const path = DungeonPathfinder.findPathBySteps(
            from,
            to,
            (a, b) => pathWalkable(b) && movementCornersClear(a, b, blocker),
            BALANCE.allyLeashSearchNodes,
        );
        return path.length > 0 ? path.length : Infinity;
    }

    /**
     * Is `leader` the body whose walk the context tracks (`leaderRoute`,
     * `leaderVacatedTile`)? Always, but for a co-op escort following a
     * peer's mirror (`followTargetFor`): that teammate's steps are not the
     * host leader's, so his route and the tile he left are no trail to it.
     */
    private static isRouteLeader(leader: DungeonEntity, context: TurnEngineContext): boolean {
        return leader === context.getEntitiesById?.('player');
    }

    /**
     * The newest tile of the leader's route one legal step from this ally
     * and further along the route than the tile it stands on (if it stands
     * on one at all), or null.
     */
    private static routeStep(
        entity: DungeonEntity,
        context: TurnEngineContext,
        walkable: (pos: GridPosition) => boolean,
    ): GridPosition | null {
        const route = context.leaderRoute?.();
        if (!route?.length) return null;
        const from = entity.position;
        let own = -1;
        for (let i = route.length - 1; i >= 0; i--) {
            if (route[i]!.x === from.x && route[i]!.y === from.y) {
                own = i;
                break;
            }
        }
        const blocker = movementWallBlocker(entity, context);
        for (let i = route.length - 1; i > own; i--) {
            const tile = route[i]!;
            if (chebyshev(from, tile) !== 1) continue;
            if (!walkable(tile) || !movementCornersClear(from, tile, blocker)) continue;
            // He walked over a request client: on past it, as he did
            // (`stepPastClient`), or this ally paces at its feet.
            if (this.maySkipClient(entity, tile, context)) {
                const beyond = route.findIndex((pos, j) => j > i && !context.isMissionClientAt?.(pos));
                const landing = route[beyond];
                if (!landing || !walkable(landing) || context.getEntityAt(landing)) continue;
                if (!movementCornersClear(route[beyond - 1]!, landing, blocker)) continue;
                return { x: landing.x, y: landing.y };
            }
            if (!context.canMoveTo(entity, tile)) continue;
            return { x: tile.x, y: tile.y };
        }
        return null;
    }

    /**
     * Walk in the leader's footsteps: step onto the tile he just left.
     *
     * `holdStation` alone only moves a partner that has fallen out of reach,
     * so every time the leader turned in open floor the partner (still
     * diagonally adjacent) stood for a whole step, then caught up on a
     * diagonal and turned again a tile later. On a held direction that was
     * stand, walk, turn, walk at every corner, each walk starting its cycle
     * over: the partner "stuttering as it arrives on a tile" (owner report
     * 2026-11-30). Trailing keeps it walking for as long as the leader does,
     * and it turns where he turned.
     *
     * Only the first partner to ask gets the tile (the next one finds it
     * claimed and keeps the old rule), only as one legal step, and only with
     * nothing to fight: nothing in sight, or (under "Let's go together")
     * nothing in its engagement set. Every other caller with a foe in sight
     * still goes through `holdStation`. "Wait there" (`roam` off) does not move at all. A tile
     * with a trap on it is never trailed onto.
     */
    private static trailLeader(
        entity: DungeonEntity,
        context: TurnEngineContext,
        moveWalkable: (pos: GridPosition) => boolean,
        orders: AllyTacticRules,
    ): EntityAction | null {
        if (!orders.roam) return null;
        const tile = context.leaderVacatedTile?.();
        if (!tile) return null;
        const from = entity.position;
        if (chebyshev(from, tile) !== 1) return null;
        // A sprung trap stays armed and a partner trips it too
        // (`TileInteractionHandler.checkTrapTile`). The leader's tile is the
        // one tile on the floor known to hold one when they have just set it
        // off, so nobody trails onto a hazard: that step is the old rule's.
        // A Wonder Tile is no hazard (`trapIsHazard`), so a partner trails
        // onto it like any floor.
        if (context.hasTrapHazardAt ? context.hasTrapHazardAt(tile) : context.hasTrapAt?.(tile)) return null;
        if (!moveWalkable(tile) || !context.canMoveTo(entity, tile)) return null;
        if (!movementCornersClear(from, tile, movementWallBlocker(entity, context))) return null;
        return {
            type: 'move',
            direction: directionFromOffset(tile.x - from.x, tile.y - from.y),
            targetPosition: { ...tile },
        };
    }

    /**
     * Adjacency that respects the corner-cutting rule: a diagonal neighbor
     * only counts when the step between the tiles is actually traversable
     * (neither shared cardinal is a blocking wall). Without this, a follower
     * that ends up diagonally across a corridor corner "waits" while visually a full
     * tile behind, leaving a gap until the leader moves again.
     */
    private static isEffectivelyAdjacent(
        a: GridPosition,
        b: GridPosition,
        blocksWall: (pos: GridPosition) => boolean,
    ): boolean {
        if (chebyshev(a, b) > 1) return false;
        if (a.x === b.x || a.y === b.y) return true;
        return movementCornersClear(a, b, blocksWall);
    }

    // ─── Room/Corridor Detection ───

    /**
     * How far `entity` sees from a room tile or a corridor tile. Fog halves
     * what the MOBS can see (doc 17); an ally keeps its full range, so a
     * foggy floor is one the player can sneak through rather than one where
     * their own party goes blind too. The Colosseum's pit is one open room
     * and both sides see all of it (doc 64 §3.2), so nobody wanders while a
     * foe stands in plain view.
     */
    private static sightRangeAt(entity: DungeonEntity, context: TurnEngineContext, inRoom: boolean): number {
        if (context.neutralSides) return BALANCE.colosseum.sight;
        return weatherSightRange(
            inRoom ? BALANCE.roomSight : BALANCE.corridorSight,
            context.getWeather?.(),
            isEnemy(entity),
        );
    }

    /**
     * Determine if a position is in a "room" by counting adjacent walkable tiles.
     * Rooms have open space (4+ walkable neighbors), corridors have 2-3.
     */
    private static isInRoom(pos: GridPosition, isWalkable: (p: GridPosition) => boolean): boolean {
        let count = 0;
        for (const dir of PMD_DIRECTIONS) {
            const offset = DIRECTION_OFFSETS[dir];
            if (isWalkable({ x: pos.x + offset.x, y: pos.y + offset.y })) {
                count++;
            }
        }
        return count >= BALANCE.roomNeighborThreshold;
    }

    // ─── Target Memory ───

    private static updateMemory(
        entity: DungeonEntity,
        playerPos: GridPosition | undefined,
        canSee: boolean,
    ): void {
        const e = entity as any;
        if (canSee && playerPos) {
            e.lastKnownPlayerPos = { ...playerPos };
            e.turnsSinceLastSeen = 0;
        } else {
            e.turnsSinceLastSeen = (e.turnsSinceLastSeen ?? 0) + 1;
            if (e.turnsSinceLastSeen > BALANCE.aiMemoryTurns) {
                e.lastKnownPlayerPos = undefined;
            }
        }
    }

    private static getMemoryTarget(entity: DungeonEntity): GridPosition | undefined {
        return (entity as any).lastKnownPlayerPos;
    }

    private static clearMemory(entity: DungeonEntity): void {
        (entity as any).lastKnownPlayerPos = undefined;
        (entity as any).turnsSinceLastSeen = BALANCE.aiMemoryTurns + 1;
    }

    /**
     * Build the hazard overlay for an ally's pathing, or null when it has
     * nothing to avoid (enemies always → null, so their pathing and the combat
     * goldens are untouched). `avoid` is true for tiles the ally should route
     * around. Only overlays MOVEMENT — sight/room checks keep the plain
     * walkable so the ally still perceives the floor past a hazard.
     *
     * Two layers. The IQ skills (Trap Avoider: every hazard, hidden ones
     * too; Lava Evader; House Avoider) are firm. Under them, a partner keeps
     * off a hazard the team can SEE with no skill at all (#5608): before, it
     * walked onto an armed, revealed trap exactly as the leader would. That
     * layer is soft: `lastResortAvoid` is the overlay without it, which a
     * walk back to the leader falls back on when every route crosses a seen
     * hazard (a one-tile corridor), so the partner follows over it rather
     * than stand stuck. Null `lastResortAvoid` means there is no soft layer
     * to drop: Trap Avoider already covers every hazard, and a Colosseum
     * fighter (`neutralSides`) has no leader and no partner rules.
     *
     * A hazard is a trap that is not a boon tile (`trapIsHazard`): a Wonder
     * Tile is in `hasTrapAt` and always revealed, but neither layer avoids it
     * (`hasTrapHazardAt`, `hasRevealedTrapAt`).
     */
    private static buildHazardAvoider(
        entity: DungeonEntity,
        context: TurnEngineContext,
    ): { avoid: (pos: GridPosition) => boolean; lastResortAvoid: ((pos: GridPosition) => boolean) | null } | null {
        // A context without the hazard predicate falls back to every trap.
        const hazardAt = context.hasTrapHazardAt
            ? (pos: GridPosition) => context.hasTrapHazardAt!(pos)
            : context.hasTrapAt && ((pos: GridPosition) => context.hasTrapAt!(pos));
        const avoidTraps = iqTrapAvoider(entity) && !!hazardAt;
        const avoidLava = iqLavaEvader(entity) && !!context.isLavaAt;
        const avoidHouse = iqHouseAvoider(entity) && !!context.isArmedMonsterHouseAt;
        const avoidSeenTraps =
            entity.isAlly && !context.neutralSides && !avoidTraps && !!context.hasRevealedTrapAt;
        const firm =
            avoidTraps || avoidLava || avoidHouse
                ? (pos: GridPosition) =>
                      (avoidTraps && hazardAt!(pos)) ||
                      (avoidLava && context.isLavaAt!(pos)) ||
                      (avoidHouse && context.isArmedMonsterHouseAt!(pos))
                : null;
        if (!avoidSeenTraps) return firm && { avoid: firm, lastResortAvoid: null };
        const seen = (pos: GridPosition) => context.hasRevealedTrapAt!(pos);
        return {
            avoid: firm ? (pos: GridPosition) => firm(pos) || seen(pos) : seen,
            lastResortAvoid: firm ?? (() => false),
        };
    }

    // ─── Detection ───

    /**
     * Find this turn's hostile target. There is no sticky aggro or damage/
     * threat table: every decision recomputes from the live board. A decoy
     * overrides real bodies, then a Gaggle Specs holder overrides the rest;
     * ally IQ may instead prefer low HP or high level; otherwise the nearest
     * visible, living hostile wins by Chebyshev distance.
     * Equal distances keep the first x-then-y scan result, making the choice
     * deterministic without consuming RNG.
     *
     * Multiplayer does not fork this policy: the floor host runs it against
     * its local player plus owner-fed peer mirrors. Downed, disconnected and
     * stairs-waiting peers have no mirror, so they cannot remain selected.
     * Taunt only restricts status moves and is deliberately not provocation.
     * A visible target with no route may still be attacked at range; pursuit
     * waits if no step exists rather than silently switching targets.
     *
     * `accept` narrows the candidates (every rule above still applies among
     * the ones it keeps): "Let's go together" searches its engagement set
     * first and the whole view only when the set is empty.
     */
    private static findTarget(
        entity: DungeonEntity,
        context: TurnEngineContext,
        isWalkable: (pos: GridPosition) => boolean,
        sightRange: number,
        accept?: (target: DungeonEntity) => boolean,
    ): DungeonEntity | undefined {
        // Ally-AI IQ target priority: Efficiency Expert picks the lowest-HP foe,
        // Exp. Go-Getter the highest-level (most EXP) foe; otherwise nearest.
        // Enemies carry no IQ, so both are false and the fast nearest-path runs.
        const preferLowHp = iqEfficiencyExpert(entity);
        const preferHighExp = iqExpGoGetter(entity);
        const priority = preferLowHp || preferHighExp;

        let best: DungeonEntity | undefined;
        let bestDist = Infinity;
        let bestScore = -Infinity;
        /**
         * Decoy aggro override (doc 30 §1.1, G4b): a bait body outranks
         * every real target in sight, which is the entire point of putting
         * one up. It wins over the nearest-target prune AND over the
         * Efficiency Expert / Exp. Go-Getter IQ priorities — a decoy is not
         * "a slightly better target", it is the one you go for.
         */
        let decoy: DungeonEntity | undefined;
        let decoyDist = Infinity;
        /**
         * Gaggle Specs (a lookalike, doc 06 §3.12; EoS: "makes the Pokémon
         * stand out, making it easier to be hit by enemies"): the nearest
         * holder in sight outranks every plain target and the IQ priorities,
         * and ranks below a decoy. An Invisible holder is still walked past
         * by the checks below: standing out is no use to one nobody can see.
         * Read through `heldBonuses`, so Klutz turns it off. A party peer's
         * mirror holds the item its presence names (`hi`) from the first
         * tick, and its last `CombatSheet` re-states it.
         */
        let gaggle: DungeonEntity | undefined;
        let gaggleDist = Infinity;
        /**
         * Ties among equally near targets. A dungeon keeps the first the
         * scan meets, which is the WESTMOST: harmless there, but in the
         * Colosseum two mirrored armies are not mirrored by it (the east
         * side's ties fall one way and the west side's the other), and Blue
         * won 101 of 150 identical 30v30 mirrors from the east gate. Under
         * `neutralSides` a tie goes to the straighter line (smaller squared
         * distance), then to the target ahead of the fighter's facing, then
         * to the smaller vertical offset: all three read the same from
         * either gate. A remaining tie keeps the scan's first.
         */
        const symmetricTies = context.neutralSides === true && !priority;
        const reach = reachFor(entity, context);
        const facingX = DIRECTION_OFFSETS[entity.direction]?.x ?? 0;
        let bestDx = 0;
        let bestDy = 0;
        const beatsBestTie = (dx: number, dy: number): boolean => {
            const sq = dx * dx + dy * dy;
            const bestSq = bestDx * bestDx + bestDy * bestDy;
            if (sq !== bestSq) return sq < bestSq;
            const ahead = Math.sign(dx) === facingX ? 1 : 0;
            const bestAhead = Math.sign(bestDx) === facingX ? 1 : 0;
            if (ahead !== bestAhead) return ahead > bestAhead;
            return Math.abs(dy) < Math.abs(bestDy);
        };
        const consider = (dx: number, dy: number): void => {
            const dist = Math.max(Math.abs(dx), Math.abs(dy));
            if (dist > sightRange) return;
            // Nothing at or past a decoy already found can beat it. Short of
            // one, the prune can't skip a tile that might hold a decoy or a
            // Gaggle holder, so it only applies once each has been found.
            if (dist >= decoyDist) return;
            if (!priority && dist >= bestDist && dist >= gaggleDist && !(symmetricTies && dist === bestDist)) return;
            const pos = { x: entity.position.x + dx, y: entity.position.y + dy };
            const target = context.getEntityAt(pos);
            if (
                !target ||
                target.stats.hp <= 0 ||
                !areHostile(entity, target) ||
                // A target phased INTO a wall is out of reach unless this
                // hunter could stand in that wall too (`reachFor`, the
                // resolver's own rule): a Ghost in the rock hunts the Ghost
                // beside it, a grounded foe does not. Rejected here, rather
                // than after selection, so another valid body can be chosen.
                !reach(target.position) ||
                // Invisible (doc 30 §1.1, G4d): the search walks past it.
                // Here and nowhere else — a move that already covers the
                // tile it is standing on still hits it, because being
                // unseen is not being untouchable, and an invisible
                // Pokémon standing in a Surf is standing in a Surf.
                isInvisibleToEnemies(target) ||
                (accept !== undefined && !accept(target)) ||
                // One it spares (Nib and the Partner, doc 68 §2.4) is never a target.
                entity.spares?.has(target.id) === true ||
                !DungeonPathfinder.hasLineOfSight(entity.position, target.position, isWalkable)
            ) {
                return;
            }
            // Decoy (Follow Me, Rage Powder): EoS's "primary target of
            // enemies" is the decoy body's rule, so the holder ranks with it.
            if (target.isDecoy || drawsAttacks(target)) {
                if (dist < decoyDist) {
                    decoy = target;
                    decoyDist = dist;
                }
                return;
            }
            if (heldBonuses(target)?.foesTargetFirst) {
                if (dist < gaggleDist) {
                    gaggle = target;
                    gaggleDist = dist;
                }
                return;
            }
            if (priority) {
                // Lower HP / higher level scores higher; ties break on nearer.
                const score = preferLowHp ? -target.stats.hp : target.stats.level;
                if (score > bestScore || (score === bestScore && dist < bestDist)) {
                    best = target;
                    bestScore = score;
                    bestDist = dist;
                }
            } else if (dist < bestDist || (symmetricTies && dist === bestDist && beatsBestTie(dx, dy))) {
                best = target;
                bestDist = dist;
                bestDx = dx;
                bestDy = dy;
            }
        };
        // A dungeon scans the square around the entity. The Colosseum pit
        // sees the whole arena (sight 40), where that square is 6,561
        // lookups per fighter per decision, so with `neutralSides` the
        // candidates are the living bodies themselves, visited in the SAME
        // (dx, dy) order the scan would meet them: the pick, ties included,
        // is identical.
        const roster = context.neutralSides ? context.getAllCombatants?.() : undefined;
        if (roster) {
            const offsets = roster
                .map(body => ({ dx: body.position.x - entity.position.x, dy: body.position.y - entity.position.y }))
                .sort((a, b) => a.dx - b.dx || a.dy - b.dy);
            for (const { dx, dy } of offsets) consider(dx, dy);
        } else {
            for (let dx = -sightRange; dx <= sightRange; dx++) {
                for (let dy = -sightRange; dy <= sightRange; dy++) consider(dx, dy);
            }
        }
        return decoy ?? gaggle ?? best;
    }

    // ─── Attacking ───

    /**
     * Try to use a ranged move that can hit the player from current position
     * (enemies; a partner's ranged shot is `bestAllyDamageOption`).
     */
    /**
     * Would this move, fired in `faceDir`, catch anyone on the user's OWN
     * side? `target: 'all'` damaging moves — Surf, Muddy Water,
     * Boomburst, Explosion and friends hit every non-user in range, which is
     * canon (doc 07 §3.5) and exactly how a partner used to delete its own
     * leader. A calm shopkeeper is never caught (`RangeResolver`), so an
     * area move used beside his stall is no harm to him.
     *
     * Restores the entity's facing before returning — the caller is only
     * probing, it hasn't committed to the attack yet.
     */
    private static wouldHitOwnSide(
        entity: DungeonEntity,
        moveName: string,
        faceDir: Direction8,
        context: TurnEngineContext,
        /** Foes a partner leaves alone (`leavesAlone`): no damaging move of its catches one. */
        alone: LeavesAlone | null = null,
    ): boolean {
        let move;
        try {
            move = getPMDMove(moveName);
        } catch {
            return false;
        }
        if (move.target !== 'all' && move.target !== 'enemy') return false;

        // The Colosseum weighs it instead (BALANCE.colosseum, doc 64 §3.2).
        if (context.neutralSides && move.target === 'all') {
            if (move.category === 'Status') return false;
            const { foes, allies } = this.areaValue(entity, moveName, faceDir, context);
            return allies > 0 && foes - BALANCE.colosseum.aiFriendlyFireWeight * allies < BALANCE.colosseum.aiAreaMinNet;
        }

        const entityIsHostile = isEnemy(entity);
        const origDir = entity.direction;
        entity.direction = faceDir;
        const hitsOwnSide = RangeResolver.findAiTargetsInRange(entity, moveName, context).some(
            t => t.stats.hp > 0 && (
                // A body it spares is never collateral either (`DungeonEntity.spares`).
                entity.spares?.has(t.id) === true ||
                (move.category !== 'Status' && alone?.(t) === true) ||
                (move.target === 'all' && move.category !== 'Status' &&
                    isEnemy(t) === entityIsHostile)
            ),
        );
        entity.direction = origDir;
        return hitsOwnSide;
    }

    /**
     * What a move fired in `faceDir` is worth to its user's side, in bodies
     * (`neutralSides` only): every living body it would catch, counted by
     * the move's type effectiveness on it (0 when immune), split into the
     * other side's (`foes`) and the user's own (`allies`). A single-target
     * move is worth at most one foe; Magnitude across a packed pit is worth
     * every foe it shakes less what it does to its own side.
     */
    private static areaValue(
        entity: DungeonEntity,
        moveName: string,
        faceDir: Direction8,
        context: TurnEngineContext,
    ): { foes: number; allies: number } {
        let move;
        try {
            move = getPMDMove(moveName);
        } catch {
            return { foes: 0, allies: 0 };
        }
        const gen = pmdGenerations.get(9);
        const origDir = entity.direction;
        entity.direction = faceDir;
        const caught = RangeResolver.findAiTargetsInRange(entity, moveName, context);
        entity.direction = origDir;
        let foes = 0;
        let allies = 0;
        for (const t of caught) {
            if (t.stats.hp <= 0 || t.id === entity.id || moveFailsOn(moveName, entity, t)) continue;
            const types = [...liveTypes(t)];
            const eff = types.length > 0 ? calcPMDTypeEffectiveness(abilityMoveType(entity, move), types, gen) : 1;
            if (areHostile(entity, t)) foes += eff;
            else allies += eff;
        }
        return { foes, allies };
    }

    /**
     * Spend the turn on SETUP — one of the G4a defensive states, or G4b's
     * decoy — or don't.
     *
     * This is the one place Protect's "near-worthless across the room" weight
     * is actually consulted — the melee picker only ever scores it with
     * somebody already adjacent — so the table's two branches are both live.
     * The share a row returns IS the odds of spending the turn: a screen is
     * worth ~0.6 of a full attacking turn against the matching category, a
     * distant Protect is worth ~0.05 of one, and 0 never rolls at all.
     *
     * Gated on "carries one of these and doesn't already have it up", so an
     * enemy without them draws NO RNG here and every existing replay — the
     * combat golden included — steps through the identical stream.
     */
    private static trySetupState(
        entity: DungeonEntity,
        targets: DungeonEntity[],
        context: TurnEngineContext,
    ): EntityAction | null {
        // A partner buys no setup against a foe that is nearly down (#5608).
        // Returns before any roll, so nothing else's stream moves.
        if (isPartner(entity, context) && !targets.some(worthAStatusTurn)) return null;
        const situation = situationFor(entity, targets, context);
        for (const moveName of entity.moves) {
            // Only the SELF-cast setup family belongs here: the foe-facing
            // G4b/G4c states (Leech Seed, Taunt, Torment…) need a target in
            // range and are picked by pickBestMove, which knows where the
            // foe is standing. Ingrain is in because it is the same DECISION
            // — spend the turn on yourself — and because its whole weighting
            // is about the distance to the nearest foe, which this branch is
            // the only one that consults.
            const state = SELF_SETUP_MOVES[moveName] ?? selfStateOnBoard(moveName, context) ?? null;
            if (!state || this.setupAlreadyUp(entity, state, context)) continue;
            if (context.canEntityUseMove?.(entity.id, moveName) === false) continue;
            const share = STATUS_MOVE_SCORING[state]?.(situation) ?? 0;
            if (share > 0 && chance(share)) {
                return { type: 'attack', direction: entity.direction, moveName };
            }
        }
        return null;
    }

    /**
     * Is this setup already standing? For a status it is the `statuses`
     * array; for the decoy it is a body of the user's own side on one of the
     * 8 neighbouring tiles. One decoy at a time — a Pokémon that could ring
     * itself in bait would never be reachable.
     */
    private static setupAlreadyUp(
        entity: DungeonEntity,
        state: GrantedState,
        context: TurnEngineContext,
    ): boolean {
        if (state !== 'decoy') return hasStatus(entity, state);
        const entityIsTeam = entity.isPlayer || entity.isAlly;
        return getAdjacentPositions(entity.position).some(({ pos }) => {
            const occupant = context.getEntityAt(pos);
            return (
                !!occupant?.isDecoy && (occupant.isPlayer || occupant.isAlly) === entityIsTeam
            );
        });
    }

    /**
     * The partner's buff rung (#5608): a self stat boost (SELF_ATTACK_BOOSTS)
     * cast in the turns before a foe arrives, so the first blow lands
     * harder. Partners only, and never in the Colosseum (`neutralSides`),
     * whose fighters keep the ladder the moveset builder's `mayChoose`
     * describes. Every gate below must hold:
     *
     *  - no living foe on any of the 8 neighboring tiles (a turn spent on
     *    itself beside a foe is a free hit; `pickBestMove`, the adjacent
     *    path, never reaches these moves either);
     *  - the foe it is facing down is within `BALANCE.allyBuffFoeRange`,
     *    and is coming at the partner: no nearer the leader than the partner
     *    (a foe the leader meets first is the leader's fight, and the
     *    partner's turn is worth more joining it; the sim's `buff-kit`,
     *    where buffing behind a leader who charges cost damage per turn);
     *    under "Let's go together" a foe outside the engagement set is
     *    buffed against only from beside a leader who stood still this
     *    round (`staysWithLeader`), and the nearer-the-leader test is
     *    skipped there, because that partner never goes to join anyway;
     *  - HP is at least `BALANCE.allyBuffMinHp` of max;
     *  - the foe is not nearly down: at least `BALANCE.allyStatusMinTargetHp`
     *    of its max HP, the rule every partner status or setup move keeps
     *    (`worthAStatusTurn`);
     *  - the move raises the stage that feeds the category of the partner's
     *    best damaging move against that foe (no Swords Dance for a
     *    special attacker), and that stage is under `BALANCE.allyBuffMaxStage`.
     *
     * The first move passing them rolls `BALANCE.allyBuffShare` once, like a
     * setup row. An enemy, and a partner that fails a gate or carries no
     * such move, draws no RNG here, so every replay without one steps
     * through the identical stream.
     */
    private static tryAllyBuff(
        entity: DungeonEntity,
        foe: DungeonEntity,
        context: TurnEngineContext,
        /** "Let's go together" beside the leader: the foe comes at the pair. */
        besideLeader = false,
    ): EntityAction | null {
        if (!entity.isAlly || context.neutralSides) return null;
        if (!entity.moves.some(name => SELF_ATTACK_BOOSTS[name])) return null;
        const foeDist = chebyshev(entity.position, foe.position);
        if (foeDist > BALANCE.allyBuffFoeRange) return null;
        // The foe has to be coming at the PARTNER. One nearer the leader is
        // the leader's fight already, and the turn is better spent joining it.
        // A "Let's go together" partner beside the leader never joins a fight
        // outside its engagement set, so for it the foe is coming at both.
        const leader = context.getEntitiesById?.('player');
        if (
            !besideLeader &&
            leader &&
            leader.stats.hp > 0 &&
            chebyshev(leader.position, foe.position) < foeDist
        ) {
            return null;
        }
        const moveName = this.allyBuffMove(entity, foe, context);
        if (!moveName || !chance(BALANCE.allyBuffShare)) return null;
        return { type: 'attack', direction: entity.direction, moveName };
    }

    /**
     * The self stat boost a partner could spend this turn on against `foe`,
     * or null: the gates of `tryAllyBuff` that are about the partner and
     * the foe rather than the leader (HP, the foe worth a turn, nothing
     * adjacent, the stage that feeds its best damaging category still under
     * `BALANCE.allyBuffMaxStage`). Draws no RNG.
     */
    private static allyBuffMove(
        entity: DungeonEntity,
        foe: DungeonEntity,
        context: TurnEngineContext,
    ): string | null {
        if (!entity.moves.some(name => SELF_ATTACK_BOOSTS[name])) return null;
        if (entity.stats.hp < entity.stats.maxHp * BALANCE.allyBuffMinHp) return null;
        if (!worthAStatusTurn(foe)) return null;
        const foeAdjacent = getAdjacentPositions(entity.position).some(({ pos }) => {
            const occupant = context.getEntityAt(pos);
            return !!occupant && occupant.stats.hp > 0 && areHostile(entity, occupant);
        });
        if (foeAdjacent) return null;
        const category = this.bestDamagingCategory(entity, foe, context);
        if (!category) return null;
        const stage = category === 'Physical' ? 'atk' : 'spAtk';
        if (entity.stats.statStages[stage] >= BALANCE.allyBuffMaxStage) return null;
        return (
            entity.moves.find(
                name =>
                    SELF_ATTACK_BOOSTS[name]?.includes(stage) &&
                    context.canEntityUseMove?.(entity.id, name) !== false,
            ) ?? null
        );
    }

    /**
     * Would a turn spent in place keep this ally with the leader? It stands
     * beside him (Chebyshev 1) and he did not walk this round, so he is not
     * on his way somewhere. A leader who just stepped is followed, never
     * buffed behind (#2277: the partner must not leave a retreating leader).
     */
    private static staysWithLeader(
        entity: DungeonEntity,
        leader: DungeonEntity | undefined,
        context: TurnEngineContext,
    ): boolean {
        if (!leader || leader.id === entity.id || leader.stats.hp <= 0) return false;
        if (chebyshev(entity.position, leader.position) > 1) return false;
        // A followed teammate's own step is not reported here: beside him is with him.
        if (!this.isRouteLeader(leader, context)) return true;
        return !context.leaderVacatedTile?.();
    }

    /**
     * "Let's go together" with nothing to fight beside the ally or the
     * leader (owner 2026-12-24, docs/audit/partner-physical-special.md
     * §5.2): on a round the leader did not step, the shot at range its
     * scorer likes best from the tile it stands on, or null when nothing
     * reaches. It never takes a step for one, and a leader on the move is
     * followed, never shot behind. Null as well for an escort following a
     * teammate, whose steps nobody reports here (`isRouteLeader`).
     *
     * Weighed against the status moves that reach, as any shot at range is
     * (`pickPartnerMove`). A foe asleep since the floor began is left to
     * sleep: the team may walk past it, and a shot would wake it.
     */
    private static standingShot(
        entity: DungeonEntity,
        leader: DungeonEntity | undefined,
        context: TurnEngineContext,
        alone: LeavesAlone | null,
    ): EntityAction | null {
        if (!isScoredPartner(entity, context) || !leader || leader.stats.hp <= 0) return null;
        if (!this.isRouteLeader(leader, context) || context.leaderWalked?.() !== false) return null;
        const shot = bestAllyDamageOption(
            entity,
            context,
            (moveName, dir) => this.wouldHitOwnSide(entity, moveName, dir, context, alone),
            foe => !sleepsUntilRoused(foe) && entity.spares?.has(foe.id) !== true,
        );
        if (!shot) return null;
        const choice = this.pickPartnerMove(entity, shot.targets, context, shot.direction, shot, true);
        return {
            type: 'attack',
            direction: choice.direction,
            moveName: this.allyMoveChoice(entity, choice.moveName, context),
        };
    }

    /**
     * The category of the damaging move `pickBestMove` would score highest
     * against `foe` (base power by type effectiveness, the baseline
     * weighting), or null with no damaging move to cast. Reads moves the
     * engine would refuse (no PP, switched off, Taunt) out of the count, and
     * Counter's family too: they keep a damaging category but deal nothing.
     */
    private static bestDamagingCategory(
        entity: DungeonEntity,
        foe: DungeonEntity,
        context: TurnEngineContext,
    ): 'Physical' | 'Special' | null {
        const gen = pmdGenerations.get(9);
        let best: { category: 'Physical' | 'Special'; score: number } | null = null;
        for (const moveName of entity.moves) {
            if (selfStateOnBoard(moveName, context)) continue;
            if (context.canEntityUseMove?.(entity.id, moveName) === false) continue;
            let move;
            try {
                move = getPMDMove(moveName);
            } catch {
                continue;
            }
            if (move.category === 'Status') continue;
            let score = move.basePower || 40;
            const types = [...liveTypes(foe)];
            if (types.length > 0) {
                const effectiveness = calcPMDTypeEffectiveness(abilityMoveType(entity, move), types, gen);
                if (effectiveness > 1) score *= 1.5;
                else if (effectiveness < 1 && effectiveness > 0) score *= 0.5;
            }
            if (!best || score > best.score) best = { category: move.category, score };
        }
        return best?.category ?? null;
    }

    private static tryRangedAttack(
        entity: DungeonEntity,
        player: DungeonEntity,
        context: TurnEngineContext,
    ): EntityAction | null {
        if (isAdjacent(entity.position, player.position)) return null;

        const dx = player.position.x - entity.position.x;
        const dy = player.position.y - entity.position.y;
        const faceDir = directionFromOffset(dx, dy);
        const reaching: { name: string; score: number }[] = [];

        for (const moveName of entity.moves) {
            if (context.canEntityUseMove?.(entity.id, moveName) === false) continue;

            let move;
            try {
                move = getPMDMove(moveName);
            } catch {
                continue;
            }

            // The floor's reach, not the row's: Grassy Glide on Grassy
            // Terrain is a dash (`liveMoveReach`).
            const range = liveMoveReach(moveName, move, entity, context).range;
            if (range === 'front-1' || range === 'self') continue;
            if (move.category === 'Status') continue;
            // BP cap by dungeon level (balance.config.ts): capped-out moves are
            // treated as unknown so early dungeons feel like early dungeons.
            // Player-side allies are exempt — the cap tunes enemies only.
            if (
                !entity.isAlly &&
                !withinPowerCap(entity, move, context.getDungeonLevel?.() ?? 1)
            ) {
                continue;
            }

            // No friendly fire from the AI: a room-wide move that would also
            // wash over its own side is simply not an option this turn.
            if (this.wouldHitOwnSide(entity, moveName, faceDir, context)) continue;
            // Nor is an explosion that Damp or rain would stop, nor a move
            // whose own condition is not met (`castFails`), nor one that
            // would do nothing to this foe.
            if (explosionFizzles(entity, moveName, context) || castFails(entity, moveName, context)) continue;
            if (wastedOn(moveName, entity, player)) continue;

            const origDir = entity.direction;
            entity.direction = faceDir;
            const targets = RangeResolver.findAiTargetsInRange(entity, moveName, context);
            entity.direction = origDir;

            if (targets.some(t => t.id === player.id)) {
                if (!context.neutralSides) {
                    return {
                        type: 'attack',
                        direction: faceDir,
                        moveName,
                    };
                }
                reaching.push({ name: moveName, score: this.pitMoveScore(entity, moveName, player, faceDir, context) });
            }
        }

        // The pit picks among every move that reaches, the way the melee
        // picker does (score-weighted), so an area move that would catch a
        // crowd is not shadowed by whichever single-target move is listed
        // first.
        if (reaching.length === 0) return null;
        const pick = reaching[weightedIndex(reaching.map(r => r.score))]!;
        return { type: 'attack', direction: faceDir, moveName: pick.name };
    }

    /**
     * A damaging move's weight in the pit: base power × type effectiveness
     * on the target (the melee picker's ×1.5 / ×0.5), times what it is
     * worth in bodies when it catches more than one (`areaValue`).
     */
    private static pitMoveScore(
        entity: DungeonEntity,
        moveName: string,
        target: DungeonEntity,
        faceDir: Direction8,
        context: TurnEngineContext,
    ): number {
        let move;
        try {
            move = getPMDMove(moveName);
        } catch {
            return 0;
        }
        let score = move.basePower || 40;
        const types = [...liveTypes(target)];
        if (types.length > 0) {
            const eff = calcPMDTypeEffectiveness(abilityMoveType(entity, move), types, pmdGenerations.get(9));
            if (eff > 1) score *= 1.5;
            else if (eff < 1 && eff > 0) score *= 0.5;
        }
        return score * this.areaMultiplier(entity, moveName, faceDir, context);
    }

    /** `areaValue`'s net worth in bodies, never below one (`neutralSides`). */
    private static areaMultiplier(
        entity: DungeonEntity,
        moveName: string,
        faceDir: Direction8,
        context: TurnEngineContext,
    ): number {
        const { foes, allies } = this.areaValue(entity, moveName, faceDir, context);
        return Math.max(1, foes - BALANCE.colosseum.aiFriendlyFireWeight * allies);
    }

    /**
     * Does the entity carry a usable damaging move that CANNOT hit the
     * player from its current tile (would need it to close the gap)? Drives
     * the boss approach-vs-snipe choice: true → "not all my moves reach, so
     * approaching could bring another one online." A move counts only if
     * it's off cooldown/PP and within the enemy BP cap — the same filters
     * the attack paths use, so a capped-out nuke doesn't fake a reason to
     * approach.
     */
    private static hasUnreachableMove(
        entity: DungeonEntity,
        player: DungeonEntity,
        context: TurnEngineContext,
    ): boolean {
        const dx = player.position.x - entity.position.x;
        const dy = player.position.y - entity.position.y;
        const faceDir = directionFromOffset(dx, dy);
        const dungeonLevel = context.getDungeonLevel?.() ?? 1;

        for (const moveName of entity.moves) {
            if (context.canEntityUseMove?.(entity.id, moveName) === false) continue;
            let move;
            try {
                move = getPMDMove(moveName);
            } catch {
                continue;
            }
            if (move.category === 'Status' || move.range === 'self') continue;
            if (
                !entity.isAlly &&
                !withinPowerCap(entity, move, dungeonLevel)
            ) {
                continue;
            }

            const origDir = entity.direction;
            entity.direction = faceDir;
            const hits = RangeResolver.findAiTargetsInRange(entity, moveName, context).some(
                t => t.id === player.id,
            );
            entity.direction = origDir;
            if (!hits) return true; // a real move that closing the gap would unlock
        }
        return false;
    }

    /**
     * The melee pick, or undefined (the REGULAR attack) for an ally the
     * player has left nothing to cast (`ally-move-switch.ts`). `pickBestMove`
     * already skips a switched-off move through `canEntityUseMove`; what it
     * cannot know is that its "nothing left" fallback, the Tackle name, is
     * a MOVE: cast as one it is typed, announced by name, and spends a
     * switched-off Tackle's PP. So when every move is off, or the fallback
     * landed on a move that is off, the swing carries no move name, the
     * typeless no-PP attack the leader's A button makes. Struggle is not
     * this: it is the no-PP penalty, and these slots still have PP.
     *
     * Reads nothing for an enemy (no switches) and draws no RNG, so every
     * replay steps through the identical stream.
     */
    private static allyMoveChoice(
        entity: DungeonEntity,
        bestMove: string | undefined,
        context: TurnEngineContext,
    ): string | undefined {
        if (bestMove === undefined) return undefined;
        if (!entity.isAlly || !context.isMoveSwitchedOff || entity.moves.length === 0) return bestMove;
        const off = (name: string) => context.isMoveSwitchedOff?.(entity.id, name) === true;
        return off(bestMove) || entity.moves.every(off) ? undefined : bestMove;
    }

    /**
     * Who a status move is scored against: the foes the caller is looking
     * at, except for a `floor` move aimed at bodies (Perish Song), whose
     * reach is the whole floor and has nothing to do with where those foes
     * stand. That one is scored against RangeResolver's own answer, the
     * bodies the resolver will actually roll against, so the AI never sings
     * for a Ghost inside a wall.
     */
    private static statusMoveTargets(
        entity: DungeonEntity,
        moveName: string,
        targets: DungeonEntity[],
        context?: TurnEngineContext,
    ): DungeonEntity[] {
        if (!context) return targets;
        let move;
        try {
            move = getPMDMove(moveName);
        } catch {
            return targets;
        }
        // `all` on the floor is the floor itself (weather, terrain): no
        // bodies to score, and its own guards above already ran.
        return move.range === 'floor' && move.target !== 'all'
            ? RangeResolver.findAiTargetsInRange(entity, moveName, context)
            : targets;
    }

    /**
     * A wild Pokémon's turn against `target`, as Explorers of Sky's
     * `ChooseAiMove` takes it (pret/pmd-sky `src/dungeon_ai_itcm.c`;
     * docs/audit/wild-move-variance.md §2):
     *
     * 1. ONE weighted draw over the moves it can use now and the regular
     *    attack. Each move weighs its own EoS `ai_weight` (`eosMoveAiWeight`,
     *    10 to 30), and a move EoS does not have (after Generation IV)
     *    weighs `BALANCE.enemyMoveAiWeight`. The regular attack weighs
     *    `BALANCE.enemyRegularAttackWeights[n]` for `n` usable moves, EoS's
     *    `AI_REGULAR_ATTACK_WEIGHTS`.
     * 2. Only THEN is the drawn move asked whether it reaches
     *    (`eosMoveAction`). A move that cannot is not swapped for one that
     *    can: the turn becomes the regular attack when the target is beside
     *    it, and no attack otherwise (the caller walks on).
     *
     * "Usable" is `canEntityUseMove` (PP, Disable, Taunt and the other locks)
     * and the enemy base-power cap, which is this game's and not EoS's: a
     * capped move is not one the body can draw. With nothing usable the
     * regular attack weighs 100 and is all that is left; with no PP left at
     * all the engine turns that swing into Struggle (`mustStruggle`), as EoS
     * does at zero PP. Draws one gameplay number per turn it is asked.
     */
    private static eosMoveDraw(
        entity: DungeonEntity,
        target: DungeonEntity,
        context: TurnEngineContext,
        isWalkable: (pos: GridPosition) => boolean,
    ): EntityAction | null {
        const dungeonLevel = context.getDungeonLevel?.() ?? 1;
        const usable = (entity.moves ?? []).filter(name => {
            if (context.canEntityUseMove?.(entity.id, name) === false) return false;
            try {
                return isMoveBpAllowedForEnemy(capPower(getPMDMove(name)), dungeonLevel, false);
            } catch {
                return false;
            }
        });
        const regularWeights = BALANCE.enemyRegularAttackWeights;
        const weights = [
            ...usable.map(name => eosMoveAiWeight(getPMDMove(name).id) ?? BALANCE.enemyMoveAiWeight),
            regularWeights[Math.min(usable.length, regularWeights.length - 1)]!,
        ];
        const pick = weightedIndex(weights);
        if (pick < usable.length) {
            const cast = this.eosMoveAction(entity, usable[pick]!, target, context, isWalkable);
            if (cast) return cast;
        }
        return this.regularAttackAction(entity, target, isWalkable);
    }

    /**
     * The drawn move, aimed at `target`, or null when it has nothing to do
     * there (EoS's `AiConsiderMove` finding no target): out of reach, a hit
     * on its own side, a one-hit KO that cannot work, or a status move whose
     * situation row says it is wasted (the state already up, the weather
     * already falling: the rows `pickBestMove` reads). A move cast on its
     * user (range or target `self`, Pursuit and Future Sight included) always
     * has its target, as EoS's `RANGE_USER` does.
     */
    private static eosMoveAction(
        entity: DungeonEntity,
        moveName: string,
        target: DungeonEntity,
        context: TurnEngineContext,
        isWalkable: (pos: GridPosition) => boolean,
    ): EntityAction | null {
        let move: ReturnType<typeof getPMDMove>;
        try {
            move = getPMDMove(moveName);
        } catch {
            return null;
        }
        const dx = target.position.x - entity.position.x;
        const dy = target.position.y - entity.position.y;
        const direction = directionFromOffset(dx, dy);
        if (this.wouldHitOwnSide(entity, moveName, direction, context)) return null;
        const selfCast = move.range === 'self' || move.target === 'self';
        const statusMoves: string[] = [];
        const supportMoves: string[] = [];
        if (this.sortNonDamage(entity, moveName, move, statusMoves, supportMoves, context)) {
            const worth: { name: string; score: number }[] = [];
            const aimed = statusMoves.length > 0 && !selfCast;
            if (aimed && !this.eosReaches(entity, moveName, move, target, direction, context, isWalkable)) return null;
            this.addStatusCandidates(entity, [target], statusMoves, supportMoves, 1, worth, context);
            return worth.length > 0
                ? { type: 'attack', direction: this.castFacing(entity, moveName, direction, context), moveName }
                : null;
        }
        if (moveDamageRule(move.id) === 'ohko' && strikeMoveAccuracy(move, entity, target) === null) return null;
        // An explosion that Damp or rain would stop is a wasted turn, and one
        // that reaches nobody is never cast: `eosReaches` asks the blast's
        // own square (doc 83 §3.16).
        if (explosionFizzles(entity, moveName, context)) return null;
        // So is a move whose own condition is not met (`castFails`: Double
        // Shock, Last Resort, Snore), and one that would do nothing to this
        // target (a Dream Eater on one that is awake, as EoS's AI asks).
        if (castFails(entity, moveName, context) || wastedOn(moveName, entity, target)) return null;
        if (!selfCast && !this.eosReaches(entity, moveName, move, target, direction, context, isWalkable)) return null;
        return { type: 'attack', direction, moveName };
    }

    /**
     * Does `moveName`, thrown in `direction`, catch `target`? The range is
     * RangeResolver's AI view (`findAiTargetsInRange`), and beside the
     * target on a diagonal a move the AI does not count as cutting corners
     * (`passesWallCorner`) is stopped by a wall corner, as the melee rung's
     * corner rule has it.
     */
    private static eosReaches(
        entity: DungeonEntity,
        moveName: string,
        move: ReturnType<typeof getPMDMove>,
        target: DungeonEntity,
        direction: Direction8,
        context: TurnEngineContext,
        isWalkable: (pos: GridPosition) => boolean,
    ): boolean {
        if (
            isAdjacent(entity.position, target.position) &&
            !passesWallCorner(liveMoveReach(moveName, move, entity, context), 'ai') &&
            !this.diagonalClear(entity, target, isWalkable)
        ) {
            return false;
        }
        const facing = entity.direction;
        entity.direction = direction;
        const caught = RangeResolver.findAiTargetsInRange(entity, moveName, context);
        entity.direction = facing;
        return caught.some(t => t.id === target.id);
    }

    /** The regular attack at an adjacent target, or null when it is not beside it or a corner is in the way. */
    private static regularAttackAction(
        entity: DungeonEntity,
        target: DungeonEntity,
        isWalkable: (pos: GridPosition) => boolean,
    ): EntityAction | null {
        if (!isAdjacent(entity.position, target.position) || !this.diagonalClear(entity, target, isWalkable)) return null;
        const direction = directionFromOffset(target.position.x - entity.position.x, target.position.y - entity.position.y);
        return { type: 'attack', direction, moveName: undefined };
    }

    /** True unless `target` is diagonal to `entity` with a wall on either corner between them. */
    private static diagonalClear(
        entity: DungeonEntity,
        target: DungeonEntity,
        isWalkable: (pos: GridPosition) => boolean,
    ): boolean {
        const dx = target.position.x - entity.position.x;
        const dy = target.position.y - entity.position.y;
        if (dx === 0 || dy === 0) return true;
        return (
            isWalkable({ x: entity.position.x + dx, y: entity.position.y }) &&
            isWalkable({ x: entity.position.x, y: entity.position.y + dy })
        );
    }

    /**
     * Score moves and pick one against targets — the ENEMY picker (a partner
     * picks with `pickPartnerMove`). Damaging moves score by base
     * power × type effectiveness; status moves score 0.5 × the best damaging
     * score when the target carries no status yet (doc 07 §3 launch
     * heuristic). Selection is score-weighted random, PMD-style, so status
     * moves actually get used instead of losing every argmax.
     */
    private static pickBestMove(
        entity: DungeonEntity,
        targets: DungeonEntity[],
        context?: TurnEngineContext,
        /** Direction the attack would be thrown in — enables the
         *  friendly-fire filter (needs a facing to resolve target tiles). */
        faceDir?: Direction8,
    ): string {
        if (!entity.moves || entity.moves.length === 0) return 'Tackle';

        const gen = pmdGenerations.get(9);
        const dungeonLevel = context?.getDungeonLevel?.() ?? 1;
        const candidates: { name: string; score: number }[] = [];
        const statusMoves: string[] = [];
        const supportMoves: string[] = [];

        for (const moveName of entity.moves) {
            if (context?.canEntityUseMove?.(entity.id, moveName) === false) continue;

            let move;
            try {
                move = getPMDMove(moveName);
            } catch {
                continue;
            }

            if (faceDir && context && this.wouldHitOwnSide(entity, moveName, faceDir, context)) {
                continue;
            }
            // An explosion that Damp or rain would stop does nothing at all.
            if (context && explosionFizzles(entity, moveName, context)) continue;
            // Nor does a move whose own condition is not met (`castFails`), or
            // one wasted on every target (`wastedOn`).
            if (castFails(entity, moveName, context)) continue;
            if (targets.length > 0 && targets.every(target => wastedOn(moveName, entity, target))) continue;
            if (this.sortNonDamage(entity, moveName, move, statusMoves, supportMoves, context)) continue;
            if (
                !entity.isAlly &&
                !withinPowerCap(entity, move, dungeonLevel)
            ) {
                continue;
            }
            // A one-hit KO that has no effect on any of them (a boss, or a
            // higher level: doc 83 §4.5) is a wasted turn, not a gamble.
            if (
                moveDamageRule(move.id) === 'ohko' &&
                targets.length > 0 &&
                targets.every(target => strikeMoveAccuracy(move, entity, target) === null)
            ) {
                continue;
            }
            let score = move.basePower || 40;

            // Weak-Type Picker leans much harder on type advantage; Erratic
            // Player sharpens the underlying match-up. Both are IQ-gated, so a
            // no-IQ enemy uses the baseline ×1.5 / ×0.5 weighting.
            const weakTypePicker = iqWeakTypePicker(entity);
            const seMult = weakTypePicker ? 2.5 : 1.5;
            const nveMult = weakTypePicker ? 0.25 : 0.5;
            const erratic = iqErraticPlayer(entity);
            for (const target of targets) {
                const types = [...liveTypes(target)];
                if (types.length > 0) {
                    const effectiveness = calcPMDTypeEffectiveness(
                        abilityMoveType(entity, move),
                        types,
                        gen,
                        erratic,
                    );
                    if (effectiveness > 1) {
                        score *= seMult;
                    } else if (effectiveness < 1 && effectiveness > 0) {
                        score *= nveMult;
                    }
                }
            }

            // The pit counts what an area move catches (`areaValue`).
            if (context?.neutralSides && faceDir) score *= this.areaMultiplier(entity, moveName, faceDir, context);

            candidates.push({ name: moveName, score });
        }

        const bestDamageScore = candidates.reduce((max, c) => Math.max(max, c.score), 0);

        this.addStatusCandidates(entity, targets, statusMoves, supportMoves, bestDamageScore, candidates, context);

        // Fall back to the basic attack when every known move is capped out
        if (candidates.length === 0) return 'Tackle';

        // Score-weighted random pick
        return candidates[weightedIndex(candidates.map(c => c.score))].name;
    }

    /**
     * The status half of the move loop: a move that is not a damaging hit
     * (the reactive states, the status moves) is filed under `statusMoves`
     * (scored by its own row) or `supportMoves` (scored by who it reaches),
     * or declined. True when the move was one of these, so the caller does
     * not score it as damage. Shared by `pickBestMove` and the partner's
     * `pickPartnerMove`, so both read the same refusals.
     */
    private static sortNonDamage(
        entity: DungeonEntity,
        moveName: string,
        move: ReturnType<typeof getPMDMove>,
        statusMoves: string[],
        supportMoves: string[],
        context?: TurnEngineContext,
    ): boolean {
        // Counter / Mirror Coat / Metal Burst keep a damaging category
        // (it is the category they answer), but casting one deals
        // nothing: they are scored as the self-cast states they are. Shell
        // Trap is one too, where a trap can be sprung (`trapsSpring`);
        // anywhere else it is the strike it casts as (doc 83 §3.15).
        const reactiveState = move.category !== 'Status' ? selfStateOnBoard(moveName, context) : undefined;
        if (reactiveState) {
            if (!context || !this.setupAlreadyUp(entity, reactiveState, context)) {
                statusMoves.push(moveName);
            }
            return true;
        }
        if (move.category === 'Status') {
            // Beat Up and Fling move bodies around the floor, which no
            // scorer here models; declined, like Uproar below.
            if (moveName === BEAT_UP_MOVE || moveName === FLING_MOVE) return true;
            // Uproar lays Sleepless on the CASTER'S team (doc 30 §1.1), and
            // the scorer below only ever looks at foes — it would read a
            // room of unafflicted foes as a reason to keep its own team
            // awake. With no model for "a teammate is asleep", declined.
            if (moveName === UPROAR_MOVE) return true;
            // Healing Wish knocks its user down to 1 HP to heal the
            // team, a trade no scorer here weighs; declined like Uproar.
            if (moveName === HEALING_WISH_MOVE) return true;
            // Aurora Veil fails outside Hail and Snow.
            if (moveName === AURORA_VEIL_MOVE) {
                const weather = context?.getWeather?.();
                if (weather !== 'hail' && weather !== 'snow') return true;
            }
            // A cure or heal is about the user's own side: scored below
            // by who it reaches, never by the foes' afflictions. So is a
            // move for the teammate in front (Decorate, Coaching, Purify).
            if (isTeamSupportMove(moveName) || isMateMove(moveName)) {
                if (context) supportMoves.push(moveName);
                return true;
            }
            // A weather-setter is wasted while its weather is already up
            const setsWeather = WEATHER_SETTING_MOVES[moveName];
            if (setsWeather && context?.getWeather?.() === setsWeather) return true;
            // So is a floor condition already on the floor, and a room
            // cast again would END it (Magic Room, Wonder Room).
            const setsCondition = FLOOR_CONDITION_MOVES[moveName];
            if (setsCondition && context?.getFloorConditions?.().includes(setsCondition)) return true;
            // A self-cast setup already standing is never worth
            // recasting — StatusEngine.apply would just refuse the
            // duplicate, and a second decoy is refused outright.
            const selfState =
                DEFENSIVE_STATUS_MOVES[moveName] ?? SELF_SETUP_MOVES[moveName] ?? null;
            if (selfState && context && this.setupAlreadyUp(entity, selfState, context)) {
                return true;
            }
            // Self-range status moves used to be dropped here, which is
            // what kept Protect and the screens out of the AI's hands
            // even once they worked: they are cast ON the user, so 'self'
            // is exactly the range they have. The escape hatch is the
            // explicit list — a blanket "let self-range through" would
            // hand the AI Rest, whose dex data reads as "sleep yourself".
            if (move.range !== 'self' || selfState || moveName === CURSE_MOVE) {
                statusMoves.push(moveName);
            }
            return true;
        }
        return false;
    }

    /**
     * The status and team-support moves as candidates beside the damaging
     * ones: each is worth a SHARE of `bestDamageScore`, the share its row
     * gives this situation. Appended in slot order after whatever the
     * caller already holds, so the weighted draw sees the order it always
     * has.
     *
     * An enemy with no damaging move that scores gets no status candidate
     * at all, as before. A partner (owner 2026-12-09) scores its shares
     * against `BALANCE.allyRangedStatusTurn` instead, so a Growl that
     * reaches from across the room is a candidate though no hit does.
     */
    private static addStatusCandidates(
        entity: DungeonEntity,
        targets: DungeonEntity[],
        statusMoves: readonly string[],
        supportMoves: readonly string[],
        bestDamageScore: number,
        candidates: { name: string; score: number }[],
        context?: TurnEngineContext,
        /** A partner's damaging pick knocks a foe out this turn (`AllyDamageOption.knocksOut`). */
        knockoutInHand = false,
        /**
         * A partner casting from range, facing this way: each move's reach
         * is what its own range catches from here (`rangedStatusReach`),
         * not the foes it was handed.
         */
        rangedFacing?: Direction8,
    ): void {
        // Status moves are scored as a share of the best damaging move.
        // A move the engine models specifically reads its own situation
        // through STATUS_MOVE_SCORING; everything else falls back to the
        // launch heuristic, which is only worth using on a target that isn't
        // already suffering something (`hasAfflictingStatus`, not
        // `statuses.length` — a foe behind a Reflect is still a fair target
        // for a Thunder Wave).
        //
        // A partner (#5608) is pickier. With a damaging pick that knocks a
        // foe out this turn (`knockoutInHand`) it casts no status or setup
        // move at all, and otherwise scores each one only against the foes it
        // can land on and that are still worth the turn (`partnerStatusReach`).
        const partner = isPartner(entity, context);
        const base = bestDamageScore > 0 ? bestDamageScore : partner ? BALANCE.allyRangedStatusTurn : 0;
        if (base > 0 && statusMoves.length > 0 && !(partner && knockoutInHand)) {
            for (const name of statusMoves) {
                let reach = partner && rangedFacing && context
                    ? this.rangedStatusReach(entity, name, targets, rangedFacing, context)
                    : this.statusMoveTargets(entity, name, targets, context);
                // A foe whose ability turns the move away (Good as Gold,
                // Magic Bounce, Soundproof's Sing, Overcoat's Spore) is no
                // target for it, for an enemy and a partner alike: with no
                // other foe left in reach the move is no candidate at all.
                // Nor is one the move does nothing to (Captivate on the same
                // gender, `targetSparedBy`).
                const unturned = reach.filter(t => !statusMoveTurnedAway(entity, name, t) && !targetSparedBy(name, entity, t));
                if (unturned.length === 0 && reach.length > 0) continue;
                reach = unturned;
                if (partner) {
                    const landable = partnerStatusReach(
                        entity,
                        name,
                        reach,
                        context?.getWeather?.(),
                        context?.getFloorBodies?.(),
                    );
                    if (!landable) continue;
                    reach = landable;
                }
                const situation = situationFor(entity, reach, context);
                // The setup table first: Rest's dex entry names no state at
                // all, and its row is what keeps it out of melee range.
                const state = SELF_SETUP_MOVES[name] ?? grantedStateOf(name);
                const scorer = state ? STATUS_MOVE_SCORING[state] : undefined;
                const tabled = foeTabledShare(entity, name, reach);
                const share = tabled !== null
                    ? tabled
                    : scorer
                      ? scorer(situation)
                      : reach.some(t => !hasAfflictingStatus(t))
                        ? BALANCE.aiStatusMoveScore
                        : 0;
                if (share > 0) candidates.push({ name, score: base * share });
            }
        }
        if (base > 0 && context) {
            for (const name of supportMoves) {
                const share = teamSupportShare(entity, name, context);
                if (share > 0) candidates.push({ name, score: base * share });
            }
        }
    }

    /**
     * Who a partner's status move reaches from where it stands, facing
     * `faceDir` (owner 2026-12-09): for a move aimed at foes, the living
     * hostiles its own range catches (Growl the room, Sand Attack the tile
     * in front, so nobody from three tiles off); for one cast on the user,
     * its team or the floor itself (Reflect, Agility, a weather), the foes
     * it is facing down, as in melee.
     */
    private static rangedStatusReach(
        entity: DungeonEntity,
        moveName: string,
        foes: DungeonEntity[],
        faceDir: Direction8,
        context: TurnEngineContext,
    ): DungeonEntity[] {
        let move;
        try {
            move = getPMDMove(moveName);
        } catch {
            return [];
        }
        if (move.range === 'self' || (move.target !== 'enemy' && move.target !== 'all')) return foes;
        if (move.range === 'floor' && move.target === 'all') return foes;
        const origDir = entity.direction;
        entity.direction = faceDir;
        const caught = RangeResolver.findAiTargetsInRange(entity, moveName, context);
        entity.direction = origDir;
        return caught.filter(t => t.stats.hp > 0 && areHostile(entity, t));
    }

    /**
     * A partner's turn against an adjacent foe, or one its damaging pick
     * reaches from range (`isScoredPartner`): the
     * damaging pick `bestAllyDamageOption` already made (argmax, no draw),
     * against the status and team-support moves scored as shares of its
     * value by the same rows an enemy reads. One weighted draw between them,
     * as `pickBestMove` makes, and no draw at all when there is no status
     * move worth a share. Self-KO moves are never offered (doc 83 §4.5).
     */
    private static pickPartnerMove(
        entity: DungeonEntity,
        targets: DungeonEntity[],
        context: TurnEngineContext,
        faceDir: Direction8,
        damage: AllyDamageOption,
        /**
         * The foe is not adjacent and the damaging pick is a shot from
         * range (owner 2026-12-09): each status move is offered only where
         * its own range reaches, and a self attack boost
         * (`allyBuffMove`) gets `BALANCE.allyBuffShare` of the shot.
         */
        ranged = false,
    ): { moveName: string | undefined; direction: Direction8 } {
        const { statusMoves, supportMoves } = this.partnerNonDamage(entity, context, faceDir);
        const others: { name: string; score: number }[] = [];
        this.addStatusCandidates(
            entity,
            targets,
            statusMoves,
            supportMoves,
            damage.value,
            others,
            context,
            damage.knocksOut,
            ranged ? faceDir : undefined,
        );
        const foe = targets[0];
        if (ranged && foe && !damage.knocksOut && damage.value > 0) {
            const boost = this.allyBuffMove(entity, foe, context);
            if (boost && !others.some(c => c.name === boost)) {
                others.push({ name: boost, score: damage.value * BALANCE.allyBuffShare });
            }
        }
        if (others.length === 0) return { moveName: damage.moveName, direction: damage.direction };
        const scores = [damage.value, ...others.map(c => c.score)];
        const index = weightedIndex(scores);
        return index === 0
            ? { moveName: damage.moveName, direction: damage.direction }
            : {
                  moveName: others[index - 1]!.name,
                  direction: this.castFacing(entity, others[index - 1]!.name, faceDir, context),
              };
    }

    /**
     * Which way a picked move is cast: `faceDir`, toward the foe the turn is
     * about, except a move for the teammate in front (`isMateMove`), which
     * turns to that teammate.
     */
    private static castFacing(
        entity: DungeonEntity,
        moveName: string | undefined,
        faceDir: Direction8,
        context: TurnEngineContext,
    ): Direction8 {
        if (!moveName || !isMateMove(moveName)) return faceDir;
        return mateFacing(entity, moveName, context) ?? faceDir;
    }

    /**
     * A partner's moves that are not a damaging hit, filed as `sortNonDamage`
     * files them, past the refusals every partner pick reads: no PP or
     * switched off (`canEntityUseMove`), a self-KO move, and a move that
     * would catch its own side facing `faceDir`.
     */
    private static partnerNonDamage(
        entity: DungeonEntity,
        context: TurnEngineContext,
        faceDir: Direction8,
    ): { statusMoves: string[]; supportMoves: string[] } {
        const statusMoves: string[] = [];
        const supportMoves: string[] = [];
        for (const moveName of entity.moves) {
            if (context.canEntityUseMove?.(entity.id, moveName) === false) continue;
            let move;
            try {
                move = getPMDMove(moveName);
            } catch {
                continue;
            }
            if (isSelfKoMove(moveName)) continue;
            if (this.wouldHitOwnSide(entity, moveName, faceDir, context)) continue;
            this.sortNonDamage(entity, moveName, move, statusMoves, supportMoves, context);
        }
        return { statusMoves, supportMoves };
    }

    /**
     * A partner's turn at range with no damaging move that reaches (owner
     * 2026-12-09): a status or team-support move whose own range does reach
     * a foe (Growl across the room) or an ally (a team heal), against the
     * turn spent closing in or holding, worth `BALANCE.allyRangedStatusTurn`.
     * One weighted draw; null when closing in wins, or when nothing reaches,
     * which draws no RNG at all. The self setups (Reflect, Protect, a
     * decoy) are not here: `trySetupState` rolls for those just before, and
     * the self attack boosts are `tryAllyBuff`'s.
     */
    private static partnerRangedSupport(
        entity: DungeonEntity,
        foe: DungeonEntity,
        context: TurnEngineContext,
        faceDir: Direction8,
    ): EntityAction | null {
        const { statusMoves, supportMoves } = this.partnerNonDamage(entity, context, faceDir);
        const aimed = statusMoves.filter(name => !(SELF_SETUP_MOVES[name] ?? DEFENSIVE_STATUS_MOVES[name]));
        const others: { name: string; score: number }[] = [];
        this.addStatusCandidates(entity, [foe], aimed, supportMoves, 0, others, context, false, faceDir);
        if (others.length === 0) return null;
        const index = weightedIndex([BALANCE.allyRangedStatusTurn, ...others.map(c => c.score)]);
        if (index === 0) return null;
        const moveName = others[index - 1]!.name;
        return { type: 'attack', direction: this.castFacing(entity, moveName, faceDir, context), moveName };
    }

    // ─── Low HP (#5608) ───

    /**
     * What a partner does at low HP instead of trading blows, or null to
     * take its turn as usual. Two rules, in order:
     *
     *  1. A heal that reaches it, when its own HP is at or under its share
     *     (`BALANCE.allyLowHpFraction`, or `allyLowHpFightFraction` under
     *     "Go after foes"), or a team heal that reaches the leader, when
     *     the leader's is at or under `allyLowHpFraction`. Not when one of
     *     its damaging moves would knock out the only foe next to it: then
     *     that move, since a foe that is gone hits nobody.
     *  2. With no heal and a foe next to it, one step to a tile next to no
     *     foe and still beside the leader (`lowHpStepBack`). "Wait there"
     *     never takes it, and a cornered partner fights.
     *
     * Items are not here: Item Master's held item is eaten by the engine
     * (`useHeldItemIfNeeded`), and the bag is the leader's, as in EoS.
     * Draws no RNG, so a replay steps through the identical stream.
     */
    private static lowHpAction(
        entity: DungeonEntity,
        context: TurnEngineContext,
        orders: AllyTacticRules,
        leader: DungeonEntity | undefined,
        isWalkable: (pos: GridPosition) => boolean,
        moveWalkable: (pos: GridPosition) => boolean,
        alone: LeavesAlone | null,
    ): EntityAction | null {
        const selfLow = lowOnHp(entity, orders);
        const hurtLeader =
            leader && leader.id !== entity.id && isAtOrUnder(leader, BALANCE.allyLowHpFraction) ? leader : undefined;
        if (!selfLow && !hurtLeader) return null;

        const foeAt = (pos: GridPosition): boolean => {
            const occupant = context.getEntityAt(pos);
            return !!occupant && occupant.stats.hp > 0 && areHostile(entity, occupant);
        };
        const adjacentFoes = getAdjacentPositions(entity.position)
            .filter(({ pos }) => foeAt(pos))
            .map(({ pos }) => context.getEntityAt(pos)!);

        const heal = this.lowHpHeal(entity, context, selfLow, hurtLeader);
        if (heal) {
            if (adjacentFoes.length === 1) {
                const finisher = this.knockoutStrike(entity, adjacentFoes[0]!, context, isWalkable, alone);
                if (finisher) return finisher;
            }
            return heal;
        }

        if (!selfLow || adjacentFoes.length === 0 || !orders.roam) return null;
        const blocker = movementWallBlocker(entity, context);
        const step = lowHpStepBack(
            entity.position,
            leader && leader.id !== entity.id ? leader.position : undefined,
            pos =>
                moveWalkable(pos) &&
                movementCornersClear(entity.position, pos, blocker) &&
                context.canMoveTo(entity, pos),
            foeAt,
        );
        if (!step) return null;
        return {
            type: 'move',
            direction: directionFromOffset(step.x - entity.position.x, step.y - entity.position.y),
            targetPosition: step,
        };
    }

    /**
     * The first heal in the moveset that reaches who needs it: the user
     * (when `selfLow`) or the hurt leader. A heal is a MOVE_HEALS row
     * (Swallow only with something stored) or a status move the dex heals
     * with (Recover, Roost, Milk Drink), Rest and Healing Wish left out: one
     * puts the user to sleep and the other knocks it down to 1 HP. A heal
     * aimed ahead (Heal Pulse) is tried facing the way the user faces, then
     * facing the leader.
     */
    private static lowHpHeal(
        entity: DungeonEntity,
        context: TurnEngineContext,
        selfLow: boolean,
        hurtLeader: DungeonEntity | undefined,
    ): EntityAction | null {
        const facings: Direction8[] = [entity.direction];
        if (hurtLeader) {
            const toward = directionFromOffset(
                hurtLeader.position.x - entity.position.x,
                hurtLeader.position.y - entity.position.y,
            );
            if (toward !== entity.direction) facings.push(toward);
        }
        for (const moveName of entity.moves) {
            if (context.canEntityUseMove?.(entity.id, moveName) === false) continue;
            if (context.isMoveSwitchedOff?.(entity.id, moveName) === true) continue;
            if (moveName === NAPPING_MOVE || moveName === HEALING_WISH_MOVE) continue;
            let move;
            try {
                move = getPMDMove(moveName);
            } catch {
                continue;
            }
            const selfCast = move.range === 'self' || move.target === 'self';
            const tabled = MOVE_HEALS[moveName];
            if (tabled) {
                if (tabled.kind === 'stockpile' && !(entity.stats.stockpile ?? 0)) continue;
            } else if (!(move.category === 'Status' && isDexHeal(moveName))) {
                continue;
            }
            for (const direction of selfCast ? [entity.direction] : facings) {
                const reach = selfCast ? [entity] : this.reachFacing(entity, moveName, direction, context);
                const reachesSelf = selfLow && reach.some(t => t.id === entity.id);
                const reachesLeader = !!hurtLeader && reach.some(t => t.id === hurtLeader.id);
                if (reachesSelf || reachesLeader) return { type: 'attack', direction, moveName };
            }
        }
        return null;
    }

    /** Who `moveName` reaches with the user turned to `direction` (facing restored). */
    private static reachFacing(
        entity: DungeonEntity,
        moveName: string,
        direction: Direction8,
        context: TurnEngineContext,
    ): DungeonEntity[] {
        const original = entity.direction;
        entity.direction = direction;
        try {
            return RangeResolver.findAiTargetsInRange(entity, moveName, context);
        } catch {
            return [];
        } finally {
            entity.direction = original;
        }
    }

    /**
     * A damaging move that surely knocks out `foe` from here, or null: one
     * that reaches it, is not thrown into a wall corner it cannot cut, and
     * whose LOWEST damage roll is at least the foe's HP. Accuracy is not
     * weighed and a one-hit KO never counts; both are a gamble, and this is
     * the case for skipping a heal. Reads the damage calc only, no RNG.
     */
    private static knockoutStrike(
        entity: DungeonEntity,
        foe: DungeonEntity,
        context: TurnEngineContext,
        isWalkable: (pos: GridPosition) => boolean,
        alone: LeavesAlone | null,
    ): EntityAction | null {
        const dx = foe.position.x - entity.position.x;
        const dy = foe.position.y - entity.position.y;
        const faceDir = directionFromOffset(dx, dy);
        const cornerBlocked =
            dx !== 0 &&
            dy !== 0 &&
            (!isWalkable({ x: entity.position.x + dx, y: entity.position.y }) ||
                !isWalkable({ x: entity.position.x, y: entity.position.y + dy }));
        for (const moveName of entity.moves) {
            if (context.canEntityUseMove?.(entity.id, moveName) === false) continue;
            if (context.isMoveSwitchedOff?.(entity.id, moveName) === true) continue;
            let move;
            try {
                move = getPMDMove(moveName);
            } catch {
                continue;
            }
            if (move.category === 'Status' || selfStateOnBoard(moveName, context)) continue;
            if (moveDamageRule(move.id) === 'ohko') continue;
            // A partner never picks a self-KO move (doc 83 §4.5), its
            // finisher included.
            if (isSelfKoMove(moveName)) continue;
            // Nor one that fails, or that cannot knock this foe out.
            if (castFails(entity, moveName, context) || targetSparedBy(moveName, entity, foe) || leavesOneHp(moveName)) continue;
            if (cornerBlocked && !passesWallCorner(move, 'ai')) continue;
            if (this.wouldHitOwnSide(entity, moveName, faceDir, context, alone)) continue;
            if (!this.reachFacing(entity, moveName, faceDir, context).some(t => t.id === foe.id)) continue;
            if (sureDamage(entity, foe, moveName, context) >= foe.stats.hp) {
                return { type: 'attack', direction: faceDir, moveName };
            }
        }
        return null;
    }

    // ─── Movement ───

    /**
     * Move toward a target using A* pathfinding.
     * PMD preference: diagonal movement before orthogonal when pursuing.
     */
    /**
     * Step one square directly away from `threat` (Wary Fighter). Tries the
     * straight-back tile first, then its two diagonal neighbours; returns null
     * (→ caller falls through to normal behaviour) if the holder is cornered.
     */
    private static retreatStep(
        entity: DungeonEntity,
        threat: GridPosition,
        context: TurnEngineContext,
        isWalkable: (pos: GridPosition) => boolean,
    ): EntityAction | null {
        const bx = Math.sign(entity.position.x - threat.x);
        const by = Math.sign(entity.position.y - threat.y);
        if (bx === 0 && by === 0) return null;
        const candidates: GridPosition[] = [
            { x: entity.position.x + bx, y: entity.position.y + by },
            { x: entity.position.x + bx, y: entity.position.y },
            { x: entity.position.x, y: entity.position.y + by },
        ];
        for (const pos of candidates) {
            if (
                (pos.x !== entity.position.x || pos.y !== entity.position.y) &&
                isWalkable(pos) &&
                movementCornersClear(entity.position, pos, movementWallBlocker(entity, context)) &&
                context.canMoveTo(entity, pos)
            ) {
                return {
                    type: 'move',
                    direction: directionFromOffset(pos.x - entity.position.x, pos.y - entity.position.y),
                    targetPosition: pos,
                };
            }
        }
        return null;
    }

    /**
     * Close on `target` under the `isWalkable` overlay. `lastResortWalkable`
     * is a looser overlay (a partner's walk back to the leader, which drops
     * the seen-trap layer): it is tried only when the first overlay finds no
     * step at all, neither direct nor by A*. A step that exists but is taken
     * this turn still waits, so a detour another partner holds never turns
     * into a walk onto the trap.
     */
    /**
     * An Absolute Mover ally's `breakWall` at the nearest foe beside it that
     * stands in a breakable wall it cannot hit from here: hostile, alive,
     * seen (not invisible), out of `reachFor`, a wall `breaksInto` would
     * open, and across a clear corner. Null when there is none, and for
     * anybody who breaks no walls.
     */
    private static breakToWalledFoe(
        entity: DungeonEntity,
        context: TurnEngineContext,
        alone: LeavesAlone | null,
    ): EntityAction | null {
        if (!context.breaksInto) return null;
        const reach = reachFor(entity, context);
        const blocker = movementWallBlocker(entity, context);
        for (const dir of PMD_DIRECTIONS) {
            const off = DIRECTION_OFFSETS[dir];
            const at = { x: entity.position.x + off.x, y: entity.position.y + off.y };
            const foe = context.getEntityAt(at);
            if (!foe || foe.stats.hp <= 0 || !areHostile(entity, foe) || isInvisibleToEnemies(foe)) continue;
            if (alone?.(foe) || reach(at) || !context.breaksInto(entity, at)) continue;
            if (!movementCornersClear(entity.position, at, blocker)) continue;
            return { type: 'breakWall', direction: dir, targetPosition: at };
        }
        return null;
    }

    /**
     * The walkability an Absolute Mover ally pursues `target` over (owner
     * 2026-12-06: it breaks walls on its follow path instead of phasing).
     * The open route stays its route unless digging saves more than
     * `BALANCE.allyWallBreakDetourTiles`, or there is no open route at all;
     * then breakable walls (`breaksInto`) count as ground and the step that
     * lands on one breaks it (`commitStep`). Everyone else, and a target a
     * step away, keeps `open`.
     */
    private static breakerRoute(
        entity: DungeonEntity,
        target: GridPosition,
        context: TurnEngineContext,
        open: (pos: GridPosition) => boolean,
    ): (pos: GridPosition) => boolean {
        if (!context.breaksInto || !entity.isAlly || isEnemy(entity) || traversalOf(entity.stats).breaksWalls !== true) {
            return open;
        }
        if (chebyshev(entity.position, target) <= 1) return open;
        const digging = (pos: GridPosition) => open(pos) || (context.breaksInto?.(entity, pos) ?? false);
        const blocker = movementWallBlocker(entity, context);
        const walked = DungeonPathfinder.findPath(entity.position, target, open, blocker);
        if (walked.length === 0) return digging;
        const dug = DungeonPathfinder.findPath(entity.position, target, digging, blocker);
        return dug.length > 0 && walked.length > dug.length + BALANCE.allyWallBreakDetourTiles ? digging : open;
    }

    private static pursueTarget(
        entity: DungeonEntity,
        target: GridPosition,
        context: TurnEngineContext,
        walkable: (pos: GridPosition) => boolean,
        lastResortWalkable: ((pos: GridPosition) => boolean) | null = null,
    ): EntityAction {
        const isWalkable = this.breakerRoute(entity, target, context, walkable);
        // First try direct diagonal-first approach (PMD preference)
        const directStep = this.diagonalFirstStep(entity, target, context, isWalkable);
        if (directStep) {
            const dx = directStep.x - entity.position.x;
            const dy = directStep.y - entity.position.y;
            return {
                type: 'move',
                direction: directionFromOffset(dx, dy),
                targetPosition: directStep,
            };
        }

        // Fall back to A* pathfinding
        const nextStep = this.pathStep(entity, target, context, isWalkable);
        if (!nextStep || !context.canMoveTo(entity, nextStep)) {
            const past = this.stepPastClient(entity, target, context, isWalkable);
            if (past) return past;
        }
        if (!nextStep && lastResortWalkable) {
            return this.pursueTarget(entity, target, context, lastResortWalkable);
        }
        // In the Colosseum the only obstacles are bodies, and A*'s way round
        // a wall of them can lead AWAY from the foe: from the stands that
        // reads as running off (owner, 2026-10-26). A step that keeps the
        // distance is a reposition and stays; one that opens it waits for
        // the crowd to move instead, as a PMD mob does in a jammed corridor.
        if (
            nextStep &&
            context.neutralSides &&
            chebyshev(nextStep, target) > chebyshev(entity.position, target)
        ) {
            return { type: 'wait' };
        }
        if (nextStep && context.canMoveTo(entity, nextStep)) {
            const dx = nextStep.x - entity.position.x;
            const dy = nextStep.y - entity.position.y;
            return {
                type: 'move',
                direction: directionFromOffset(dx, dy),
                targetPosition: nextStep,
            };
        }

        // Can see target but can't move toward it — wait (PMD behavior)
        return { type: 'wait' };
    }

    /** A request client stands on `pos`, and `entity` is a party ally free to step past it. */
    private static maySkipClient(entity: DungeonEntity, pos: GridPosition, context: TurnEngineContext): boolean {
        return !!context.isMissionClientAt?.(pos) && isWalkingPartyAlly(entity) && !walkBlocker(entity);
    }

    /**
     * A party ally's step when the way to `target` starts on a request
     * client's tile, which no step may end on. The client stands where it
     * was put, corridors included, so an ally that took it for a wall was
     * left behind for the floor while the leader walked over it.
     *
     * A way round that is no longer is walked instead. Otherwise the ally
     * goes over the client (or a row of them) onto the first tile beyond, as
     * ONE step: that tile is the action's target, so the grid, the drawn walk
     * and the escort order a party replays all see a single move. The way
     * over is searched past other bodies, so a second follower crosses
     * behind the first. Null while somebody stands on the tile beyond, and
     * for anyone but a walking party ally. Draws no RNG.
     */
    private static stepPastClient(
        entity: DungeonEntity,
        target: GridPosition,
        context: TurnEngineContext,
        isWalkable: (pos: GridPosition) => boolean,
    ): EntityAction | null {
        const isClient = (pos: GridPosition) => context.isMissionClientAt?.(pos) ?? false;
        const from = entity.position;
        if (!getAdjacentPositions(from).some(({ pos }) => this.maySkipClient(entity, pos, context))) return null;
        const blocker = movementWallBlocker(entity, context);
        const route = (open: (pos: GridPosition) => boolean) =>
            DungeonPathfinder.findPathBySteps(
                from,
                target,
                (a, b) => open(b) && movementCornersClear(a, b, blocker),
                BALANCE.allyLeashSearchNodes,
            );
        const over = route(isWalkable);
        const free = this.pathWalkable(entity, target, context, isWalkable);
        const round = route(pos => free(pos) && !isClient(pos));
        const aside = round.length > 0 && round.length <= over.length ? round[0] : undefined;
        const step = aside ?? over.find(pos => !isClient(pos));
        if (!step || context.getEntityAt(step)) return null;
        // An ordinary step is `canMoveTo`'s to allow; it cannot judge one past a client.
        if ((aside || step === over[0]) && !context.canMoveTo(entity, step)) return null;
        return {
            type: 'move',
            direction: directionFromOffset(step.x - from.x, step.y - from.y),
            targetPosition: { x: step.x, y: step.y },
        };
    }

    /**
     * A*'s first step from the entity toward `target` over `isWalkable`,
     * other bodies in the way (the target's own tile excepted, and the calm
     * shopkeeper an ally trades places with), or null when none is found.
     * Not checked against `canMoveTo`: the caller does that.
     */
    private static pathStep(
        entity: DungeonEntity,
        target: GridPosition,
        context: TurnEngineContext,
        isWalkable: (pos: GridPosition) => boolean,
    ): GridPosition | null {
        return DungeonPathfinder.getNextStep(
            entity.position,
            target,
            this.pathWalkable(entity, target, context, isWalkable),
            movementWallBlocker(entity, context),
        );
    }

    /**
     * The tiles `pathStep` and `farPathStep` search over: `isWalkable`, less
     * the other bodies, except the target's own tile and the calm
     * shopkeeper an ally trades places with.
     */
    private static pathWalkable(
        entity: DungeonEntity,
        target: GridPosition,
        context: TurnEngineContext,
        isWalkable: (pos: GridPosition) => boolean,
    ): (pos: GridPosition) => boolean {
        return pos => {
            if (!isWalkable(pos)) return false;
            const occupant = context.getEntityAt(pos);
            if (occupant && occupant.id !== entity.id) {
                if (pos.x === target.x && pos.y === target.y) return true;
                // An ally walks through the calm shopkeeper by trading places
                return swapsPastShopkeeper(entity, occupant);
            }
            return true;
        };
    }

    /**
     * `pathStep` for the leash, and where its 200 nodes run out (a room or
     * two away, #6135: an ally lost off the leader's route got no step and
     * fell to `pursueTarget`'s greedy walk into a dead end) the same step
     * rule (`pathWalkable`, corners by `movementWallBlocker`) searched by
     * `DungeonPathfinder.findPathBySteps` with `BALANCE.allyLeashSearchNodes`.
     * `pathStep` goes first because the two break ties between equal-cost
     * steps differently: where it answers, the step is the one it always
     * was. Enemies keep `pathStep` alone; the combat goldens depend on it.
     */
    private static farPathStep(
        entity: DungeonEntity,
        target: GridPosition,
        context: TurnEngineContext,
        isWalkable: (pos: GridPosition) => boolean,
    ): GridPosition | null {
        const near = this.pathStep(entity, target, context, isWalkable);
        if (near) return near;
        const pathWalkable = this.pathWalkable(entity, target, context, isWalkable);
        // As `findPath`: a target the ally cannot stand on has no path, and
        // the floor-sized search is not spent finding that out.
        if (!pathWalkable(target)) return null;
        const blocker = movementWallBlocker(entity, context);
        const path = DungeonPathfinder.findPathBySteps(
            entity.position,
            target,
            (from, to) => pathWalkable(to) && movementCornersClear(from, to, blocker),
            BALANCE.allyLeashSearchNodes,
        );
        return path[0] ?? null;
    }

    /**
     * PMD diagonal-first step: try diagonal toward target first, then cardinal.
     * Only returns a step if it moves closer to the target.
     */
    private static diagonalFirstStep(
        entity: DungeonEntity,
        target: GridPosition,
        context: TurnEngineContext,
        isWalkable: (pos: GridPosition) => boolean,
    ): GridPosition | null {
        const from = entity.position;
        const dx = Math.sign(target.x - from.x);
        const dy = Math.sign(target.y - from.y);

        // Build preference list: diagonal first, then the two cardinals
        const candidates: GridPosition[] = [];

        // Diagonal step (if both dx and dy are non-zero)
        if (dx !== 0 && dy !== 0) {
            const diag = { x: from.x + dx, y: from.y + dy };
            const c1 = { x: from.x + dx, y: from.y };
            const c2 = { x: from.x, y: from.y + dy };
            candidates.push(diag);
            // Then try the two cardinals
            candidates.push(c1, c2);
        } else if (dx !== 0) {
            candidates.push({ x: from.x + dx, y: from.y });
            // Also try diagonals that move in the right x direction
            candidates.push({ x: from.x + dx, y: from.y - 1 }, { x: from.x + dx, y: from.y + 1 });
        } else if (dy !== 0) {
            candidates.push({ x: from.x, y: from.y + dy });
            candidates.push({ x: from.x - 1, y: from.y + dy }, { x: from.x + 1, y: from.y + dy });
        }

        const currentDist = chebyshev(from, target);

        for (const pos of candidates) {
            // The real entity, not a probe stub: canMoveTo reads stats for
            // terrain rules (a stats-less stub crashed the whole turn loop).
            // isWalkable adds the caller's movement overlay (IQ hazard-avoidance)
            // — a no-op for normal pathing since canMoveTo already implies it.
            if (!movementCornersClear(from, pos, movementWallBlocker(entity, context))) continue;
            if (!context.canMoveTo(entity, pos) || !isWalkable(pos)) continue;
            // Only accept if it moves closer
            if (chebyshev(pos, target) < currentDist) {
                return pos;
            }
        }

        return null;
    }

    // ─── Blinker ───

    /**
     * A blinkered Pokémon's turn, Explorers of Sky's AI half of the state
     * (#6643): "A non-player character will move in a random direction until
     * it cannot move further before attacking" (Bulbapedia, Status condition
     * (Mystery Dungeon), Blinker). Foes and partners alike, since both decide
     * here; the leader is the player's, and Blinker cuts its sight instead
     * (`TurnEngine.visibleArea`).
     *
     * - It steps the way it faces while it can (`canMoveTo`: walls, corners,
     *   bodies, its own terrain). It sees no trap, so it avoids none.
     * - Stopped, it swings the regular attack that way, at the wall or the
     *   body in it, whoever that is. Blind, it picks no move for a target it
     *   cannot see, so the swing spends no PP. The swing carries `confused`,
     *   the resolver's flag for a swing that ignores sides: Explorers of Sky's
     *   blinkered Pokémon "will treat allies as enemies", so a teammate in
     *   the way is hit like a foe.
     * - The turn after a swing it sets off in a random open direction (one
     *   `pick`), so it does not hammer the same wall until the state ends.
     *   Boxed in, it swings again.
     * - A movement-only turn that is stopped waits.
     */
    private static blinkeredTurn(
        entity: DungeonEntity,
        context: TurnEngineContext,
        movementOnly: boolean,
    ): EntityAction {
        if (entity.blinkerSwung) {
            entity.blinkerSwung = undefined;
            const open = getAdjacentPositions(entity.position).filter(a => context.canMoveTo(entity, a.pos));
            if (open.length > 0) {
                const { pos, dir } = pick(open);
                return { type: 'move', direction: dir, targetPosition: pos };
            }
        }
        const offset = DIRECTION_OFFSETS[entity.direction];
        const ahead = { x: entity.position.x + offset.x, y: entity.position.y + offset.y };
        if (context.canMoveTo(entity, ahead)) {
            return { type: 'move', direction: entity.direction, targetPosition: ahead };
        }
        if (movementOnly) return { type: 'wait' };
        entity.blinkerSwung = true;
        return { type: 'attack', direction: entity.direction, moveName: undefined, confused: true };
    }

    // ─── Wandering ───

    /**
     * PMD-faithful wandering:
     * - In rooms: pick a random walkable exit direction
     * - In corridors: follow the corridor (continue current direction, or pick
     *   the non-backtrack walkable direction)
     */
    private static wander(
        entity: DungeonEntity,
        context: TurnEngineContext,
        isWalkable: (pos: GridPosition) => boolean,
    ): EntityAction {
        const inRoom = this.isInRoom(entity.position, isWalkable);

        if (!inRoom) {
            // Corridor wandering: prefer continuing current direction
            return this.corridorWander(entity, context);
        }

        // Room wandering: pick a random walkable adjacent tile
        return this.randomWander(entity, context);
    }

    /**
     * Corridor wander: try to follow the corridor by continuing in the
     * current facing direction. If blocked, try other non-backtrack directions.
     */
    private static corridorWander(entity: DungeonEntity, context: TurnEngineContext): EntityAction {
        const currentOffset = DIRECTION_OFFSETS[entity.direction];
        const backDir = directionFromOffset(-currentOffset.x, -currentOffset.y);

        // Try current direction first
        const forwardPos = {
            x: entity.position.x + currentOffset.x,
            y: entity.position.y + currentOffset.y,
        };
        if (context.canMoveTo(entity, forwardPos)) {
            return {
                type: 'move',
                direction: entity.direction,
                targetPosition: forwardPos,
            };
        }

        // Try other directions (excluding backtrack), preferring cardinal
        const candidates = getAdjacentPositions(entity.position).filter(
            a => a.dir !== backDir && a.dir !== entity.direction,
        );

        // Shuffle for variety
        shuffleInPlace(candidates);

        for (const { pos, dir } of candidates) {
            if (context.canMoveTo(entity, pos)) {
                return { type: 'move', direction: dir, targetPosition: pos };
            }
        }

        // Dead end — backtrack
        const backPos = {
            x: entity.position.x - currentOffset.x,
            y: entity.position.y - currentOffset.y,
        };
        if (context.canMoveTo(entity, backPos)) {
            return { type: 'move', direction: backDir, targetPosition: backPos };
        }

        return { type: 'wait' };
    }

    /**
     * Room wander: pick a random walkable adjacent tile.
     */
    private static randomWander(entity: DungeonEntity, context: TurnEngineContext): EntityAction {
        const adjacent = getAdjacentPositions(entity.position);
        shuffleInPlace(adjacent);

        for (const { pos, dir } of adjacent) {
            if (context.canMoveTo(entity, pos)) {
                return { type: 'move', direction: dir, targetPosition: pos };
            }
        }

        return { type: 'wait' };
    }

    // ─── Helpers ───

}
