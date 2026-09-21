import type { DungeonEntity, StatusType } from './entity-types';
import type { AddMessage } from './log-line';
import type { PMDMove } from '../../pokemon-data';
import { getPMDAbilityMechanic } from '../../pokemon-data';
import type { TypeName } from '@pkmn/data';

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
 * True when `entity`'s ability makes it immune to `status`. Called from the
 * StatusEngine chokepoint so the immunity holds for EVERY source — moves,
 * move secondaries, contact abilities, traps, orbs (Limber, Immunity, Insomnia,
 * Own Tempo, Inner Focus, Water Veil, Magma Armor, Vital Spirit).
 */
export function abilityBlocksStatus(entity: DungeonEntity, status: StatusType): boolean {
    const mechanic = getPMDAbilityMechanic(entity.stats.ability);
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
    const mechanic = getPMDAbilityMechanic(defender.stats.ability);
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
    const mechanic = getPMDAbilityMechanic(entity.stats.ability);
    if (mechanic?.kind !== 'statDropImmunity') return false;
    if (!mechanic.only) return true;
    return mechanic.only === stageKey;
}

export function abilityBlocksCrit(defender: DungeonEntity): boolean {
    return getPMDAbilityMechanic(defender.stats.ability)?.kind === 'critImmunity';
}

/** Sturdy — survive an otherwise-lethal hit with 1 HP when at full HP. */
export function abilitySurvivesOHKO(defender: DungeonEntity): boolean {
    return getPMDAbilityMechanic(defender.stats.ability)?.kind === 'surviveOHKO';
}

/** Shed Skin — end-of-turn chance (0 when not held) to clear all statuses. */
export function abilityEndTurnCureChance(entity: DungeonEntity): number {
    const mechanic = getPMDAbilityMechanic(entity.stats.ability);
    return mechanic?.kind === 'endTurnCure' ? mechanic.chance : 0;
}

/** Speed Boost — turns between +1 travel-speed gains (0 when not held). */
export function abilitySpeedBoostInterval(entity: DungeonEntity): number {
    const mechanic = getPMDAbilityMechanic(entity.stats.ability);
    return mechanic?.kind === 'speedBoost' ? mechanic.everyTurns : 0;
}

/** Compound Eyes — permanent accuracy stage bonus (0 when not held). */
export function abilityAccuracyStageBonus(attacker: DungeonEntity): number {
    const mechanic = getPMDAbilityMechanic(attacker.stats.ability);
    return mechanic?.kind === 'accuracyBoost' ? mechanic.stages : 0;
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
        const mechanic = getPMDAbilityMechanic(entity.stats.ability);
        if (mechanic?.kind === 'weatherSetter') return mechanic.weather;
    }
    return undefined;
}

/** Injected effects the on-hit reactions need — keeps this module combat-free. */
export interface AbilityHitHooks {
    /** Seeded, host-authoritative gameplay RNG (same stream as crit/secondaries). */
    rng(): number;
    /** Apply a status to an entity through the immunity-aware StatusEngine path. */
    applyStatus(entity: DungeonEntity, status: StatusType): boolean;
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
    const mechanic = getPMDAbilityMechanic(defender.stats.ability);
    if (!mechanic) return;
    const ability = abilityOf(defender) ?? '';

    switch (mechanic.kind) {
        case 'contactStatus':
            // PMD text: "whenever another Pokémon attacks the wielder" — any
            // damaging hit, not just physical.
            if (hooks.rng() < mechanic.chance && hooks.applyStatus(attacker, mechanic.status)) {
                hooks.addMessage('dungeon.log.ability.affected', {
                    name: attacker.speciesName,
                    source: defender.speciesName,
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
                        name: attacker.speciesName,
                        source: defender.speciesName,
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
                name: attacker.speciesName,
                source: defender.speciesName,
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
                    name: attacker.speciesName,
                    source: defender.speciesName,
                    ability,
                });
            }
            break;
        }
        default:
            break;
    }
}
