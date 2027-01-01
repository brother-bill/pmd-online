import type { TypeName } from '@pkmn/data';
import { BALANCE } from '../../../../shared/config/balance.config';
import { DEPOSIT_BOXES } from '../../../../shared/config/deposit-box.config';
import type { DungeonEntity, EntityStats } from './entity-types';
import type { StatusType } from '../../../../shared/types/status';
import { logLine, type AddMessage, type LogLine } from '../../../../shared/lib/log-line/log-line';
import type { PPTracker } from './pp-tracker';
import { heldToMaxHp } from '../../../../shared/lib/permanent-boosts/boost-limits';
import { pick } from '../../../../shared/lib/util/rng';
import { hasIqSkill, iqGroupFor, iqSkillListed, calcPMDTypeEffectiveness, pmdGenerations } from '../../../../shared/lib/pokemon-data';
import { who } from './log-ref';
import { exclusivePpSaver } from '../exclusive/exclusive-mechanics';
import { isStrongerSpecies } from './species-strength';
import { areHostile } from './entity-queries';

/**
 * IQ-skill EFFECT runtime (doc 16 Phase C). Data (skills, groups, unlock rules)
 * lives in pokemon-data/pmd-iq.ts; this is the single place that turns an
 * unlocked skill into dungeon behaviour, gated by the entity's plumbed
 * `stats.iq` + `stats.iqGroup`.
 *
 * NETCODE: IQ skills only live on PLAYER-side entities (leader/allies), whose
 * actions are resolved locally by their owner (host-authoritative combat only
 * covers enemies). So a skill's effect — including any % proc — runs on the
 * owner's own resolution path, exactly like the ability contact effects, and
 * needs no protocol event. Wild enemies carry no IQ.
 *
 * WIRED (59 of the 62; the other 3 are ALREADY COVERED below). Build-time
 * stat skills (Brick Tough, All-Terrain Hiker,
 * Aggressor/Defender, Time Tripper, Absolute Mover — wall-break) via
 * applyIqStatSkills; combat hooks in combat-resolver (Critical Dodger, Quick
 * Dodger, Clutch Performer, Concentrator, Sure-Hit Attacker, Sharp Shooter,
 * Type-Advantage Master, Hit-and-Runner, Counter Basher/Hitter, Intimidator,
 * Practice Swinger, Erratic Player, Cheerleader — adjacency aura at damage time,
 * Bodyguard — low-HP-ally hit redirect, Wary Fighter — post-miss retreat flag);
 * turn-loop (Extra/Quick Striker); confusion (Nontraitor — no friendly fire in
 * redirectIfConfused); resource/reward (PP Saver, Exp. Elite, Wise/Quick Healer,
 * Self-Curer, Coin Watcher, Energy Saver, Survivalist, Fast Friend, Multitalent);
 * status (Nonsleeper); exploration in turn-engine (Map Surveyor and Stair
 * Sensor from any team member,
 * Acute Sniffer, Deep Breather — floor-entry PP top-up, Survivalist — belly cap
 * via store.setMaxBelly + grimy-food resist); hub shop (Haggler — Kecleon
 * buy/sell prices via hagglerActiveFor); tile-interaction (Trap Seer, Trap
 * Buster); ally-AI in enemy-ai
 * (Efficiency Expert, Exp. Go-Getter, Weak-Type Picker, Dedicated Traveler,
 * Trap Avoider + Lava Evader — movement-only hazard-avoid overlay, Escapist —
 * low-HP retreat); throwing in item-use-handler (Power Pitcher, Pierce Hurler,
 * Gap Prober, which RangeResolver reads for a line move too, Item Catcher —
 * catches any throw it is the first body for);
 * items (Nature Gifter — the leader's eaten berry or seed reaches the allies
 * who need it, Item Master — an ally uses its own held item, a held Reviver
 * Seed included; Collector — a KO may leave a tier-1 deposit box, in
 * turn-engine's defeat pipeline). Predicates below;
 * each is `active()`-gated so a no-IQ entity (all wild enemies) is unaffected and
 * draws no RNG (golden combat stays stable).
 *
 * The five item and retreat skills were the last inert ones (2026-11-18). Three
 * are the closest effect on what this game has, not Explorers of Sky's exact
 * rule: Collector's "more boxes from beaten foes" is a roll of its own for a
 * deposit box, beside the Treasure Box any foe may leave on an expedition
 * (`TurnEngine.rollTreasureBoxDrop`), and never a better chance of that one;
 * nothing throws items AT the party, so Item Catcher is about the party's own
 * throws; and held berries do nothing on their own, so Item Master is what
 * makes an ally use one.
 *
 * ALREADY COVERED (3) — unlocking them changes nothing because nothing was
 * missing. Course Checker / Exclusive Move-User / Status Checker: the EnemyAI
 * target/move heuristics already only pick reachable targets, already prefer a
 * real move over the basic attack, and already skip a status move aimed at an
 * already-statused target. These are NOT gaps and the wiki no longer counts
 * them as such.
 *
 * House Avoider IS wired (2026-07-19): armed-house tiles join the ally hazard
 * avoider via context.isArmedMonsterHouseAt.
 *
 * Item Gatherer (owner 2026-12-26) is this game's own, beside the 62
 * (`OWN_IQ_SKILL_ROWS`): an ally picks up what it steps on. Its rule is in
 * `TileInteractionHandler.allyTakesFloorItem` and `ally-pickup.ts`.
 *
 * The last skills (doc 112, 2027-01-01) are this game's own too, behind
 * `BALANCE.lastIqSkills.enabled`: Giant Toppler (`iqDamageDealtScalar`), Sly
 * Dodger (`iqAccuracyPenalty`), Big-Hit Softener (`iqSoftenedHit`), Berry
 * Booster (`takeBerryBoost`) and Nimble Stepper (`iqExtraStep`, taken by
 * `TurnEngine.mayTakeExtraStep`). None draws from the seeded stream.
 *
 * No-Charger IS wired (2026-09-21): the "no charge system" note it used to
 * carry went stale the day two-turn charge moves shipped. See `iqNoCharger`.
 */

