import { NO_INSETS, noticeRectsIntersect, type NoticeRect } from '../screen-notice/screen-notice-placement';
import { clearSpan, growRect, placeFloatingPanel, safeViewport, type FloatingPanelPlacementInput } from './floating-panel-placement';

/** A box from its left, top, width and height. */
const box = (left: number, top: number, width: number, height: number): NoticeRect => ({ left, top, right: left + width, bottom: top + height });
const w = (rect: NoticeRect) => rect.right - rect.left;
const h = (rect: NoticeRect) => rect.bottom - rect.top;

const MARGIN = 12;

/** Holds a placement to the rule: inside the safe viewport, at least minSize, touching no obstacle grown by the margin. */
function expectClear(input: FloatingPanelPlacementInput, label: string): NoticeRect {
    const { rect, clear } = placeFloatingPanel(input);
    const bounds = safeViewport(input.viewport, input.insets);
    expect(clear, label).toBe(true);
    expect(rect.left, `${label}: left`).toBeGreaterThanOrEqual(bounds.left);
    expect(rect.top, `${label}: top`).toBeGreaterThanOrEqual(bounds.top);
    expect(rect.right, `${label}: right`).toBeLessThanOrEqual(bounds.right);
    expect(rect.bottom, `${label}: bottom`).toBeLessThanOrEqual(bounds.bottom);
    expect(w(rect), `${label}: width`).toBeGreaterThanOrEqual(input.minSize.width);
    expect(h(rect), `${label}: height`).toBeGreaterThanOrEqual(input.minSize.height);
    for (const [i, obstacle] of input.obstacles.entries()) {
        expect(noticeRectsIntersect(rect, growRect(obstacle, input.margin)), `${label}: obstacle ${i}`).toBe(false);
    }
    return rect;
}

