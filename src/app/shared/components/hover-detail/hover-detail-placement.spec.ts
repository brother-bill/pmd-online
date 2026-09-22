import { BALANCE } from '../../config/balance.config';
import {
    HOVER_DETAIL_VIEWPORT_MARGIN_PX,
    hoverDetailPlacement,
    hoverDetailPositions,
    unionRect,
} from './hover-detail-placement';
import type { HoverDetailPlacementInput, PlacementRect, PlacementSize } from './hover-detail-placement';

/**
 * Real boxes, not invented ones.
 *
 * Every number below was MEASURED on the built app with
 * `scripts/probe-hover-detail.cjs` (2026-09-22): the Kangaskhan storage open
 * at each of the three viewports doc 29 works in, reporting the grid
 * container's rect, the cell stride and the card's own box. Inventing them
 * would have let the math be checked against a grid that cannot exist —
 * and the interesting facts here are all about proportion (a 660px card
 * against a 564px-wide block of cells; a grid container that is 573px tall
 * and holds 420px of rows).
 *
 * The cell stride is the dialog's own: `--pmd-icon-cell` is 44 authored px
 * and `--pmd-icon-gap` 4, inside a pane at `zoom: --ui-magnification`.
 */
interface Viewport {
    readonly label: string;
    readonly size: PlacementSize;
    /** `--ui-magnification` at this viewport, as the app computes it. */
    readonly magnification: number;
    /** The grid host's rect — a `flex: 1 1 0` box, so it fills the pane. */
    readonly container: PlacementRect;
    /** The hover card, measured with a one-line description. */
    readonly card: PlacementSize;
}

const DESKTOP: Viewport = {
    label: 'desktop 1920x1080',
    size: { width: 1920, height: 1080 },
    magnification: 3,
    container: { left: 80, top: 234, right: 1839, bottom: 807 },
    card: { width: 660, height: 174 },
};

const LANDSCAPE: Viewport = {
    label: 'landscape phone 844x390',
    size: { width: 844, height: 390 },
    magnification: 1.3,
    container: { left: 34, top: 97, right: 809, bottom: 276 },
    card: { width: 286, height: 76 },
};

const PORTRAIT: Viewport = {
    label: 'portrait phone 390x844',
    size: { width: 390, height: 844 },
    magnification: 1.17,
    container: { left: 24, top: 147, right: 366, bottom: 727 },
    card: { width: 257, height: 69 },
};

const VIEWPORTS = [DESKTOP, LANDSCAPE, PORTRAIT];

const GAP = BALANCE.hoverDetailGapPx;
const MARGIN = HOVER_DETAIL_VIEWPORT_MARGIN_PX;

/** A cols x rows block of cells anchored at the container's top-left. */
function gridOf(viewport: Viewport, cols: number, rows: number) {
    const stride = 44 * viewport.magnification + 4 * viewport.magnification;
    const size = 44 * viewport.magnification;
    const cellAt = (row: number, col: number): PlacementRect => ({
        left: viewport.container.left + col * stride,
        right: viewport.container.left + col * stride + size,
        top: viewport.container.top + row * stride,
        bottom: viewport.container.top + row * stride + size,
    });
    const all: PlacementRect[] = [];
    for (let row = 0; row < rows; row++) {
        for (let col = 0; col < cols; col++) all.push(cellAt(row, col));
    }
    return { all, cellAt, cells: unionRect(all, viewport.container) };
}

function placementFor(
    viewport: Viewport,
    cols: number,
    rows: number,
    hovered: { row: number; col: number },
    card: PlacementSize = viewport.card,
): { input: HoverDetailPlacementInput; grid: ReturnType<typeof gridOf> } {
    const grid = gridOf(viewport, cols, rows);
    return {
        grid,
        input: {
            grid: viewport.container,
            cells: grid.cells,
            cell: grid.cellAt(hovered.row, hovered.col),
            card,
            viewport: viewport.size,
            gap: GAP,
        },
    };
}

/** The card's own rect, from a placement. */
function cardRect(
    placement: { left: number; top: number },
    card: PlacementSize,
): PlacementRect {
    return {
        left: placement.left,
        right: placement.left + card.width,
        top: placement.top,
        bottom: placement.top + card.height,
    };
}

function overlaps(a: PlacementRect, b: PlacementRect): boolean {
    return a.left < b.right && b.left < a.right && a.top < b.bottom && b.top < a.bottom;
}

