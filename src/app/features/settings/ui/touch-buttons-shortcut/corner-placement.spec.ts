import { NO_INSETS, noticeRectsIntersect, type NoticeRect } from '../../../../shared/lib/screen-notice/screen-notice-placement';
import { placeNearCorner } from './corner-placement';

const VIEWPORT = { width: 1204, height: 625 };
const SIZE = { width: 130, height: 44 };
const at = (obstacles: readonly NoticeRect[], held: { left: number; top: number } | null = null) =>
    placeNearCorner({ viewport: VIEWPORT, insets: NO_INSETS, margin: 12, size: SIZE, obstacles }, held);

describe('placeNearCorner', () => {
    it('stands in the bottom right corner of an empty screen', () => {
        expect(at([])).toEqual({ left: 1204 - 12 - 130, top: 625 - 12 - 44, clear: true });
    });

    it('takes the next free corner rather than leaving a taken one behind', () => {
        const panel: NoticeRect = { left: 800, top: 250, right: 1204, bottom: 625 };
        expect(at([panel])).toEqual({ left: 1062, top: 12, clear: true });
    });

    it('stands beside a small button docked in the bottom right, not across the screen from it', () => {
        const friends: NoticeRect = { left: 1080, top: 569, right: 1192, bottom: 613 };
        const spot = at([friends]);
        expect(spot).toMatchObject({ clear: true });
        expect(Math.hypot(spot.left - 1062, spot.top - 569)).toBeLessThanOrEqual(2 * SIZE.width);
        expect(spot.left).toBeGreaterThan(602);
        expect(spot.top).toBeGreaterThan(312);
    });

    it('with every corner taken, stands clear beside the corner piece it is nearest to', () => {
        const corners: NoticeRect[] = [
            { left: 0, top: 0, right: 300, bottom: 200 },
            { left: 1000, top: 0, right: 1204, bottom: 200 },
            { left: 0, top: 400, right: 400, bottom: 625 },
            { left: 1100, top: 565, right: 1204, bottom: 625 },
        ];
        const spot = at(corners);
        expect(spot.clear).toBe(true);
        const box = { left: spot.left, top: spot.top, right: spot.left + SIZE.width, bottom: spot.top + SIZE.height };
        for (const rect of corners) expect(noticeRectsIntersect(box, rect)).toBe(false);
        // Just above the small piece in the bottom right.
        expect(spot).toMatchObject({ left: 1062, top: 565 - 12 - 44 });
    });

    it('stays where it is while that is clear, and moves when something comes over it or the screen turns', () => {
        const held = { left: 1062, top: 12 };
        expect(at([], held)).toEqual({ ...held, clear: true });
        const minimap: NoticeRect = { left: 1000, top: 0, right: 1204, bottom: 200 };
        expect(at([minimap], held)).toMatchObject({ left: 1062, top: 569 });
        expect(
            placeNearCorner({ viewport: { width: 625, height: 1204 }, insets: NO_INSETS, margin: 12, size: SIZE, obstacles: [] }, held),
        ).toEqual({ left: 625 - 12 - 130, top: 1204 - 12 - 44, clear: true });
    });
});