/** Whether `entity` currently has `skillName` active (unlocked for its group). */
export function active(entity: DungeonEntity, skillName: string): boolean {
    return activeStats(entity.stats, skillName);
}

/**
 * Same check against a bare stats object (used before an entity exists). An
 * explicit `iqSkills` list (a teammate's mirror, doc 55 §4.2) is the answer
 * outright; everything else derives it from IQ and group, less the skills
 * the player switched off for this Pokémon (`iqSkillsOff`, owner
 * 2026-12-10). This is the ONE gate every effect below goes through, so a
 * switched-off skill does nothing anywhere in a dungeon, draws no RNG, and
 * is left out of the combat sheet a teammate's mirror is built from. A last
 * skill (doc 112) a teammate's sheet names does nothing here while this
 * game's own switch is off.
 */
function activeStats(stats: EntityStats, skillName: string): boolean {
    if (stats.iqSkills) return iqSkillListed(skillName) && stats.iqSkills.includes(skillName);
    return (
        stats.iq != null &&
        stats.iqGroup != null &&
        hasIqSkill(stats.iq, stats.iqGroup, skillName, stats.iqSkillsOff)
    );
}

/**
 * The build-time stat skills' magnitudes, named because the Status panel
 * (`describe-status.ts`) prints the number each one contributes and a second
 * copy of "1.2" would be a second place for the balance to drift. Same idiom
 * as `HIT_AND_RUNNER_CHANCE` / `CONCENTRATOR_ACC_MULT` below: the knob lives
 * next to the one function that applies it.
 */
/** Brick Tough: flat max HP added at build (current HP is topped up to match). */
export const BRICK_TOUGH_MAX_HP = 10;
/** Aggressor / Defender: the ±20% trade between the offensive and defensive half. */
export const STAT_TRADE_UP = 1.2;
export const STAT_TRADE_DOWN = 0.8;
/** Time Tripper: permanent travel-speed levels gained (capped at 4 below). */
export const TIME_TRIPPER_SPEED_LEVELS = 1;

/**
 * Apply IQ skills that modify base stats at build time (after iq/iqGroup are
 * plumbed onto the stats). Idempotent per build. Currently: Brick Tough (+10
 * max HP, and top up current HP to match).
 */
export function applyIqStatSkills(stats: EntityStats): void {
    if (activeStats(stats, 'Brick Tough')) {
        stats.maxHp += BRICK_TOUGH_MAX_HP;
        stats.hp += BRICK_TOUGH_MAX_HP;
        heldToMaxHp(stats);
    }
    // All-Terrain Hiker: cross water/lava (never walls). Traversal is derived
    // from types/ability at build; flip the terrain flags on once here.
    if (activeStats(stats, 'All-Terrain Hiker') && stats.traversal) {
        stats.traversal = { ...stats.traversal, water: true, lava: true };
    }
    // Absolute Mover: break through walls. Not the Ghost's `walls` (phasing):
    // `breaksWalls` lets the leader's own step onto a BREAKABLE wall turn it
    // into ground, at `BALANCE.wallBreakBellyCost` belly, none since #6317
    // (the turn engine's `breakWallUnder`). Unbreakable, impassable and border walls stay solid.
    if (activeStats(stats, 'Absolute Mover') && stats.traversal) {
        stats.traversal = { ...stats.traversal, breaksWalls: true };
    }
    applyIqStatTrades(stats);
    // Time Tripper: a permanent +1 movement-speed level (cap 4).
    if (activeStats(stats, 'Time Tripper')) {
        stats.travelSpeed = Math.min(4, (stats.travelSpeed ?? 1) + TIME_TRIPPER_SPEED_LEVELS);
    }
}

