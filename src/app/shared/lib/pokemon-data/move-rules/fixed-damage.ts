import type { MoveDamageRule } from '../pmd-move-power';
import {
    resolveLayers,
    type MoveCategoryRule,
    type MoveRuleInput,
    type Resolved,
} from './move-rule';

/**
 * Fixed, level, one-hit KO and HP-based damage (doc 83 §3.2 to §3.4): Sonic
 * Boom, Seismic Toss, Magnitude, Return, Low Kick, Flail, Crush Grip,
 * Eruption, Fissure, and the moves EoS never had on their EoS sibling's rule
 * (Electro Ball, Heavy Slam, Hard Press, Nature's Madness), and Stomping
 * Tantrum after a failed move (`last-move-failed`). The number is the
 * move's rule (`resolveMovePower` in `pmd-move-power.ts`, over the EoS tables
 * in `PMD_VARIABLE_DAMAGE`), and the rule is named by this game's override
 * row. `'resolver'` is a turn-system move (`counter.ts`), so not this
 * category. When a one-hit KO may land is `ohko.ts`.
 */

const NOT_THIS_CATEGORY: ReadonlySet<MoveDamageRule> = new Set<MoveDamageRule>(['resolver']);

/** The move's damage rule: the override row's `damageRule`, else the plain calc (`null`). */
export function resolveDamageRule(input: MoveRuleInput): Resolved<MoveDamageRule | null> {
    return resolveLayers({ override: input.damageRule, dex: null });
}

export const fixedDamageRule: MoveCategoryRule = {
    category: 'fixed-damage',
    matches: (_input, fields) => fields.damageRule !== null && !NOT_THIS_CATEGORY.has(fields.damageRule),
};
