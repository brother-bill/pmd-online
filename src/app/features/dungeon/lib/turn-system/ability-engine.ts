import type { AbilityField, ApplyStatusOptions, DungeonEntity } from './entity-types';
import type { FloorConditionType } from './floor-condition-type';
import type { StatusType } from '../../../../shared/types/status';
import type { MinimapReveal } from '../../../../shared/config/item-registry';
import type { AddMessage } from '../../../../shared/lib/log-line/log-line';
import type { PMDAbilityMechanic, PMDMove } from '../../../../shared/lib/pokemon-data';
import type { HitStat, MoveFlagImmunity, WeatherAbilityVerdict } from '../../../../shared/lib/pokemon-data/pmd-ability-effects';
import {
    FIELD_AURA_KINDS,
    abilityHasKind,
    convertedMoveType,
    highestStatBoost,
    highestStatOf,
    UNCOPYABLE_ABILITIES,
    UNSWAPPABLE_ABILITIES,
} from '../../../../shared/lib/pokemon-data/pmd-ability-effects';
import type { PMDTerrain } from '../../../../shared/lib/pokemon-data/pmd-types';
import {
    abilityFormePair,
    abilityFormeTarget,
    getPMDAbilityMechanics,
    moveIgnoresAbilities,
    pmdGenerations,
} from '../../../../shared/lib/pokemon-data';
import { PMD_NEUTRAL } from '../../../../shared/lib/pokemon-data/pmd-type-effectiveness';
import { BALANCE } from '../../../../shared/config/balance.config';
import { raiseTravelSpeedBase } from './travel-speed';
import type { TypeName } from '@pkmn/data';
import { who } from './log-ref';
import { isEnemy } from './entity-queries';
import { chebyshev } from '../../../../shared/lib/grid/grid-util';
import { indefiniteTrap } from '../../../../shared/lib/items/indefinite-item';
import { abilitiesNeutralized, heldAbilities } from './held-abilities';
import { hasLiveType, liveTypes } from './live-types';
import { answerWithCounterStatus, type CounterStatusHooks } from '../exclusive/exclusive-counter-status';
import { exclusiveMechanicsOf, weatherHolds } from '../exclusive/exclusive-mechanics';

export { heldAbilities } from './held-abilities';

/**
 * Runtime for PMD ability MECHANICS. The data (per-ability `mechanic` specs)
 * lives in pokemon-data/pmd-ability-effects.ts; this module is the single place
 * that turns those specs into dungeon behaviour, so combat/status/turn code
 * never grows `if (ability === 'Static')` branches.
 *
 * Design for coexistence with the systems still to come (items, recruitment,
 * learnsets — see the EoS FAQ): every entry point takes an injected hooks
 * object rather than importing combat/EventBus internals. That keeps this
 * module a pure, unit-testable decision layer that the caller wires to its own
 * RNG, status application, and messaging — the same seam a future item- or
 * recruit-effect engine can share.
 *
 * Multiplayer note (doc 10 authority buckets): every roll here MUST run on the
 * seeded, host-authoritative RNG the caller passes in (bucket 3 — contested
 * combat state). Puppet clients never resolve these; they receive the outcome
 * through the entity snapshot stream.
 */

/** One ability a body holds, with the mechanic it gives it. */
interface HeldMechanic {
    name: string;
    mechanic: PMDAbilityMechanic;
}

type MechanicKind = PMDAbilityMechanic['kind'];
type MechanicOf<K extends MechanicKind> = Extract<PMDAbilityMechanic, { kind: K }>;

/**
 * Bodies whose abilities are switched off for the strike being resolved:
 * the target of a Mold Breaker holder's move (`withAbilitiesSuppressed`).
 * Set and cleared inside one synchronous resolution, never across a turn.
 */
const moldBroken = new Set<DungeonEntity>();

function suppressed(entity: DungeonEntity): boolean {
    return moldBroken.has(entity) || !!entity.statuses?.some(status => status.type === 'gastroAcid');
}

/**
 * Run `resolve` with `target`'s abilities off when `attacker` holds Mold
 * Breaker (EoS's `DefenderAbilityIsActive`: every ability of the defender is
 * off while a Mold Breaker attacks it), or when the move itself ignores
 * abilities (`moveIgnoresAbilities`: Moongeist Beam, Sunsteel Strike, Photon
 * Geyser), which takes the same path, and so does a Mycelium Might
 * holder's status move. The attacker's own abilities, and
 * every other body's, are untouched. `resolve` must be synchronous: the
 * suppression ends when it returns.
 */
export function withAbilitiesSuppressed<T>(
    attacker: DungeonEntity,
    target: DungeonEntity,
    resolve: () => T,
    /** The move being resolved; absent for the typeless regular attack. */
    moveName?: string,
): T {
    const breaks =
        held(attacker, 'moldBreaker') ||
        (moveName !== undefined && (moveIgnoresAbilities(moveName) || breaksMoldWith(attacker, moveName)));
    if (attacker === target || moldBroken.has(target) || !breaks) return resolve();
    moldBroken.add(target);
    try {
        return resolve();
    } finally {
        moldBroken.delete(target);
    }
}

/**
 * Every ability this body has that works right now, in slot order: one or
 * two (Explorers of Sky gives a Pokémon both of its species' abilities at
 * once, `eosAbilities`), and none under Gastro Acid (dungeon moves 2/2,
 * EoS: "loses the benefit of its ability"). While another body on the floor
 * gives off Neutralizing Gas (`abilitiesNeutralized`), only an ability bound
 * to its species or form works (`UNSWAPPABLE_ABILITIES`: Multitype, Stance
 * Change, Schooling …). Every rule in this file reads its abilities through
 * here. Read off the status list directly, because status-engine imports
 * this file. `stats?.` because a few harnesses stand up a bare body with no
 * stats for a trap that never needed them.
 */
export function activeAbilities(entity: DungeonEntity): string[] {
    if (!entity.stats || suppressed(entity)) return [];
    const held = heldAbilities(entity);
    return abilitiesNeutralized(entity) ? held.filter(name => UNSWAPPABLE_ABILITIES.has(name)) : held;
}

/** The first working ability (slot order), or undefined. */
export function activeAbility(entity: DungeonEntity): string | undefined {
    return activeAbilities(entity)[0];
}

/**
 * Every mechanic this body has right now: its working abilities' (slot
 * order), then what the bag's exclusive items give it (doc 88 §4, EX-1c:
 * `exclusiveMechanicsOf`, each named by its item). The bag's come AFTER, so
 * an ability of the same kind answers first, and outside `activeAbilities`:
 * an exclusive item is not an ability, so Gastro Acid, Mold Breaker and
 * Neutralizing Gas leave it working (decided, doc 88 §8 EX-1c). What a swap
 * or a copy takes is read off `heldAbilities` / `activeAbilities` (Trace,
 * Receiver, Wandering Spirit), and Mummy gives the ability that fired, so an
 * item's mechanic never moves to another body.
 */
function mechanicsOf(entity: DungeonEntity): HeldMechanic[] {
    const out: HeldMechanic[] = [];
    for (const name of activeAbilities(entity)) {
        for (const mechanic of getPMDAbilityMechanics(name)) out.push({ name, mechanic });
    }
    for (const granted of exclusiveMechanicsOf(entity.stats)) out.push(granted);
    return out;
}

/** The first of this body's working abilities whose mechanic is `kind`. */
function held<K extends MechanicKind>(entity: DungeonEntity, kind: K): (HeldMechanic & { mechanic: MechanicOf<K> }) | undefined {
    return mechanicsOf(entity).find(
        (h): h is HeldMechanic & { mechanic: MechanicOf<K> } => h.mechanic.kind === kind,
    );
}

function mechanicOf<K extends MechanicKind>(entity: DungeonEntity, kind: K): MechanicOf<K> | undefined {
    return held(entity, kind)?.mechanic;
}

/**
 * The name of the ability that gives this body a `kind` mechanic, for the
 * log line that says which ability fired. With two abilities the first one
 * (`stats.ability`) is not always the one: a Miltank's Scrappy is its second.
 * Falls back to the first ability, then to an empty string.
 */
export function abilityNamed(entity: DungeonEntity, ...kinds: MechanicKind[]): string {
    const hit = mechanicsOf(entity).find(h => kinds.includes(h.mechanic.kind));
    return hit?.name ?? activeAbility(entity) ?? entity.stats?.ability ?? '';
}

/** Does one of this body's working abilities give it a `kind` mechanic? */
export function hasAbilityMechanic(entity: DungeonEntity, kind: MechanicKind): boolean {
    return !!held(entity, kind);
}

const NO_MAP_REVEALS: readonly MinimapReveal[] = [];

/**
 * The minimap marker families this body's ability shows its own player on
 * unwalked ground (Frisk's items). The ability's twin of
 * `minimapRevealsFor`, which reads the leader's held item. Reads no RNG.
 */
export function abilityMapReveals(entity: DungeonEntity): readonly MinimapReveal[] {
    return mechanicOf(entity, 'revealsOnMap')?.families ?? NO_MAP_REVEALS;
}

/** Does this body hold the ability `name`, working (not under Gastro Acid)? */
export function hasActiveAbility(entity: DungeonEntity, name: string): boolean {
    return activeAbilities(entity).includes(name);
}

/**
 * True when `entity`'s ability makes it immune to `status`. Called from the
 * StatusEngine chokepoint so the immunity holds for EVERY source — moves,
 * move secondaries, contact abilities, traps, orbs (Limber, Immunity, Insomnia,
 * Own Tempo, Inner Focus, Water Veil, Magma Armor, Vital Spirit, Comatose).
 * A row with a `weather` holds only under that sky (Leaf Guard in sun), so
 * the caller passes the floor's weather; without it such a row never holds.
 * A bag item's `clear` row (Castform's Weather Cape, doc 88 §8 EX-6a; the
 * Guard and Dragon Gems, EX-3a) holds
 * when the floor has no weather (`null`, read through `weatherHolds`); a
 * caller that passed no weather at all still gets no weather row.
 * A row with a `forme` holds only while the body is in it (Shields Down's
 * Meteor Form).
 */
export function abilityBlocksStatus(
    entity: DungeonEntity,
    status: StatusType,
    weather?: string | null,
): boolean {
    return mechanicsOf(entity).some(
        h =>
            h.mechanic.kind === 'statusImmunity' &&
            h.mechanic.statuses.includes(status) &&
            (h.mechanic.weather === undefined || (weather !== undefined && weatherHolds(weather, h.mechanic.weather))) &&
            // Shields Down's Meteor Form (#6486, part 18): only in that forme.
            (h.mechanic.forme === undefined || h.mechanic.forme === entity.formeSpecies),
    );
}

/**
 * Comatose: whatever asks whether a TARGET is asleep counts the holder as
 * asleep, though it acts as normal (its own turn never reads this). The
 * status engine's `countsAsAsleep` is the question every such reader asks.
 */
export function abilityCountsAsAsleep(entity: DungeonEntity): boolean {
    return !!mechanicOf(entity, 'countsAsAsleep');
}

/**
 * The dex targets that aim a move at one body or at each body around the
 * user, as against the user itself, its team's side or the floor. Good as
 * Gold, Magic Bounce and Wonder Skin answer only a move aimed at their
 * holder: a Reflect or a weather is never turned away.
 */
const AIMED_MOVE_TARGETS: ReadonlySet<string> = new Set([
    'normal',
    'any',
    'adjacentFoe',
    'allAdjacent',
    'allAdjacentFoes',
    'randomNormal',
]);

/** The dex fields a status-move ability reads (`@pkmn/dex`'s `Move`). */
export interface StatusMoveShape {
    category: string;
    target: string;
    flags: Partial<Record<'reflectable', unknown>>;
}

/** Is this dex move a status move aimed at a body (see `AIMED_MOVE_TARGETS`)? */
export function isAimedStatusMove(move: Pick<StatusMoveShape, 'category' | 'target'> | undefined): boolean {
    return !!move && move.category === 'Status' && AIMED_MOVE_TARGETS.has(move.target);
}

/** What the holder's ability does to a status move aimed at it. */
export interface StatusMoveTurn {
    /** `block`: the move fails (Good as Gold). `bounce`: it lands on its user (Magic Bounce). */
    kind: 'block' | 'bounce';
    /** The ability that turned it, for the log line. */
    ability: string;
}

/**
 * Good as Gold / Magic Bounce: does `target` turn away this status move,
 * aimed at it by another Pokémon? Magic Bounce answers only a move the dex
 * marks `reflectable`, and a move already bounced once (`bounced`) is not
 * bounced again, as in the main series. The caller checks that the user is
 * someone else and runs this inside `withAbilitiesSuppressed`, so a Mold
 * Breaker walks through both. Reads no RNG.
 */
export function abilityTurnsStatusMove(
    target: DungeonEntity,
    move: StatusMoveShape | undefined,
    bounced = false,
): StatusMoveTurn | undefined {
    if (!move || !isAimedStatusMove(move)) return undefined;
    for (const { name, mechanic } of mechanicsOf(target)) {
        if (mechanic.kind === 'reflectStatusMoves' && !bounced && move.flags.reflectable) {
            return { kind: 'bounce', ability: name };
        }
        if (mechanic.kind === 'statusMoveImmunity') return { kind: 'block', ability: name };
    }
    return undefined;
}

/**
 * Wonder Skin: the scale on a status move's accuracy when another Pokémon
 * aims it at `target` (1 when not held). The caller applies it only to a
 * move that can miss, so a sure hit stays sure and no draw is added.
 */
export function abilityStatusMoveAccuracyScalar(
    target: DungeonEntity,
    move: Pick<StatusMoveShape, 'category' | 'target'> | undefined,
): number {
    if (!isAimedStatusMove(move)) return 1;
    return mechanicOf(target, 'statusMoveAccuracyScalar')?.scalar ?? 1;
}

/**
 * Infiltrator: does `source`'s move (or anything else it inflicts) pass
 * `target`'s Reflect, Light Screen, Safeguard and Mist? Never for a body's
 * own effects on itself, which none of the four ever stopped. Undefined
 * `source` (a trap, the weather) passes nothing. Reads no RNG.
 */