describe('hoverDetailPlacement', () => {
    /**
     * The whole point of the change (job 1042). PR #257 put the card beside
     * the cell, which in a grid is where the next cell is; this asserts the
     * replacement against every cell of a 4xN grid, at every viewport, from
     * every hovered cell — the exhaustive version of "sweeping a row does
     * not fight the panel", because a sweep in ANY direction only ever
     * reaches cells.
     */
    describe.each(VIEWPORTS)('$label', viewport => {
        it('never puts the card over a cell of a 4x3 grid, from any cell', () => {
            for (let row = 0; row < 3; row++) {
                for (let col = 0; col < 4; col++) {
                    const { input, grid } = placementFor(viewport, 4, 3, { row, col });
                    const placed = hoverDetailPlacement(input);
                    expect(placed.fits).toBe(true);
                    const box = cardRect(placed, input.card);
                    const hit = grid.all.find(cell => overlaps(box, cell));
                    expect(hit, `r${row}c${col} landed on a cell`).toBeUndefined();
                }
            }
        });

        it('sits a gap under the LAST row of cells', () => {
            const { input, grid } = placementFor(viewport, 4, 3, { row: 0, col: 0 });
            const placed = hoverDetailPlacement(input);
            expect(placed.side).toBe('below');
            expect(placed.top).toBe(grid.cells.bottom + GAP);
        });

        it('keeps the card inside the viewport at every cell', () => {
            for (let col = 0; col < 4; col++) {
                const { input } = placementFor(viewport, 4, 3, { row: 2, col });
                const box = cardRect(hoverDetailPlacement(input), input.card);
                expect(box.left).toBeGreaterThanOrEqual(MARGIN);
                expect(box.top).toBeGreaterThanOrEqual(MARGIN);
                expect(box.bottom).toBeLessThanOrEqual(viewport.size.height - MARGIN);
                // The right edge may overhang the CARD's clamp box when the
                // card is wider than the grid (desktop: 660 against 564 of
                // cells), but never the viewport.
                expect(box.right).toBeLessThanOrEqual(viewport.size.width - MARGIN);
            }
        });
    });

    /**
     * The measurement the placement rule is FOR. Anchoring to the cells
     * rather than to the container is what keeps the card next to the thing
     * being read instead of down where the footer pane already is — and on a
     * desktop that difference is a third of the pane.
     */
    it('anchors to the cells, 153px clear of the container edge, on a desktop 12x3', () => {
        const { input, grid } = placementFor(DESKTOP, 12, 3, { row: 1, col: 5 });
        const placed = hoverDetailPlacement(input);
        expect(grid.cells.bottom).toBe(654);
        expect(placed.top).toBe(654 + GAP);
        // The container runs to 807 and the footer info pane it stands in
        // for sits at 912 (probe, 2026-09-22). Under the CELLS is 153px
        // above the container's own edge and 250 above the pane.
        expect(DESKTOP.container.bottom - grid.cells.bottom).toBe(153);
        expect(912 - (placed.top + input.card.height)).toBe(76);
    });

    it('tracks the hovered column and clamps to the grid, not to the cells', () => {
        // The real desktop shape: twelve columns in a 1759px-wide container
        // (doc 29 §6.1's measured 12x3), against a 660px card.
        const twelve = (col: number) =>
            hoverDetailPlacement(placementFor(DESKTOP, 12, 3, { row: 1, col }).input).left;

        // Centred on the cell, once the cell is far enough in for centring
        // to be possible: column 6's centre is 80 + 6*144 + 66 = 1010.
        expect(twelve(6)).toBe(1010 - 330);
        // The left columns cannot be centred on — the clamp holds the card's
        // start at the grid's own left edge rather than letting it hang out
        // over the pane's padding.
        expect(twelve(0)).toBe(DESKTOP.container.left);
        expect(twelve(1)).toBe(DESKTOP.container.left);
        // …and the right columns stop at the grid's right edge.
        expect(twelve(11)).toBe(DESKTOP.container.right - 660);

        // Clamped to the CONTAINER, so a half-empty grid still lets the card
        // travel the full width — the cells' union is only the vertical
        // anchor.
        const narrow = hoverDetailPlacement(placementFor(DESKTOP, 4, 3, { row: 0, col: 3 }).input);
        expect(narrow.left).toBe(80 + 3 * 144 + 66 - 330);
    });

    it('re-anchors horizontally on the next cell and never vertically along a row', () => {
        const tops = new Set<number>();
        const lefts: number[] = [];
        for (let col = 0; col < 12; col++) {
            const placed = hoverDetailPlacement(placementFor(DESKTOP, 12, 3, { row: 2, col }).input);
            tops.add(placed.top);
            lefts.push(placed.left);
        }
        // One y for the whole row: sweeping a row slides the card sideways
        // and never jumps it up or down.
        expect(tops.size).toBe(1);
        // …and it is monotonic, so the card follows the pointer rather than
        // chasing it.
        expect(lefts).toEqual([...lefts].sort((a, b) => a - b));
    });

    /**
     * The fallback. Above is rare in these dialogs and that is a property of
     * the layout, not an oversight: a dialog's grid starts just under its
     * header, so the room above the cells is a header's worth, while the
     * room below them is the rest of the pane plus whatever the container
     * has left. It takes a grid whose cells reach the container's bottom on
     * a short viewport to get there.
     */
    describe('when there is no room below', () => {
        it('goes above the cells when that side has the room', () => {
            const placed = hoverDetailPlacement({
                grid: { left: 24, top: 300, right: 366, bottom: 800 },
                cells: { left: 24, top: 300, right: 366, bottom: 800 },
                cell: { left: 24, top: 300, right: 75, bottom: 351 },
                card: { width: 257, height: 200 },
                viewport: PORTRAIT.size,
                gap: GAP,
            });
            expect(placed.side).toBe('above');
            expect(placed.fits).toBe(true);
            expect(placed.top).toBe(300 - GAP - 200);
        });

        it('takes the side with more room, and says it did not fit', () => {
            // Landscape phone, grid full to the container's bottom, a
            // four-line description: 114px below the cells, 97 above, and a
            // card that wants 115.
            const { input, grid } = placementFor(
                LANDSCAPE,
                4,
                3,
                { row: 0, col: 0 },
                { width: 286, height: 115 },
            );
            const full = { ...input, cells: { ...grid.cells, bottom: LANDSCAPE.container.bottom } };
            const placed = hoverDetailPlacement(full);
            expect(placed.fits).toBe(false);
            expect(placed.side).toBe('below');
            // Clamped to the viewport, so the overlap is exactly the deficit
            // and nothing is pushed off the bottom of the screen.
            expect(placed.top).toBe(LANDSCAPE.size.height - MARGIN - 115);
            expect(placed.top + 115).toBe(LANDSCAPE.size.height - MARGIN);
        });
    });

    it('hangs a card wider than its grid off the start edge, inside the viewport', () => {
        const placed = hoverDetailPlacement({
            grid: { left: 40, top: 100, right: 300, bottom: 400 },
            cells: { left: 40, top: 100, right: 300, bottom: 200 },
            cell: { left: 240, top: 100, right: 300, bottom: 160 },
            card: { width: 660, height: 100 },
            viewport: { width: 800, height: 600 },
            gap: GAP,
        });
        // 660 does not fit in a 260px grid, so the clamp's low bound wins and
        // the card starts at the grid's left edge…
        expect(placed.left).toBe(40);
        // …and 40 + 660 = 700 is still inside 800 - 8, so the viewport clamp
        // leaves it alone.
        expect(placed.left + 660).toBeLessThanOrEqual(800 - MARGIN);
    });

    it('falls back to the container when the grid holds no cells at all', () => {
        const container = { left: 24, top: 147, right: 366, bottom: 727 };
        expect(unionRect([], container)).toEqual(container);
    });

    it('clips the cells union to the container, so a half-scrolled row cannot drag it out', () => {
        const container = { left: 24, top: 100, right: 366, bottom: 200 };
        const union = unionRect(
            [
                { left: 24, top: 80, right: 75, bottom: 140 },
                { left: 24, top: 160, right: 75, bottom: 240 },
            ],
            container,
        );
        expect(union).toEqual({ left: 24, right: 366, top: 100, bottom: 200 });
    });
});