/**
 * The travel-speed level a body stands at with every floor-scoped change
 * wiped: normal speed, plus Time Tripper's permanent level. Every reset of
 * the floor-scoped speed (the stairs, a Wonder Tile, a new spar game) goes
 * back to THIS, not to a bare 1. The stairs went back to 1, so Time Tripper
 * worked on the first floor of a run and nowhere after it (Discord #bugs,
 * 2026-12-10).
 */
export function permanentTravelSpeed(stats: EntityStats): number {
    return activeStats(stats, 'Time Tripper') ? Math.min(4, 1 + TIME_TRIPPER_SPEED_LEVELS) : 1;
}

/**
 * Aggressor / Defender alone: trade offense for defense (or vice versa)
 * ±20%. Part of `applyIqStatSkills`; a floor host rebuilding a teammate's
 * body at a cap (`applyCombatSheet`) applies just this.
 */
export function applyIqStatTrades(stats: EntityStats): void {
    if (activeStats(stats, 'Aggressor')) {
        stats.atk = Math.round(stats.atk * STAT_TRADE_UP);
        stats.spAtk = Math.round(stats.spAtk * STAT_TRADE_UP);
        stats.def = Math.round(stats.def * STAT_TRADE_DOWN);
        stats.spDef = Math.round(stats.spDef * STAT_TRADE_DOWN);
    }
    if (activeStats(stats, 'Defender')) {
        stats.def = Math.round(stats.def * STAT_TRADE_UP);
        stats.spDef = Math.round(stats.spDef * STAT_TRADE_UP);
        stats.atk = Math.round(stats.atk * STAT_TRADE_DOWN);
        stats.spAtk = Math.round(stats.spAtk * STAT_TRADE_DOWN);
    }
}

/** Item Gatherer — as an ally, the holder picks up the floor item it ends a step on. */
export function iqItemGatherer(entity: DungeonEntity): boolean {
    return active(entity, 'Item Gatherer');
}

/** Critical Dodger — the holder can't be struck by a critical hit. */
export function iqBlocksCrit(defender: DungeonEntity): boolean {
    return active(defender, 'Critical Dodger');
}

/**
 * Additive attacker crit-rate bonus: Sharp Shooter (+15% flat) and Type-Advantage
 * Master (+15% when the hit is super-effective, computed off the PMD type chart).
 * The caller still draws exactly one crit roll — only the THRESHOLD shifts — so a
 * bonus-less attacker leaves the seeded stream unperturbed. The effectiveness
 * lookup runs only when the holder actually has Type-Advantage Master.
 */
export function iqCritBonus(
    attacker: DungeonEntity,
    moveType?: TypeName,
    defenderTypes?: readonly TypeName[],
): number {
    let bonus = active(attacker, 'Sharp Shooter') ? 0.15 : 0;
    if (active(attacker, 'Type-Advantage Master') && moveType && defenderTypes?.length) {
        const eff = calcPMDTypeEffectiveness(moveType, [...defenderTypes], pmdGenerations.get(9));
        if (eff > 1) bonus += 0.15;
    }
    return bonus;
}

/**
 * Hit-and-Runner — a chance the holder's attack ignores the foe's on-hit
 * reaction (contact abilities AND the Counter IQ skills). The caller rolls
 * HIT_AND_RUNNER_CHANCE only when this returns true, so a non-holder draws no RNG.
 */
export const HIT_AND_RUNNER_CHANCE = 0.33;
export function iqHitAndRunner(attacker: DungeonEntity): boolean {
    return active(attacker, 'Hit-and-Runner');
}

/** Concentrator (attacker side) — the holder's own attacks are more accurate. */
export const CONCENTRATOR_ACC_MULT = 1.25;
export function iqAccuracyMultiplier(attacker: DungeonEntity): number {
    return active(attacker, 'Concentrator') ? CONCENTRATOR_ACC_MULT : 1;
}

/**
 * Incoming-accuracy multiplier from the defender's evasion IQ skills:
 *  - Quick Dodger — a flat 10% harder to hit (×0.9).
 *  - Clutch Performer — evasion up two stages when cornered (HP ≤ 25% max),
 *    modelled as an extra ×0.6 (two mainline evasion stages) on top.
 *  - Concentrator — evasion DOWN (the holder is easier to hit), ×1.15.
 *  - Sly Dodger — an `attacker` of a stronger species hits one time in four
 *    less (×0.75).
 * All stack multiplicatively; a full-HP holder with none of them is ×1.
 */