export function abilityBypassesScreens(source: DungeonEntity | undefined, target: DungeonEntity): boolean {
    return !!source && source.id !== target.id && !!mechanicOf(source, 'bypassScreens');
}

/** The one guard Unseen Fist does not pass, as the main series has it. */
const UNSEEN_FIST_HOLDS = 'Max Guard';

/**
 * Unseen Fist: does `attacker`'s move go through the guard `guardMove`
 * laid? Only a contact move (the caller decides that, counting the regular
 * attack as one), and never Max Guard's. Reads no RNG.
 */
export function abilityPassesGuard(attacker: DungeonEntity, contact: boolean, guardMove: string | undefined): boolean {
    return contact && guardMove !== UNSEEN_FIST_HOLDS && !!mechanicOf(attacker, 'contactPassesGuards');
}

/** Screen Cleaner: does this body end every Reflect and Light Screen as a floor begins? */
export function abilityClearsScreensOnFloorEntry(entity: DungeonEntity): boolean {
    return !!mechanicOf(entity, 'floorEntryClearScreens');
}

/**
 * Batch B — damage-path predicates. All deterministic (no RNG), so the caller
 * can place them where the crit/damage rolls are always consumed, keeping the
 * seeded stream stable: the golden only shifts when an ability actually fires.
 */

/** How an absorbing ability negates a matching-type hit (undefined = no absorb). */
export interface AbilityAbsorb {
    /** Volt/Water Absorb: heal by the would-be damage instead of taking it. */
    heal: boolean;
    /**
     * Flash Fire / Lightning Rod / Storm Drain: +N mainline Sp. Atk stages;
     * Sap Sipper Attack, Well-Baked Body Defense. Absent when it raises nothing.
     */
    boost?: { stat: 'atk' | 'def' | 'spa'; stages: number };
    /** Motor Drive: the holder moves one level faster instead. */
    boostSpeed?: boolean;
    /** The ability that absorbed it, for the log line. */
    ability: string;
}

/**
 * If `defender` absorbs `moveType` (Volt/Water Absorb, Flash Fire, Lightning
 * Rod, Storm Drain), returns how; otherwise undefined. A bag item answers
 * after the abilities: one that heals (`typeAbsorb`), then a type Globe
 * (`typeGuard`, doc 88 §8 EX-3a), which only stops the hit. Levitate's
 * Ground immunity is handled by terrain-traversal, not here.
 */
export function abilityAbsorbs(
    defender: DungeonEntity,
    moveType: TypeName | undefined,
): AbilityAbsorb | undefined {
    if (moveType == null) return undefined;
    const hit = mechanicsOf(defender).find(
        h => h.mechanic.kind === 'typeAbsorb' && h.mechanic.moveType === moveType,
    );
    if (hit?.mechanic.kind !== 'typeAbsorb') return undefined;
    const stages = hit.mechanic.boostStages ?? 0;
    return {
        heal: !!hit.mechanic.heal,
        ...(stages > 0 ? { boost: { stat: hit.mechanic.boostStat ?? 'spa', stages } } : {}),
        ...(hit.mechanic.boostSpeed ? { boostSpeed: true } : {}),
        ability: hit.name,
    };
}

/** Battle Armor / Shell Armor — the holder can never be crit. */
/**
 * Whether the holder's ability blocks an OPPONENT-inflicted drop of this
 * stage key (Clear Body / White Smoke: all; Hyper Cutter: atk only;
 * Keen Eye: accuracy only). Self-inflicted drops (Overheat) never blocked.
 */
export function abilityBlocksStatDrop(entity: DungeonEntity, stageKey: string): boolean {
    return mechanicsOf(entity).some(
        h => h.mechanic.kind === 'statDropImmunity' && (!h.mechanic.only || h.mechanic.only === stageKey),
    );
}

export function abilityBlocksCrit(defender: DungeonEntity): boolean {
    return !!mechanicOf(defender, 'critImmunity');
}

/** Sturdy — survive an otherwise-lethal hit with 1 HP when at full HP. */
export function abilitySurvivesOHKO(defender: DungeonEntity): boolean {
    return !!mechanicOf(defender, 'surviveOHKO');
}

/** Shed Skin — end-of-turn chance (0 when not held) to clear all statuses. */
export function abilityEndTurnCureChance(entity: DungeonEntity): number {
    return mechanicOf(entity, 'endTurnCure')?.chance ?? 0;
}

/** Speed Boost — turns between +1 travel-speed gains (0 when not held). */
export function abilitySpeedBoostInterval(entity: DungeonEntity): number {
    return mechanicOf(entity, 'speedBoost')?.everyTurns ?? 0;
}

/** Compound Eyes — permanent accuracy stage bonus (0 when not held). */
export function abilityAccuracyStageBonus(attacker: DungeonEntity): number {
    return mechanicOf(attacker, 'accuracyBoost')?.stages ?? 0;
}

/**
 * Extra evasion STAGES the defender's ability is carrying right now: Sand
 * Veil while its weather is up, Tangled Feet while it is confused. On the PMD
 * 0–20 stage scale, same units as Compound Eyes' accuracy bonus, and added at
 * the accuracy check rather than written into `statStages` — a stat stage the
 * ability owns would survive the weather it depends on, and a Wonder Tile or
 * a stat reset would strip an ability's effect.
 */
export function abilityEvasionStageBonus(
    defender: DungeonEntity,
    weather: string | null | undefined,
    confused: boolean,
): number {
    let stages = 0;
    for (const { mechanic } of mechanicsOf(defender)) {
        if (mechanic.kind === 'weatherEvasion' && weatherHolds(weather, mechanic.weather)) stages += mechanic.stages;
        if (mechanic.kind === 'confusedEvasion' && confused) stages += mechanic.stages;
    }
    return stages;
}

/**
 * Super Luck — additive crit-rate bonus on the holder's OWN attacks. The
 * caller still draws exactly one crit roll and only shifts the threshold
 * (the same discipline `iqCritBonus` keeps), so a holder-less attacker leaves
 * the seeded stream untouched.
 */
export function abilityCritBonus(attacker: DungeonEntity): number {
    return mechanicOf(attacker, 'critBoost')?.bonus ?? 0;
}

/**
 * Huge Power / Pure Power, working: the holder's physical hits roll for
 * Explorers of Sky's Attack ×1.5 (`BALANCE.abilities.hugePowerChance`), which
 * the damage calc applies when told it fired (`powerAbilityFired`).
 */
export function abilityRollsPower(attacker: DungeonEntity): boolean {
    return activeAbilities(attacker).some(name => POWER_ABILITY_IDS.has(name.toLowerCase().replace(/[^a-z]/g, '')));
}

/** Huge Power and Pure Power, by the id pmd-damage reads them under. */
const POWER_ABILITY_IDS: ReadonlySet<string> = new Set(['hugepower', 'purepower']);

/**
 * Merciless: the holder's hits on a poisoned target are always critical
 * hits. The caller checks the poison (`isPoisoned`) and still draws the one
 * crit roll, as Focus Energy's sure crit does.
 */
export function abilityCritsPoisoned(attacker: DungeonEntity): boolean {
    return !!mechanicOf(attacker, 'critOnPoisoned');
}

/** Anger Point — being crit slams the holder's Attack and Sp. Atk to max stage. */
export function abilityMaxesOffenseOnCrit(defender: DungeonEntity): boolean {
    return !!mechanicOf(defender, 'critMaxOffense');
}

/** Rock Head — the holder's own recoil moves cost it nothing. */
export function abilityIgnoresRecoil(attacker: DungeonEntity): boolean {
    return !!mechanicOf(attacker, 'noRecoil') || abilityBlocksIndirectDamage(attacker);
}

/** Magic Guard: only a direct hit takes HP from the holder. */
export function abilityBlocksIndirectDamage(entity: DungeonEntity): boolean {
    return !!mechanicOf(entity, 'indirectDamageImmunity');
}

/**
 * Does the weather chip (sandstorm, hail) pass this body by for its
 * ability? Overcoat, or Magic Guard (nothing but a direct hit hurts it).
 * The type immunities are `weatherChipImmune`'s.
 */
export function abilityBlocksWeatherChip(entity: DungeonEntity): boolean {
    return !!mechanicOf(entity, 'weatherChipImmunity') || abilityBlocksIndirectDamage(entity);
}

/**
 * How a status bleed lands on this holder: `heal` (Poison Heal: the beat
 * is HP back), a `scalar` on it (Heatproof's burn), or undefined for the
 * plain bleed. Magic Guard is a scalar of 0. Reads no RNG.
 */
export function abilityStatusBleed(
    entity: DungeonEntity,
    status: StatusType,
): { heal: boolean; scalar: number } | undefined {
    let scalar = 1;
    let heal = false;
    for (const { mechanic } of mechanicsOf(entity)) {
        if (mechanic.kind === 'statusBleed' && mechanic.statuses.includes(status)) {
            if (mechanic.heal) heal = true;
            scalar *= mechanic.scalar ?? 1;
        }
    }
    if (heal) return { heal: true, scalar: 1 };
    if (abilityBlocksIndirectDamage(entity)) return { heal: false, scalar: 0 };
    return scalar === 1 ? undefined : { heal: false, scalar };
}

/** Skill Link: a move that strikes a varying number of times strikes its most. */
export function abilityMaxesHits(attacker: DungeonEntity): boolean {
    return !!mechanicOf(attacker, 'maxHits');
}

/** No Guard: accuracy and evasion stages count for nothing on this body's moves, or on moves at it. */
export function abilityIgnoresAccuracyStages(entity: DungeonEntity): boolean {
    return !!mechanicOf(entity, 'ignoreAccuracyStages');
}

/** Normalize: every move this body uses is Normal-type. */
export function abilityNormalizes(attacker: DungeonEntity): boolean {
    return !!mechanicOf(attacker, 'normalize');
}

/**
 * Refrigerate, Aerilate, Pixilate (#6486, part 14): the type this body's
 * abilities make its move `moveId` of `type` this use, Normalize's sibling
 * (`strikeMoveType` reads both). Undefined when none converts it; the rule
 * is pmd-damage's too (`convertedMoveType`), so the damage and every
 * type-keyed reaction agree.
 */
export function abilityConvertedMoveType(
    attacker: DungeonEntity,
    moveId: string,
    type: string | undefined,
): TypeName | undefined {
    return convertedMoveType(activeAbilities(attacker), moveId, type, attacker.oldMoveTypes)?.type;
}

/**
 * The type `move` has when this body uses it, as its abilities make it
 * (Normalize, then a conversion), for a reader that scores a move without
 * striking (the enemy AI). The floor's retypes are `strikeMoveType`'s.
 */
export function abilityMoveType(attacker: DungeonEntity, move: Pick<PMDMove, 'id' | 'type'>): TypeName {
    if (abilityNormalizes(attacker)) return 'Normal';
    return abilityConvertedMoveType(attacker, move.id, move.type) ?? move.type;
}

/**
 * Parental Bond (#6486, part 14): the share of the damage a second strike
 * of this body's damaging move deals, or 0 when it does not strike again.
 * `strikesOnce` is the caller's: a move that already strikes more than once
 * strikes as usual.
 */
export function abilityStrikesAgainScale(attacker: DungeonEntity, strikesOnce: boolean): number {
    if (!strikesOnce) return 0;
    return mechanicOf(attacker, 'moveStrikesAgain')?.damageScale ?? 0;
}

/** Stakeout (#6486, part 14): this body's hits are stronger on a target that just arrived. */
export function abilityStakesOut(attacker: DungeonEntity): boolean {
    return !!mechanicOf(attacker, 'freshTargetPower');
}

/** Liquid Ooze — draining the holder hurts the drainer by the same amount. */
export function abilityReversesDrain(defender: DungeonEntity): boolean {
    return !!mechanicOf(defender, 'reverseDrain');
}

/** Shield Dust — a damaging move's additional effects never land on the holder. */
export function abilityBlocksSecondaries(defender: DungeonEntity): boolean {
    return !!mechanicOf(defender, 'secondaryImmunity');
}

/**
 * Serene Grace — multiplier on the ATTACKER's own secondary-effect chances.
 * 1 when not held, and the caller must draw its roll either way: the scalar
 * moves the threshold, never the number of draws.
 */
export function abilitySecondaryChanceScalar(attacker: DungeonEntity): number {
    return mechanicOf(attacker, 'secondaryChanceScalar')?.scalar ?? 1;
}

/**
 * Sheer Force — the attacker's moves roll no extra effects. Read by the
 * dex-secondary roll alone (`applySecondaryEffects` rolls them at chance 0,
 * so the draws still happen), never by a move's own main effect: a binding
 * move's hold is the move, not an extra.
 */
export function abilityDropsSecondaries(attacker: DungeonEntity): boolean {
    return !!mechanicOf(attacker, 'noSecondaries');
}

/** Gluttony — steps on the team's belly drain table when the LEADER holds it (0 otherwise). */
export function abilityBellyDrainSteps(leader: DungeonEntity): number {
    return mechanicOf(leader, 'bellyDrainSteps')?.steps ?? 0;
}

/** Simple / Contrary — every stat-stage change on the holder is multiplied (1 otherwise; Contrary's is negative). */
export function abilityStatChangeScalar(target: DungeonEntity): number {
    return mechanicOf(target, 'statChangeScalar')?.scalar ?? 1;
}

/**
 * Wonder Guard — the holder only takes damage from a super-effective hit.
 * `typeEffectiveness` is the PMD figure (1.4 per super-effective step, doc
 * 07), so "super effective" is `> PMD neutral`. A TYPELESS swing — the
 * regular attack, a thrown item — goes through, as Wonder Guard's line in
 * pmd-ability-effects.ts says.
 */
export function abilityWondersGuard(
    defender: DungeonEntity,
    typeEffectiveness: number,
    typeless: boolean,
): boolean {
    if (!mechanicOf(defender, 'superEffectiveOnly')) return false;
    return !typeless && typeEffectiveness <= PMD_NEUTRAL;
}