describe('placeFloatingPanel', () => {
    describe('a desktop (1920x1080), the dungeon HUD', () => {
        const viewport = { width: 1920, height: 1080 };
        const minimap = box(1580, 16, 324, 240);
        const requests = box(1584, 270, 320, 160);
        const partyColumn = box(16, 16, 340, 520);
        const pill = box(760, 16, 400, 48);
        const bottomBar = box(560, 900, 1344, 164);
        const obstacles = [minimap, requests, partyColumn, pill, bottomBar];
        const minSize = { width: 360, height: 160 };

        it('keeps the preferred box when nothing is under it: the chat in the bottom left', () => {
            const preferred = box(12, 600, 520, 468);
            const rect = expectClear({ viewport, insets: NO_INSETS, margin: MARGIN, preferred, minSize, obstacles }, 'bottom left');
            expect(rect).toEqual(preferred);
        });

        it('cuts itself off short of the bar it would run into', () => {
            // 640 wide reaches past the bar's left edge (560 less the margin).
            const preferred = box(12, 600, 640, 468);
            const at = placeFloatingPanel({ viewport, insets: NO_INSETS, margin: MARGIN, preferred, minSize, obstacles });
            expect(at.inPlace).toBe(true);
            const rect = expectClear({ viewport, insets: NO_INSETS, margin: MARGIN, preferred, minSize, obstacles }, 'beside the bar');
            expect(rect.left).toBe(12);
            expect(rect.right).toBe(560 - MARGIN);
            expect(rect.bottom).toBe(1068);
        });

        it('never stands under the party column above it either', () => {
            const preferred = box(12, 400, 520, 668);
            const rect = expectClear({ viewport, insets: NO_INSETS, margin: MARGIN, preferred, minSize, obstacles }, 'under the column');
            expect(rect.top).toBe(536 + MARGIN);
            expect(rect.bottom).toBe(1068);
        });
    });

    describe('an ultrawide (3440x1440)', () => {
        const viewport = { width: 3440, height: 1440 };
        const minimap = box(3008, 20, 412, 320);
        const quickItems = box(2200, 1240, 1220, 180);
        const touchless = [minimap, quickItems];
        const minSize = { width: 480, height: 200 };

        it('a panel asked for the top right shrinks to the part of its box under the minimap, keeping its width', () => {
            const preferred = box(2900, 20, 520, 600);
            const rect = expectClear({ viewport, insets: NO_INSETS, margin: MARGIN, preferred, minSize, obstacles: touchless }, 'top right');
            // In place there is only 600 - 352 tall under the map, in the
            // preferred columns: that is the shrink, still above minSize.
            expect(rect.top).toBe(340 + MARGIN);
            expect(w(rect)).toBe(520);
            expect(rect.bottom).toBe(620);
        });

        it('a wide screen leaves the bottom left alone, so the chat keeps its full box there', () => {
            const preferred = box(16, 800, 1200, 624);
            const rect = expectClear({ viewport, insets: NO_INSETS, margin: MARGIN, preferred, minSize, obstacles: touchless }, 'bottom left');
            expect(rect).toEqual(preferred);
        });
    });

    describe('a short window (1280x480)', () => {
        const viewport = { width: 1280, height: 480 };
        const minimap = box(1040, 8, 232, 172);
        const bar = box(360, 380, 912, 92);
        const party = box(8, 8, 220, 300);
        const obstacles = [minimap, bar, party];

        it('the chat squeezes into what the bar and the party column leave in its corner', () => {
            const preferred = box(8, 120, 480, 352);
            const minSize = { width: 300, height: 120 };
            const rect = expectClear({ viewport, insets: NO_INSETS, margin: MARGIN, preferred, minSize, obstacles }, 'short');
            expect(rect.left).toBe(8);
            expect(rect.top).toBe(308 + MARGIN);
            expect(rect.right).toBe(360 - MARGIN);
            expect(rect.bottom).toBe(472);
        });

        it('keeps out of the safe-area insets', () => {
            const insets = { top: 0, right: 44, bottom: 21, left: 44 };
            const preferred = box(0, 300, 400, 180);
            const minSize = { width: 200, height: 60 };
            const rect = expectClear({ viewport, insets, margin: MARGIN, preferred, minSize, obstacles: [] }, 'insets');
            expect(rect.left).toBe(44);
            expect(rect.bottom).toBe(480 - 21);
        });
    });

    describe('shrink before move', () => {
        const viewport = { width: 1000, height: 800 };

        it('shrinks to a clear part of the preferred box while one of minSize is left, rather than moving to a full-size spot', () => {
            const preferred = box(100, 400, 400, 300);
            // Covers the preferred box's right half; the whole left of the screen is free elsewhere.
            const obstacle = box(300, 300, 200, 500);
            const at = placeFloatingPanel({ viewport, insets: NO_INSETS, margin: 0, preferred, minSize: { width: 150, height: 150 }, obstacles: [obstacle] });
            expect(at).toEqual({ rect: box(100, 400, 200, 300), clear: true, inPlace: true });
        });

        it('moves once a minSize part no longer fits in place, to the nearest clear spot, as large as that spot allows', () => {
            const preferred = box(100, 400, 400, 300);
            const obstacle = box(300, 300, 200, 500);
            const at = placeFloatingPanel({ viewport, insets: NO_INSETS, margin: 0, preferred, minSize: { width: 250, height: 150 }, obstacles: [obstacle] });
            // The 300 columns left of the obstacle are nearer than the full
            // 400x300 above it or right of it (centers 150 against 400 away).
            expect(at).toEqual({ rect: box(0, 400, 300, 300), clear: true, inPlace: false });
        });

        it('moves at the full preferred size when the nearest clear spot holds it', () => {
            const preferred = box(400, 400, 300, 300);
            const obstacle = box(380, 350, 520, 400);
            const at = placeFloatingPanel({ viewport, insets: NO_INSETS, margin: 0, preferred, minSize: { width: 100, height: 100 }, obstacles: [obstacle] });
            expect(at.inPlace).toBe(false);
            expect(at.clear).toBe(true);
            expect(w(at.rect)).toBe(300);
            expect(h(at.rect)).toBe(300);
            expect(noticeRectsIntersect(at.rect, obstacle)).toBe(false);
        });

        it('takes the larger of two clear parts in place', () => {
            const preferred = box(0, 0, 600, 400);
            // A pillar a third of the way in: 180 wide on its left, 360 on its right.
            const pillar = box(180, 0, 60, 400);
            const at = placeFloatingPanel({ viewport, insets: NO_INSETS, margin: 0, preferred, minSize: { width: 100, height: 100 }, obstacles: [pillar] });
            expect(at.rect).toEqual(box(240, 0, 360, 400));
        });

        it('grows obstacles by the margin before it measures', () => {
            const preferred = box(0, 0, 400, 400);
            const obstacle = box(300, 0, 100, 400);
            const at = placeFloatingPanel({ viewport, insets: NO_INSETS, margin: 20, preferred, minSize: { width: 100, height: 100 }, obstacles: [obstacle] });
            expect(at.rect).toEqual(box(0, 0, 280, 400));
        });
    });

    describe('no clear spot', () => {
        it('a screen full of controls: a minSize box over the least of them, and clear false', () => {
            const viewport = { width: 800, height: 400 };
            // Everything covered but a 100x100 hole; the panel needs 200x150.
            const obstacles = [box(0, 0, 800, 150), box(0, 250, 800, 150), box(0, 150, 350, 100), box(450, 150, 350, 100)];
            const preferred = box(0, 0, 400, 300);
            const at = placeFloatingPanel({ viewport, insets: NO_INSETS, margin: 0, preferred, minSize: { width: 200, height: 150 }, obstacles });
            expect(at.clear).toBe(false);
            expect(at.inPlace).toBe(false);
            expect(w(at.rect)).toBe(200);
            expect(h(at.rect)).toBe(150);
            // The least it can cover is 200x150 less the 100x100 hole.
            const covered = obstacles.reduce((sum, o) => {
                const iw = Math.min(at.rect.right, o.right) - Math.max(at.rect.left, o.left);
                const ih = Math.min(at.rect.bottom, o.bottom) - Math.max(at.rect.top, o.top);
                return sum + (iw > 0 && ih > 0 ? iw * ih : 0);
            }, 0);
            expect(covered).toBe(200 * 150 - 100 * 100);
        });

        it('an open move wheel over the whole screen leaves no clear spot at all', () => {
            const viewport = { width: 1920, height: 1080 };
            const wheel = box(0, 0, 1920, 1080);
            const at = placeFloatingPanel({ viewport, insets: NO_INSETS, margin: MARGIN, preferred: box(12, 600, 520, 468), minSize: { width: 360, height: 160 }, obstacles: [wheel] });
            expect(at.clear).toBe(false);
            expect(w(at.rect)).toBe(360);
            expect(h(at.rect)).toBe(160);
        });
    });

    it('ignores zero-size obstacles', () => {
        const preferred = box(10, 10, 200, 200);
        const at = placeFloatingPanel({ viewport: { width: 400, height: 400 }, insets: NO_INSETS, margin: MARGIN, preferred, minSize: { width: 100, height: 100 }, obstacles: [box(50, 50, 0, 80)] });
        expect(at).toEqual({ rect: preferred, clear: true, inPlace: true });
    });

    it('moves a preferred box that hangs off the screen back inside before anything else', () => {
        const at = placeFloatingPanel({ viewport: { width: 400, height: 400 }, insets: NO_INSETS, margin: 0, preferred: box(300, 300, 200, 200), minSize: { width: 50, height: 50 }, obstacles: [] });
        expect(at.rect).toEqual(box(200, 200, 200, 200));
    });
});

