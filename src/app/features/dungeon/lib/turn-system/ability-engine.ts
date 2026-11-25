import type { DungeonEntity } from './entity-types';
import type { StatusType } from '../../../../shared/types/status';
import type { AddMessage } from '../../../../shared/lib/log-line/log-line';
import type { PMDAbilityMechanic, PMDMove } from '../../../../shared/lib/pokemon-data';
import { getPMDAbilityMechanic } from '../../../../shared/lib/pokemon-data';
import { PMD_NEUTRAL } from '../../../../shared/lib/pokemon-data/pmd-type-effectiveness';
import { BALANCE } from '../../../../shared/config/balance.config';
import { raiseTravelSpeedBase } from './travel-speed';
import type { TypeName } from '@pkmn/data';
import { who } from './log-ref';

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

/** The ability name that produced a mechanic, for player-facing messages. */
function abilityOf(entity: DungeonEntity): string | undefined {
    return entity.stats.ability ?? undefined;
}

/**
 * The mechanic this body's ability gives it right now: none under Gastro
 * Acid (dungeon moves 2/2, EoS: "loses the benefit of its ability"). Every
 * rule in this file reads its ability through here. Read off the status
 * list directly, because status-engine imports this file.
 */
function mechanicOf(entity: DungeonEntity): PMDAbilityMechanic | undefined {
    if (entity.statuses?.some(status => status.type === 'gastroAcid')) return undefined;
    return getPMDAbilityMechanic(entity.stats.ability);
}

/** The ability's name while it works, or undefined under Gastro Acid. */
export function activeAbility(entity: DungeonEntity): string | undefined {
    if (entity.statuses?.some(status => status.type === 'gastroAcid')) return undefined;
    return entity.stats.ability ?? undefined;
}

/**
 * True when `entity`'s ability makes it immune to `status`. Called from the
 * StatusEngine chokepoint so the immunity holds for EVERY source — moves,
 * move secondaries, contact abilities, traps, orbs (Limber, Immunity, Insomnia,
 * Own Tempo, Inner Focus, Water Veil, Magma Armor, Vital Spirit).
 */
export function abilityBlocksStatus(entity: DungeonEntity, status: StatusType): boolean {
    const mechanic = mechanicOf(entity);
    return mechanic?.kind === 'statusImmunity' && mechanic.statuses.includes(status);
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
    /** Flash Fire / Lightning Rod / Storm Drain: +N mainline Sp. Atk stages. */
    boostSpaStages: number;
}

/**
 * If `defender` absorbs `moveType` (Volt/Water Absorb, Flash Fire, Lightning
 * Rod, Storm Drain), returns how; otherwise undefined. Levitate's Ground
 * immunity is handled by terrain-traversal, not here.
 */
export function abilityAbsorbs(
    defender: DungeonEntity,
    moveType: TypeName | undefined,
): AbilityAbsorb | undefined {
    const mechanic = mechanicOf(defender);
    if (mechanic?.kind !== 'typeAbsorb' || moveType == null || mechanic.moveType !== moveType) {
        return undefined;
    }
    return { heal: !!mechanic.heal, boostSpaStages: mechanic.boostStages ?? 0 };
}

/** Battle Armor / Shell Armor — the holder can never be crit. */
/**
 * Whether the holder's ability blocks an OPPONENT-inflicted drop of this
 * stage key (Clear Body / White Smoke: all; Hyper Cutter: atk only;
 * Keen Eye: accuracy only). Self-inflicted drops (Overheat) never blocked.
 */
export function abilityBlocksStatDrop(entity: DungeonEntity, stageKey: string): boolean {
    const mechanic = mechanicOf(entity);
    if (mechanic?.kind !== 'statDropImmunity') return false;
    if (!mechanic.only) return true;
    return mechanic.only === stageKey;
}

export function abilityBlocksCrit(defender: DungeonEntity): boolean {
    return mechanicOf(defender)?.kind === 'critImmunity';
}

