import { BALANCE } from '../../../../shared/config/balance.config';

/**
 * How the party panel (top left) makes a big party fit (owner 2026-12-24:
 * "how does it look when doing a coop party with 8 players?").
 *
 * The teammates' list is the one part that scrolls; the round, the leader's
 * card and the fold button hold still over it. Before it scrolls, the panel
 * gives room back in steps, each kept only where the one before was not
 * enough:
 *
 * 0. full cards, the whole head;
 * 1. small cards (face, name, conditions, HP bar): where a full list would
 *    scroll, and always past `BALANCE.partyFullCardsMax` teammates;
 * 2. a short head: the host line, the conditions and the buttons join the
 *    list, after the last teammate;
 * 3. a one-line head: whose move it is, with the leader's face beside it.
 *
 * Steps 2 and 3 are for a list with under `BALANCE.partyListMinRows` cards in
 * view (or under all of them, in a smaller team). The steps only go up until the team, the fold or the room changes
 * (the overlay's `fitParty` starts them again), so a chip that comes and goes
 * never flips the cards back and forth.
 */
export interface PartyFit {
    readonly cards: 'full' | 'small';
    readonly head: PartyHead;
}

export type PartyHead = 'full' | 'short' | 'line';

export const PARTY_FITS: readonly PartyFit[] = [
    { cards: 'full', head: 'full' },
    { cards: 'small', head: 'full' },
    { cards: 'small', head: 'short' },
    { cards: 'small', head: 'line' },
];

/** The list as it is laid out now, all in one unit (design px). */
export interface PartyListRoom {
    /** The height it is given. */
    readonly view: number;
    /** The height it needs. */
    readonly content: number;
    /** From one card's top to the next one's. */
    readonly row: number;
    /** The part of that which is the gap: the last card in view needs none under it. */
    readonly gap: number;
    /** How many cards it holds. */
    readonly cards: number;
}

/** The step a team of this many starts from. */
export function firstPartyFit(teammates: number): number {
    return teammates > BALANCE.partyFullCardsMax ? 1 : 0;
}

/** The step after `step` for a list laid out like `list` at it: the same one once it does. */
export function nextPartyFit(step: number, list: PartyListRoom): number {
    if (list.content - list.view <= 1 || step >= PARTY_FITS.length - 1) return step;
    if (step === 0) return 1;
    const rows = list.row > 0 ? (list.view + list.gap) / list.row : 0;
    return rows < Math.min(BALANCE.partyListMinRows, list.cards) ? step + 1 : step;
}

type Edges = Pick<DOMRectReadOnly, 'left' | 'right' | 'top' | 'bottom'>;

/** Whether two boxes share a column of the screen (a shared edge is not one). */
function sharesColumn(a: Edges, b: Edges): boolean {
    return Math.min(a.right, b.right) - Math.max(a.left, b.left) > 1 && b.bottom > b.top;
}

/**
 * The part of a phone's frame the party column may stand in, screen px from
 * the frame's top edge: under HP / Belly and the floor pill, and over the bar
 * and the buttons on it, wherever one of them stands in the column's own
 * width. The whole frame where nothing does.
 */
export function partyColumnSpan(
    column: Edges,
    frame: Pick<DOMRectReadOnly, 'top' | 'bottom'>,
    above: readonly Edges[],
    below: readonly Edges[],
): { top: number; bottom: number } {
    const over = above.filter(box => sharesColumn(column, box)).map(box => box.bottom - frame.top);
    const under = below.filter(box => sharesColumn(column, box)).map(box => box.top - frame.top);
    return { top: Math.max(0, ...over), bottom: Math.min(frame.bottom - frame.top, ...under) };
}