/**
 * Soundproof, Bulletproof, Overcoat — a move carrying this dex flag cannot
 * touch the holder. Typed against the dex's own `MoveFlags` shape (a struct
 * of optional 1s, not an index signature), so a flag name that leaves @pkmn
 * is a compile error here rather than an ability that silently stops firing.
 */
export function abilityBlocksMoveFlag(
    defender: DungeonEntity,
    flags: Partial<Record<MoveFlagImmunity, unknown>> | undefined,
): boolean {
    return mechanicsOf(defender).some(h => h.mechanic.kind === 'moveFlagImmunity' && !!flags?.[h.mechanic.flag]);
}

/** Overcoat: powder and spores never touch the holder, Effect Spore's included. */
const POWDER: Readonly<Partial<Record<MoveFlagImmunity, unknown>>> = { powder: 1 };

/**
 * Early Bird / Natural Cure — how long an affliction actually lasts on this
 * holder, given the `rolled` duration (-1 = "until cured / floor end").
 *
 * Both act on the number AFTER the roll, never on the draw, so the seeded
 * stream is identical whether or not the ability is present. Natural Cure is
 * the one that can shorten an untimed state: no affliction outlasts its cap
 * (its line in pmd-ability-effects.ts says "even one that would otherwise
 * last until cured"), which is exactly what turns a timerless poison into a
 * capped one.
 */
export function abilityStatusDuration(
    entity: DungeonEntity,
    status: StatusType,
    rolled: number,
): number {
    let turns = rolled;
    const early = mechanicOf(entity, 'sleepDurationScalar');
    if (early && (status === 'sleep' || status === 'yawn') && turns > 0) {
        turns = Math.max(1, Math.round(turns * early.scalar));
    }
    const cap = mechanicOf(entity, 'statusDurationCap');
    // -1 (untimed) becomes the cap, which is the whole point of the text.
    if (cap) turns = turns > 0 ? Math.min(turns, cap.turns) : cap.turns;
    return turns;
}

/** Hydration — every affliction clears at end of turn while its weather holds. */
export function abilityCuresInWeather(
    entity: DungeonEntity,
    weather: string | null | undefined,
): boolean {
    return mechanicsOf(entity).some(h => h.mechanic.kind === 'weatherCure' && weather === h.mechanic.weather);
}

/** Steadfast — cringing raises the holder's movement speed a level. */
export function abilityBoostsSpeedOnCringe(entity: DungeonEntity): boolean {
    return !!mechanicOf(entity, 'cringeSpeedBoost');
}

/**
 * Unburden — the holder just lost its held item, so it moves faster. Returns
 * true when the speed actually rose (already at the cap = no message to
 * print). Call this from wherever an item leaves a Pokémon's hands; there is
 * exactly one such place today, and this is the seam a second one shares
 * rather than re-deriving the rule.
 */
export function applyUnburdenOnItemLoss(entity: DungeonEntity): boolean {
    if (!mechanicOf(entity, 'unburdenSpeed')) return false;
    // Permanent: it lasts as long as the hands stay empty, which is the floor.
    return raiseTravelSpeedBase(entity.stats, BALANCE.abilities.speedLevelsPerBoost) !== 0;
}

/** Rain Dish — scalar on the holder's natural-regen INTERVAL (1 = unchanged). */
export function abilityRegenIntervalScalar(
    entity: DungeonEntity,
    weather: string | null | undefined,
): number {
    const hit = mechanicsOf(entity).find(h => h.mechanic.kind === 'weatherRegen' && weather === h.mechanic.weather);
    return hit?.mechanic.kind === 'weatherRegen' ? hit.mechanic.intervalScalar : 1;
}

/**
 * Chlorophyll / Swift Swim — the holder's attack repeats once in its weather.
 * A move's repeat is a second cast and pays its PP (#5821). A bag item's
 * row can be Clear (EX-1d, `weatherHolds`).
 */
export function abilityDoubleStrikes(
    attacker: DungeonEntity,
    weather: string | null | undefined,
    conditions: readonly FloorConditionType[] = [],
): boolean {
    return abilityDoubleStrikeName(attacker, weather, conditions) !== undefined;
}

/**
 * The ability or bag item that repeats the holder's attack under `weather`
 * or on the terrain among the floor's `conditions` (Surge Surfer),
 * for the log line, or undefined when none does. The first row that HOLDS,
 * so a body with Swift Swim and a sunny item is named by the item in sun.
 */
export function abilityDoubleStrikeName(
    attacker: DungeonEntity,
    weather: string | null | undefined,
    conditions: readonly FloorConditionType[] = [],
): string | undefined {
    return mechanicsOf(attacker).find(
        ({ mechanic }) =>
            (mechanic.kind === 'weatherDoubleStrike' && weatherHolds(weather, mechanic.weather)) ||
            (mechanic.kind === 'terrainDoubleStrike' && conditions.includes(mechanic.terrain)),
    )?.name;
}

/** Pressure — extra PP the ATTACKER pays for striking this defender (0 otherwise). */
export function abilityExtraPpCost(defender: DungeonEntity): number {
    return mechanicOf(defender, 'extraPpCost')?.extra ?? 0;
}

/**
 * Suction Cups — the holder cannot be warped off its tile.
 *
 * `stats?.` and not `stats.`: this one is asked on the universal trap entry
 * and on every warp, which is reached by harnesses that stand up a bare
 * `{ speciesName, isPlayer }` because the trap they are testing never needed
 * stats. A crash there would be this ability breaking unrelated code.
 */
export function abilityResistsWarp(entity: DungeonEntity): boolean {
    return !!mechanicOf(entity, 'warpImmunity');
}

/** Sticky Hold — the holder never has its held item shaken loose. */
export function abilityAnchorsItem(entity: DungeonEntity): boolean {
    return !!mechanicOf(entity, 'itemAnchor');
}

/** Truant — casting a move leaves the holder unable to act next turn. */
export function abilityPausesAfterMove(entity: DungeonEntity): boolean {
    return !!mechanicOf(entity, 'pauseAfterMove');
}

/** Pickup — an empty-handed holder finds a floor item on entry. */
export function abilityPicksUpOnFloorEntry(entity: DungeonEntity): boolean {
    return !!mechanicOf(entity, 'floorEntryPickup');
}

/*
 * Finding and taking items (#6486, part 13): Honey Gather, Ball Fetch,
 * Magician and Pickpocket (pmd-ability-effects.ts, "Finding and taking
 * items").
 */

/** Honey Gather: what the holder may find as a floor begins, or undefined. */
export function abilityFloorEntryFind(entity: DungeonEntity): { ability: string; item: string; chance: number } | undefined {
    const hit = held(entity, 'floorEntryFind');
    return hit ? { ability: hit.name, item: hit.mechanic.item, chance: hit.mechanic.chance } : undefined;
}

/**
 * Ball Fetch: the ability that brings a missed throw back to `entity`, or
 * undefined. Only while its hands are empty and it has not fetched one on
 * this floor (`EntityStats.ballFetched`).
 */
export function abilityFetchesMissedThrow(entity: DungeonEntity): string | undefined {
    if (entity.heldItem || entity.stats?.ballFetched || (entity.stats?.hp ?? 0) <= 0) return undefined;
    return held(entity, 'fetchMissedThrow')?.name;
}

/** Magician: the ability with which `attacker` takes a struck foe's item, or undefined. */
export function abilityTakesStruckItem(attacker: DungeonEntity): string | undefined {
    return held(attacker, 'strikeTakesItem')?.name;
}

/** Bad Dreams — what it does to sleepers, or undefined when not held. */
export function abilitySleepAura(
    entity: DungeonEntity,
): { damage: number; radius: number } | undefined {
    const mechanic = mechanicOf(entity, 'sleepAura');
    return mechanic ? { damage: mechanic.damage, radius: mechanic.radius } : undefined;
}

/**
 * Plus / Minus — is this attacker's special boost live? EoS pairs them: the
 * holder needs the OTHER of the two on the floor with it. Returns the damage
 * scalar (1 when the partner is absent, or when the move is not special),
 * which the caller hands to pmd-damage as an explicit PMD modifier.
 *
 * `companions` is whoever counts as "an ally on the floor" from the
 * attacker's side; the caller supplies it because who is on whose side is a
 * question this module deliberately never asks.
 */
const PLUS_MINUS_PARTNER: Record<string, string> = { Plus: 'Minus', Minus: 'Plus' };
export function abilityPairSpecialScalar(
    attacker: DungeonEntity,
    companions: readonly DungeonEntity[],
): number {
    const partners = activeAbilities(attacker).map(a => PLUS_MINUS_PARTNER[a]).filter(Boolean);
    if (partners.length === 0) return 1;
    const paired = companions.some(
        c => c.id !== attacker.id && c.stats.hp > 0 && activeAbilities(c).some(a => partners.includes(a)),
    );
    return paired ? BALANCE.abilities.plusMinusSpecialScalar : 1;
}

/**
 * The holder's teammates within `radius` tiles: every living body in
 * `bodies` on the holder's side, never the holder itself and never a decoy.
 * Plus/Minus's live-ally read (`abilityPairSpecialScalar`) with Bad Dreams'
 * measure of reach (Chebyshev tiles). The side is the faction test
 * `isEnemy` spells, so a spar's opposing mirror is nobody's teammate.
 *
 * The ONE helper for "teammates near the holder" (#6486): the team
 * abilities below read it, and so do Battery, Power Spot and Friend Guard
 * (`abilityTeamPowerAround`, `abilityTeamGuardsAround`, #6486 part 20), and
 * anything later that reaches the team around a holder. `bodies` is whoever stands on the floor, both sides, a party
 * member's mirror included (`TurnEngineContext.getFloorBodies`); reading a
 * mirror's ability writes nothing to it.
 */
export function teammatesNear(
    holder: DungeonEntity,
    bodies: readonly DungeonEntity[],
    radius: number = BALANCE.abilities.teamAbilityRadius,
): DungeonEntity[] {
    return bodies.filter(
        body =>
            body.id !== holder.id &&
            !body.isDecoy &&
            (body.stats?.hp ?? 0) > 0 &&
            isEnemy(body) === isEnemy(holder) &&
            chebyshev(body.position, holder.position) <= radius,
    );
}

/** `target` and the teammates in reach of it: every body whose team ability could cover it. */
function teamAround(target: DungeonEntity, bodies: readonly DungeonEntity[]): DungeonEntity[] {
    return [target, ...teammatesNear(target, bodies)];
}

/** The team ability that answered, and whose it is, for the log line. */
export interface TeamAbility {
    holder: DungeonEntity;
    ability: string;
}

/**
 * A Mold Breaker inflicting something walks past every veil a TEAMMATE of
 * its target holds, as it walks past the target's own
 * (`withAbilitiesSuppressed`). Never for the target's own doing.
 */
function passesTeamVeils(source: DungeonEntity | undefined, target: DungeonEntity): boolean {
    return !!source && source.id !== target.id && held(source, 'moldBreaker') !== undefined;
}

/**
 * Sweet Veil, Aroma Veil, Flower Veil: the team ability that keeps `status`
 * off `target`, held by the target itself or a teammate near it, or
 * undefined. `source` is whoever would inflict it, as `statusRefused`
 * takes it: Flower Veil (`fromOthers`) lets the target's own doing
 * through, and its `onlyType` guards only a Grass-type target. Reads no RNG.
 */
export function abilityTeamVeilAgainstStatus(
    target: DungeonEntity,
    status: StatusType,
    source: DungeonEntity | undefined,
    bodies: readonly DungeonEntity[],
): TeamAbility | undefined {
    const ownDoing = source?.id === target.id;
    const moldBreaker = passesTeamVeils(source, target);
    for (const holder of teamAround(target, bodies)) {
        if (moldBreaker && holder.id !== target.id) continue;
        for (const { name, mechanic } of mechanicsOf(holder)) {
            if (mechanic.kind !== 'teamStatusImmunity' || !mechanic.statuses.includes(status)) continue;
            if (mechanic.onlyType && !hasLiveType(target, mechanic.onlyType)) continue;
            if (mechanic.fromOthers && ownDoing) continue;
            return { holder, ability: name };
        }
    }
    return undefined;
}

/**
 * Flower Veil: the team ability that keeps another Pokémon (`source`, which
 * the caller has checked is not `target`) from lowering `target`'s stats,
 * or undefined. Its `onlyType` guards only a Grass-type target. Reads no RNG.
 */
export function abilityTeamVeilAgainstStatDrop(
    target: DungeonEntity,
    source: DungeonEntity,
    bodies: readonly DungeonEntity[],
): TeamAbility | undefined {
    const moldBreaker = passesTeamVeils(source, target);
    for (const holder of teamAround(target, bodies)) {
        if (moldBreaker && holder.id !== target.id) continue;
        for (const { name, mechanic } of mechanicsOf(holder)) {
            if (mechanic.kind !== 'teamStatDropImmunity') continue;
            if (mechanic.onlyType && !hasLiveType(target, mechanic.onlyType)) continue;
            return { holder, ability: name };
        }
    }
    return undefined;
}

/**
 * Healer: the teammate near `patient` whose ability may cure it this turn,
 * with the chance, or undefined. Never the patient's own: Healer cures the
 * team around its holder. Reads no RNG; the caller draws once, and only
 * when this answers and the patient has something to cure.
 */
export function abilityTeamCurer(
    patient: DungeonEntity,
    bodies: readonly DungeonEntity[],
): (TeamAbility & { chance: number }) | undefined {
    for (const holder of teammatesNear(patient, bodies)) {
        const cure = held(holder, 'teamStatusCure');
        if (cure) return { holder, ability: cure.name, chance: cure.mechanic.chance };
    }
    return undefined;
}

/**
 * Telepathy: does `target` let `attacker`'s damaging move or regular attack
 * pass it by? Only a teammate's, never its own (Explosion's price, a
 * recoil). Reads no RNG.
 */
export function abilityAvoidsTeammate(attacker: DungeonEntity, target: DungeonEntity): boolean {
    return (
        attacker.id !== target.id &&
        isEnemy(attacker) === isEnemy(target) &&
        !!mechanicOf(target, 'teammateDamageImmunity')
    );
}