/** Sturdy — survive an otherwise-lethal hit with 1 HP when at full HP. */
export function abilitySurvivesOHKO(defender: DungeonEntity): boolean {
    return mechanicOf(defender)?.kind === 'surviveOHKO';
}

/** Shed Skin — end-of-turn chance (0 when not held) to clear all statuses. */
export function abilityEndTurnCureChance(entity: DungeonEntity): number {
    const mechanic = mechanicOf(entity);
    return mechanic?.kind === 'endTurnCure' ? mechanic.chance : 0;
}

/** Speed Boost — turns between +1 travel-speed gains (0 when not held). */
export function abilitySpeedBoostInterval(entity: DungeonEntity): number {
    const mechanic = mechanicOf(entity);
    return mechanic?.kind === 'speedBoost' ? mechanic.everyTurns : 0;
}

/** Compound Eyes — permanent accuracy stage bonus (0 when not held). */
export function abilityAccuracyStageBonus(attacker: DungeonEntity): number {
    const mechanic = mechanicOf(attacker);
    return mechanic?.kind === 'accuracyBoost' ? mechanic.stages : 0;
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
    const mechanic = mechanicOf(defender);
    if (mechanic?.kind === 'weatherEvasion') {
        return weather === mechanic.weather ? mechanic.stages : 0;
    }
    if (mechanic?.kind === 'confusedEvasion') return confused ? mechanic.stages : 0;
    return 0;
}

/**
 * Super Luck — additive crit-rate bonus on the holder's OWN attacks. The
 * caller still draws exactly one crit roll and only shifts the threshold
 * (the same discipline `iqCritBonus` keeps), so a holder-less attacker leaves
 * the seeded stream untouched.
 */
export function abilityCritBonus(attacker: DungeonEntity): number {
    const mechanic = mechanicOf(attacker);
    return mechanic?.kind === 'critBoost' ? mechanic.bonus : 0;
}

/** Anger Point — being crit slams the holder's Attack and Sp. Atk to max stage. */
export function abilityMaxesOffenseOnCrit(defender: DungeonEntity): boolean {
    return mechanicOf(defender)?.kind === 'critMaxOffense';
}

/** Rock Head — the holder's own recoil moves cost it nothing. */
export function abilityIgnoresRecoil(attacker: DungeonEntity): boolean {
    return mechanicOf(attacker)?.kind === 'noRecoil';
}

/** Liquid Ooze — draining the holder hurts the drainer by the same amount. */
export function abilityReversesDrain(defender: DungeonEntity): boolean {
    return mechanicOf(defender)?.kind === 'reverseDrain';
}

/** Shield Dust — a damaging move's additional effects never land on the holder. */
export function abilityBlocksSecondaries(defender: DungeonEntity): boolean {
    return mechanicOf(defender)?.kind === 'secondaryImmunity';
}

/**
 * Serene Grace — multiplier on the ATTACKER's own secondary-effect chances.
 * 1 when not held, and the caller must draw its roll either way: the scalar
 * moves the threshold, never the number of draws.
 */
export function abilitySecondaryChanceScalar(attacker: DungeonEntity): number {
    const mechanic = mechanicOf(attacker);
    return mechanic?.kind === 'secondaryChanceScalar' ? mechanic.scalar : 1;
}

/** Simple — every stat-stage change on the holder is multiplied (1 otherwise). */
export function abilityStatChangeScalar(target: DungeonEntity): number {
    const mechanic = mechanicOf(target);
    return mechanic?.kind === 'statChangeScalar' ? mechanic.scalar : 1;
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
    if (mechanicOf(defender)?.kind !== 'superEffectiveOnly') return false;
    return !typeless && typeEffectiveness <= PMD_NEUTRAL;
}

/**
 * Soundproof — a move carrying this dex flag cannot touch the holder. Typed
 * against the dex's own `MoveFlags` shape (a struct of optional 1s, not an
 * index signature), so a flag name that leaves @pkmn is a compile error here
 * rather than an ability that silently stops firing.
 */
