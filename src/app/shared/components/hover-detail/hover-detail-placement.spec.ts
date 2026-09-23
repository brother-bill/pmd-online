import { BALANCE } from '../../config/balance.config';
import {
    HOVER_DETAIL_VIEWPORT_MARGIN_PX,
    hoverDetailPlacement,
    hoverDetailPositions,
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
    return { all, cellAt };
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
     * The owner's report (2026-09-23): hovering a TOP-row item in Kangaskhan
     * storage opened the card "several rows below the hovered cell". This is
     * that exact grid — the desktop dialog with its bag in three rows — and
     * the card has to be under the row being read, whichever row that is.
     */
    it('puts the card directly under the hovered cell, in every row', () => {
        for (const row of [0, 1, 2]) {
            const { input } = placementFor(DESKTOP, 12, 3, { row, col: 0 });
            const placed = hoverDetailPlacement(input);
            expect(placed.side, `row ${row}`).toBe('below');
            expect(placed.fits, `row ${row}`).toBe(true);
            expect(placed.top, `row ${row}`).toBe(input.cell.bottom + GAP);
        }
        // Row 0 of the measured dialog: the cell ends at 366, and the card
        // starts there plus the gap — not at 654 + gap, under the last row,
        // which is where job 1042 put it.
        const top = hoverDetailPlacement(placementFor(DESKTOP, 12, 3, { row: 0, col: 0 }).input);
        expect(top.top).toBe(366 + GAP);
    });

    it('never covers the cell it describes, at any cell of any viewport', () => {
        for (const viewport of VIEWPORTS) {
            for (let row = 0; row < 3; row++) {
                for (let col = 0; col < 4; col++) {
                    const { input } = placementFor(viewport, 4, 3, { row, col });
                    const placed = hoverDetailPlacement(input);
                    const box = cardRect(placed, input.card);
                    const where = `${viewport.label} r${row}c${col}`;
                    expect(placed.fits, where).toBe(true);
                    expect(overlaps(box, input.cell), where).toBe(false);
                    expect(box.left, where).toBeGreaterThanOrEqual(MARGIN);
                    expect(box.right, where).toBeLessThanOrEqual(viewport.size.width - MARGIN);
                    expect(box.top, where).toBeGreaterThanOrEqual(MARGIN);
                    expect(box.bottom, where).toBeLessThanOrEqual(viewport.size.height - MARGIN);
                }
            }
        }
    });

    it('flips above the cell when below would leave the viewport', () => {
        // A row low enough in the viewport that a card does not fit under
        // it: the fifth row of the desktop grid ends at 234 + 4*144 + 132.
        const { input } = placementFor(DESKTOP, 12, 5, { row: 4, col: 3 });
        expect(input.cell.bottom + GAP + DESKTOP.card.height).toBeGreaterThan(
            DESKTOP.size.height - MARGIN,
        );
        const placed = hoverDetailPlacement(input);
        expect(placed.side).toBe('above');
        expect(placed.fits).toBe(true);
        expect(placed.top + DESKTOP.card.height).toBe(input.cell.top - GAP);
    });

    it('tracks the hovered column, clamped into the grid', () => {
        // Column 5: cell 800..932, centre 866, card half 330.
        const middle = placementFor(DESKTOP, 12, 3, { row: 1, col: 5 }).input;
        expect(hoverDetailPlacement(middle).left).toBe(866 - 330);
        // Column 0 cannot be centred on without leaving the grid, so the
        // clamp holds the card at the grid's own left edge…
        const first = placementFor(DESKTOP, 12, 3, { row: 1, col: 0 }).input;
        expect(hoverDetailPlacement(first).left).toBe(DESKTOP.container.left);
        // …and the last column at its right edge.
        const last = placementFor(DESKTOP, 12, 3, { row: 1, col: 11 }).input;
        expect(hoverDetailPlacement(last).left).toBe(DESKTOP.container.right - DESKTOP.card.width);
        // Clamped or not, the card still spans the hovered column: it is
        // under THIS cell, not merely under this row.
        for (const input of [middle, first, last]) {
            const box = cardRect(hoverDetailPlacement(input), input.card);
            expect(box.left).toBeLessThanOrEqual(input.cell.left);
            expect(box.right).toBeGreaterThanOrEqual(input.cell.right);
        }
    });

    it('goes beside the cell when neither above nor below has room', () => {
        // A viewport shorter than a cell and two cards, with the cell in the
        // middle of it.
        const cell = { left: 100, right: 160, top: 120, bottom: 180 };
        const input: HoverDetailPlacementInput = {
            grid: { left: 40, top: 40, right: 900, bottom: 260 },
            cell,
            card: { width: 300, height: 110 },
            viewport: { width: 1000, height: 300 },
            gap: GAP,
        };
        const placed = hoverDetailPlacement(input);
        expect(placed.side).toBe('right');
        expect(placed.fits).toBe(true);
        expect(placed.left).toBe(cell.right + GAP);
        expect(overlaps(cardRect(placed, input.card), cell)).toBe(false);
    });

    /**
     * No side at all: the card is clamped on screen rather than left half
     * off it, and says so. CDK's push would do this regardless.
     */
    it('reports a card with nowhere to go as not fitting, and keeps it on screen', () => {
        const input: HoverDetailPlacementInput = {
            grid: { left: 0, top: 0, right: 320, bottom: 200 },
            cell: { left: 10, right: 310, top: 70, bottom: 130 },
            card: { width: 300, height: 120 },
            viewport: { width: 320, height: 200 },
            gap: GAP,
        };
        const placed = hoverDetailPlacement(input);
        expect(placed.fits).toBe(false);
        expect(placed.top).toBeGreaterThanOrEqual(MARGIN);
        expect(placed.top + input.card.height).toBeLessThanOrEqual(200 - MARGIN);
    });
});