/**
 * Victory Star: the scale on `attacker`'s hit chance, from its own ability
 * or a teammate's near it (1 when none). Several holders do not stack. The
 * caller moves the threshold of its one accuracy draw, never the draws.
 */
export function abilityTeamAccuracyScalar(attacker: DungeonEntity, bodies: readonly DungeonEntity[]): number {
    for (const holder of teamAround(attacker, bodies)) {
        const star = mechanicOf(holder, 'teamAccuracyScalar');
        if (star) return star.scalar;
    }
    return 1;
}

/**
 * Hospitality: the teammate near `guest` that heals it as a floor begins,
 * with the share of max HP, or undefined. Never the guest's own, and two
 * hosts do not heal it twice. Reads no RNG.
 */
export function abilityTeamHost(
    guest: DungeonEntity,
    bodies: readonly DungeonEntity[],
): (TeamAbility & { fraction: number }) | undefined {
    for (const holder of teammatesNear(guest, bodies)) {
        const host = held(holder, 'floorEntryTeamHeal');
        if (host) return { holder, ability: host.name, fraction: host.mechanic.fraction };
    }
    return undefined;
}

/*
 * Damage auras (#6486, part 20): Battery, Power Spot, Friend Guard, Dark
 * Aura, Fairy Aura, Aura Break and the Ruin four. Each answers with ability
 * NAMES, which the strike hands pmd-damage (`strikeDamageContext`), where
 * the step reads their rows. None reads RNG.
 */

/** The names of `bodies`' working abilities that give one of `kinds`, each once, in body order. */
function abilitiesWithKind(bodies: readonly DungeonEntity[], kinds: ReadonlySet<MechanicKind>): string[] {
    const out: string[] = [];
    for (const body of bodies) {
        for (const name of activeAbilities(body)) {
            if (!out.includes(name) && abilityHasKind(name, kinds)) out.push(name);
        }
    }
    return out;
}

const TEAM_POWER: ReadonlySet<MechanicKind> = new Set(['teamPower']);
const TEAM_GUARD: ReadonlySet<MechanicKind> = new Set(['teamDamageScalar']);

/**
 * Battery, Power Spot: the abilities of `attacker`'s teammates near it
 * (`teammatesNear`) that power its hits. Never its own: the holder powers
 * the team around it.
 */
export function abilityTeamPowerAround(attacker: DungeonEntity, bodies: readonly DungeonEntity[]): string[] {
    return abilitiesWithKind(teammatesNear(attacker, bodies), TEAM_POWER);
}

/**
 * Friend Guard: the abilities of `target`'s teammates near it that soften
 * `attacker`'s hit. Never its own, and none against a Mold Breaker, which
 * walks past a teammate's ability as it walks past the target's
 * (`passesTeamVeils`).
 */
export function abilityTeamGuardsAround(
    attacker: DungeonEntity,
    target: DungeonEntity,
    bodies: readonly DungeonEntity[],
): string[] {
    if (passesTeamVeils(attacker, target)) return [];
    return abilitiesWithKind(teammatesNear(target, bodies), TEAM_GUARD);
}

/**
 * Dark Aura, Fairy Aura, Aura Break and the Ruin four (`FIELD_AURA_KINDS`):
 * the abilities of every OTHER living body, either side, that stands within
 * `BALANCE.abilities.fieldAuraRadius` tiles of `attacker` or `target`, so
 * the hit is in its reach. The two sides' own are the strike's own
 * abilities, read beside these. A decoy is no Pokémon to hold one.
 */
export function abilityFieldAurasAround(
    attacker: DungeonEntity,
    target: DungeonEntity,
    bodies: readonly DungeonEntity[],
    radius: number = BALANCE.abilities.fieldAuraRadius,
): string[] {
    const near = bodies.filter(
        body =>
            body.id !== attacker.id &&
            body.id !== target.id &&
            !body.isDecoy &&
            (body.stats?.hp ?? 0) > 0 &&
            (chebyshev(body.position, attacker.position) <= radius || chebyshev(body.position, target.position) <= radius),
    );
    return abilitiesWithKind(near, FIELD_AURA_KINDS);
}

/*
 * Priority (#6486, part 5): Prankster, Triage, Armor Tail, Dazzling,
 * Queenly Majesty, Stall and Mycelium Might. A dungeon has no priority
 * bracket, so a "quick" move is read through speed levels and guards
 * (pmd-ability-effects.ts, "Priority").
 */

/** The dex fields the priority abilities read off a move. */
interface QuickMoveShape {
    category: string;
    priority: number;
    flags: Partial<Record<'heal', unknown>>;
}

function dexMove(moveName: string | undefined): QuickMoveShape | undefined {
    return moveName ? pmdGenerations.get(9).moves.get(moveName) : undefined;
}

/** Does a `quickMoves` row quicken this move? */
function quickens(mechanic: MechanicOf<'quickMoves'>, move: QuickMoveShape): boolean {
    return mechanic.moves === 'status' ? move.category === 'Status' : !!move.flags.heal;
}

/**
 * Prankster / Triage: the ability that makes `user`'s move `moveName` quick,
 * or undefined. The regular attack (no move) is never quick. Reads no RNG.
 */
export function abilityQuickensMove(
    user: DungeonEntity,
    moveName: string | undefined,
): (HeldMechanic & { mechanic: MechanicOf<'quickMoves'> }) | undefined {
    const move = dexMove(moveName);
    if (!move) return undefined;
    return mechanicsOf(user).find(
        (h): h is HeldMechanic & { mechanic: MechanicOf<'quickMoves'> } =>
            h.mechanic.kind === 'quickMoves' && quickens(h.mechanic, move),
    );
}

/**
 * Quick Draw: the ability that may let `user` act again after move
 * `moveName`, with its chance, or undefined. Damaging moves only, as in the
 * main series; the regular attack is no move. Reads no RNG: the caller draws,
 * and only when this answers.
 */
export function abilityQuickDraw(
    user: DungeonEntity,
    moveName: string | undefined,
): { ability: string; chance: number } | undefined {
    const category = dexMove(moveName)?.category;
    if (!category || category === 'Status') return undefined;
    const draw = held(user, 'quickDraw');
    return draw ? { ability: draw.name, chance: draw.mechanic.chance } : undefined;
}

/** Gorilla Tactics: does its ability hold `entity` to the first move it uses on a floor? Reads no RNG. */
export function abilityKeepsFirstMove(entity: DungeonEntity): boolean {
    return !!mechanicOf(entity, 'firstMoveOnly');
}

/**
 * Is `user`'s move quick: a dex priority above 0, or quickened by its
 * Prankster or Triage? What Armor Tail, Dazzling and Queenly Majesty turn
 * away. Reads no RNG.
 */
export function isQuickMove(user: DungeonEntity, moveName: string | undefined): boolean {
    const move = dexMove(moveName);
    return !!move && (move.priority > 0 || !!abilityQuickensMove(user, moveName));
}

/** Why a quick move did nothing to its target (`abilityTurnsQuickMove`). */
export interface QuickMoveTurn extends TeamAbility {
    /** `guard`: a team ability turned it away. `dark`: the Dark-type target is immune to the user's quickened status move. */
    kind: 'guard' | 'dark';
}

/**
 * Does `user`'s move `moveName` do nothing to `target` for being quick?
 * Prankster's quickened status move aimed at a Dark-type foe (`kind:
 * 'dark'`, the user's ability named); otherwise a quick move a foe aims at
 * `target` that Armor Tail, Dazzling or Queenly Majesty turns away, held
 * by the target or a teammate near it (`kind: 'guard'`). Only a foe's
 * move: a teammate's Heal Pulse is never turned. The caller runs this
 * inside `withAbilitiesSuppressed`, so a Mold Breaker walks past the
 * target's own guard, and past a teammate's here (`passesTeamVeils`).
 * Reads no RNG.
 */
export function abilityTurnsQuickMove(
    user: DungeonEntity,
    target: DungeonEntity,
    moveName: string | undefined,
    bodies: readonly DungeonEntity[],
): QuickMoveTurn | undefined {
    if (user.id === target.id || isEnemy(user) === isEnemy(target)) return undefined;
    const move = dexMove(moveName);
    if (!move) return undefined;
    const quickened = abilityQuickensMove(user, moveName);
    if (quickened?.mechanic.darkImmune && move.category === 'Status' && hasLiveType(target, 'Dark')) {
        return { kind: 'dark', holder: user, ability: quickened.name };
    }
    if (move.priority <= 0 && !quickened) return undefined;
    const moldBreaker = passesTeamVeils(user, target);
    for (const holder of teamAround(target, bodies)) {
        if (moldBreaker && holder.id !== target.id) continue;
        const guard = held(holder, 'teamQuickMoveGuard');
        if (guard) return { kind: 'guard', holder, ability: guard.name };
    }
    return undefined;
}

/**
 * Stall, Mycelium Might: does `entity`'s swing with `moveName` (undefined:
 * the regular attack) wait until every other swing of its round has
 * landed? Stall puts off every swing, Mycelium Might its status moves. The
 * turn engine never asks it of the leader, who acts when its player does.
 * Reads no RNG.
 */
export function abilityActsLast(entity: DungeonEntity, moveName: string | undefined): boolean {
    const late = mechanicOf(entity, 'actsLast');
    if (!late) return false;
    return late.moves !== 'status' || dexMove(moveName)?.category === 'Status';
}

/** Mycelium Might: do the target's abilities do nothing against `attacker`'s move `moveName`? */
function breaksMoldWith(attacker: DungeonEntity, moveName: string | undefined): boolean {
    return !!mechanicOf(attacker, 'statusMoldBreaker') && dexMove(moveName)?.category === 'Status';
}

/*
 * Leaving the fight (#6486, part 7): Regenerator, Emergency Exit and Wimp
 * Out. A dungeon has no switching out, so each reads the dungeon's own ways
 * of leaving a fight (pmd-ability-effects.ts, "Leaving the fight").
 */

/**
 * Regenerator: the ability that gives `entity` HP back as it leaves the
 * fight (the stairs, or handing over the lead), with the share of its max
 * HP, or undefined. The caller (`TurnEngine.regenerateOnLeaving`) owns Heal
 * Block, the amount and the line. Reads no RNG.
 */
export function abilityLeaveHeal(entity: DungeonEntity): { ability: string; fraction: number } | undefined {
    const regen = held(entity, 'leaveHeal');
    return regen ? { ability: regen.name, fraction: regen.mechanic.fraction } : undefined;
}

/**
 * Emergency Exit / Wimp Out: the ability that warps `entity` away now that a
 * hit has taken it from `hpBefore` to the HP it has, or undefined. It fires
 * when the hit crossed the line (above `hpFraction` of max HP before, at or
 * under it after) and left the body standing, once a floor
 * (`EntityStats.pinchWarped`, which the caller sets). A team leader, ours
 * or a party member's, is exempt, as Run Away's is. Reads no RNG: the
 * warp's own draw is the caller's, behind this gate.
 */
export function abilityPinchWarp(entity: DungeonEntity, hpBefore: number): string | undefined {
    if (entity.isPlayer || entity.isRemotePeer) return undefined;
    const stats = entity.stats;
    if (stats.pinchWarped || stats.hp <= 0) return undefined;
    const exit = held(entity, 'pinchWarp');
    if (!exit) return undefined;
    const line = stats.maxHp * exit.mechanic.hpFraction;
    return hpBefore > line && stats.hp <= line ? exit.name : undefined;
}

/*
 * Held items and berries (#6486, part 4): Klutz, Unnerve, Cheek Pouch,
 * Ripen and Cud Chew. Klutz is read through `held-item-gate.ts`, the one
 * door every passive held-item read goes through; the berry four are read
 * on `ItemUseHandler`'s eat path.
 */

/** The two ability slots a body's stats carry, which is all Klutz needs. */
export interface AbilitySlots {
    ability?: string;
    secondAbility?: string;
}

/**
 * Klutz: the ability that keeps a body with these abilities from getting
 * anything out of the item it holds, or undefined. Read off the abilities
 * the body HAS, not `activeAbilities`, so Gastro Acid and a Mold Breaker
 * leave it standing: a held item's stat bonus is counted into the stats
 * when the body is built or the item is given, and a Klutz that came and
 * went with Gastro Acid would take away a bonus it never added. Takes the
 * stats alone because the gate's callers include a roster build, a sealed
 * fighter and the town's status panel, which are not bodies. Reads no RNG.
 */
export function abilityDisablingHeldItem(stats: AbilitySlots | null | undefined): string | undefined {
    if (!stats) return undefined;
    return [stats.ability, stats.secondAbility].find(name =>
        getPMDAbilityMechanics(name).some(mechanic => mechanic.kind === 'heldItemInert'),
    );
}

/** `abilityDisablingHeldItem` as a yes or no. */
export function abilityDisablesHeldItem(stats: AbilitySlots | null | undefined): boolean {
    return abilityDisablingHeldItem(stats) !== undefined;
}

/**
 * Unnerve: the foe of `eater` within its reach whose ability keeps it from
 * eating a berry or a seed, or undefined. A foe here is a body on the other
 * side of the floor (`isEnemy`), as `teammatesNear` reads "teammate". Reads
 * no RNG.
 */
export function abilityUnnervesEater(
    eater: DungeonEntity,
    bodies: readonly DungeonEntity[],
): TeamAbility | undefined {
    for (const holder of bodies) {
        if (holder.id === eater.id || holder.isDecoy || (holder.stats?.hp ?? 0) <= 0) continue;
        if (isEnemy(holder) === isEnemy(eater)) continue;
        const nerve = held(holder, 'foesCannotEat');
        if (nerve && chebyshev(holder.position, eater.position) <= nerve.mechanic.radius) {
            return { holder, ability: nerve.name };
        }
    }
    return undefined;
}

/** Cheek Pouch: the share of max HP a berry the holder eats also gives back (0 when not held). */
export function abilityBerryHealFraction(eater: DungeonEntity): number {
    return mechanicOf(eater, 'berryHeal')?.fraction ?? 0;
}

