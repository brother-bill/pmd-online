import {
    clampPanelRect,
    collapsedDragRects,
    layoutToRect,
    movedRect,
    rectToLayout,
    resizedRect,
    solveFloatingRect,
    type PanelFrame,
    type ResizeInput,
} from './panel-geometry';
import { NO_INSETS, type NoticeRect } from '../screen-notice/screen-notice-placement';

/** A 1920x1080 desktop at the shipped magnification: 36px to the widget's em. */
const FRAME: PanelFrame = {
    viewport: { width: 1920, height: 1080 },
    insets: NO_INSETS,
    emPx: 36,
    minSize: { width: 432, height: 162 },
};

const POINTER: ResizeInput = { by: 'pointer' };
/** Steps whose first step up was one 16px step. */
const STEP16: ResizeInput = { by: 'step', firstUp: 16 };
const BY = { pointer: POINTER, step: STEP16 } as const;

const rect = (left: number, top: number, width: number, height: number): NoticeRect => ({
    left,
    top,
    right: left + width,
    bottom: top + height,
});

describe('panel-geometry', () => {
    describe('layoutToRect / rectToLayout', () => {
        it('reads x and y as fractions of the travel, and the size in em', () => {
            const at = layoutToRect({ x: 0, y: 1, widthEm: 20, heightEm: 10 }, FRAME);
            expect(at).toEqual(rect(0, 1080 - 360, 720, 360));
            const right = layoutToRect({ x: 1, y: 0, widthEm: 20, heightEm: 10 }, FRAME);
            expect(right).toEqual(rect(1920 - 720, 0, 720, 360));
            const middle = layoutToRect({ x: 0.5, y: 0.5, widthEm: 20, heightEm: 10 }, FRAME);
            expect(middle).toEqual(rect(600, 360, 720, 360));
        });

        it('round-trips a rectangle through a saved layout', () => {
            const start = rect(300, 200, 600, 300);
            const layout = rectToLayout(start, FRAME);
            const back = layoutToRect(layout, FRAME);
            for (const edge of ['left', 'top', 'right', 'bottom'] as const) {
                expect(back[edge]).toBeCloseTo(start[edge], 0);
            }
        });

        it('keeps the same place on another screen size, as fractions', () => {
            const layout = rectToLayout(rect(1920 - 720, 1080 - 360, 720, 360), FRAME);
            expect(layout.x).toBe(1);
            expect(layout.y).toBe(1);
            const small = layoutToRect(layout, { ...FRAME, viewport: { width: 1280, height: 720 } });
            expect(small.right).toBe(1280);
            expect(small.bottom).toBe(720);
        });

        it('scales the size with the UI size (the em), never past the screen', () => {
            const layout = { x: 0, y: 1, widthEm: 20, heightEm: 10 };
            const bigger = layoutToRect(layout, { ...FRAME, emPx: 48 });
            expect(bigger.right - bigger.left).toBe(960);
            const huge = layoutToRect({ ...layout, widthEm: 100, heightEm: 100 }, FRAME);
            expect(huge).toEqual(rect(0, 0, 1920, 1080));
        });

        it('holds a layout to the minimum size', () => {
            const tiny = layoutToRect({ x: 0, y: 1, widthEm: 1, heightEm: 1 }, FRAME);
            expect(tiny.right - tiny.left).toBe(432);
            expect(tiny.bottom - tiny.top).toBe(162);
        });

        it('saves 0 on an axis the panel fills', () => {
            const layout = rectToLayout(rect(0, 0, 1920, 300), FRAME);
            expect(layout.x).toBe(0);
        });

        it('keeps a top inset (the head riding above the box) out of the travel', () => {
            const frame = { ...FRAME, insets: { ...NO_INSETS, top: 14 } };
            const top = layoutToRect({ x: 0, y: 0, widthEm: 20, heightEm: 10 }, frame);
            expect(top.top).toBe(14);
        });
    });

    describe('clampPanelRect (what a drop saves)', () => {
        it('moves a box back inside the screen rather than cutting it', () => {
            expect(clampPanelRect(rect(1800, -50, 600, 300), FRAME)).toEqual(rect(1320, 0, 600, 300));
        });

        it('holds the minimum size and the screen size', () => {
            expect(clampPanelRect(rect(10, 10, 50, 50), FRAME)).toEqual(rect(10, 10, 432, 162));
            expect(clampPanelRect(rect(0, 0, 3000, 2000), FRAME)).toEqual(rect(0, 0, 1920, 1080));
        });
    });

    describe('movedRect', () => {
        it('moves by the delta and stops at the screen edges', () => {
            const start = rect(100, 600, 600, 300);
            expect(movedRect(start, 50, -40, FRAME)).toEqual(rect(150, 560, 600, 300));
            expect(movedRect(start, -500, 900, FRAME)).toEqual(rect(0, 780, 600, 300));
        });
    });

    describe('resizedRect (the top-right grip, anchored bottom-left)', () => {
        const start = rect(100, 600, 600, 300);

        it('grows right and up, keeping the left edge and the foot', () => {
            const grown = resizedRect(start, 80, -60, FRAME);
            expect(grown).toEqual({ left: 100, right: 780, top: 540, bottom: 900 });
        });

        it('shrinks left and down, never under the minimum', () => {
            const shrunk = resizedRect(start, -1000, 1000, FRAME);
            expect(shrunk).toEqual({ left: 100, right: 532, top: 738, bottom: 900 });
        });

        it('stops at the screen edges opposite the anchor', () => {
            const grown = resizedRect(start, 5000, -5000, FRAME);
            expect(grown).toEqual({ left: 100, right: 1920, top: 0, bottom: 900 });
        });
    });

    describe('collapsedDragRects (a folded or faded panel, #6941 bug 1)', () => {
        // Folded to two lines: 96px drawn, 360px when expanded, its foot at 900.
        const start = rect(100, 804, 600, 96);
        const EXPANDED = 360;

        it('moves the drawn box at its own height, with the expanded box on the same foot', () => {
            const { drawn, expanded } = collapsedDragRects('move', start, EXPANDED, 50, -40, FRAME);
            expect(drawn).toEqual(rect(150, 764, 600, 96));
            expect(expanded).toEqual(rect(150, 860 - EXPANDED, 600, EXPANDED));
        });

        it('never raises the drawn box to the minimum height', () => {
            const footer = rect(100, 860, 600, 40);
            const { drawn } = collapsedDragRects('move', footer, EXPANDED, 0, -100, FRAME);
            expect(drawn.bottom - drawn.top).toBe(40);
            expect(drawn.bottom).toBe(800);
        });

        it('holds the foot where the expanded panel still fits above it, and both boxes agree', () => {
            const { drawn, expanded } = collapsedDragRects('move', start, EXPANDED, 0, -5000, FRAME);
            expect(expanded).toEqual(rect(100, 0, 600, EXPANDED));
            expect(drawn.bottom).toBe(EXPANDED);
            expect(drawn.bottom - drawn.top).toBe(96);
            const low = collapsedDragRects('move', start, EXPANDED, 0, 5000, FRAME);
            expect(low.drawn.bottom).toBe(1080);
            expect(low.expanded.bottom).toBe(1080);
        });

        it('keeps the expanded box to the minimum size, grown up from the foot', () => {
            const { expanded } = collapsedDragRects('move', start, 20, 0, 0, FRAME);
            expect(expanded.bottom - expanded.top).toBe(162);
            expect(expanded.bottom).toBe(900);
        });

        it('resizes sideways in width only: the left edge, the foot and both heights stay', () => {
            for (const input of ['pointer', 'step'] as const) {
                const { drawn, expanded, unfolded, expands } = collapsedDragRects('resize', start, EXPANDED, 80, 0, FRAME, BY[input]);
                expect(unfolded).toBe(false);
                expect(expands).toBe(false);
                expect(drawn).toEqual(rect(100, 804, 680, 96));
                expect(expanded).toEqual(rect(100, 900 - EXPANDED, 680, EXPANDED));
                // Down never pulls it shorter than its collapsed self.
                const narrow = collapsedDragRects('resize', start, EXPANDED, -5000, 5000, FRAME, BY[input]);
                expect(narrow.unfolded).toBe(false);
                expect(narrow.drawn).toEqual(rect(100, 804, 432, 96));
                expect(narrow.expanded.bottom - narrow.expanded.top).toBe(EXPANDED);
            }
        });

        it('says a move never grows it', () => {
            const moved = collapsedDragRects('move', start, EXPANDED, 0, -300, FRAME, STEP16);
            expect(moved.unfolded).toBe(false);
            expect(moved.expands).toBe(false);
        });

        describe('by a pointer (owner 2026-12-17: no abrupt snapping)', () => {
            it('follows the grip up from the collapsed height, never snapping to the minimum or the expanded height', () => {
                for (const dy of [-1, -10, -40, -65, -66, -100, -300]) {
                    const { drawn, unfolded } = collapsedDragRects('resize', start, EXPANDED, 80, dy, FRAME, POINTER);
                    expect(unfolded).toBe(true);
                    expect(drawn).toEqual(rect(100, 804 + dy, 680, 96 - dy));
                }
            });

            it('let go short of the minimum height, stays collapsed: only the width is kept', () => {
                for (const dy of [-4, -30, -65]) {
                    const { expanded, expands } = collapsedDragRects('resize', start, EXPANDED, 80, dy, FRAME, POINTER);
                    expect(expands).toBe(false);
                    expect(expanded).toEqual(rect(100, 900 - EXPANDED, 680, EXPANDED));
                }
            });

            it('let go at the minimum height or past it, expands at the dragged size on the same left edge and foot', () => {
                const atMin = collapsedDragRects('resize', start, EXPANDED, 80, -66, FRAME, POINTER);
                expect(atMin.expands).toBe(true);
                expect(atMin.expanded).toEqual(rect(100, 900 - 162, 680, 162));
                const { drawn, expanded, expands } = collapsedDragRects('resize', start, EXPANDED, 80, -300, FRAME, POINTER);
                expect(expands).toBe(true);
                expect(drawn).toEqual(rect(100, 504, 680, 396));
                expect(expanded).toEqual(drawn);
            });

            it('grows no further than the top of the safe viewport', () => {
                const { drawn, expanded } = collapsedDragRects('resize', start, EXPANDED, 0, -5000, FRAME, POINTER);
                expect(drawn).toEqual(rect(100, 0, 600, 900));
                expect(expanded).toEqual(drawn);
            });
        });

        describe('by a step (an arrow, the d-pad, the stick)', () => {
            it('expands to the minimum height on the first step up, drawn and saved alike', () => {
                const { drawn, expanded, unfolded, expands } = collapsedDragRects('resize', start, EXPANDED, 0, -16, FRAME, STEP16);
                expect(unfolded).toBe(true);
                expect(expands).toBe(true);
                expect(drawn).toEqual(rect(100, 900 - 162, 600, 162));
                expect(expanded).toEqual(drawn);
            });

            it('grows by every step after it, from the minimum, on the same left edge and foot: no press is swallowed', () => {
                for (const steps of [2, 3, 4, 10]) {
                    const { drawn, expanded } = collapsedDragRects('resize', start, EXPANDED, 16, -16 * steps, FRAME, STEP16);
                    expect(drawn).toEqual(rect(100, 900 - (162 + 16 * (steps - 1)), 616, 162 + 16 * (steps - 1)));
                    expect(expanded).toEqual(drawn);
                }
            });

            it('takes a large first step (Shift) as the expand too, and counts the steps after it from there', () => {
                const shift: ResizeInput = { by: 'step', firstUp: 64 };
                expect(collapsedDragRects('resize', start, EXPANDED, 0, -64, FRAME, shift).drawn.top).toBe(900 - 162);
                expect(collapsedDragRects('resize', start, EXPANDED, 0, -80, FRAME, shift).drawn.top).toBe(900 - 178);
            });

            it('goes back to collapsed when the steps come back down to where they began', () => {
                const back = collapsedDragRects('resize', start, EXPANDED, 0, 0, FRAME, STEP16);
                expect(back.unfolded).toBe(false);
                expect(back.drawn).toEqual(start);
            });

            it('steps up from a collapsed panel already past the minimum by the step itself', () => {
                const high = rect(100, 700, 600, 200);
                const { drawn } = collapsedDragRects('resize', high, EXPANDED, 0, -16, FRAME, STEP16);
                expect(drawn).toEqual(rect(100, 684, 600, 216));
            });

            it('grows no further than the top of the safe viewport', () => {
                const { drawn } = collapsedDragRects('resize', start, EXPANDED, 0, -5000, FRAME, STEP16);
                expect(drawn).toEqual(rect(100, 0, 600, 900));
            });
        });
    });

    describe('solveFloatingRect', () => {
        const layout = rectToLayout(rect(100, 600, 600, 300), FRAME);
        const solve = (obstacles: NoticeRect[]) => solveFloatingRect(layout, { ...FRAME, margin: 16, obstacles });

        it('draws the saved box where nothing is in the way', () => {
            const at = solve([]);
            expect(at.left).toBeCloseTo(100, 0);
            expect(at.top).toBeCloseTo(600, 0);
            expect(at.right - at.left).toBeCloseTo(600, 0);
        });

        it('keeps off a marked piece, by the margin', () => {
            // A menu over the box's right half.
            const menu = rect(500, 500, 400, 500);
            const at = solve([menu]);
            expect(at.right).toBeLessThanOrEqual(menu.left - 16);
            expect(at.right - at.left).toBeGreaterThanOrEqual(432);
        });

        it('moves when shrinking would go under the minimum size', () => {
            const wall = rect(0, 400, 1920, 680);
            const at = solve([wall]);
            expect(at.bottom).toBeLessThanOrEqual(wall.top - 16);
            expect(at.bottom - at.top).toBeGreaterThanOrEqual(162);
        });

        it('takes a tight height before it covers anything, and only then', () => {
            // 120 clear between two walls, and the least is 162.
            const walls = [rect(0, 0, 1920, 500), rect(0, 652, 1920, 428)];
            const tight = (obstacles: NoticeRect[]) => solveFloatingRect(layout, { ...FRAME, margin: 16, obstacles, tightHeight: 100 });
            const at = tight(walls);
            expect([at.top, at.bottom]).toEqual([516, 636]);
            expect(tight([rect(0, 400, 1920, 680)]), 'room for the least of it').toEqual(solve([rect(0, 400, 1920, 680)]));
        });

        it('never writes the saved layout: the same layout solves back when the piece goes', () => {
            solve([rect(500, 500, 400, 500)]);
            expect(solve([])).toEqual(solve([]));
            expect(solve([]).left).toBeCloseTo(100, 0);
        });
    });
});