describe('hoverDetailPositions', () => {
    it('hangs the preferred position off the hovered cell, the other sides after it', () => {
        const { input } = placementFor(DESKTOP, 12, 3, { row: 0, col: 5 });
        const positions = hoverDetailPositions(input);
        const [below, above] = positions;
        // Under the cell: its bottom edge, plus the gap, is the card's top.
        expect(below).toMatchObject({
            originY: 'bottom',
            overlayY: 'top',
            offsetY: GAP,
            offsetX: hoverDetailPlacement(input).left - input.cell.left,
        });
        // Over it: the card's BOTTOM is pinned, so CDK needs no height.
        expect(above).toMatchObject({ originY: 'top', overlayY: 'bottom', offsetY: -GAP });
        // Beside it, both ways, as the last resorts — four sides, no repeats.
        expect(positions).toHaveLength(4);
        expect(positions[2]).toMatchObject({ originX: 'end', overlayX: 'start', offsetX: GAP });
        expect(positions[3]).toMatchObject({ originX: 'start', overlayX: 'end', offsetX: -GAP });
    });

    it('leads with the side the placement chose', () => {
        const { input } = placementFor(DESKTOP, 12, 5, { row: 4, col: 3 });
        const [first, second] = hoverDetailPositions(input);
        expect(first.overlayY).toBe('bottom');
        expect(second.overlayY).toBe('top');
    });

    /**
     * CDK re-derives every position from the origin's rect on each apply,
     * so the offsets are only right if the ORIGIN is the cell: a vertical
     * offset of exactly the gap cannot mean anything else.
     */
    it('measures every offset from the cell, not from the grid', () => {
        const { input } = placementFor(DESKTOP, 12, 3, { row: 2, col: 0 });
        const [below] = hoverDetailPositions(input);
        expect(below.offsetY).toBe(GAP);
        expect(below.offsetX).toBe(0);
    });
});
