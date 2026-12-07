import { BALANCE } from './balance.config';
import { TrapType } from './trap-table';

/**
 * The two trap rules that are BALANCE knobs rather than table rows
 * (owner 2026-12-02): how many times a trap springs before it is spent, and
 * which traps a wild Pokémon's step does not spring.
 *
 * Here, beside the table, rather than in it: `trap-table.ts` is identity and
 * weights with no tuning numbers, and both the turn engine and the party's
 * floor reducer (`features/multiplayer/lib/floor-state.ts`) have to give the
 * same answer from the same number, or two clients disagree about whether a
 * trap is still on the floor.
 */

/**
 * How many times a trap of this type springs before it is spent, or
 * `undefined` for a trap that stays armed for the whole floor (every trap
 * but the Summon Trap today). A limit of 0 or less reads as no limit.
 */
export function trapUseLimit(trapType: string): number | undefined {
    if (trapType !== TrapType.Summon) return undefined;
    const uses = Math.floor(BALANCE.trapSummonUses);
    return uses > 0 ? uses : undefined;
}

/**
 * Does a wild Pokémon's step spring this trap? Each of the three traps that
 * call more Pokémon has its own BALANCE flag (`trapSummonEnemiesSpring` and
 * its two siblings); every other trap reads `trapEnemiesSpring`. All four
 * ship `false`: in Explorers of Sky a floor's traps belong to the wild side,
 * and a trap does nothing to a Pokémon of its own team (`TryTriggerTrap`,
 * pmdsky-debug overlay29), so only the player's side ever sets one off.
 */
export function enemySpringsTrap(trapType: string): boolean {
    switch (trapType) {
        case TrapType.Summon:
            return BALANCE.trapSummonEnemiesSpring;
        case TrapType.Pokemon:
            return BALANCE.trapPokemonEnemiesSpring;
        case TrapType.Trigger:
            return BALANCE.trapTriggerEnemiesSpring;
        default:
            return BALANCE.trapEnemiesSpring;
    }
}