/** Ripen: what a berry's HP or PP is multiplied by when the holder eats it (1 when not held). */
export function abilityBerryScalar(eater: DungeonEntity): number {
    return mechanicOf(eater, 'berryEffectScalar')?.scalar ?? 1;
}

/** Cud Chew: how many turns after the one it ate in a berry works again, or undefined when not held. */
export function abilityBerryRepeatTurns(eater: DungeonEntity): number | undefined {
    return mechanicOf(eater, 'berryRepeat')?.afterTurns;
}

/** Damp — no explosion may resolve while any of these entities holds it. */
export function abilitySuppressesExplosions(
    entities: readonly (DungeonEntity | undefined)[],
): DungeonEntity | undefined {
    return entities.find(
        e =>
            e &&
            e.stats.hp > 0 &&
            !!mechanicOf(e, 'suppressExplosions'),
    );
}

/** Raw weather a weather-setter ability imposes; 'clear' suppresses weather. */
export type FloorWeatherSet = WeatherAbilityVerdict;

/**
 * Explorers of Sky's order for two ability skies on one floor: its
 * `weather_id` enum (Sunny 1, Sandstorm 2, Rain 4, Hail 5). Every weather
 * ability on the floor holds its own sky's counter at 1 (the dungeon struct's
 * `artificial_permaweather_turns`), and a tie between counters goes to the
 * lower id (pmdsky-debug, `dungeon.h`: "Ties are broken in enum order").
 * Cloud Nine and Air Lock sit outside the order: while one is on the floor
 * the weather is nullified (`nullify_weather`), whatever else is there.
 */
const EOS_ABILITY_SKY_ORDER: readonly FloorWeatherSet[] = ['sun', 'sandstorm', 'rain', 'hail'];

/**
 * The weather-ability verdict of every working, living body in `entities`
 * (one per ability that sets or cancels weather), in no meaningful order.
 * Fainted bodies and suppressed abilities (Gastro Acid) bring no sky.
 */
export function weatherSetterVerdicts(
    entities: readonly (DungeonEntity | undefined)[],
): FloorWeatherSet[] {
    const out: FloorWeatherSet[] = [];
    for (const entity of entities) {
        if (!entity || (entity.stats?.hp ?? 1) <= 0) continue;
        for (const { mechanic } of mechanicsOf(entity)) {
            if (mechanic.kind === 'weatherSetter') out.push(mechanic.weather);
        }
    }
    return out;
}

/**
 * One floor's sky from the weather abilities on it, by Explorers of Sky's
 * rule (`EOS_ABILITY_SKY_ORDER`): 'clear' when Cloud Nine or Air Lock is
 * present, else the lowest-id sky, else undefined (no ability speaks). A
 * function of the SET of verdicts, so it gives the same answer whoever lists
 * them and in whatever order: every peer of a party, and the solo leader,
 * reach the same sky from the same floor.
 */
export function resolveWeatherVerdicts(
    verdicts: Iterable<FloorWeatherSet>,
): FloorWeatherSet | undefined {
    const present = new Set(verdicts);
    if (present.has('clear')) return 'clear';
    return EOS_ABILITY_SKY_ORDER.find(sky => present.has(sky));
}

/**
 * Floor weather forced by a present Pokémon's ability (Drizzle/Drought/Sand
 * Stream/Snow Warning = weather; Air Lock/Cloud Nine = 'clear' suppression).
 * Deterministic (no RNG), so it can override the seeded floor roll without
 * perturbing the shared stream, and independent of the order `entities` is
 * listed in (`resolveWeatherVerdicts`).
 */
export function resolveFloorWeatherSetter(
    entities: readonly (DungeonEntity | undefined)[],
): FloorWeatherSet | undefined {
    return resolveWeatherVerdicts(weatherSetterVerdicts(entities));
}

/*
 * Terrain and weather setters (#6486, part 16): the four Surges, Hadron
 * Engine, Delta Stream's winds, and Sand Spit and Seed Sower's on-hit field
 * (pmd-ability-effects.ts, "Terrain and weather setters"). Orichalcum
 * Pulse's sun and Delta Stream's clear sky are weather verdicts above.
 */

/**
 * The order two terrain abilities on one floor are settled in: the first
 * present wins. The floor conditions' own order (`TERRAINS`), so the answer
 * is a function of the set of terrains, whoever lists them.
 */
const TERRAIN_SETTER_ORDER: readonly PMDTerrain[] = ['electricTerrain', 'grassyTerrain', 'mistyTerrain', 'psychicTerrain'];

/**
 * The terrain the terrain setters among `entities` lay as a floor begins
 * (`terrainSetter`), with the body and ability that lay it, or undefined
 * when none does. Fainted bodies and suppressed abilities lay nothing.
 * Reads no RNG.
 */
export function floorEntryTerrain(
    entities: readonly (DungeonEntity | undefined)[],
): { terrain: PMDTerrain; holder: DungeonEntity; ability: string } | undefined {
    const laid = new Map<PMDTerrain, { holder: DungeonEntity; ability: string }>();
    for (const entity of entities) {
        if (!entity || (entity.stats?.hp ?? 1) <= 0) continue;
        for (const { name, mechanic } of mechanicsOf(entity)) {
            if (mechanic.kind === 'terrainSetter' && !laid.has(mechanic.terrain)) {
                laid.set(mechanic.terrain, { holder: entity, ability: name });
            }
        }
    }
    const terrain = TERRAIN_SETTER_ORDER.find(t => laid.has(t));
    return terrain ? { terrain, ...laid.get(terrain)! } : undefined;
}

/**
 * Delta Stream: is a living body with working strong winds (`strongWinds`)
 * among `bodies`, the floor's? The strike context's `strongWinds` reads
 * this. Reads no RNG.
 */
export function abilityStrongWindsOnFloor(bodies: readonly (DungeonEntity | undefined)[]): boolean {
    return bodies.some(body => !!body && (body.stats?.hp ?? 1) > 0 && !!held(body, 'strongWinds'));
}

/**
 * Primordial Sea and Desolate Land (doc 109 §5): the move type a living holder
 * among `bodies` puts out under `weather`, the floor's sky now, or undefined.
 * Reads no RNG.
 */
export function abilitySmotheredType(
    bodies: readonly (DungeonEntity | undefined)[],
    weather: string | null | undefined,
): { type: 'Fire' | 'Water'; weather: 'rain' | 'sunny' } | undefined {
    for (const body of bodies) {
        if (!body || (body.stats?.hp ?? 1) <= 0) continue;
        const sky = mechanicOf(body, 'skySmothersType');
        if (sky && sky.weather === weather) return { type: sky.type, weather: sky.weather };
    }
    return undefined;
}

/*
 * Stat changes when hit (#6486, part 8): Weak Armor, Stamina, Wind Rider,
 * Rattled, Thermal Exchange, Water Compaction, Cotton Down, Gooey,
 * Justified, Steam Engine, Anger Shell and Berserk, one `hitStatChange`
 * kind (pmd-ability-effects.ts, "Stat changes when hit").
 */

/** What a strike was, for the on-hit reactions that read more than the move (`hitStatChange`). */
export interface HitFacts {
    /** The type it struck with (`strikeMoveType`'s); absent for a typeless swing. */
    type?: TypeName;
    /** The holder's HP before the hit (Anger Shell, Berserk). */
    hpBefore?: number;
    /** Everybody on the floor, both sides (Cotton Down's reach). */
    bodies?: readonly DungeonEntity[];
    /**
     * False when Hit-and-Runner slipped the attacker away: nothing lands on
     * the attacker, and nothing else that counters (Run Away). The holder's
     * own stat changes and Cotton Down's still happen. Default true.
     */
    counters?: boolean;
    /**
     * The hit was the regular attack, which borrows Tackle's numbers but is
     * no move: Cursed Body has nothing to disable.
     */
    regular?: boolean;
}

/** The dex's flags for a move, by name (contact, wind). */
function dexFlags(move: Pick<PMDMove, 'name'> | null | undefined): Readonly<Record<string, unknown>> | undefined {
    return move ? (pmdGenerations.get(9).moves.get(move.name)?.flags as Readonly<Record<string, unknown>> | undefined) : undefined;
}

/** Does this hit set off a `hitStatChange` row? No RNG. */
function hitSetsOff(
    mechanic: MechanicOf<'hitStatChange'>,
    defender: DungeonEntity,
    move: PMDMove | null,
    facts: HitFacts | undefined,
): boolean {
    if (mechanic.crossesHp !== undefined) {
        const line = defender.stats.maxHp * mechanic.crossesHp;
        const before = facts?.hpBefore;
        if (before === undefined || before <= line || defender.stats.hp > line) return false;
    }
    const on = mechanic.on;
    switch (on) {
        case 'any':
            return true;
        case 'physical':
            return move?.category === 'Physical';
        case 'contact':
            // The regular attack is a blow (the guards read it so), and it
            // borrows Tackle, a contact move.
            return !move || !!dexFlags(move)?.['contact'];
        case 'wind':
            return !!dexFlags(move)?.['wind'];
        default: {
            const type = facts ? facts.type : move?.type;
            return type !== undefined && on.types.includes(type);
        }
    }
}

/** The bodies a firing `hitStatChange` row changes. */
function statChangeBodies(
    mechanic: MechanicOf<'hitStatChange'>,
    attacker: DungeonEntity,
    defender: DungeonEntity,
    facts: HitFacts | undefined,
): DungeonEntity[] {
    switch (mechanic.target) {
        case 'holder':
            return [defender];
        case 'attacker':
            return attacker.stats.hp > 0 ? [attacker] : [];
        case 'around': {
            // Cotton Down: every other body in reach, either side, but a
            // team's leader, ours or a party member's, whose speed only its
            // own player's game decides (its line says so).
            const radius = mechanic.radius ?? BALANCE.abilities.cottonDownRadius;
            return (facts?.bodies ?? [attacker]).filter(
                body =>
                    body.id !== defender.id &&
                    !body.isPlayer &&
                    !body.isRemotePeer &&
                    !body.isDecoy &&
                    (body.stats?.hp ?? 0) > 0 &&
                    chebyshev(body.position, defender.position) <= radius,
            );
        }
    }
}

/** One on-hit stat change for the caller to apply: the ability, and the stages. */
export interface TurnedMoveStatChange {
    ability: string;
    stages: Partial<Record<HitStat, number>>;
}

/**
 * Wind Rider: the stat changes `holder` makes when its immunity turns a
 * move with these dex `flags` away (a `wind` row beside a `wind`
 * `moveFlagImmunity`). Such a move never lands, so `reactToHit` never sees
 * it; the caller applies these where it turns the move away. Reads no RNG.
 */
export function abilityStatChangesOnTurnedMove(
    holder: DungeonEntity,
    flags: Partial<Record<MoveFlagImmunity, unknown>> | undefined,
): TurnedMoveStatChange[] {
    if (!flags?.wind || !abilityBlocksMoveFlag(holder, flags)) return [];
    return mechanicsOf(holder)
        .filter(h => h.mechanic.kind === 'hitStatChange' && h.mechanic.on === 'wind' && h.mechanic.target === 'holder')
        .map(h => ({ ability: h.name, stages: (h.mechanic as MechanicOf<'hitStatChange'>).stages }));
}

/** Injected effects the on-hit reactions need — keeps this module combat-free. */
export interface AbilityHitHooks extends CounterStatusHooks {
    /** Seeded, host-authoritative gameplay RNG (same stream as crit/secondaries). */
    rng(): number;
    /**
     * Apply a status to an entity through the immunity-aware StatusEngine
     * path. `source` is who inflicted it — threaded because Cute Charm's
     * infatuation is refused unless it knows whose charm it was (and that
     * the two genders differ). `options` carries a length of its own for it
     * (the bag's Shadow Hold and Constriction, doc 88 §8 EX-6b).
     */
    applyStatus(
        entity: DungeonEntity,
        status: StatusType,
        source?: DungeonEntity,
        data?: { moveName?: string },
        options?: ApplyStatusOptions,
    ): boolean;
    /** Deal recoil HP to an entity (Rough Skin); caller owns the faint sweep. */
    dealRecoil(entity: DungeonEntity, amount: number): void;
    /** Queue a combat-log line (a `dungeon.log.*` key + params). */
    addMessage: AddMessage;
    /**
     * Change `body`'s stats by main-series `stages` through the move stage
     * path (Simple, Contrary, Clear Body, Mist; `spe` one speed level, timed),
     * the holder `source` as the one who changed them (`hitStatChange`).
     * Absent in a harness that never reads those rows.
     */
    changeStats?(body: DungeonEntity, stages: Partial<Record<HitStat, number>>, source: DungeonEntity): void;
    /**
     * Lay a seen `trap` on the tile `at` (Toxic Debris, `hitLaysTrap`).
     * True when it was laid; false on a party floor, or a tile that cannot
     * take one. Absent in a harness that never reads that row.
     */
    layTrap?(at: { x: number; y: number }, trap: string): boolean;
    /**
     * Move `from`'s held item into `taker`'s empty hands by `ability`
     * (Pickpocket, `contactTakesItem`), through the turn engine's one door
     * (`TurnEngine.takeItemByAbility`), which prints the line. True when it
     * moved. Absent in a harness that never reads that row.
     */
    takeItem?(taker: DungeonEntity, from: DungeonEntity, ability: string): boolean;
    /**
     * Start `field`'s sky or lay its terrain by `holder`'s `ability` (Sand
     * Spit, Seed Sower: `hitSetsField`), through the turn engine's one door
     * (`TurnEngine.setFieldByAbility`), which prints the lines. True when the
     * floor changed. Absent in a harness that never reads those rows.
     */
    setField?(holder: DungeonEntity, field: AbilityField, ability: string): boolean;
    /**
     * Make `holder` Charged (Wind Power, Electromorphosis: `hitCharges`)
     * through the status engine, so the status rides the strike's
     * `statusApplied` to the other copies. True when it landed. Absent in a
     * harness that never reads that row.
     */
    charge?(holder: DungeonEntity): boolean;
    /**
     * Give each body in `changes` its new ability for the floor (Mummy,
     * Lingering Aroma, Wandering Spirit: `contactGivesAbility`,
     * `contactSwapsAbility`), through the turn engine's one door
     * (`TurnEngine.changeAbilities`): all of them or none. True when they
     * changed. Absent in a harness that never reads those rows.
     */
    changeAbilities?(changes: readonly AbilityChange[]): boolean;
}