export function abilityBlocksMoveFlag(
    defender: DungeonEntity,
    flags: Partial<Record<'sound', unknown>> | undefined,
): boolean {
    const mechanic = mechanicOf(defender);
    if (mechanic?.kind !== 'moveFlagImmunity') return false;
    return !!flags?.[mechanic.flag];
}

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
    const mechanic = mechanicOf(entity);
    if (mechanic?.kind === 'sleepDurationScalar') {
        if (status !== 'sleep' && status !== 'yawn') return rolled;
        return rolled > 0 ? Math.max(1, Math.round(rolled * mechanic.scalar)) : rolled;
    }
    if (mechanic?.kind === 'statusDurationCap') {
        // -1 (untimed) becomes the cap, which is the whole point of the text.
        return rolled > 0 ? Math.min(rolled, mechanic.turns) : mechanic.turns;
    }
    return rolled;
}

/** Hydration — every affliction clears at end of turn while its weather holds. */
export function abilityCuresInWeather(
    entity: DungeonEntity,
    weather: string | null | undefined,
): boolean {
    const mechanic = mechanicOf(entity);
    return mechanic?.kind === 'weatherCure' && weather === mechanic.weather;
}

/** Steadfast — cringing raises the holder's movement speed a level. */
export function abilityBoostsSpeedOnCringe(entity: DungeonEntity): boolean {
    return mechanicOf(entity)?.kind === 'cringeSpeedBoost';
}

/**
 * Unburden — the holder just lost its held item, so it moves faster. Returns
 * true when the speed actually rose (already at the cap = no message to
 * print). Call this from wherever an item leaves a Pokémon's hands; there is
 * exactly one such place today, and this is the seam a second one shares
 * rather than re-deriving the rule.
 */
export function applyUnburdenOnItemLoss(entity: DungeonEntity): boolean {
    if (mechanicOf(entity)?.kind !== 'unburdenSpeed') return false;
    // Permanent: it lasts as long as the hands stay empty, which is the floor.
    return raiseTravelSpeedBase(entity.stats, BALANCE.abilities.speedLevelsPerBoost) !== 0;
}

/** Rain Dish — scalar on the holder's natural-regen INTERVAL (1 = unchanged). */
export function abilityRegenIntervalScalar(
    entity: DungeonEntity,
    weather: string | null | undefined,
): number {
    const mechanic = mechanicOf(entity);
    if (mechanic?.kind !== 'weatherRegen') return 1;
    return weather === mechanic.weather ? mechanic.intervalScalar : 1;
}

/** Chlorophyll / Swift Swim — the holder's attack repeats once, free, in its weather. */
export function abilityDoubleStrikes(
    attacker: DungeonEntity,
    weather: string | null | undefined,
): boolean {
    const mechanic = mechanicOf(attacker);
    return mechanic?.kind === 'weatherDoubleStrike' && weather === mechanic.weather;
}

/** Pressure — extra PP the ATTACKER pays for striking this defender (0 otherwise). */
export function abilityExtraPpCost(defender: DungeonEntity): number {
    const mechanic = mechanicOf(defender);
    return mechanic?.kind === 'extraPpCost' ? mechanic.extra : 0;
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
    return entity.stats ? mechanicOf(entity)?.kind === 'warpImmunity' : false;
}

/** Sticky Hold — the holder never has its held item shaken loose. */
export function abilityAnchorsItem(entity: DungeonEntity): boolean {
    return mechanicOf(entity)?.kind === 'itemAnchor';
}

/** Truant — casting a move leaves the holder unable to act next turn. */
export function abilityPausesAfterMove(entity: DungeonEntity): boolean {
    return mechanicOf(entity)?.kind === 'pauseAfterMove';
}

/** Pickup — an empty-handed holder finds a floor item on entry. */
export function abilityPicksUpOnFloorEntry(entity: DungeonEntity): boolean {
    return mechanicOf(entity)?.kind === 'floorEntryPickup';
}

