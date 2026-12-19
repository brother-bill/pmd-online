/**
 * Scrolling a list by key or pad, for a list that has no cursor of its own
 * to walk (doc 86 §2.5, §2.6): the dungeon HUD's requests card and the
 * battle log at rest. A synthesized arrow (the pad's d-pad arrives as one)
 * never scrolls a box the way a real key does, so these lists scroll
 * themselves, by these rules, for the keyboard and the pad alike.
 *
 * Pure arithmetic over measured numbers: the component measures, this
 * decides, so a spec needs no layout.
 */

/** A scrolling box's three numbers, in CSS px. */
export interface ScrollBox {
    readonly scrollTop: number;
    readonly clientHeight: number;
    readonly scrollHeight: number;
}

/** A row's top and bottom edge, measured from the top of the box's content. */
export interface RowSpan {
    readonly top: number;
    readonly bottom: number;
}

/**
 * One move: a row up or down (the arrows, the d-pad), a box's height up or
 * down (PageUp / PageDown, LT / RT), or to either end (Home / End).
 */
export type ScrollMove = 'row-up' | 'row-down' | 'page-up' | 'page-down' | 'top' | 'bottom';

/** The keys that are a move, by `KeyboardEvent.key`. */
export const SCROLL_KEYS: Readonly<Record<string, ScrollMove>> = {
    ArrowUp: 'row-up',
    ArrowDown: 'row-down',
    PageUp: 'page-up',
    PageDown: 'page-down',
    Home: 'top',
    End: 'bottom',
};

/** Half a px of slack: a measured edge is a fraction off on a scaled HUD. */
const SLACK = 0.5;

/** How far the box can scroll. */
function maxScroll(box: ScrollBox): number {
    return Math.max(0, box.scrollHeight - box.clientHeight);
}

/** Whether there is more above and below what the box shows (the ▲ ▼ it draws, §2.5). */
export function scrollEnds(box: ScrollBox): { readonly up: boolean; readonly down: boolean } {
    return { up: box.scrollTop > SLACK, down: box.scrollTop < maxScroll(box) - SLACK };
}

/**
 * Where `move` takes the box's `scrollTop`, or null when it is already at
 * that end (so the key is left unanswered: a pad step or the next group may
 * take it). A row move brings the next row that is cut off on that side
 * wholly into view, so a long wrapped row is never skipped; with no such
 * row it goes to the end.
 */
export function scrollStepTarget(box: ScrollBox, rows: readonly RowSpan[], move: ScrollMove): number | null {
    const max = maxScroll(box);
    const top = box.scrollTop;
    const bottom = top + box.clientHeight;
    let target: number;
    switch (move) {
        case 'row-down': {
            const next = rows.find(row => row.bottom > bottom + SLACK);
            target = next ? next.bottom - box.clientHeight : max;
            break;
        }
        case 'row-up': {
            const previous = [...rows].reverse().find(row => row.top < top - SLACK);
            target = previous ? previous.top : 0;
            break;
        }
        case 'page-down':
            target = top + box.clientHeight;
            break;
        case 'page-up':
            target = top - box.clientHeight;
            break;
        case 'top':
            target = 0;
            break;
        case 'bottom':
            target = max;
            break;
    }
    target = Math.min(max, Math.max(0, target));
    return Math.abs(target - top) <= SLACK ? null : target;
}

/** The box's numbers, and each of `rows`' edges measured from the top of its content. */
export function measureScroll(box: HTMLElement, rows: readonly Element[]): { box: ScrollBox; rows: RowSpan[] } {
    const origin = box.getBoundingClientRect().top - box.scrollTop;
    return {
        box: { scrollTop: box.scrollTop, clientHeight: box.clientHeight, scrollHeight: box.scrollHeight },
        rows: rows.map(row => {
            const rect = row.getBoundingClientRect();
            return { top: rect.top - origin, bottom: rect.bottom - origin };
        }),
    };
}

/**
 * Run `move` on `box`, a row being each of `rows`. True when it scrolled,
 * false at that end (the caller leaves the key unanswered then).
 */
export function scrollListBy(box: HTMLElement, rows: readonly Element[], move: ScrollMove): boolean {
    const measured = measureScroll(box, rows);
    const target = scrollStepTarget(measured.box, measured.rows, move);
    if (target === null) return false;
    box.scrollTop = target;
    return true;
}
