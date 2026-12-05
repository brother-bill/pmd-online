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
 * Fissure. The number is the move's rule (`resolveMovePower` in
 * `pmd-move-power.ts`, over the EoS tables in `PMD_VARIABLE_DAMAGE`), and
 * the rule is named by this game's override row. `'mainline'` keeps the
 * calc's own formula and `'resolver'` is a turn-system move (`counter.ts`),
 * so neither is this category.
 */

const NOT_THIS_CATEGORY: ReadonlySet<MoveDamageRule> = new Set<MoveDamageRule>(['mainline', 'resolver']);

/** The move's damage rule: the override row's `damageRule`, else the plain calc (`null`). */
export function resolveDamageRule(input: MoveRuleInput): Resolved<MoveDamageRule | null> {
    return resolveLayers({ override: input.damageRule, dex: null });
}

export const fixedDamageRule: MoveCategoryRule = {
    category: 'fixed-damage',
    matches: (_input, fields) => fields.damageRule !== null && !NOT_THIS_CATEGORY.has(fields.damageRule),
};
