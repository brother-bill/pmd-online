import { getMoveMechanics, guardExplosion, type MoveExplosion } from '../../../../shared/lib/pokemon-data';
import { logLine, type LogLine, type LogParams } from '../../../../shared/lib/log-line/log-line';
import { exclusiveExplosionGuard } from '../exclusive/exclusive-mechanics';
import { abilityNamed, abilitySuppressesExplosions } from './ability-engine';
import type { DungeonEntity, TurnEngineContext } from './entity-types';
import { who } from './log-ref';
import { blastWalls } from './wall-dig';

/**
 * An explosion's rules beside its damage (Explosion, Self-Destruct, Misty
 * Explosion; doc 83 §3.16, EoS's `TryExplosion`). The damage, and the
 * user's own share of it, are `CombatResolver`'s; this file holds what the
 * combat resolver and the AI must both read the same way:
 *
 * - **What stops one outright**: Damp on any Pokémon on the floor, then
 *   rain. The resolver prints the line and touches nobody, the user
 *   included; the AI never picks an explosion that would be stopped
 *   (`explosionFizzles`), which is what left a wild Pokémon casting one
 *   into the rain turn after turn.
 * - **What the blast does to the floor**: every ground item in its square
 *   is destroyed, then every breakable wall in it breaks
 *   (`blastFloor`). Both go through the floor's one shared path (the
 *   `FLOOR_ITEMS_CONSUMED` claim and `breakWallAt`), so a party floor
 *   loses the same items and opens the same walls.
 */

/** Everybody on the floor, both sides: Damp's presence check. */
function everyoneOnFloor(context: TurnEngineContext): DungeonEntity[] {
    const combatants = context.getAllCombatants?.();
    if (combatants) return combatants;
    const leader = context.getTeamLeader?.();
    return [
        ...(leader ? [leader] : []),
        ...(context.getAllAllies?.() ?? []),
        ...(context.getAllEnemies?.() ?? []),
    ];
}

/**
 * What stops an explosion outright, as EoS's `TryExplosion` checks it:
 * Damp on any Pokémon on the floor, then rain. The line to print, or
 * `null` when the blast goes off.
 */
export function explosionStopped(attacker: DungeonEntity, context: TurnEngineContext): LogLine | null {
    const damp = abilitySuppressesExplosions(everyoneOnFloor(context));
    if (damp) {
        return logLine('dungeon.log.ability.prevents-explosions', {
            name: who(damp),
            ability: abilityNamed(damp, 'suppressExplosions'),
        });
    }
    if (context.getWeather?.() === 'rain') {
        return logLine('dungeon.log.combat.rain-stops-explosion', { name: who(attacker) });
    }
    return null;
}

/**
 * Is `moveName` an explosion that Damp or rain would stop here? The AI's
 * refusal: a turn spent on a blast that cannot go off is a wasted turn,
 * which it never chooses.
 */
export function explosionFizzles(entity: DungeonEntity, moveName: string, context: TurnEngineContext): boolean {
    return getMoveMechanics(moveName).explosion !== null && explosionStopped(entity, context) !== null;
}

/** The line of a bag item that shields `body` from an explosion (doc 88 §8 EX-6f), or `null` without one. */
export function blastShieldLine(body: DungeonEntity): LogLine | null {
    const held = exclusiveExplosionGuard(body.stats);
    return held ? logLine('dungeon.log.item.exclusive-explosion', { name: who(body), item: held.name }) : null;
}

/**
 * What `body` takes from a blast of `damage` that no move's formula worked
 * out: an explosion trap's, or Aftermath's. Explorers of Sky asks the same
 * bag items there as on the move (`CalcExplosionDamage`,
 * `CalcAftermathExplosionDamage`). Says so when an item shielded it.
 */
export function shieldedBlast(body: DungeonEntity, damage: number, say: (key: string, params?: LogParams) => void): number {
    const line = blastShieldLine(body);
    if (line) say(line.key, line.params);
    return guardExplosion(damage, exclusiveExplosionGuard(body.stats)?.guard);
}

/**
 * The blast's mark on the floor, once its hits have resolved: the ground
 * items in its square are destroyed (not a shop's stock or a mission's
 * item, `TurnEngine.destroyFloorItemsAround`), then its breakable walls
 * break (`blastWalls`). Items first, so an item buried in a broken wall is
 * dug out onto the new ground, as every teammate's copy of the break has it.
 */
export function blastFloor(user: DungeonEntity, explosion: MoveExplosion, context: TurnEngineContext): void {
    const destroyed = context.destroyFloorItemsAround?.(user.position, explosion.radius) ?? 0;
    if (destroyed > 0) context.addMessage('dungeon.log.combat.blast-destroyed-items');
    blastWalls(user, explosion.radius, context);
}
