import { userMoveDetails, type MoveUser } from '../../lib/pokemon-data';
import { moveCategoryKey } from '../move-details/move-details.component';
import type { MoveCategory } from './move-category-icon.component';

/** A move's PP as a row draws it: `now/max`. */
export interface MoveRowPp {
    readonly now: number;
    readonly max: number;
}

/** What a move row shows about the move itself, read off the registry. */
export interface MoveRowFacts {
    /** Registry English ("Fire"), as the type badge and chip say it. */
    readonly type: string;
    readonly category: MoveCategory;
    /** The base power; 0 for a move that has none. */
    readonly power: number;
}

/**
 * One move's type, category and power for its row (`userMoveDetails`, the move
 * card's own source). `user` is whose move it is, where the list is one
 * Pokémon's: its forme can change the type.
 */
export function moveRowFacts(name: string, user?: MoveUser | null): MoveRowFacts {
    const details = userMoveDetails(name, user);
    return { type: details.type, category: details.category, power: details.basePower };
}

/**
 * The power a row prints, or null for the dash: a Status move, and a move
 * with no base power of its own (a fixed-damage move), have no number to
 * compare.
 */
export function moveRowPower(category: MoveCategory, power: number): number | null {
    return category === 'Status' || !(power > 0) ? null : power;
}

/** What the power column draws in place of a number. */
export const MOVE_ROW_POWER_DASH = '—';

/**
 * Where a move sits in a linked chain (doc 30 §1.6), as the bracket beside
 * its row draws it: linked into the next move (the bracket's top or a
 * middle), the chain's last move (its foot), or not linked at all.
 */
export type MoveRowChain = 'next' | 'previous' | null;

/** The i18n keys the label is built from, beside `dungeon.hud.moves.*`. */
export const MOVE_ROW_ARIA_KEYS = {
    power: 'dungeon.hud.moves.row.power_aria',
    pp: 'dungeon.hud.move.pp_aria',
    linkedNext: 'dungeon.hud.moves.row.linked_next',
    linkedPrevious: 'dungeon.hud.moves.row.linked_previous',
} as const;

/** The parts of a move row's accessible name. Every word handed in is already translated. */
export interface MoveRowLabelParts {
    readonly name: string;
    readonly type: string;
    readonly category: MoveCategory;
    readonly power: number;
    /** Null where the host shows no PP (a partner slot with no PP data). */
    readonly pp: MoveRowPp | null;
    /** The row's states in words, in order: "no PP, choose to restore", "sealed", a lock's reason, "On", "Hits allies". */
    readonly states?: readonly string[];
    readonly chain?: MoveRowChain;
    /** The rank in words (`moveRankAria`), or '' where no rank is shown. */
    readonly rank?: string;
}

/** A screen's translate call. */
export type MoveRowTranslate = (key: string, params?: Record<string, unknown>) => string;

/**
 * A move row's accessible name, in the move card's order (doc 85 §3):
 * "Ember, Fire, Special, power 40, 22 of 25 PP", then the states, then the
 * chain ("linked to the next move"), then the rank ("Rank 2 of 5, 32 of 50
 * points"). A Status move, or one with no power, says no power; a row with
 * no PP says no PP. The row's button carries it as its `aria-label`, so it
 * is everything a screen reader hears: the badge, the glyph and the edge
 * are `aria-hidden`.
 */
export function moveRowAriaLabel(parts: MoveRowLabelParts, t: MoveRowTranslate): string {
    const words = [parts.name, parts.type, t(moveCategoryKey(parts.category))];
    const power = moveRowPower(parts.category, parts.power);
    if (power !== null) words.push(t(MOVE_ROW_ARIA_KEYS.power, { power }));
    if (parts.pp) words.push(t(MOVE_ROW_ARIA_KEYS.pp, { current: parts.pp.now, max: parts.pp.max }));
    for (const state of parts.states ?? []) if (state) words.push(state);
    if (parts.chain === 'next') words.push(t(MOVE_ROW_ARIA_KEYS.linkedNext));
    else if (parts.chain === 'previous') words.push(t(MOVE_ROW_ARIA_KEYS.linkedPrevious));
    if (parts.rank) words.push(parts.rank);
    return words.join(', ');
}
