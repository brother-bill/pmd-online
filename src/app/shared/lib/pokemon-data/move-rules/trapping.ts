import {
    resolveEffectChance,
    type MoveCategoryRule,
    type MoveRuleInput,
    type Resolved,
} from './move-rule';

/**
 * Trapping (doc 83 §3.9): the dex's `partiallytrapped` volatile (Bind, Wrap,
 * Fire Spin, Whirlpool, Sand Tomb, Magma Storm, Infestation), which the
 * dungeon lays as `immobilized` with its damage tick, and the status moves
 * that immobilize outright (Block, Mean Look, Spider Web, Fairy Lock: the
 * turn system's `MOVE_INFLICTED_STATUSES` immobilize rows).
 */

/** The dex volatile a trapping move lays. */
export const TRAPPING_VOLATILE = 'partiallytrapped';

/** Status moves that immobilize outright, keyed by dex id. */
export const INFLICTED_IMMOBILIZE_MOVE_IDS: readonly string[] = ['block', 'meanlook', 'spiderweb', 'fairylock'];

/**
 * The dungeon's chance for a dex secondary that immobilizes, 0 to 1, before
 * Serene Grace: the override row's `pmdEffectChance.immobilized`, then the
 * dex. No EoS odds transcribed and no cap yet.
 */
export function trapEffectChance(input: MoveRuleInput, dexPercent: number): Resolved<number> {
    return resolveEffectChance(input, 'immobilized', dexPercent, undefined, undefined);
}

export const trappingRule: MoveCategoryRule = {
    category: 'trapping',
    matches: (input, fields) =>
        fields.volatileStatus === TRAPPING_VOLATILE ||
        fields.effects.some(effect => effect.lays === 'immobilized') ||
        INFLICTED_IMMOBILIZE_MOVE_IDS.includes(input.id),
};
