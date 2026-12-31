/**
 * How the bottom bar gives way as the player pulls its left edge in (owner,
 * 2026-12-31): the move cards get narrower down to the least they are
 * readable at, then three moves are shown, then two, never fewer. Only the
 * moves give: the quick items, Bag and Menu keep their place and size. The
 * math alone, in design px, so a unit spec holds every step.
 */
import type { HudBarShape } from './hud-fit';

/** The shapes whose left edge can be pulled. A phone and the slim row have none. */
export type SizedBarShape = Exclude<HudBarShape, 'row'>;

export const LEAST_MOVES = 2;

interface CardSizes {
    /** As the stylesheet draws them by themselves (dungeon-move-cards), a move's and an empty slot's. */
    readonly card: number;
    readonly empty: number;
    /** The narrowest that is still readable. */
    readonly leastCard: number;
    readonly leastEmpty: number;
    readonly gap: number;
    /** Both sides of the row. */
    readonly pads: number;
    /** The button for the moves out of sight. */
    readonly more: number;
}

export const BAR_CARDS: Readonly<Record<SizedBarShape, CardSizes>> = {
    roomy: { card: 236, empty: 150, leastCard: 150, leastEmpty: 110, gap: 8, pads: 16, more: 88 },
    cards: { card: 270, empty: 270, leastCard: 124, leastEmpty: 124, gap: 6, pads: 12, more: 80 },
};

export interface BarMoves {
    readonly shape: SizedBarShape;
    /** Which of the four slots hold a move. */
    readonly filled: readonly boolean[];
    /** What the bar's row leaves the moves; 0 while it is not measured. */
    readonly room: number;
}

const sum = (values: readonly number[]) => values.reduce((total, value) => total + value, 0);

/** The narrowest the first `shown` slots fit in, the button for the rest beside them. */
function needs({ shape, filled }: BarMoves, shown: number): number {
    const at = BAR_CARDS[shape];
    const cards = sum(filled.slice(0, shown).map(move => (move ? at.leastCard : at.leastEmpty)));
    const more = filled.slice(shown).some(Boolean) ? at.more + at.gap : 0;
    return cards + (shown - 1) * at.gap + more + at.pads;
}

/** How narrow and how wide the moves can be. `most` is what they are with nothing chosen. */
export function movesRange(moves: BarMoves): { readonly least: number; readonly most: number } {
    const at = BAR_CARDS[moves.shape];
    const own = sum(moves.filled.map(move => (move ? at.card : at.empty))) + (moves.filled.length - 1) * at.gap + at.pads;
    const most = moves.room > 0 ? Math.min(own, moves.room) : own;
    return { least: Math.min(needs(moves, LEAST_MOVES), most), most };
}

export interface MovesFit {
    /** The width the moves are held to, or null for their own. */
    readonly width: number | null;
    /** How many slots are in sight, from the first. */
    readonly shown: number;
}

/** The moves at the width the player chose. */
export function fitMoves(chosen: number | null, moves: BarMoves): MovesFit {
    const { least, most } = movesRange(moves);
    if (chosen === null || chosen >= most - 0.5) return { width: null, shown: moves.filled.length };
    const width = Math.max(chosen, least);
    let shown = moves.filled.length;
    while (shown > LEAST_MOVES && needs(moves, shown) > width + 0.01) shown--;
    return { width, shown };
}

/** The gap the log keeps from a bar beside it, CSS px, is `BALANCE.chatFloat.marginPx`. What is left for it, CSS px. */
export function logRoom(at: { frame: number; bar: number; realPx: number; gap: number }): number {
    return at.realPx > 0 ? Math.max(0, (at.frame - at.bar) / at.realPx - at.gap) : 0;
}
