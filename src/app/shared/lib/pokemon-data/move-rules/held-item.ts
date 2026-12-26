import { resolveLayers, type MoveRuleInput, type Resolved } from './move-rule';
import type { MoveHeldItemEffect } from './mechanics-types';

/**
 * A move that reaches for what its target holds. Not one of doc 83's
 * categories: it moves an item, and the categories classify what a move
 * does to HP, stages and statuses. What may move, and from whom, is the
 * turn system's (`held-item-take.ts`); this file only says which move does
 * which.
 *
 * Explorers of Sky's own, read from the move handlers in pret's
 * decompilation (<https://github.com/pret/pmd-sky>) under pmdsky-debug's
 * names (`symbols/overlay29/move_effects.yml`), keyed by dex id:
 *
 * - `DoMoveDamageStealItem` (Thief, Covet): damage, and then a target left
 *   standing loses its item to a user whose hands are empty. Sticky Hold
 *   and Shield Dust keep it.
 * - `DoMoveKnockOff`: the item flies off and lands past the target. Sticky
 *   Hold keeps it. EoS's deals no damage and fails on empty hands; this
 *   game's keeps the main games' hit, so with nothing held it is only that
 *   hit (owner, 2026-12-25).
 * - `DoMoveDamageEatItem` (Bug Bite, Pluck): damage, and then the user eats
 *   the helpful food the target carries (`TryEatItem`). Sticky Hold keeps
 *   it.
 */
export const EOS_HELD_ITEM_EFFECTS: Readonly<Record<string, MoveHeldItemEffect>> = {
    thief: 'steal',
    covet: 'steal',
    knockoff: 'knock',
    bugbite: 'eat',
    pluck: 'eat',
};

/** What the move does with its target's item: override, then EoS's table. The dex keeps it in a hook, so it has no say. */
export function resolveHeldItemEffect(input: MoveRuleInput): Resolved<MoveHeldItemEffect | null> {
    return resolveLayers<MoveHeldItemEffect | null>({
        override: input.mechanics?.heldItem,
        eos: Object.hasOwn(EOS_HELD_ITEM_EFFECTS, input.id) ? EOS_HELD_ITEM_EFFECTS[input.id] : undefined,
        dex: null,
    });
}