/** One body's new ability in an ability swap (`TurnEngine.changeAbilities`). */
export interface AbilityChange {
    body: DungeonEntity;
    ability: string;
}

/*
 * Ability swaps (#6486, part 17): Mummy, Lingering Aroma and Wandering
 * Spirit here and in `reactToHit`; Receiver and Trace below, read by the
 * turn engine (pmd-ability-effects.ts, "Ability swaps").
 */

/**
 * True when one of the abilities this body holds belongs to its species or
 * form (`UNSWAPPABLE_ABILITIES`: Stance Change, Schooling, Disguise …), so
 * no swap changes it. Read off what it holds, working or not, so Gastro
 * Acid does not open it up. Reads no RNG.
 */
export function abilityLocked(entity: DungeonEntity): boolean {
    return heldAbilities(entity).some(name => UNSWAPPABLE_ABILITIES.has(name));
}

/**
 * The ability Trace or Receiver takes from `source`: its first working
 * ability that can be copied (`UNCOPYABLE_ABILITIES`), or undefined. A
 * body under Gastro Acid has none to give.
 */
function copyableAbility(source: DungeonEntity): string | undefined {
    return activeAbilities(source).find(name => !UNCOPYABLE_ABILITIES.has(name));
}

/** An ability a swap took on, for the log line and the door. */
export interface AbilityCopy {
    /** The ability that did it (Receiver, Trace). */
    ability: string;
    /** The ability it took. */
    copied: string;
    /** Whose ability it took. */
    from: DungeonEntity;
}

/**
 * Receiver (`inheritsFaintedAbility`): the ability `holder` takes because
 * `fallen`, a teammate within reach, fainted, or undefined. The caller
 * makes the change through `TurnEngine.changeAbilities`. Reads no RNG.
 */
export function abilityInheritedOnFaint(holder: DungeonEntity, fallen: DungeonEntity): AbilityCopy | undefined {
    if (holder.id === fallen.id || holder.isDecoy || (holder.stats?.hp ?? 0) <= 0) return undefined;
    if (isEnemy(holder) !== isEnemy(fallen)) return undefined;
    const receiver = held(holder, 'inheritsFaintedAbility');
    if (!receiver || chebyshev(holder.position, fallen.position) > receiver.mechanic.radius) return undefined;
    if (abilityLocked(holder)) return undefined;
    const copied = copyableAbility(fallen);
    return copied ? { ability: receiver.name, copied, from: fallen } : undefined;
}

/**
 * Trace (`floorEntryCopyAbility`): the ability `holder` copies as it
 * arrives, from the nearest living foe in `bodies` with one it can copy
 * (Chebyshev tiles; the first in `bodies` on a tie), or undefined. The
 * caller makes the change through `TurnEngine.changeAbilities`. Reads no
 * RNG: the nearest foe, not a random one, so every screen picks the same.
 */
export function abilityTraceCopy(holder: DungeonEntity, bodies: readonly DungeonEntity[]): AbilityCopy | undefined {
    const trace = held(holder, 'floorEntryCopyAbility');
    if (!trace || abilityLocked(holder)) return undefined;
    let best: AbilityCopy | undefined;
    let bestDistance = Infinity;
    for (const body of bodies) {
        if (body.id === holder.id || body.isDecoy || (body.stats?.hp ?? 0) <= 0) continue;
        if (isEnemy(body) === isEnemy(holder)) continue;
        const distance = chebyshev(body.position, holder.position);
        if (distance >= bestDistance) continue;
        const copied = copyableAbility(body);
        if (!copied) continue;
        best = { ability: trace.name, copied, from: body };
        bestDistance = distance;
    }
    return best;
}

/** A contact move or the regular attack (a blow, as the guards read it). */
function isBlow(move: PMDMove | null, facts?: HitFacts): boolean {
    return !!(facts?.regular || !move || dexFlags(move)?.['contact']);
}


/**
 * Resolve the DEFENDER's on-being-hit ability reactions after a damaging hit
 * landed and the defender survived (Static/Poison Point/Flame Body contact
 * status, Effect Spore's random status, Rough Skin recoil). The reaction lands
 * on the ATTACKER.
 *
 * The on-hit stat changes (`hitStatChange`: Weak Armor, Gooey, Cotton
 * Down …) are read here too, from `facts`.
 *
 * @param damageDealt post-tuning damage the defender actually took (Rough Skin scales off it).
 */
export function resolveDefenderOnHit(
    attacker: DungeonEntity,
    defender: DungeonEntity,
    move: PMDMove | null,
    damageDealt: number,
    hooks: AbilityHitHooks,
    facts?: HitFacts,
): void {
    if (attacker.id === defender.id || damageDealt <= 0) return;
    const counters = facts?.counters ?? true;
    // Each of the defender's abilities reacts in slot order (a Pokémon has
    // both, Explorers of Sky's rule), so a one-ability body draws exactly
    // what it drew before. What lands on the attacker, or counters it,
    // waits for a living attacker that did not slip away; a stat change on
    // the holder or around it does not.
    for (const { name, mechanic } of mechanicsOf(defender)) {
        // A change to the holder, around it or to the floor is no answer to
        // the attacker: it happens whoever struck and however they left.
        const answers =
            !(mechanic.kind === 'hitStatChange' && mechanic.target !== 'attacker') &&
            mechanic.kind !== 'hitSetsField' &&
            mechanic.kind !== 'hitCharges';
        if (answers && (!counters || attacker.stats.hp <= 0)) continue;
        reactToHit(attacker, defender, move, damageDealt, hooks, name, mechanic, facts);
    }
    // The bag's own answers, after the abilities (doc 88 §8 EX-6b).
    if (counters && attacker.stats.hp > 0) {
        answerWithCounterStatus(attacker, defender, !!facts?.regular || !move || move.category === 'Physical', hooks);
    }
}

function reactToHit(
    attacker: DungeonEntity,
    defender: DungeonEntity,
    move: PMDMove | null,
    damageDealt: number,
    hooks: AbilityHitHooks,
    ability: string,
    mechanic: PMDAbilityMechanic,
    facts?: HitFacts,
): void {
    switch (mechanic.kind) {
        case 'contactStatus':
            // A `physicalOnly` row (Static, Poison Point, Flame Body, Cute
            // Charm: owner 2026-12-21, #7240, for the first three) answers a
            // PHYSICAL hit only, contact or ranged, the regular attack
            // included (it reaches here as Tackle); a special move never sets
            // it off, at any range. The category test comes FIRST so a special
            // hit against such a holder draws no RNG and the seeded stream
            // stays where the golden left it. Stench is not `physicalOnly`:
            // it keeps the any-damaging-hit rule, physical or special.
            if (mechanic.physicalOnly && move?.category !== 'Physical') break;
            if (
                hooks.rng() < mechanic.chance &&
                hooks.applyStatus(attacker, mechanic.status, defender)
            ) {
                hooks.addMessage('dungeon.log.ability.affected', {
                    name: who(attacker),
                    source: who(defender),
                    ability,
                });
            }
            break;
        case 'contactStatusAny':
            // Effect Spore: only on a physical hit; picks one status at random.
            // An Overcoat attacker is never reached by the spores, and the
            // test comes before the draw, as Cute Charm's category test does.
            if (move?.category === 'Physical' && !abilityBlocksMoveFlag(attacker, POWDER) && hooks.rng() < mechanic.chance) {
                const pick = mechanic.statuses[Math.floor(hooks.rng() * mechanic.statuses.length)];
                if (pick && hooks.applyStatus(attacker, pick)) {
                    hooks.addMessage('dungeon.log.ability.affected', {
                        name: who(attacker),
                        source: who(defender),
                        ability,
                    });
                }
            }
            break;
        case 'contactRecoil': {
            // Rough Skin, Iron Barbs: the attacker loses a fraction of the
            // damage it dealt. A PHYSICAL hit only, contact or ranged, the
            // regular attack included (it reaches here as Tackle): Static's
            // rule (owner 2026-12-21, #7240), so a special move costs nothing.
            if (move?.category !== 'Physical') break;
            // Magic Guard on the attacker: nothing but a direct hit hurts it.
            if (abilityBlocksIndirectDamage(attacker)) break;
            const amount = Math.max(1, Math.floor(damageDealt * mechanic.fraction));
            hooks.dealRecoil(attacker, amount);
            hooks.addMessage('dungeon.log.ability.hurt', {
                name: who(attacker),
                source: who(defender),
                ability,
            });
            break;
        }
        case 'immobiliseAttacker': {
            // Arena Trap (grounded attackers), Magnet Pull (Steel attackers),
            // Shadow Tag (any): a chance to immobilise whoever struck the holder.
            const t = mechanic.onlyType;
            const types = liveTypes(attacker);
            const applies = !t
                ? true
                : t === 'Ground'
                  ? !types.includes('Flying') // Arena Trap: only grounded foes
                  : types.includes(t); // Magnet Pull: only Steel foes
            if (
                applies &&
                hooks.rng() < mechanic.chance &&
                hooks.applyStatus(attacker, 'immobilized')
            ) {
                hooks.addMessage('dungeon.log.ability.immobilized', {
                    name: who(attacker),
                    source: who(defender),
                    ability,
                });
            }
            break;
        }
        case 'pinchTerrify': {
            // Run Away (doc 30 §1.1, G4d): the hit that takes the holder
            // under its threshold frightens it off attacking. The one
            // reaction in this switch that lands on the DEFENDER, which is
            // why it could not borrow `contactStatus`'s row.
            //
            // The leader is exempt, and Run Away's line says so. The
            // exemption is load-bearing: a player who cannot swing and cannot see why
            // would read it as the game breaking, not as an ability.
            if (defender.isPlayer) break;
            const pinched = defender.stats.hp < defender.stats.maxHp * mechanic.hpFraction;
            if (pinched && hooks.applyStatus(defender, 'terrified')) {
                hooks.addMessage('dungeon.log.ability.terrified', {
                    name: who(defender),
                    ability,
                });
            }
            break;
        }
        case 'hitStatChange': {
            // Weak Armor, Stamina, Gooey, Cotton Down, Anger Shell … (#6486,
            // part 8). No draw: the gate is the hit itself.
            if (!hooks.changeStats || !hitSetsOff(mechanic, defender, move, facts)) break;
            const bodies = statChangeBodies(mechanic, attacker, defender, facts);
            if (bodies.length === 0) break;
            hooks.addMessage('dungeon.log.ability.hit-stats', { name: who(defender), ability });
            for (const body of bodies) hooks.changeStats(body, mechanic.stages, defender);
            break;
        }
        case 'hitDisablesMove':
            // Cursed Body (#6486, part 11): the move that hit is disabled for
            // its user, the `disable` status naming it. The regular attack
            // is no move, so it is tested before the draw and draws nothing.
            if (!move || facts?.regular) break;
            if (hooks.rng() < mechanic.chance && hooks.applyStatus(attacker, 'disable', defender, { moveName: move.name })) {
                hooks.addMessage('dungeon.log.ability.affected', {
                    name: who(attacker),
                    source: who(defender),
                    ability,
                });
            }
            break;
        case 'hitLaysTrap': {
            // Toxic Debris (#6486, part 11): a wild holder's physical hit from
            // the player's team leaves the trap on the attacker's tile. A
            // floor's traps are the wild side's, so a holder on the player's
            // team lays none. The turn engine refuses a party floor and a
            // tile that cannot take one. No draw.
            if (!hooks.layTrap || !isEnemy(defender) || isEnemy(attacker)) break;
            if (move?.category !== 'Physical') break;
            const at = { ...attacker.position };
            if (hooks.layTrap(at, mechanic.trap)) {
                hooks.addMessage('dungeon.log.ability.toxic-debris', {
                    name: who(defender),
                    ability,
                    target: who(attacker),
                    trap: indefiniteTrap(mechanic.trap),
                });
            }
            break;
        }
        case 'contactGivesAbility': {
            // Mummy, Lingering Aroma (#6486, part 17): the attacker's
            // abilities become the holder's for the floor. One that has it
            // already, or one whose ability is its species' own, keeps its
            // own (the door refuses the second too). No draw.
            if (!hooks.changeAbilities || !isBlow(move, facts)) break;
            if (heldAbilities(attacker).includes(ability) || abilityLocked(attacker)) break;
            if (hooks.changeAbilities([{ body: attacker, ability }])) {
                hooks.addMessage('dungeon.log.ability.ability-given', {
                    name: who(defender),
                    ability,
                    target: who(attacker),
                });
            }
            break;
        }
        case 'contactSwapsAbility': {
            // Wandering Spirit (#6486, part 17): the two trade, the holder
            // taking the attacker's first ability that can be traded. An
            // attacker with nothing working has nothing to give. No draw.
            if (!hooks.changeAbilities || !isBlow(move, facts)) break;
            if (abilityLocked(attacker) || abilityLocked(defender)) break;
            const taken = activeAbilities(attacker).find(name => !UNSWAPPABLE_ABILITIES.has(name) && name !== ability);
            if (!taken) break;
            if (
                hooks.changeAbilities([
                    { body: defender, ability: taken },
                    { body: attacker, ability },
                ])
            ) {
                hooks.addMessage('dungeon.log.ability.ability-swapped', {
                    name: who(defender),
                    ability,
                    target: who(attacker),
                    copied: taken,
                });
            }
            break;
        }
        case 'hitSetsField':
            // Sand Spit, Seed Sower (#6486, part 16): any damaging hit by
            // another Pokémon the holder survives. The turn engine's door
            // refuses a floor that already has it, a sky this game does not
            // own and a terrain on a party floor. No draw.
            if (!hooks.setField) break;
            if (mechanic.weather) hooks.setField(defender, { weather: mechanic.weather }, ability);
            else if (mechanic.terrain) hooks.setField(defender, { terrain: mechanic.terrain }, ability);
            break;
        case 'hitCharges':
            // Wind Power, Electromorphosis (#6486, part 21): the holder's
            // own state, so it waits on no living attacker. No draw.
            if (!hooks.charge || (mechanic.on === 'wind' && !dexFlags(move)?.['wind'])) break;
            hooks.addMessage('dungeon.log.ability.hit-stats', { name: who(defender), ability });
            hooks.charge(defender);
            break;
        case 'contactTakesItem':
            // Pickpocket (#6486, part 13): a contact move or the regular
            // attack (a blow, as the guards read it), from a foe. The turn
            // engine refuses the rest (`abilityTheftRefusal`). No draw.
            if (!hooks.takeItem || isEnemy(attacker) === isEnemy(defender)) break;
            if (!(facts?.regular || !move || dexFlags(move)?.['contact'])) break;
            hooks.takeItem(defender, attacker, ability);
            break;
        case 'gulpMissile': {
            // Gulp Missile (#6486, part 19): the catch Surf or Dive left in
            // the holder's mouth is spat at whoever damaged it. Magic Guard
            // keeps the HP off, and the half that follows still lands. The
            // resolver re-forms the holder once its mouth is empty. No draw.
            const caught = defender.stats.gulpMissile;
            if (!caught) break;
            defender.stats.gulpMissile = undefined;
            hooks.addMessage('dungeon.log.ability.gulp-missile', {
                name: who(defender),
                ability,
                target: who(attacker),
            });
            if (!abilityBlocksIndirectDamage(attacker)) {
                hooks.dealRecoil(attacker, Math.max(1, Math.floor(attacker.stats.maxHp * mechanic.damageFraction)));
            }
            if (attacker.stats.hp <= 0) break;
            if (nameId(caught) === nameId(mechanic.catches.high)) {
                hooks.changeStats?.(attacker, { def: -1 }, defender);
            } else if (hooks.applyStatus(attacker, 'paralysis', defender)) {
                hooks.addMessage('dungeon.log.ability.affected', {
                    name: who(attacker),
                    source: who(defender),
                    ability,
                });
            }
            break;
        }
        default:
            break;
    }
}

