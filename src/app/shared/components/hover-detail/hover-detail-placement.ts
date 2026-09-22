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

/** Which way out of the grid the card went. */
export type HoverDetailSide = 'below' | 'above';

export interface HoverDetailPlacementInput {
    /**
     * The grid CONTAINER's rect — the box the card is clamped inside
     * horizontally, and the box its rows live in.
     *
     * Not the same thing as `cells`: `PmdIconGridDirective` host-binds
     * `flex: 1 1 0`, so the container takes every pixel the dialog pane has
     * left and its last row usually stops well short of its bottom edge
     * (measured 2026-09-22 at 1920x1080: a 573px-tall container holding
     * three 76px rows).
     */
    grid: PlacementRect;
    /**
     * The union of the grid's CELL rects, clipped to `grid` — the box the
     * card must not touch. This is what makes "under the row" and "over no
     * cell" the same placement instead of two conflicting ones.
     */
    cells: PlacementRect;
    /** The hovered cell. The only thing the card tracks, and only in x. */
    cell: PlacementRect;
    /** The card's own box, measured. */
    card: PlacementSize;
    /** The visible viewport, in real px. */
    viewport: PlacementSize;
    /** Clear space between the card and the cells it sits under. */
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
     * Whether the chosen side actually had room. False means neither did and
     * the card was clamped into the viewport, which is the one case where it
     * can end up over a cell — see `hoverDetailPlacement`'s note.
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

/**
 * Where the hover card goes: UNDER the hovered row, never over a cell.
 *
 * ## The rule, and why it is this one
 *
 * PR #257 put the card beside the cell — right-of-cell first — on the
 * reasoning that a player reading a grid sweeps ALONG a row, so a card
 * below the cell would sit where the pointer is going next. That is true of
 * the *row* and it is exactly wrong about the *grid*: beside the cell is
 * where the next CELL is, so sweeping a row was a sweep into the card, and
 * the panel fought the gesture it existed to serve (job 1042).
 *
 * There is no position adjacent to a cell that a browsing pointer does not
 * run into, because every neighbour of a cell in a grid is another cell.
 * So the card leaves the cells entirely: it is placed against the union of
 * the cell rects — below it, or above it when there is no room below — and
 * clamped horizontally to the grid CONTAINER. Nothing the pointer can reach
 * by moving from one cell to another is ever under the card, from any
 * direction, which is what makes hovering off the card and back onto a cell
 * a re-anchor rather than a fight.
 *
 * It still lands near the cursor, which is the whole point of the feature
 * (owner, 2026-09-22 — "easier than looking at the bottom of the screen").
 * Two things buy that back:
 *
 * - x tracks the hovered cell's CENTRE, so the card appears under the
 *   column being read, not parked at one end.
 * - y is measured from the CELLS, not from the container. The container is
 *   a `flex: 1 1 0` box that owns the rest of the pane, so "below the cells"
 *   is usually still *inside* it — floating in the empty space under the
 *   last row, a row's height from the pointer, rather than down by the
 *   footer pane it is standing in for.
 *
 * ## The degenerate case
 *
 * When neither side has room for the card the placement is clamped into the
 * viewport and `fits` is false; the card can then overlap the outermost
 * rows. The alternative is a card half off the screen, and CDK's `withPush`
 * would do this to us anyway. It takes a full grid on a short viewport to
 * reach — at 844x390 (doc 29's landscape phone) a four-line description has
 * ~98px below the grid and ~81px above and wants ~106px — and that viewport
 * is a coarse pointer in the field, where the popout never opens at all.
 */
export function hoverDetailPlacement(input: HoverDetailPlacementInput): HoverDetailPlacement {
    const margin = input.margin ?? HOVER_DETAIL_VIEWPORT_MARGIN_PX;
    const { cells, card, viewport, gap } = input;

    const belowTop = cells.bottom + gap;
    const aboveTop = cells.top - gap - card.height;
    const belowFits = belowTop + card.height <= viewport.height - margin;
    const aboveFits = aboveTop >= margin;

    // Below unless it cannot be: the card is then between the cells and the
    // pane's own footer, which is where a player's eyes already are. When
    // neither side has room, take the one with more of it.
    const side: HoverDetailSide = belowFits
        ? 'below'
        : aboveFits
          ? 'above'
          : viewport.height - cells.bottom >= cells.top
            ? 'below'
            : 'above';

    const top = clamp(
        side === 'below' ? belowTop : aboveTop,
        margin,
        viewport.height - margin - card.height,
    );

    return { side, top, left: cardLeft(input, margin), fits: belowFits || aboveFits };
}

/**
 * The same placement as two CDK positions against the GRID HOST element,
 * preferred side first.
 *
 * Both are emitted, and this is not belt-and-braces: `hoverDetailPlacement`
 * decides from the card's measured box, but a hover card is re-pointed at a
 * new cell BEFORE the consumer's cursor has moved (see the directive), so
 * the height it measured is the *previous* item's. CDK re-measures the real
 * pane, takes the first position that completely fits, and
 * `LibOverlayController` re-runs that on the next animation frame — by which
 * time the new content has rendered. So this side is the intent and CDK's
 * choice between the two is the correction.
 *
 * x is an offset from the host's left edge in both, because only y differs
 * between the sides; the clamp has already happened.
 */
export function hoverDetailPositions(input: HoverDetailPlacementInput): ConnectedPosition[] {
    const { grid, cells, gap } = input;
    const offsetX = cardLeft(input, input.margin ?? HOVER_DETAIL_VIEWPORT_MARGIN_PX) - grid.left;
    // Anchored to the host's TOP in both cases, so the offsets are plain
    // distances into the grid's own box and read the same as the math above.
    const below: ConnectedPosition = {
        originX: 'start',
        originY: 'top',
        overlayX: 'start',
        overlayY: 'top',
        offsetX,
        offsetY: cells.bottom + gap - grid.top,
    };
    const above: ConnectedPosition = {
        originX: 'start',
        originY: 'top',
        overlayX: 'start',
        // `overlayY: 'bottom'` pins the card's BOTTOM edge, so this position
        // needs no height of its own — CDK measures the real one.
        overlayY: 'bottom',
        offsetX,
        offsetY: cells.top - gap - grid.top,
    };
    return hoverDetailPlacement(input).side === 'below' ? [below, above] : [above, below];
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

/**
 * The union of `rects`, clipped to `bounds` — how the directive turns a
 * grid's cells into the one box the card must stay off.
 *
 * Clipped because a grid clips: `PmdIconGridDirective` host-binds
 * `overflow: hidden` and windows its rows to what it measured, so a row that
 * is momentarily half out of the box must not drag the card out with it.
 * With no rects at all (an empty grid) the bounds ARE the answer — there is
 * nothing to avoid, and the container is still the thing to hang off.
 */
export function unionRect(rects: readonly PlacementRect[], bounds: PlacementRect): PlacementRect {
    if (rects.length === 0) return bounds;
    let top = Infinity;
    let bottom = -Infinity;
    for (const rect of rects) {
        top = Math.min(top, rect.top);
        bottom = Math.max(bottom, rect.bottom);
    }
    return {
        left: bounds.left,
        right: bounds.right,
        top: Math.max(top, bounds.top),
        bottom: Math.min(bottom, bounds.bottom),
    };
}