export const CONCENTRATOR_EVA_MULT = 1.15;
export function iqAccuracyPenalty(defender: DungeonEntity, attacker?: DungeonEntity): number {
    let mult = 1;
    if (active(defender, 'Quick Dodger')) mult *= 0.9;
    const { hp, maxHp } = defender.stats;
    if (active(defender, 'Clutch Performer') && hp <= Math.ceil(maxHp * 0.25)) {
        mult *= 0.6;
    }
    if (active(defender, 'Concentrator')) mult *= CONCENTRATOR_EVA_MULT;
    if (attacker && active(defender, 'Sly Dodger') && isStrongerSpecies(attacker, defender)) {
        mult *= BALANCE.lastIqSkills.slyDodgerHitScalar;
    }
    return mult;
}

/** Giant Toppler — the holder's attacks and moves hurt a target of a stronger species more. 1 for everybody else. */
export function iqDamageDealtScalar(attacker: DungeonEntity, target: DungeonEntity): number {
    return active(attacker, 'Giant Toppler') && isStrongerSpecies(target, attacker)
        ? BALANCE.lastIqSkills.giantTopplerScalar
        : 1;
}

/**
 * Big-Hit Softener — what one hit of `damage` takes from the holder: never
 * more than half of its maximum HP. Attacks and moves only, each hit of a
 * multi-hit move by itself; the caller leaves out the one-hit knockout moves.
 */
export function iqSoftenedHit(target: DungeonEntity, damage: number): number {
    if (!active(target, 'Big-Hit Softener')) return damage;
    return Math.min(damage, Math.max(1, Math.floor(target.stats.maxHp * BALANCE.lastIqSkills.bigHitMaxHpFraction)));
}

/**
 * Berry Booster — the stages the berry `eater` just ate adds, or null: only
 * the first one on a floor does (`EntityStats.berryBoosted`, marked here).
 */
export function takeBerryBoost(eater: DungeonEntity): Record<'atk' | 'def' | 'spAtk' | 'spDef', number> | null {
    if (eater.stats.berryBoosted || !active(eater, 'Berry Booster')) return null;
    eater.stats.berryBoosted = true;
    const stages = BALANCE.lastIqSkills.berryBoosterStages;
    return { atk: stages, def: stages, spAtk: stages, spDef: stages };
}

/**
 * Nimble Stepper — has the holder a foe of a stronger species among the
 * bodies `near` it (within `BALANCE.lastIqSkills.nimbleStepperTiles`)? Then
 * it may take one extra step this turn, before it acts. A foe's decoy is not
 * a foe, and a calm shopkeeper is nobody's.
 */
export function iqExtraStep(entity: DungeonEntity, near: () => readonly DungeonEntity[]): boolean {
    return active(entity, 'Nimble Stepper') && near().some(foe =>
        foe.stats.hp > 0 && !foe.isDecoy && areHostile(entity, foe) && isStrongerSpecies(foe, entity));
}

/**
 * No-Charger — "Charge-up moves take 1 turn, using 2 PP." The two-turn charge
 * system it needs shipped with the charge-move work (the resolver stores
 * `stats.charging` and the engine auto-fires the release next turn), so the
 * skill is a straight shortcut: skip the charge turn, pay one more PP for it.
 *
 * `NO_CHARGER_EXTRA_PP` is the second point the description names, spent
 * through the same `spendExtraPp` hook Pressure uses — the resolver has never
 * owned the PP tracker and does not start here.
 */
export const NO_CHARGER_EXTRA_PP = 1;
export function iqNoCharger(attacker: DungeonEntity): boolean {
    return active(attacker, 'No-Charger');
}

/**
 * PP Saver — the holder has a chance for a move to cost no PP. A bag
 * exclusive item with `ppSaver` gives it too (doc 88 §4, EX-1d:
 * `exclusivePpSaver`). The two answer one question, so a body with both
 * still rolls `PP_SAVER_CHANCE` once, and the seeded draws are unchanged.
 */
export const PP_SAVER_CHANCE = 0.08;
export function iqPpSaver(entity: DungeonEntity): boolean {
    return active(entity, 'PP Saver') || exclusivePpSaver(entity.stats);
}

/**
 * Counter IQ skills (Counter Basher: 12% → full damage back; Counter Hitter:
 * 12% → quarter damage back) on being struck by a PHYSICAL hit. Mirrors the
 * ability on-hit hook — same seeded-RNG + dealRecoil contract.
 *
 * NETCODE: unlike the other IQ skills this is REACTIVE (fires on the holder's
 * defense, not their own action), so it recoils an ENEMY's HP from a defense
 * path. It rides the same authority as the ability contact hooks: only the
 * client running the full `CombatResolver.resolve` for the enemy's attack calls
 * this — the HOST in its enemy phase. Puppets replay via the lean
 * `applyReplicatedHit` (no hooks), so they never double-apply; the recoil
 * reaches them as the host's authoritative enemyHpSet. It therefore fires for
 * the host-resolved defender and no-ops (fail-safe, no desync) for a remote
 * player whose iq/iqGroup the host doesn't carry — consistent with IQ being
 * owner-local. `active()` is checked before `hooks.rng()`, so a defender
 * WITHOUT a Counter skill consumes no RNG and the seeded stream is unperturbed.
 */