/*
 * Afflictions the holder spreads (#6486, part 11): Poison Touch, Toxic
 * Chain, Poison Puppeteer and Corrosion here; Cursed Body and Toxic Debris
 * are defender reactions, in `reactToHit` (pmd-ability-effects.ts,
 * "Afflictions the holder spreads").
 */

/**
 * Poison Touch, Toxic Chain (`strikeStatus`): `attacker`'s damaging hit
 * landed on `target` and left it standing, so each such ability rolls its
 * status onto the target, the attacker as the source. Returns what landed,
 * for the strike's `statusApplied`. The contact test comes before the
 * draw, so a holder's special move draws nothing for Poison Touch; Shield
 * Dust refuses what the draw lands, as it does a move's extra effect.
 */
export function resolveAttackerOnHit(
    attacker: DungeonEntity,
    target: DungeonEntity,
    move: PMDMove | null,
    hooks: Pick<AbilityHitHooks, 'rng' | 'applyStatus' | 'addMessage'>,
    facts?: HitFacts,
): StatusType[] {
    if (attacker.id === target.id || target.stats.hp <= 0) return [];
    const landed: StatusType[] = [];
    for (const { name, mechanic } of mechanicsOf(attacker)) {
        if (mechanic.kind !== 'strikeStatus') continue;
        // The regular attack is a blow (the guards read it so).
        if (mechanic.contactOnly && !(facts?.regular || !move || dexFlags(move)?.['contact'])) continue;
        if (hooks.rng() >= mechanic.chance) continue;
        if (abilityBlocksSecondaries(target)) {
            hooks.addMessage('dungeon.log.ability.shield-dust', {
                name: who(target),
                ability: abilityNamed(target, 'secondaryImmunity'),
            });
            continue;
        }
        if (hooks.applyStatus(target, mechanic.status, attacker)) {
            landed.push(mechanic.status);
            hooks.addMessage('dungeon.log.ability.affected', {
                name: who(target),
                source: who(attacker),
                ability: name,
            });
        }
    }
    return landed;
}

/**
 * Poison Puppeteer (`poisonConfuses`): the ability that confuses a target
 * this body has just poisoned, or undefined when it holds none.
 */
export function abilityConfusesPoisoned(attacker: DungeonEntity): string | undefined {
    return held(attacker, 'poisonConfuses')?.name;
}

/**
 * Corrosion (`poisonsAnyType`): poison or bad poison laid by `source` lands
 * on Poison and Steel types too (`statusRefused`'s type immunity).
 */
export function abilityPoisonsAnyType(source: DungeonEntity | undefined, status: StatusType): boolean {
    return !!source && (status === 'poison' || status === 'badPoison') && !!mechanicOf(source, 'poisonsAnyType');
}

/*
 * Knockouts (#6486, part 9): Moxie, Chilling Neigh, Grim Neigh, Beast
 * Boost, Soul-Heart, Supreme Overlord and Innards Out
 * (pmd-ability-effects.ts, "Knockouts").
 */

/** One stat rise a knockout earns a body: the ability, and the main-series stages. */
export interface KnockoutStatChange {
    ability: string;
    stages: Partial<Record<HitStat, number>>;
}

/** A body's five stats as it has them, keyed as `highestStatOf` reads them. */
function fiveStatsOf(entity: DungeonEntity): Record<HitStat, number> {
    const { atk, def, spAtk, spDef, speed } = entity.stats;
    return { atk, def, spa: spAtk, spd: spDef, spe: speed };
}

/**
 * Beast Boost's reading (and Protosynthesis's): the holder's highest stat
 * as it stands, Attack first on a tie (`highestStatOf`).
 */
function highestStat(entity: DungeonEntity): HitStat {
    return highestStatOf(fiveStatsOf(entity));
}

/**
 * Moxie, Chilling Neigh, Grim Neigh, Beast Boost: the stat rises `knocker`
 * earns for knocking `defeated` out, for the caller to apply through the
 * stage path. None for a body that is down, or that knocked itself out.
 * Reads no RNG.
 */
export function abilityKnockoutStages(knocker: DungeonEntity, defeated: DungeonEntity): KnockoutStatChange[] {
    if (knocker === defeated || knocker.id === defeated.id || (knocker.stats?.hp ?? 0) <= 0) return [];
    const out: KnockoutStatChange[] = [];
    for (const { name, mechanic } of mechanicsOf(knocker)) {
        if (mechanic.kind !== 'knockoutStatRise') continue;
        const stat = mechanic.stat === 'highest' ? highestStat(knocker) : mechanic.stat;
        out.push({ ability: name, stages: { [stat]: 1 } });
    }
    return out;
}

/**
 * Soul-Heart: the stat rises `holder` makes because `fallen`, another body
 * on the floor, fainted. None for the fallen body itself or a holder that
 * is down. Reads no RNG.
 */
export function abilityFaintStages(holder: DungeonEntity, fallen: DungeonEntity): KnockoutStatChange[] {
    if (holder === fallen || holder.id === fallen.id || (holder.stats?.hp ?? 0) <= 0) return [];
    const out: KnockoutStatChange[] = [];
    for (const { name, mechanic } of mechanicsOf(holder)) {
        if (mechanic.kind === 'faintStatRise') out.push({ ability: name, stages: { [mechanic.stat]: 1 } });
    }
    return out;
}

/**
 * Does `attacker` hold Supreme Overlord, so its strike passes the floor's
 * tally of its fallen teammates to the damage path (`pmd-damage.ts`'s
 * `faintedTeamPower` step)? Reads no RNG.
 */
export function abilityCountsFaintedTeam(attacker: DungeonEntity): boolean {
    return !!mechanicOf(attacker, 'faintedTeamPower');
}

/**
 * Innards Out: the ability that hurts `attacker` now that its strike has
 * knocked `holder` out, and the HP it loses (what the hit took from the
 * holder, `hpBefore`), or undefined. Magic Guard keeps the HP; Damp does
 * not stop it. Nothing for a self-knockout or an attacker already down.
 * Reads no RNG.
 */
export function abilityInnardsOut(
    holder: DungeonEntity,
    attacker: DungeonEntity,
    hpBefore: number,
): { ability: string; damage: number } | undefined {
    if (holder === attacker || holder.id === attacker.id || holder.stats.hp > 0) return undefined;
    if (attacker.stats.hp <= 0 || hpBefore <= 0 || abilityBlocksIndirectDamage(attacker)) return undefined;
    const innards = held(holder, 'knockoutHurtsAttacker');
    return innards ? { ability: innards.name, damage: hpBefore } : undefined;
}

/*
 * Floor entry and travel speed (#6486, part 10): Quick Feet, Slow Start,
 * Intrepid Sword, Dauntless Shield and Supersweet Syrup
 * (pmd-ability-effects.ts, "Floor entry and travel speed").
 */

/**
 * Quick Feet: the ability and the speed levels it holds `entity` faster by
 * while `afflicted` (the caller's `hasAfflictingStatus`), or undefined when
 * it holds none, or no rise is due. The status engine lays and lifts the
 * change (`StatusEngine.syncHeldSpeed`). Reads no RNG.
 */
export function abilityAfflictedSpeed(
    entity: DungeonEntity,
    afflicted: boolean,
): { ability: string; levels: number } | undefined {
    const feet = held(entity, 'afflictedSpeedUp');
    if (!feet) return undefined;
    return { ability: feet.name, levels: afflicted ? feet.mechanic.levels : 0 };
}

/**
 * Protosynthesis, Quark Drive (#6486, part 15): the ability and the speed
 * levels it holds `entity` faster by under the floor's `weather` and
 * `terrain` (the floor's active terrain, or null), or undefined when it
 * holds neither. The levels are 0 while the sky or terrain is not its own,
 * or its highest stat is not Speed: the four battle stats are pmd-damage's
 * step (`highestStatBoost`). The status engine lays and lifts the change
 * (`StatusEngine.syncHeldSpeed`). Reads no RNG.
 */
export function abilityHighestStatSpeed(
    entity: DungeonEntity,
    weather: string | null | undefined,
    terrain: string | null | undefined,
): { ability: string; levels: number } | undefined {
    const holder = held(entity, 'highestStatBoost');
    if (!holder) return undefined;
    const boost = highestStatBoost(activeAbilities(entity), weather, terrain, fiveStatsOf(entity));
    return { ability: boost?.ability ?? holder.name, levels: boost?.stat === 'spe' ? boost.speedLevels : 0 };
}

/** Slow Start: the slow `entity` takes as it arrives on a floor, or undefined. Reads no RNG. */
export function abilityFloorEntrySlow(entity: DungeonEntity): { ability: string; turns: number } | undefined {
    const slow = held(entity, 'floorEntrySlow');
    return slow ? { ability: slow.name, turns: slow.mechanic.turns } : undefined;
}

/**
 * Intrepid Sword, Dauntless Shield: the stat rises `entity` makes as it
 * arrives on a floor, for the caller to apply through the stage path.
 * Reads no RNG.
 */
export function abilityFloorEntryStages(entity: DungeonEntity): KnockoutStatChange[] {
    const out: KnockoutStatChange[] = [];
    for (const { name, mechanic } of mechanicsOf(entity)) {
        if (mechanic.kind === 'floorEntryStatRise') out.push({ ability: name, stages: { [mechanic.stat]: 1 } });
    }
    return out;
}

/**
 * Supersweet Syrup: the foe of `target` among `arrivals` whose ability, as
 * it arrives on the floor, takes a stage of evasion off `target`, or
 * undefined. A foe is a body on the other side (`isEnemy`), within the
 * row's reach (Chebyshev); one drop however many of them hold it. Reads no
 * RNG.
 */
export function abilityFloorEntryFoeDrop(
    target: DungeonEntity,
    arrivals: readonly DungeonEntity[],
): (TeamAbility & { stages: Partial<Record<string, number>> }) | undefined {
    if ((target.stats?.hp ?? 0) <= 0 || target.isDecoy) return undefined;
    for (const holder of arrivals) {
        if (holder.id === target.id || holder.isDecoy || (holder.stats?.hp ?? 0) <= 0) continue;
        if (isEnemy(holder) === isEnemy(target)) continue;
        const syrup = held(holder, 'floorEntryFoeDrop');
        if (syrup && chebyshev(holder.position, target.position) <= syrup.mechanic.radius) {
            return { holder, ability: syrup.name, stages: { [syrup.mechanic.stat]: -1 } };
        }
    }
    return undefined;
}

/*
 * Answers to a stat change (#6486, part 12): pmd-ability-effects.ts, "Answers
 * to a stat change". Each reads what LANDED in the stage path
 * (`CombatResolver.applyStageSteps`); none reads the RNG.
 */

/** One stat rise an ability makes, in main-series stages, for the stage path. */
export interface AbilityStatAnswer {
    ability: string;
    stages: Partial<Record<'atk' | 'spa', number>>;
}

/**
 * Defiant, Competitive: the rises `target` makes because `dropped` of its
 * stats were lowered by `source`, a foe (a body on the other side). None
 * for a drop of its own making, a teammate's, or no drop at all.
 */
export function abilityDropAnswers(
    target: DungeonEntity,
    source: DungeonEntity | undefined,
    dropped: number,
): AbilityStatAnswer[] {
    if (dropped <= 0 || !source || source.id === target.id || isEnemy(source) === isEnemy(target)) return [];
    if ((target.stats?.hp ?? 0) <= 0) return [];
    const out: AbilityStatAnswer[] = [];
    for (const { name, mechanic } of mechanicsOf(target)) {
        if (mechanic.kind === 'dropAnswer') out.push({ ability: name, stages: { [mechanic.stat]: mechanic.stages * dropped } });
    }
    return out;
}

/**
 * Opportunist: the bodies among `bodies` that copy a stat raise `raised`
 * just got: its foes (the other side) within their row's reach
 * (Chebyshev), standing, and no decoy. The caller keeps to the holders it
 * owns and to a solo floor.
 */
