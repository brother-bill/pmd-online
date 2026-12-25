/**
 * The move list's filters (doc 101 §4, "The Moves page"), over the facts of
 * `move-facts.ts`. Pure, and about the moves alone: no page, no words.
 */
import type { TypeName } from '@pkmn/data';
import type { PMDMoveRange } from '../../../shared/lib/pokemon-data/pmd-types';
import { moveAnchor, type HowLearned, type MoveFacts, type MoveLearner } from './move-facts';

/** How a Pokémon learns a move, as the "how" filter asks it. */
export const LEARN_WAYS = ['level', 'tm', 'egg'] as const;
export type LearnWay = (typeof LEARN_WAYS)[number];

/** An empty string is "any". */
export interface MoveFilters {
    /** Any part of the name; case, spaces and punctuation do not count. */
    readonly name: string;
    readonly type: TypeName | '';
    readonly range: PMDMoveRange | '';
    readonly category: string;
    /** A Pokémon, as `MoveLearner.species` spells it. */
    readonly learnedBy: string;
    readonly how: LearnWay | '';
}

export const NO_MOVE_FILTERS: MoveFilters = { name: '', type: '', range: '', category: '', learnedBy: '', how: '' };

/** Who learns each move, by `MoveFacts.id` (`moveLearners`). */
export type MoveLearners = ReadonlyMap<string, readonly MoveLearner[]>;

export function learnsBy(how: HowLearned, way: LearnWay): boolean {
    return way === 'level' ? how.levels.length > 0 : how[way];
}

/** True when the filters cannot be answered without `moveLearners`' table. */
export function asksWhoLearns(filters: MoveFilters): boolean {
    return filters.learnedBy !== '' || filters.how !== '';
}

/** True when any filter narrows the list. */
export function isFiltered(filters: MoveFilters): boolean {
    return Object.values(filters).some(value => value !== '');
}

/**
 * The moves that pass every filter, in the order given. `learners` is read
 * only when `asksWhoLearns`; "how" without a Pokémon is any Pokémon at all.
 */
export function filterMoves(moves: readonly MoveFacts[], filters: MoveFilters, learners: MoveLearners): readonly MoveFacts[] {
    if (!isFiltered(filters)) return moves;
    const name = moveAnchor(filters.name);
    return moves.filter(move =>
        move.id.includes(name) &&
        (!filters.type || move.type === filters.type) &&
        (!filters.range || move.range === filters.range) &&
        (!filters.category || move.category === filters.category) &&
        (!asksWhoLearns(filters) || (learners.get(move.id) ?? []).some(learner =>
            (!filters.learnedBy || learner.species === filters.learnedBy) &&
            (!filters.how || learnsBy(learner, filters.how)))));
}