export function resolveIqCounter(
    defender: DungeonEntity,
    isPhysical: boolean,
    damageDealt: number,
    hooks: { rng(): number; dealRecoil(entity: DungeonEntity, amount: number): void; addMessage: AddMessage },
    attacker: DungeonEntity,
): void {
    if (!isPhysical || damageDealt <= 0 || attacker.stats.hp <= 0 || attacker.id === defender.id) {
        return;
    }
    if (active(defender, 'Counter Basher') && hooks.rng() < 0.12) {
        hooks.dealRecoil(attacker, damageDealt);
        hooks.addMessage('dungeon.log.iq.counter-basher', { name: who(defender) });
    } else if (active(defender, 'Counter Hitter') && hooks.rng() < 0.12) {
        hooks.dealRecoil(attacker, Math.max(1, Math.round(damageDealt / 4)));
        hooks.addMessage('dungeon.log.iq.counter-hitter', { name: who(defender) });
    }
}

/**
 * Intimidator — a chance to completely stop an incoming CLOSE-UP (melee,
 * range 'front-1') attack. The caller rolls INTIMIDATOR_CHANCE on the seeded
 * stream ONLY when this returns true, so a defender without the skill perturbs
 * no RNG. Host-authoritative in MP (fires wherever the enemy's attack resolves).
 */
export const INTIMIDATOR_CHANCE = 0.33;
export function iqIntimidator(defender: DungeonEntity): boolean {
    return active(defender, 'Intimidator');
}

/**
 * Extra/Quick Striker — a bonus regular attack in the same turn. Quick Striker
 * (always, ×1.0) supersedes Extra Striker (33%). Returns the proc chance so the
 * caller can `chance > 0 && rng() < chance` — gating the RNG behind the skill so
 * a holder-less party leaves the seeded stream untouched. The caller asks only
 * after the REGULAR attack: in Explorers of Sky both skills repeat that and
 * never a move (#5821), so a move is never cast twice for one PP here.
 */
export function iqExtraStrikeChance(attacker: DungeonEntity): number {
    if (active(attacker, 'Quick Striker')) return 1;
    if (active(attacker, 'Extra Striker')) return 0.33;
    return 0;
}

/**
 * Practice Swinger — on a MISS, the holder's Attack & Sp. Atk rise one stage for
 * a short window (its next turn). Modelled as a bounded, self-undoing stage
 * delta stored on stats.practiceSwinger; owner-local (feeds only the holder's
 * own damage). Idempotent while a boost is already active (no stacking).
 */
export function applyPracticeSwingerOnMiss(attacker: DungeonEntity): void {
    if (!active(attacker, 'Practice Swinger') || attacker.stats.practiceSwinger) return;
    const ss = attacker.stats.statStages;
    if (!ss) return;
    const atkBefore = ss.atk;
    const spBefore = ss.spAtk;
    ss.atk = Math.min(20, ss.atk + 1);
    ss.spAtk = Math.min(20, ss.spAtk + 1);
    attacker.stats.practiceSwinger = {
        atk: ss.atk - atkBefore,
        spAtk: ss.spAtk - spBefore,
        turns: BALANCE.practiceSwingerTurns,
    };
}

/** End-turn countdown for the Practice Swinger boost; undoes it exactly once. */
export function tickPracticeSwinger(entity: DungeonEntity): void {
    const buff = entity.stats.practiceSwinger;
    if (!buff) return;
    buff.turns -= 1;
    if (buff.turns <= 0) {
        const ss = entity.stats.statStages;
        if (ss) {
            ss.atk = Math.max(0, ss.atk - buff.atk);
            ss.spAtk = Math.max(0, ss.spAtk - buff.spAtk);
        }
        entity.stats.practiceSwinger = undefined;
    }
}

/** IQ skills that grant status immunity (Nonsleeper → sleep/yawn). */
export function iqBlocksStatus(entity: DungeonEntity, status: StatusType): boolean {
    if ((status === 'sleep' || status === 'yawn') && active(entity, 'Nonsleeper')) return true;
    return false;
}

/** Sure-Hit Attacker — the holder's regular attacks never miss. */
export function iqSureHit(attacker: DungeonEntity): boolean {
    return active(attacker, 'Sure-Hit Attacker');
}

/**
 * XP multiplier — Exp. Elite grants +10% EXP (its actual EoS effect). (Exp.
 * Go-Getter is an AI targeting skill, not an XP boost, so it's not wired here.)
 */