export function abilityRaiseCopiers(raised: DungeonEntity, bodies: readonly DungeonEntity[]): TeamAbility[] {
    const out: TeamAbility[] = [];
    for (const holder of bodies) {
        if (holder.id === raised.id || holder.isDecoy || (holder.stats?.hp ?? 0) <= 0) continue;
        if (isEnemy(holder) === isEnemy(raised)) continue;
        const copier = held(holder, 'copyFoeRaise');
        if (copier && chebyshev(holder.position, raised.position) <= copier.mechanic.radius) {
            out.push({ holder, ability: copier.name });
        }
    }
    return out;
}

/**
 * Guard Dog: the ability that keeps another Pokémon's move (Roar,
 * Whirlwind, Dragon Tail, Circle Throw, Fling) from moving `entity` off
 * its tile, or undefined. A warp trap, an item and its own moves are not
 * held (`abilityResistsWarp` is Suction Cups', which holds them all).
 */
export function abilityHoldsAgainstMoves(entity: DungeonEntity): string | undefined {
    return held(entity, 'moveAnchor')?.name;
}

/*
 * Charge, copying and partners (#6486, part 21): pmd-ability-effects.ts,
 * "Charge, copying and partners". Wind Power and Electromorphosis are
 * defender reactions, in `reactToHit`; none of these reads the RNG.
 */

/** Is `moveName` a dance (the dex's `dance` flag), the moves Dancer copies? */
export function isDanceMove(moveName: string | undefined): boolean {
    return !!moveName && !!dexFlags({ name: moveName })?.['dance'];
}

/**
 * Dancer: the bodies among `bodies` that copy the dance `user` just used:
 * standing, no decoy, not `user`, within their row's reach (Chebyshev),
 * either side, in `bodies`' order. The caller keeps to the holders it owns,
 * to a solo floor, to once a turn, and to a dance that was not itself
 * copied (or called).
 */
export function abilityDanceCopiers(user: DungeonEntity, bodies: readonly DungeonEntity[]): TeamAbility[] {
    const out: TeamAbility[] = [];
    for (const holder of bodies) {
        if (holder.id === user.id || holder.isDecoy || (holder.stats?.hp ?? 0) <= 0) continue;
        const dancer = held(holder, 'copyDance');
        if (dancer && chebyshev(holder.position, user.position) <= dancer.mechanic.radius) {
            out.push({ holder, ability: dancer.name });
        }
    }
    return out;
}

/**
 * Commander: the holder among `bodies` that commands `partner` (a body of
 * its row's `partner` species on the holder's side, in the team abilities'
 * reach, `teammatesNear`), with the stages it gives, or undefined. One
 * command however many holders stand near.
 */
export function abilityCommandedPartner(
    partner: DungeonEntity,
    bodies: readonly DungeonEntity[],
): (TeamAbility & { stages: Partial<Record<HitStat, number>> }) | undefined {
    if ((partner.stats?.hp ?? 0) <= 0 || partner.isDecoy) return undefined;
    for (const holder of teammatesNear(partner, bodies)) {
        for (const { name, mechanic } of mechanicsOf(holder)) {
            if (mechanic.kind === 'partnerStatRise' && mechanic.partner === partner.speciesName) {
                return { holder, ability: name, stages: mechanic.stages };
            }
        }
    }
    return undefined;
}

/** When the turn engine asks a `formeChange` ability for its forme (`abilityFormeAt`). */
export type FormeAbilityMoment = 'turnEnd' | 'floorEntry' | 'leavingFloor';

/** A forme an ability switches its holder to: which ability, and the forme species. */
export interface AbilityFormeChange {
    ability: string;
    forme: string;
    /** Hunger Switch's flip, which prints no line and is not told to the party as one. */
    quiet: boolean;
}

/** True when `entity` is in the alternate forme of `ability`'s pair. */
function inAlternateForme(entity: DungeonEntity, ability: string): boolean {
    const pair = abilityFormePair(ability, entity.speciesName);
    const forme = entity.formeSpecies;
    return !!pair && forme !== undefined && forme.toLowerCase() === pair.alternate.species.toLowerCase();
}

/**
 * Formes that change mid-floor (#6486, part 18): the forme this body's
 * ability switches it to at `moment`, or null when it stays as it is.
 * `turnEnd` (the end of each of its turns): Schooling and Shields Down
 * read its HP against their share (`hpAbove`), Power Construct too, one way
 * (`hpAtOrBelow`), and Hunger Switch flips. `floorEntry` (a floor begins with
 * it there): the HP readings again, Power Construct's both ways, and Tera
 * Shift. `leavingFloor` (the stairs, a pitfall, a leader stepping
 * down): Zero to Hero. Only a body of the pair's species, standing, ever
 * changes (`abilityFormeTarget`). Reads no RNG.
 */
export function abilityFormeAt(entity: DungeonEntity, moment: FormeAbilityMoment): AbilityFormeChange | null {
    if (!entity.stats || entity.stats.hp <= 0) return null;
    for (const { name, mechanic } of mechanicsOf(entity)) {
        if (mechanic.kind !== 'formeChange') continue;
        let alternate: boolean | null = null;
        switch (mechanic.when) {
            case 'hpAbove':
                if (moment === 'turnEnd' || moment === 'floorEntry') {
                    alternate = entity.stats.hp > entity.stats.maxHp * (mechanic.fraction ?? 0);
                }
                break;
            case 'hpAtOrBelow': {
                const low = entity.stats.hp <= entity.stats.maxHp * (mechanic.fraction ?? 0);
                // For the floor: only a new one takes it back.
                if (moment === 'floorEntry' || (moment === 'turnEnd' && low)) alternate = low;
                break;
            }
            case 'eachTurn':
                if (moment === 'turnEnd') alternate = !inAlternateForme(entity, name);
                break;
            case 'floorEntry':
            case 'leavingFloor':
                if (moment === mechanic.when) alternate = true;
                break;
            default:
                break;
        }
        if (alternate === null) continue;
        const forme = abilityFormeTarget(
            { species: entity.speciesName, formeSpecies: entity.formeSpecies },
            name,
            alternate,
        );
        if (forme !== null) return { ability: name, forme, quiet: mechanic.when === 'eachTurn' };
    }
    return null;
}

/**
 * Stance Change (#6486, part 18): the forme this body takes just before a
 * use: the base before the ability's `baseMove` (King's Shield), the other
 * forme before a damaging move or the regular attack (`damaging`), or null
 * when it stays as it is. `moveName` is absent for the regular attack.
 * Reads no RNG.
 */
export function abilityStanceForme(
    entity: DungeonEntity,
    moveName: string | undefined,
    damaging: boolean,
): AbilityFormeChange | null {
    if (!entity.stats || entity.stats.hp <= 0) return null;
    const id = (name: string): string => name.toLowerCase().replace(/[^a-z0-9]/g, '');
    for (const { name, mechanic } of mechanicsOf(entity)) {
        if (mechanic.kind !== 'formeChange' || mechanic.when !== 'stance') continue;
        const toBase = moveName !== undefined && !!mechanic.baseMove && id(moveName) === id(mechanic.baseMove);
        if (!toBase && !damaging) continue;
        const forme = abilityFormeTarget(
            { species: entity.speciesName, formeSpecies: entity.formeSpecies },
            name,
            !toBase,
        );
        if (forme !== null) return { ability: name, forme, quiet: false };
    }
    return null;
}

/*
 * One-hit shields and disguises (#6486, part 19): Disguise, Ice Face and
 * Gulp Missile here; Illusion's guise is `illusion.ts`'s
 * (pmd-ability-effects.ts, "One-hit shields and disguises").
 */

/** A name reduced the dex's way: 'Mimikyu-Busted' → 'mimikyubusted'. */
function nameId(name: string | undefined): string {
    return (name ?? '').toLowerCase().replace(/[^a-z0-9]/g, '');
}

/**
 * True when `entity` is of the species `ability`'s forme pair belongs to:
 * a Mimikyu's Disguise, an Eiscue's Ice Face, a Cramorant's Gulp Missile.
 * The main series gives these to their one species only, and a body that
 * is not it has nothing to bust, melt or catch with.
 */
function ofPairSpecies(entity: DungeonEntity, ability: string): boolean {
    const pair = abilityFormePair(ability);
    return !!pair && nameId(pair.base.species) === nameId(entity.speciesName);
}

/** A shield that took a hit in its holder's place (`abilityShieldsHit`). */
export interface AbilityShield {
    ability: string;
    /** HP the holder loses in the hit's place (Disguise's eighth; 0 for Ice Face). */
    chip: number;
    /** The forme the holder takes once the shield is spent. */
    brokenForme: string;
}

/**
 * True when `entity`'s Disguise or Ice Face is spent on this floor: its
 * stats say so (`EntityStats.shieldBroken`), or it is in the shield's
 * broken forme, which is how a teammate player's body says it on the wire
 * (presence `fm`, the combat sheet's `formeSpecies`).
 */
export function abilityShieldIsBroken(entity: DungeonEntity): boolean {
    if (entity.stats?.shieldBroken) return true;
    const forme = nameId(entity.formeSpecies);
    return (
        forme !== '' &&
        mechanicsOf(entity).some(h => h.mechanic.kind === 'hitShield' && nameId(h.mechanic.brokenForme) === forme)
    );
}

/**
 * Disguise and Ice Face (`hitShield`): the shield that takes this hit in
 * `target`'s place, or null when the hit lands. A hit that would damage the
 * holder, from another Pokémon, while the shield is up; Ice Face only for
 * a physical move or the regular attack (`regular`). Mold Breaker never
 * gets here: the target's abilities are off for its strike. Reads no RNG.
 */
export function abilityShieldsHit(
    target: DungeonEntity,
    attacker: DungeonEntity,
    move: Pick<PMDMove, 'category'> | null,
    regular: boolean,
): AbilityShield | null {
    if (target === attacker || target.id === attacker.id || target.stats.hp <= 0) return null;
    if (abilityShieldIsBroken(target)) return null;
    for (const { name, mechanic } of mechanicsOf(target)) {
        if (mechanic.kind !== 'hitShield' || !ofPairSpecies(target, name)) continue;
        if (mechanic.on === 'physical' && !regular && move?.category !== 'Physical') continue;
        const chip = mechanic.chipFraction ? Math.max(1, Math.floor(target.stats.maxHp * mechanic.chipFraction)) : 0;
        return { ability: name, chip, brokenForme: mechanic.brokenForme };
    }
    return null;
}

/**
 * Ice Face in hail (`hitShield`'s `restoredIn`): the ability whose spent
 * shield comes back under `weather` at the end of the holder's turn, and
 * the forme it goes back to, or null. Reads no RNG.
 */
export function abilityShieldRestores(
    entity: DungeonEntity,
    weather: string | null | undefined,
): { ability: string; forme: string } | null {
    if (!weather || entity.stats.hp <= 0 || !abilityShieldIsBroken(entity)) return null;
    for (const { name, mechanic } of mechanicsOf(entity)) {
        if (mechanic.kind !== 'hitShield' || mechanic.restoredIn !== weather || !ofPairSpecies(entity, name)) continue;
        const pair = abilityFormePair(name);
        if (pair) return { ability: name, forme: pair.base.species };
    }
    return null;
}

/**
 * Gulp Missile (`gulpMissile`): what `entity` catches by using `moveName`
 * (Surf, Dive), as the forme species it shows the catch in, or null: not a
 * holder of the pair's species, down, or with a catch in its mouth already.
 * The Gulping Form while its HP is above the mechanic's share, the Gorging
 * Form at it or below. Reads no RNG.
 */
export function abilityGulpCatch(
    entity: DungeonEntity,
    moveName: string | undefined,
): { ability: string; forme: string; high: boolean } | null {
    if (!moveName || entity.stats.hp <= 0 || entity.stats.gulpMissile) return null;
    for (const { name, mechanic } of mechanicsOf(entity)) {
        if (mechanic.kind !== 'gulpMissile' || !ofPairSpecies(entity, name)) continue;
        if (!mechanic.moves.some(move => nameId(move) === nameId(moveName))) continue;
        const high = entity.stats.hp > entity.stats.maxHp * mechanic.gorgingAtOrBelow;
        return { ability: name, forme: high ? mechanic.catches.high : mechanic.catches.low, high };
    }
    return null;
}

/**
 * The forme species an ability's state puts `entity` in, read off its
 * stats (#6486, part 19): a spent Disguise or Ice Face's broken forme, a
 * Gulp Missile catch's forme, else the pair's base. Null for a body none of
 * these abilities is the pair of. What a team body is re-formed to on a
 * new floor and after a hit the floor host resolved
 * (`applyAbilityFormeAfter`).
 */
export function abilityStateForme(entity: DungeonEntity): string | null {
    for (const { name, mechanic } of mechanicsOf(entity)) {
        if ((mechanic.kind !== 'hitShield' && mechanic.kind !== 'gulpMissile') || !ofPairSpecies(entity, name)) continue;
        const pair = abilityFormePair(name);
        if (!pair) continue;
        if (mechanic.kind === 'hitShield') return entity.stats.shieldBroken ? mechanic.brokenForme : pair.base.species;
        return entity.stats.gulpMissile ?? pair.base.species;
    }
    return null;
}

/**
 * A forme the floor host says a hit left `entity`'s ability in
 * (`ReplicatedHit.formeAfter`), written into the body's own state: a
 * shield's broken forme spends the shield, the base forme of a Gulp
 * Missile holder empties its mouth. True when `forme` is one of the shield
 * or catch formes of this body's abilities. Reads no RNG.
 */
export function applyAbilityFormeAfter(entity: DungeonEntity, forme: string): boolean {
    for (const { name, mechanic } of mechanicsOf(entity)) {
        if (!ofPairSpecies(entity, name)) continue;
        if (mechanic.kind === 'hitShield' && nameId(mechanic.brokenForme) === nameId(forme)) {
            entity.stats.shieldBroken = true;
            return true;
        }
        if (mechanic.kind === 'gulpMissile') {
            const pair = abilityFormePair(name);
            if (pair && nameId(pair.base.species) === nameId(forme)) {
                entity.stats.gulpMissile = undefined;
                return true;
            }
        }
    }
    return false;
}
