import type { ConnectedPosition } from '@angular/cdk/overlay';

/**
 * The part of a `DOMRect` this math reads. Declared structurally so a real
 * `getBoundingClientRect()` passes straight in and a spec can hand-write one.
 */
export interface PlacementRect {
    top: number;
    right: number;
    bottom: number;
    left: number;
}

export interface PlacementSize {
    width: number;
    height: number;
}

/**
 * Which side of the hovered cell the card went. `below` and `above` are the
 * placement; `right` and `left` exist only for a viewport too short for
 * either (see `hoverDetailPlacement`).
 */
export type HoverDetailSide = 'below' | 'above' | 'right' | 'left';

export interface HoverDetailPlacementInput {
    /** The hovered cell — the box the card hangs off and must never cover. */
    cell: PlacementRect;
    /**
     * The grid CONTAINER's rect. Only its x extent is read: the card is
     * clamped inside it horizontally, so a cell at either end of a row does
     * not push a card wider than the cell out past the grid's own edge.
     */
    grid: PlacementRect;
    /** The card's own box, measured. */
    card: PlacementSize;
    /** The visible viewport, in real px. */
    viewport: PlacementSize;
    /** Clear space between the card and the cell. */
    gap: number;
    /** How close to the viewport edge the card may come. */
    margin?: number;
}

export interface HoverDetailPlacement {
    side: HoverDetailSide;
    /** The card's top-left, in viewport px. */
    left: number;
    top: number;
    /**
     * Whether the chosen side actually had room. False means no side did and
     * the card was clamped into the viewport, which is the one case where it
     * can end up over the hovered cell — see `hoverDetailPlacement`'s note.
     */
    fits: boolean;
}

/**
 * The viewport inset `LibOverlayController` configures on every overlay
 * (`withViewportMargin(8)`). Mirrored rather than imported because it is a
 * constructor argument over there, not an export; if that number moves, this
 * one moves with it or CDK and this math disagree about what "no room" means
 * and CDK's push silently wins.
 */
export const HOVER_DETAIL_VIEWPORT_MARGIN_PX = 8;

/** Preference order: under the cell, over it, then beside it. */
const SIDES: readonly HoverDetailSide[] = ['below', 'above', 'right', 'left'];

/**
 * Where the hover card goes: directly UNDER the hovered cell, flipping above
 * it when there is no room below. Never over the hovered cell itself.
 *
 * ## The rule, and why it is this one
 *
 * The owner (2026-09-23): in Kangaskhan storage a top-row item's card
 * appeared "several rows below the hovered cell". Job 1042 had hung the card
 * off the UNION of every cell, so it opened under the grid's last row
 * whichever row was being read — away from the cursor, which the feature
 * exists to be near ("easier than looking at the bottom of the screen",
 * 2026-09-22). So the card belongs to the cell again, and vertically:
 *
 * - **Below the cell** first — the eye is already there, and it reads down.
 * - **Above** when below would leave the viewport — a bottom-row cell on a
 *   short screen.
 * - **Beside** (right, then left) only when neither fits — a viewport shorter
 *   than two cards and a cell. The one thing a card can never do is sit on
 *   the cell being described, so the sides go before the clamp does.
 *
 * Under a cell is where the next ROW is, so the card does cover neighbouring
 * cells now. That is the trade job 1042 made the other way; the pointer can
 * still reach every covered cell by leaving the card (the directive re-anchors
 * without the open delay), and the keyboard never touches the card at all.
 *
 * x is centred on the cell, then clamped into the grid and the viewport, so
 * the card always spans the hovered column whenever it is wider than a cell.
 *
 * ## The degenerate case
 *
 * When no side has room the card goes on whichever of below/above has more
 * of it, clamped into the viewport, and `fits` is false; the card can then
 * overlap the cell. The alternative is a card half off the screen, and CDK's
 * `withPush` would do this to us anyway. At 844x390 (doc 29's landscape
 * phone) a cell in the middle of the grid has room above or below for a
 * four-line card, and that viewport is a coarse pointer in the field, where
 * the popout never opens at all.
 */
export function hoverDetailPlacement(input: HoverDetailPlacementInput): HoverDetailPlacement {
    const candidates = SIDES.map(side => candidate(input, side));
    const fitting = candidates.find(placement => placement.fits);
    if (fitting) return fitting;

    const margin = input.margin ?? HOVER_DETAIL_VIEWPORT_MARGIN_PX;
    const { cell, card, viewport } = input;
    const side: HoverDetailSide = viewport.height - cell.bottom >= cell.top ? 'below' : 'above';
    const { left, top } = candidates[SIDES.indexOf(side)];
    return {
        side,
        left,
        top: clamp(top, margin, viewport.height - margin - card.height),
        fits: false,
    };
}

