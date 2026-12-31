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

/** The cards by themselves, as the stylesheet draws them (dungeon-move-cards): a move's, an empty slot's, the gap, and both sides of the row. */
const OWN: Readonly<Record<SizedBarShape, { readonly card: number; readonly empty: number; readonly gap: number; readonly pads: number }>> = {
    roomy: { card: 236, empty: 150, gap: 8, pads: 16 },
    cards: { card: 270, empty: 270, gap: 6, pads: 12 },
};

/**
 * The cards of a bar made narrow, in both shapes the compact ones, whose name
 * has a line of its own: 124 is the least a twelve-letter name is readable at
 * (`slotsFitBar`'s). `more` is the button for the moves out of sight.
 */
export const NARROW_CARDS = { card: 124, gap: 6, pads: 12, more: 80 } as const;

export interface BarMoves {
    readonly shape: SizedBarShape;
    /** Which of the four slots hold a move. */
    readonly filled: readonly boolean[];
    /** What the bar's row leaves the moves; 0 while it is not measured. */
    readonly room: number;
}

/** The narrowest the first `shown` slots fit in, the button for the rest beside them. */
function needs(filled: readonly boolean[], shown: number): number {
    const at = NARROW_CARDS;
    const more = filled.slice(shown).some(Boolean) ? at.more + at.gap : 0;
    return shown * at.card + (shown - 1) * at.gap + more + at.pads;
}

/** How narrow and how wide the moves can be. `most` is what they are with nothing chosen. */
export function movesRange({ shape, filled, room }: BarMoves): { readonly least: number; readonly most: number } {
    const at = OWN[shape];
    const own = filled.reduce((total, move) => total + (move ? at.card : at.empty), (filled.length - 1) * at.gap + at.pads);
    const most = room > 0 ? Math.min(own, room) : own;
    return { least: Math.min(needs(filled, LEAST_MOVES), most), most };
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
    while (shown > LEAST_MOVES && needs(moves.filled, shown) > width + 0.01) shown--;
    return { width, shown };
}

/** The gap the log keeps from a bar beside it, CSS px, is `BALANCE.chatFloat.marginPx`. What is left for it, CSS px. */
export function logRoom(at: { frame: number; bar: number; realPx: number; gap: number }): number {
    return at.realPx > 0 ? Math.max(0, (at.frame - at.bar) / at.realPx - at.gap) : 0;
}
