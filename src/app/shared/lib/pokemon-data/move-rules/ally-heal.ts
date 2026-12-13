import { BALANCE } from '../../../config/balance.config';
import { resolveLayers, type MoveRuleInput, type Resolved } from './move-rule';

/**
 * A damaging move that HEALS a teammate it reaches instead of hurting it:
 * the share of the teammate's max HP it gives back, `null` for every other
 * move. Pollen Puff, the main series since generation 7 (no Mystery Dungeon
 * game has it): its line stops at the first Pokémon on either side
 * (`RangeResolver.findTargetsInRange`), a foe takes the hit and a teammate
 * the heal (`CombatResolver`, before the accuracy roll). Discord
 * 2026-12-09, owner approved 2026-12-10.
 *
 * Not one of doc 83's categories, as `teammate-swap.ts` is not: the move's
 * target stays `enemy` for everything else that reads it (the friendly-fire
 * warning, the AI's collateral check), because it never hurts a teammate.
 */
export const ALLY_HEAL_MOVE_IDS: readonly string[] = ['pollenpuff'];

/** The heal: override, then this file's table (`BALANCE.pollenPuffAllyHealShare`). The dex has no say. */
export function resolveAllyHeal(input: MoveRuleInput): Resolved<number | null> {
    return resolveLayers({
        override: input.mechanics?.allyHeal,
        rule: ALLY_HEAL_MOVE_IDS.includes(input.id) ? BALANCE.pollenPuffAllyHealShare : undefined,
        dex: null,
    });
}