export function iqXpMultiplier(entity: DungeonEntity): number {
    return active(entity, 'Exp. Elite') ? 1.1 : 1;
}

/**
 * Self-Curer — bad status ends sooner: extra turns removed per tick (0 or 1).
 * The status engine applies it to afflictions only, never to a beneficial
 * state the holder laid on itself (Aqua Ring, Reflect, Wish), and never to
 * Perish Song, whose count ends in a faint.
 */
export function iqStatusDurationBonus(entity: DungeonEntity): number {
    return active(entity, 'Self-Curer') ? 1 : 0;
}

/** Wise Healer — +15% healing from moves/items/effects. */
export function iqHealMultiplier(entity: DungeonEntity): number {
    return active(entity, 'Wise Healer') ? 1.15 : 1;
}

/** Quick Healer — natural HP recovery doubled (regen interval halved). */
export function iqQuickHealer(entity: DungeonEntity): boolean {
    return active(entity, 'Quick Healer');
}

/** Coin Watcher — +20% money picked up. */
export function iqMoneyMultiplier(entity: DungeonEntity): number {
    return active(entity, 'Coin Watcher') ? 1.2 : 1;
}

// ── Resource / economy skills (leader-scoped) ──────────────────────────────

/** Energy Saver [Leader] — steps on the belly drain's table: `BALANCE.energySaverBellyDrainSteps` (one down), else 0. */
export function iqBellyDrainSteps(leader: DungeonEntity): number {
    return active(leader, 'Energy Saver') ? BALANCE.energySaverBellyDrainSteps : 0;
}

/** Survivalist [Leader] — +10% max belly (re-applied at every floor build,
 *  idempotent; a mid-run leader swap re-evaluates the cap). */
export function iqBellyCapMultiplier(leader: DungeonEntity): number {
    return active(leader, 'Survivalist') ? 1.1 : 1;
}

/** Survivalist — 50% chance to shrug off Grimy Food's bad-status risk. */
export function iqSurvivalist(entity: DungeonEntity): boolean {
    return active(entity, 'Survivalist');
}

/**
 * Fast Friend [Leader] — +5% wild recruit chance (folded into iqBonus; the
 * boss roll passes none). Named so the wiki's spawn finder (`spawn-index.ts`)
 * reads the engine's number instead of keeping a copy.
 */
export const FAST_FRIEND_RECRUIT_BONUS = 0.05;
export function iqFastFriendBonus(leader: DungeonEntity): number {
    return active(leader, 'Fast Friend') ? FAST_FRIEND_RECRUIT_BONUS : 0;
}

/**
 * Haggler [Leader] — 20% better buy/sell prices at the Kecleon brothers'
 * counters. The hub shops are this game's only shops (floors have no
 * Kecleon carpets), so the hub dialog is the one consumer — roster-level,
 * since no DungeonEntity exists outside a run.
 */
export const HAGGLER_DISCOUNT = 0.2;
export function hagglerActiveFor(
    iq: number | undefined,
    dexNo: number,
    eggGroups: readonly string[],
    iqSkillsOff?: readonly string[],
): boolean {
    return hasIqSkill(iq ?? 0, iqGroupFor(dexNo, eggGroups), 'Haggler', iqSkillsOff);
}

/**
 * Nature Gifter [Leader] — a berry or seed the leader EATS also works on every
 * ally standing on the floor, when the effect is one a teammate may be handed
 * (`isSupportiveEffect`: HP, a cure, PP) and that ally needs it
 * (`ItemUseHandler.shareNatureGift`). A seed that harms (Sleep, Stun, Blast)
 * stays the eater's alone. Local allies only: a teammate's Pokémon is its
 * owner's to heal, and a throw is still how you reach one.
 */
export function iqNatureGifter(leader: DungeonEntity): boolean {
    return active(leader, 'Nature Gifter');
}

// ── Trap / map / exploration skills ────────────────────────────────────────

/** Trap Seer — an unseen trap reveals instead of triggering (the holder senses it). */
export function iqTrapSeer(entity: DungeonEntity): boolean {
    return active(entity, 'Trap Seer');
}

/** Trap Buster — a chance to smash a triggered trap before it fires. */
export const TRAP_BUSTER_CHANCE = 0.33;
export function iqTrapBuster(entity: DungeonEntity): boolean {
    return active(entity, 'Trap Buster');
}

/**
 * Map Surveyor [Team] — the whole floor layout is known on entry. Any living
 * member of the local team carries it for everyone (#5821: as a leader-only
 * skill it did nothing a free leader switch could not undo). Floor entry asks
 * through `iqTeamMapSurveyor`.
 */
export function iqMapSurveyor(entity: DungeonEntity): boolean {
    return active(entity, 'Map Surveyor');
}