/**
 * The same placement as CDK positions against the HOVERED CELL, the chosen
 * side first and every other side after it in preference order.
 *
 * All four are emitted, and this is not belt-and-braces: `hoverDetailPlacement`
 * decides from the card's measured box, but a hover card is re-pointed at a
 * new cell BEFORE the consumer's cursor has moved (see the directive), so
 * the height it measured is the *previous* item's. CDK re-measures the real
 * pane, takes the first position that completely fits, and
 * `LibOverlayController` re-runs that on the next animation frame — by which
 * time the new content has rendered. So this order is the intent and CDK's
 * choice among them is the correction.
 *
 * Each position pins the card edge that FACES the cell (its top when below,
 * its bottom when above, …), so the gap to the cell is exact whatever the
 * card's real height turns out to be.
 */
export function hoverDetailPositions(input: HoverDetailPlacementInput): ConnectedPosition[] {
    const chosen = hoverDetailPlacement(input).side;
    const order = [chosen, ...SIDES.filter(side => side !== chosen)];
    return order.map(side => position(input, candidate(input, side)));
}

/** The card's box on one side of the cell, and whether it fits there. */
function candidate(input: HoverDetailPlacementInput, side: HoverDetailSide): HoverDetailPlacement {
    const margin = input.margin ?? HOVER_DETAIL_VIEWPORT_MARGIN_PX;
    const { cell, card, viewport, gap } = input;
    const tallEnough = card.height <= viewport.height - 2 * margin;
    // Beside the cell: level with its top, pulled up to stay on screen.
    const besideTop = clamp(cell.top, margin, viewport.height - margin - card.height);
    switch (side) {
        case 'below': {
            const top = cell.bottom + gap;
            return {
                side,
                top,
                left: cardLeft(input, margin),
                fits: top + card.height <= viewport.height - margin,
            };
        }
        case 'above': {
            const top = cell.top - gap - card.height;
            return { side, top, left: cardLeft(input, margin), fits: top >= margin };
        }
        case 'right': {
            const left = cell.right + gap;
            return {
                side,
                top: besideTop,
                left,
                fits: tallEnough && left + card.width <= viewport.width - margin,
            };
        }
        case 'left': {
            const left = cell.left - gap - card.width;
            return { side, top: besideTop, left, fits: tallEnough && left >= margin };
        }
    }
}

/** One placed box as a CDK position, relative to the cell. */
function position(input: HoverDetailPlacementInput, placed: HoverDetailPlacement): ConnectedPosition {
    const { cell, gap } = input;
    switch (placed.side) {
        case 'below':
            return {
                originX: 'start',
                originY: 'bottom',
                overlayX: 'start',
                overlayY: 'top',
                offsetX: placed.left - cell.left,
                offsetY: gap,
            };
        case 'above':
            return {
                originX: 'start',
                originY: 'top',
                overlayX: 'start',
                overlayY: 'bottom',
                offsetX: placed.left - cell.left,
                offsetY: -gap,
            };
        case 'right':
            return {
                originX: 'end',
                originY: 'top',
                overlayX: 'start',
                overlayY: 'top',
                offsetX: gap,
                offsetY: placed.top - cell.top,
            };
        case 'left':
            return {
                originX: 'start',
                originY: 'top',
                overlayX: 'end',
                overlayY: 'top',
                offsetX: -gap,
                offsetY: placed.top - cell.top,
            };
    }
}

/**
 * Centred on the hovered cell, clamped into the grid, then into the viewport.
 *
 * Order matters and so does the `max(min())` shape: when the card is wider
 * than the grid — a 660px card at magnification 3 against a narrow grid —
 * `min` produces a left edge to the LEFT of the grid and `max` pulls it back,
 * so the card's start edge wins and it overhangs to the right. Overhanging
 * into the pane's padding is survivable; overhanging off the viewport is not,
 * which is why the viewport clamp is applied second and last.
 */
function cardLeft(input: HoverDetailPlacementInput, margin: number): number {
    const { grid, cell, card, viewport } = input;
    const centred = (cell.left + cell.right) / 2 - card.width / 2;
    const inGrid = clamp(centred, grid.left, grid.right - card.width);
    return clamp(inGrid, margin, viewport.width - margin - card.width);
}

/** `max(min())`, so `low` wins when the span is narrower than the card. */
function clamp(value: number, low: number, high: number): number {
    return Math.max(low, Math.min(value, high));
}
