/**
 * Putting the bag hook's answer on a body (doc 88 §3, EX-1b).
 *
 * Each body records what the bag gave it (`EntityStats.exclusiveGrant`), so
 * the grant is applied as a DIFFERENCE from that record: applying the same
 * grant twice changes nothing, and an item that left the bag comes off by
 * exactly what it gave. The record lives on the stats it changed, so every
 * carry that copies the stats (the stairs, a leader switch, a mega or forme
 * change) copies the record with them, and a body rebuilt from its species
 * starts with neither.
 *
 * - The four combat stats go up as a held item's bonus does
 *   (`TurnEngine.applyHeldStatBonuses`): the stat itself, and the
 *   `combatBonuses` record a floor host reads (`addCombatBonus`).
 * - Max HP: `maxHp` and `hp` go up together (`applyPermanentBoosts`' rule).
 *   A body that is down stays at 0 HP, so a grant never stands anyone up.
 *   Coming off, `hp` is held to the new maximum.
 * - The items whose effect is an ability mechanic (EX-1c, EX-1d, EX-6a,
 *   EX-3a), PP Saver (EX-1d), one of EX-6a's readers or a weather's speed
 *   (EX-3a) are recorded as they are, with nothing to add or take away:
 *   `mechanicsOf` in `ability-engine.ts` reads them off the record
 *   (`exclusiveMechanicsOf`), `iqPpSaver` reads PP Saver
 *   (`exclusivePpSaver`), the screens, the damage layer and the counter
 *   read theirs (`exclusivePiercesScreens`, `exclusiveDamageDealtScalar`,
 *   `exclusiveDamageTakenScalar`, `exclusiveCounter`), and the status engine holds the speed
 *   (`exclusiveWeatherSpeeds`), so it comes off on the body's next speed
 *   tick. A type AI Brooch gave (EX-6g) goes with the item, here.
 */
import { BALANCE } from '../../../../shared/config/balance.config';
import { moveMaxHp } from '../../../../shared/lib/permanent-boosts/boost-limits';
import { addCombatBonus } from '../turn-system/combat-bonus';
import type { EntityStats } from '../turn-system/entity-types';
import { EXCLUSIVE_GRANT_STATS, type ExclusiveGrant } from './exclusive-bag-hook';
import { endTypeShiftWithoutItem } from './exclusive-type-shift';

/**
 * Bring `stats` from the grant it records to `grant`. Returns whether any
 * stat moved.
 */
export function applyExclusiveGrant(stats: EntityStats, grant: ExclusiveGrant): boolean {
    const had = stats.exclusiveGrant ?? {};
    let changed = false;
    const kept: NonNullable<EntityStats['exclusiveGrant']> = {};
    for (const stat of EXCLUSIVE_GRANT_STATS) {
        // Max HP stops at the most a Pokémon has, so the body notes what it
        // was really given, and that much comes off again. One in a forme that
        // is past it keeps the whole amount under the limit (`moveMaxHp`).
        const amount =
            stat === 'maxHp' && !stats.maxHpCut
                ? Math.min(grant.maxHp ?? 0, Math.max(0, BALANCE.boostLimits.maxHp - stats.maxHp + (had.maxHp ?? 0)))
                : (grant[stat] ?? 0);
        if (amount) kept[stat] = amount;
        const delta = amount - (had[stat] ?? 0);
        if (!delta) continue;
        changed = true;
        if (stat === 'maxHp') {
            const moved = moveMaxHp(stats, delta);
            if (moved < 0) stats.hp = Math.min(stats.hp, stats.maxHp);
            else if (stats.hp > 0) stats.hp += moved;
        } else {
            stats[stat] += delta;
            addCombatBonus(stats, stat, delta);
        }
    }
    const mechanics = grant.mechanics ?? [];
    if (mechanics.length > 0) kept.mechanics = mechanics;
    // The same items keep the same array, so the ability engine's cache of
    // what they give (`exclusiveMechanicsOf`) stays good.
    if (!sameExclusiveItems(had.mechanics ?? [], mechanics)) changed = true;
    else if (had.mechanics) kept.mechanics = had.mechanics;
    if (changed) stats.exclusiveGrant = Object.keys(kept).length > 0 ? kept : undefined;
    if (endTypeShiftWithoutItem(stats)) changed = true;
    return changed;
}

/** Whether two lists name the same items in the same order. */
export function sameExclusiveItems(a: readonly string[], b: readonly string[]): boolean {
    return a.length === b.length && a.every((item, i) => item === b[i]);
}