describe('clearSpan', () => {
    const bounds = box(0, 0, 1920, 1080);

    it('measures up to the nearest obstacle in its own columns, and down to the bounds', () => {
        const rect = box(12, 900, 520, 168);
        const party = box(16, 16, 340, 520);
        const minimap = box(1580, 16, 324, 240);
        expect(clearSpan(rect, [party, minimap], bounds)).toEqual({ above: 1068 - 536, below: 1080 - 900 });
    });

    it('keeps the margin from what it stops at', () => {
        const rect = box(12, 900, 520, 168);
        const party = box(16, 16, 340, 520);
        expect(clearSpan(rect, [party], bounds, MARGIN)).toEqual({ above: 1068 - 548, below: 1080 - 900 });
    });

    it('an obstacle outside its columns does not count', () => {
        const rect = box(12, 900, 520, 168);
        expect(clearSpan(rect, [box(600, 0, 200, 1080)], bounds)).toEqual({ above: 1068, below: 180 });
    });

    it('an obstacle across the foot leaves nothing above it; one across the top nothing below', () => {
        const rect = box(100, 500, 200, 200);
        expect(clearSpan(rect, [box(150, 650, 50, 100)], bounds).above).toBe(0);
        expect(clearSpan(rect, [box(150, 450, 50, 100)], bounds).below).toBe(0);
    });

    it('an obstacle inside the box stops both ways at its edges', () => {
        const rect = box(100, 400, 200, 400);
        expect(clearSpan(rect, [box(150, 500, 50, 100)], bounds)).toEqual({ above: 800 - 600, below: 500 - 400 });
    });
});