/**
 * Stair Sensor [Team] — the stairs' location is flagged on entry, from any
 * living member of the local team, like Map Surveyor (`iqTeamStairSensor`).
 */
export function iqStairSensor(entity: DungeonEntity): boolean {
    return active(entity, 'Stair Sensor');
}

/**
 * The team a [Team] exploration skill is read from: living members only, and
 * never a teammate's Pokémon (`isRemotePeer`), whose owner reads its skills
 * on their own floor, the same line Nature Gifter draws.
 */
function teamHas(team: readonly DungeonEntity[], skill: (entity: DungeonEntity) => boolean): boolean {
    return team.some(member => !member.isRemotePeer && member.stats.hp > 0 && skill(member));
}

/** Map Surveyor from anyone on the local team (leader included). */
export function iqTeamMapSurveyor(team: readonly DungeonEntity[]): boolean {
    return teamHas(team, iqMapSurveyor);
}

/** Stair Sensor from anyone on the local team (leader included). */
export function iqTeamStairSensor(team: readonly DungeonEntity[]): boolean {
    return teamHas(team, iqStairSensor);
}

/** Acute Sniffer — the number of items on the floor is known on entry. */
export function iqAcuteSniffer(entity: DungeonEntity): boolean {
    return active(entity, 'Acute Sniffer');
}

// ── PP skills (build/floor-entry) ──────────────────────────────────────────

/** Multitalent — +5 to every move's max PP (applied at PP init). */
export function iqMultitalentBonus(entity: DungeonEntity): number {
    return active(entity, 'Multitalent') ? 5 : 0;
}

/**
 * Deep Breather — on floor entry, +1 PP to a random not-full move. Called
 * from TurnEngine.run() after saved-PP snapshots apply (so it tops up
 * floor-carried PP, and does nothing on a fresh full-PP entry). Entities
 * without the skill draw no RNG (goldens stable). Returns log messages.
 */
export function applyDeepBreatherOnEntry(
    tracker: PPTracker,
    entities: DungeonEntity[],
): LogLine[] {
    const messages: LogLine[] = [];
    for (const entity of entities) {
        if (!active(entity, 'Deep Breather')) continue;
        const slots = tracker
            .getMoveSlotsForEntity(entity.id)
            ?.filter(s => s.currentPp < s.maxPp);
        if (!slots?.length) continue;
        const slot = pick(slots);
        tracker.restorePP(entity.id, slot.name, 1);
        messages.push(
            logLine('dungeon.log.iq.deep-breather', {
                name: who(entity),
                move: slot.name,
            }),
        );
    }
    return messages;
}

// (Time Tripper and Absolute Mover act at build time via applyIqStatSkills
// above — they need no runtime predicate. Absolute Mover's break itself is
// the turn engine's, off the `breaksWalls` flag it sets.)

// ── Ally-AI behavior skills (consumed by EnemyAI, which also drives allies) ──

/** Efficiency Expert [Ally] — prefer the lowest-HP hostile as the AI target. */
export function iqEfficiencyExpert(entity: DungeonEntity): boolean {
    return active(entity, 'Efficiency Expert');
}

/** Exp. Go-Getter [Ally] — prefer the highest-level (most EXP) hostile. */
export function iqExpGoGetter(entity: DungeonEntity): boolean {
    return active(entity, 'Exp. Go-Getter');
}

/** Weak-Type Picker [Ally] — weight super-effective moves much more heavily. */
export function iqWeakTypePicker(entity: DungeonEntity): boolean {
    return active(entity, 'Weak-Type Picker');
}

/** Erratic Player — pushes type match-ups to the extremes (damage + AI scoring). */
export function iqErraticPlayer(entity: DungeonEntity): boolean {
    return active(entity, 'Erratic Player');
}

// ── Throwing skills ────────────────────────────────────────────────────────

/** Power Pitcher — thrown items hit ~50% harder. */
export function iqThrowDamageMultiplier(entity: DungeonEntity): number {
    return active(entity, 'Power Pitcher') ? 1.5 : 1;
}

/** Pierce Hurler — the holder's thrown items fly through everything. */
export function iqPierceHurler(entity: DungeonEntity): boolean {
    return active(entity, 'Pierce Hurler');
}

/** Gap Prober — the holder's thrown items and line moves pass over allies to reach foes. */
export function iqGapProber(entity: DungeonEntity): boolean {
    return active(entity, 'Gap Prober');
}

// ── Ally pathfinder-avoidance skills ───────────────────────────────────────

/** Trap Avoider [Ally] — the ally paths around trap tiles. */
export function iqTrapAvoider(entity: DungeonEntity): boolean {
    return active(entity, 'Trap Avoider');
}

/** Lava Evader [Ally] — the ally paths around lava tiles. */
export function iqLavaEvader(entity: DungeonEntity): boolean {
    return active(entity, 'Lava Evader');
}

