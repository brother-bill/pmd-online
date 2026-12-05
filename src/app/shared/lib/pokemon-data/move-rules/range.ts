import { getCanonMoveRange } from '../pmd-canon-ranges';
import type { PMDMoveRange } from '../pmd-types';
import {
    resolveLayers,
    type MoveCategoryRule,
    type MoveRuleInput,
    type Resolved,
} from './move-rule';

/**
 * Priority and area reach (doc 83 §3.5, §3.13). Priority means nothing in
 * a turn order where everyone acts once, and doc 83 §4.2 turns it into the
 * dash; a field-wide move reaches the user's room or the floor's state
 * (§4.3). Neither rule is built yet: the range is the adapter's (override,
 * then the canon table, then `classifyMove`) and the priority is the dex's.
 */

/** The ranges that reach past the tiles around the user. */
const AREA_RANGES: ReadonlySet<PMDMoveRange> = new Set<PMDMoveRange>(['around-2', 'room', 'floor']);

/** The dex priority: override, then the dex. */
export function resolvePriority(input: MoveRuleInput): Resolved<number> {
    return resolveLayers({ override: input.mechanics?.priority, dex: input.dex?.priority ?? 0 });
}

/**
 * The adapter's range, with the layer it came from: the override row's
 * `range`, the canon table (an EoS row), or the classifier (the dex).
 */
export function resolveRange(input: MoveRuleInput): Resolved<PMDMoveRange> {
    const source = input.override?.range !== undefined ? 'override' : getCanonMoveRange(input.id) ? 'eos' : 'dex';
    return { value: input.range, source };
}

export const rangeRule: MoveCategoryRule = {
    category: 'range',
    matches: (input, fields) =>
        AREA_RANGES.has(fields.range) || (fields.priority > 0 && input.dex !== undefined && input.dex.category !== 'Status'),
};