/** Bad Dreams — what it does to sleepers, or undefined when not held. */
export function abilitySleepAura(
    entity: DungeonEntity,
): { damage: number; radius: number } | undefined {
    const mechanic = mechanicOf(entity);
    if (mechanic?.kind !== 'sleepAura') return undefined;
    return { damage: mechanic.damage, radius: mechanic.radius };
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
    const partner = PLUS_MINUS_PARTNER[activeAbility(attacker) ?? ''];
    if (!partner) return 1;
    const paired = companions.some(
        c => c.id !== attacker.id && c.stats.hp > 0 && activeAbility(c) === partner,
    );
    return paired ? BALANCE.abilities.plusMinusSpecialScalar : 1;
}

/** Damp — no explosion may resolve while any of these entities holds it. */
export function abilitySuppressesExplosions(
    entities: readonly (DungeonEntity | undefined)[],
): DungeonEntity | undefined {
    return entities.find(
        e =>
            e &&
            e.stats.hp > 0 &&
            mechanicOf(e)?.kind === 'suppressExplosions',
    );
}

/** Raw weather a weather-setter ability imposes; 'clear' suppresses weather. */
export type FloorWeatherSet = 'rain' | 'sun' | 'sandstorm' | 'hail' | 'clear';

/**
 * Floor weather forced by a present Pokémon's ability (Drizzle/Drought/Sand
 * Stream = weather; Air Lock/Cloud Nine = 'clear' suppression). Deterministic —
 * no RNG — so it can override the seeded floor roll without perturbing the
 * shared stream. `entities` is checked in priority order (pass the leader
 * first); the first weather-setter wins.
 */
export function resolveFloorWeatherSetter(
    entities: (DungeonEntity | undefined)[],
): FloorWeatherSet | undefined {
    for (const entity of entities) {
        if (!entity) continue;
        const mechanic = mechanicOf(entity);
        if (mechanic?.kind === 'weatherSetter') return mechanic.weather;
    }
    return undefined;
}

/** Injected effects the on-hit reactions need — keeps this module combat-free. */
export interface AbilityHitHooks {
    /** Seeded, host-authoritative gameplay RNG (same stream as crit/secondaries). */
    rng(): number;
    /**
     * Apply a status to an entity through the immunity-aware StatusEngine
     * path. `source` is who inflicted it — threaded because Cute Charm's
     * infatuation is refused unless it knows whose charm it was (and that
     * the two genders differ).
     */
    applyStatus(entity: DungeonEntity, status: StatusType, source?: DungeonEntity): boolean;
    /** Deal recoil HP to an entity (Rough Skin); caller owns the faint sweep. */
    dealRecoil(entity: DungeonEntity, amount: number): void;
    /** Queue a combat-log line (a `dungeon.log.*` key + params). */
    addMessage: AddMessage;
}

/**
 * Resolve the DEFENDER's on-being-hit ability reactions after a damaging hit
 * landed and the defender survived (Static/Poison Point/Flame Body contact
 * status, Effect Spore's random status, Rough Skin recoil). The reaction lands
 * on the ATTACKER.
 *
 * @param damageDealt post-tuning damage the defender actually took (Rough Skin scales off it).
 */
export function resolveDefenderOnHit(
    attacker: DungeonEntity,
    defender: DungeonEntity,
    move: PMDMove | null,
    damageDealt: number,
    hooks: AbilityHitHooks,
): void {
    if (attacker.stats.hp <= 0 || attacker.id === defender.id || damageDealt <= 0) return;
    const mechanic = mechanicOf(defender);
    if (!mechanic) return;
    const ability = abilityOf(defender) ?? '';

    switch (mechanic.kind) {
        case 'contactStatus':
            // Any damaging hit by another Pokémon, physical or special, as
            // Static's and Flame Body's lines say — EXCEPT a `physicalOnly`
            // row (Cute Charm, whose line says "physical hit"). The category test comes
            // FIRST so a special hit against a Cute Charm holder draws no RNG
            // and the seeded stream stays where the golden left it.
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
            if (move?.category === 'Physical' && hooks.rng() < mechanic.chance) {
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
            // Rough Skin: attacker loses a fraction of the damage it dealt.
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
            const types = attacker.stats.types;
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
        default:
            break;
    }
}