/** House Avoider [Ally] — routes around an armed Monster House room. */
export function iqHouseAvoider(entity: DungeonEntity): boolean {
    return active(entity, 'House Avoider');
}

// ── Aura skills ────────────────────────────────────────────────────────────

/**
 * Cheerleader — the holder raises the Attack & Sp. Atk of ADJACENT allies (not
 * itself). Applied at damage time as a stage bonus, so it tracks positions with
 * no transient bookkeeping; the caller supplies the adjacency check.
 */
export const CHEERLEADER_ATK_STAGES = 2;
export function iqCheerleader(entity: DungeonEntity): boolean {
    return active(entity, 'Cheerleader');
}

// ── Protection / behaviour skills ──────────────────────────────────────────

/** Bodyguard — the holder takes a hit aimed at an adjacent low-HP ally. */
export const BODYGUARD_HP_FRACTION = 0.25;
export function iqBodyguard(entity: DungeonEntity): boolean {
    return active(entity, 'Bodyguard');
}

/** Nontraitor — a confused holder never lashes out at its own allies. */
export function iqNontraitor(entity: DungeonEntity): boolean {
    return active(entity, 'Nontraitor');
}

/** Dedicated Traveler [Ally] — regroups toward the leader before attacking. */
export function iqDedicatedTraveler(entity: DungeonEntity): boolean {
    return active(entity, 'Dedicated Traveler');
}

/** Wary Fighter — after a miss, the holder backs off a square on its next turn. */
export function iqWaryFighter(entity: DungeonEntity): boolean {
    return active(entity, 'Wary Fighter');
}

/**
 * Escapist — a holder at low HP breaks off from every foe it can see, exactly
 * as the "Get away from here" order makes an ally do (`ally-tactics.ts`'s
 * `flee`), and a cornered one still fights. It reads the holder's own HP,
 * never a stored flag, so a heal ends the retreat on the next turn. Allies and
 * enemies alike in principle; wild enemies carry no IQ, so in practice it is
 * the party's.
 */
export const ESCAPIST_HP_FRACTION = 0.25;
export function iqEscapistFleeing(entity: DungeonEntity): boolean {
    return (
        active(entity, 'Escapist') &&
        entity.stats.hp > 0 &&
        entity.stats.hp <= Math.ceil(entity.stats.maxHp * ESCAPIST_HP_FRACTION)
    );
}

// ── Item skills ─────────────────────────────────────────────────────────────

/**
 * Item Catcher — the holder catches ANY item thrown at it, the ones that go
 * off on whoever they hit included (a Blast Seed, a Sleep Seed, an Iron
 * Thorn), and it goes in the bag rather than off in its face. A teammate
 * catches an item that does nothing on hit with or without the skill
 * (`isCatchableThrow`); the skill is what widens that to everything.
 */
export function iqItemCatcher(entity: DungeonEntity): boolean {
    return active(entity, 'Item Catcher');
}

/**
 * Item Master [Ally] — an AI ally uses the item it is HOLDING when it needs
 * it: a held healing berry when its HP falls to this fraction or below, a
 * held cure when it has a condition the item cures, a Leppa Berry when a move
 * is out of PP, and a held Reviver Seed when it faints, without the prompt the
 * bag's seed asks (`TurnEngine.useHeldItemIfNeeded`, `defeatEntity`). The
 * leader's pockets are the Treasure Bag, so the skill does nothing for them.
 */
export const ITEM_MASTER_HEAL_HP_FRACTION = 0.5;
export function iqItemMaster(entity: DungeonEntity): boolean {
    return !entity.isPlayer && !entity.isRemotePeer && active(entity, 'Item Master');
}

/**
 * Collector — a foe the holder knocks out may leave a deposit box on its
 * tile. This is the Explorers of Sky skill's "more boxes from beaten foes" as
 * a roll of its own: the Treasure Box any foe may leave on an expedition
 * (`TurnEngine.rollTreasureBoxDrop`, doc 88 §5) is rolled after it, at the
 * same chance with or without the skill. Only the TIER-1 boxes: floor loot
 * also carries the Pretty Box (2026-12-07), but Collector stays on the three
 * it always drew, and the better tiers stay behind sealed chambers' Keys
 * (`chamberTreasure`).
 * Rolled by the KO'ing Pokémon's owner only, so one client draws and the drop
 * replicates as an ordinary floor item.
 */
export const COLLECTOR_BOX_DROP_CHANCE = 0.04;
/** The boxes Collector can turn up: the tier-1 three, picked evenly. */
export const COLLECTOR_BOXES: readonly string[] = DEPOSIT_BOXES.filter(box => box.tier === 1).map(box => box.id);
export function iqCollector(entity: DungeonEntity): boolean {
    return active(entity, 'Collector');
}