describe('hoverDetailPositions', () => {
    it('emits the preferred side first and the other as CDK fallback', () => {
        const { input, grid } = placementFor(DESKTOP, 4, 3, { row: 1, col: 2 });
        const [preferred, fallback] = hoverDetailPositions(input);

        // Below: the card's TOP goes a gap under the last row, measured from
        // the grid host's own top edge.
        expect(preferred).toMatchObject({
            originY: 'top',
            overlayY: 'top',
            offsetY: grid.cells.bottom + GAP - DESKTOP.container.top,
        });
        // Above: the card's BOTTOM is pinned instead, so the position needs
        // no height of its own and CDK can measure the real pane.
        expect(fallback).toMatchObject({
            originY: 'top',
            overlayY: 'bottom',
            offsetY: grid.cells.top - GAP - DESKTOP.container.top,
        });
        // Same x in both: only y differs between the sides.
        expect(preferred.offsetX).toBe(fallback.offsetX);
        expect(preferred.offsetX).toBe(
            hoverDetailPlacement(input).left - DESKTOP.container.left,
        );
    });

    it('puts the ABOVE position first when that is where the card goes', () => {
        const input: HoverDetailPlacementInput = {
            grid: { left: 24, top: 300, right: 366, bottom: 800 },
            cells: { left: 24, top: 300, right: 366, bottom: 800 },
            cell: { left: 24, top: 300, right: 75, bottom: 351 },
            card: { width: 257, height: 200 },
            viewport: PORTRAIT.size,
            gap: GAP,
        };
        expect(hoverDetailPositions(input)[0].overlayY).toBe('bottom');
    });

    it('anchors both sides to the host TOP, so the offsets read as distances into the grid', () => {
        const { input } = placementFor(PORTRAIT, 4, 2, { row: 0, col: 1 });
        for (const position of hoverDetailPositions(input)) {
            expect(position.originX).toBe('start');
            expect(position.originY).toBe('top');
            expect(position.overlayX).toBe('start');
        }
    });
});
