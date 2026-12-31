import { BALANCE } from '../../config/balance.config';
import { NO_INSETS } from '../screen-notice/screen-notice-placement';
import { chatFooterWidth, chatMinWidth, cornerRect, entersCorner, fitsCorner, type PanelCorner } from './panel-corner';
import type { PanelFrame } from './panel-geometry';
import { parsePanelLayout } from './panel-layout';

const CORNER: PanelCorner = { left: 11, bottom: 757, maxWidth: 300, maxHeight: 460 };
const EM = 25.6;
const frame = (width = chatMinWidth(EM)): PanelFrame => ({
    viewport: { width: 1366, height: 768 },
    insets: NO_INSETS,
    emPx: EM,
    minSize: { width, height: BALANCE.chatFloat.minHeightEm * EM },
});
const layout = (widthPx: number, heightPx: number) => ({ x: 0, y: 1, widthEm: widthPx / EM, heightEm: heightPx / EM, corner: true as const });
const at = (left: number, bottom: number, width = 200, height = 200) => ({ left, top: bottom - height, right: left + width, bottom });

describe('the chat in the bottom-left corner (owner 2026-12-31)', () => {
    // The widget's em at the smallest, the normal and the largest HUD size.
    it.each([
        ['1366x768', [19.2, 25.6, 51.2], [160, 160, 230.4]],
        ['1920x1080', [27, 36, 72], [160, 162, 324]],
    ])('has one least width at %s, 150 to 170 CSS px at the normal HUD size', (_, ems, widths) => {
        expect(ems.map(chatMinWidth).map(width => Math.round(width * 10) / 10)).toEqual(widths);
        expect(chatMinWidth(ems[1])).toBeGreaterThanOrEqual(150);
        expect(chatMinWidth(ems[1])).toBeLessThanOrEqual(170);
        // The footer gives up its field before that, at every size.
        for (const em of ems) expect(chatFooterWidth(em, false)).toBeGreaterThan(chatMinWidth(em));
    });

    it('stands on the corner\'s left line and foot at the size the player made it', () => {
        expect(cornerRect(layout(200, 250), CORNER, frame())).toEqual(at(11, 757, 200, 250));
        expect(cornerRect(layout(900, 900), CORNER, frame()), 'held to the room').toEqual(at(11, 757, 300, 460));
        expect(cornerRect(layout(10, 10), CORNER, frame()), 'and to the least').toEqual(at(11, 757, 160, 4.5 * EM));
        // An open composer is wider than the log, past the room if it must be.
        expect(cornerRect(layout(200, 250), { ...CORNER, maxWidth: 180 }, frame(255))).toEqual(at(11, 757, 255, 250));
    });

    it('fits while it is no wider than the room, whatever the room was before', () => {
        expect([170, 200, 201, 199, 0].map(room => fitsCorner(200 / EM, EM, room))).toEqual([false, true, true, true, false]);
        expect(fitsCorner(1, EM, 159), 'the least width counts, not what was stored').toBe(true);
        expect(fitsCorner(1, EM, 150)).toBe(false);
    });

    it('takes a panel dropped near it, and never pulls back one stepping out of it', () => {
        expect(entersCorner(at(500, 400), at(40, 730), CORNER)).toBe(true);
        expect(entersCorner(at(500, 400), at(0, 768), CORNER), 'against the screen\'s own edges').toBe(true);
        expect(entersCorner(at(500, 400), at(80, 757), CORNER), 'along the foot').toBe(false);
        expect(entersCorner(at(11, 757), at(27, 757), CORNER), 'one step out').toBe(false);
        expect(entersCorner(at(43, 757), at(27, 757), CORNER), 'one step in').toBe(true);
        expect(entersCorner(at(11, 757), at(11, 757), CORNER), 'put back where it was').toBe(true);
    });

    it('is kept in the layout only as true', () => {
        const saved = layout(200, 250);
        expect(parsePanelLayout(saved)).toEqual(saved);
        expect(parsePanelLayout({ ...saved, corner: 'yes' })).not.toHaveProperty('corner');
    });
});
