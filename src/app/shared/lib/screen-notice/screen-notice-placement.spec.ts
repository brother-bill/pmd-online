import {
    NO_INSETS,
    noticeRectsIntersect,
    placeScreenNotice,
    type NoticeInsets,
    type NoticeRect,
    type ScreenNoticePlacementInput,
} from './screen-notice-placement';

/** A box from its left, top, width and height. */
const box = (left: number, top: number, width: number, height: number): NoticeRect => ({ left, top, right: left + width, bottom: top + height });

/** The placed notice's box. */
function placed(input: ScreenNoticePlacementInput): NoticeRect & { clear: boolean } {
    const at = placeScreenNotice(input);
    return { ...box(at.left, at.top, input.size.width, input.size.height), clear: at.clear };
}

/** Holds a placement to the rule: inside the safe bounds, and touching no obstacle grown by the margin. */
function expectClear(input: ScreenNoticePlacementInput, label: string): NoticeRect {
    const at = placed(input);
    const { viewport, insets, margin } = input;
    expect(at.clear, label).toBe(true);
    expect(at.left, `${label}: left`).toBeGreaterThanOrEqual(insets.left + margin);
    expect(at.top, `${label}: top`).toBeGreaterThanOrEqual(insets.top + margin);
    expect(at.right, `${label}: right`).toBeLessThanOrEqual(viewport.width - insets.right - margin);
    expect(at.bottom, `${label}: bottom`).toBeLessThanOrEqual(viewport.height - insets.bottom - margin);
    for (const [i, rect] of input.obstacles.entries()) {
        const grown = { left: rect.left - margin, top: rect.top - margin, right: rect.right + margin, bottom: rect.bottom + margin };
        expect(noticeRectsIntersect(at, grown), `${label}: obstacle ${i}`).toBe(false);
    }
    return at;
}

const MARGIN = 12;

describe('placeScreenNotice', () => {
    describe('a desktop (1920x1080)', () => {
        const viewport = { width: 1920, height: 1080 };
        // At 1080p the magnification is 3: the chat's 30em panel is 1080px wide.
        const size = { width: 720, height: 84 };
        const cameraTools = box(20, 20, 520, 64);
        const hubClock = box(1700, 20, 200, 48);
        const dockToggle = box(1700, 1000, 200, 64);

        it('takes the bottom center while nothing is there: the chat resting in the dock, folded to its footer', () => {
            const restingChat = box(12, 1010, 520, 58);
            const input = { viewport, insets: NO_INSETS, margin: MARGIN, size, obstacles: [cameraTools, hubClock, dockToggle, restingChat] };
            const at = expectClear(input, 'chat closed');
            expect(at.left).toBe(Math.round((1920 - 720) / 2));
            expect(at.bottom).toBe(1080 - MARGIN);
        });

        it('stands clear of the open chat in the bottom left, the owner\'s report (2026-11-30)', () => {
            // The open panel: 12px in, 1080 wide, 48dvh tall, and its unread badge on the corner.
            const openChat = box(12, 1080 - 12 - 518, 1080, 518);
            const badge = box(1070, 1080 - 12 - 530, 30, 30);
            const input = { viewport, insets: NO_INSETS, margin: MARGIN, size, obstacles: [cameraTools, hubClock, dockToggle, openChat, badge] };
            const at = expectClear(input, 'chat open');
            // The old spot, the view's bottom left, is exactly what it must not take.
            expect(noticeRectsIntersect(at, box(12, 1080 - 12 - 84, 720, 84))).toBe(false);
        });

        it('stands clear of a chat docked in the start corner beside the dock\'s end row', () => {
            const startLog = box(12, 760, 860, 308);
            const endRow = box(1100, 990, 808, 78);
            expectClear({ viewport, insets: NO_INSETS, margin: MARGIN, size, obstacles: [cameraTools, hubClock, startLog, endRow] }, 'both corners');
        });

        it('stays clear of a centerd banner at the top as well', () => {
            const openChat = box(12, 550, 1080, 518);
            const rejoin = box(560, 36, 800, 72);
            expectClear({ viewport, insets: NO_INSETS, margin: MARGIN, size, obstacles: [cameraTools, hubClock, dockToggle, openChat, rejoin] }, 'banner');
        });
    });

    describe('a phone held upright (390x844, a notch and a home bar)', () => {
        const viewport = { width: 390, height: 844 };
        const insets: NoticeInsets = { top: 47, right: 0, bottom: 34, left: 0 };
        const size = { width: 366, height: 70 };
        // The canvas strip on top, the opaque deck under it, the dock and the
        // chat under the strip, the camera tools in the strip's corner.
        const deck = box(0, 47 + 220, 390, 844 - 47 - 220);
        const cameraTools = box(52, 53, 150, 32);

        it('chat closed: above the deck, clear of the camera tools', () => {
            const dock = box(250, 47 + 220 + 64, 128, 40);
            const at = expectClear({ viewport, insets, margin: MARGIN, size, obstacles: [deck, cameraTools, dock] }, 'phone, chat closed');
            expect(at.bottom).toBeLessThanOrEqual(deck.top - MARGIN);
        });

        it('chat open: the composer docked under the strip and the keyboard band are both kept clear', () => {
            const composer = box(12, 47 + 220 + 64, 366, 300);
            const at = expectClear({ viewport, insets, margin: MARGIN, size, obstacles: [deck, cameraTools, composer] }, 'phone, chat open');
            expect(at.top).toBeGreaterThanOrEqual(insets.top + MARGIN);
        });
    });

    describe('a phone on its side (844x390, the notch on the left)', () => {
        const viewport = { width: 844, height: 390 };
        const insets: NoticeInsets = { top: 0, right: 0, bottom: 21, left: 47 };
        const size = { width: 400, height: 62 };
        // The translucent deck: shoulders top left and right, the stick and
        // the diamond in the bottom corners; the chat composing from the top.
        const deckParts = [box(59, 12, 72, 44), box(713, 12, 72, 44), box(380, 12, 84, 44), box(71, 230, 130, 130), box(640, 220, 180, 140)];

        it('chat closed: between the stick and the diamond', () => {
            const dockTop = box(560, 12, 140, 44);
            expectClear({ viewport, insets, margin: MARGIN, size, obstacles: [...deckParts, dockTop] }, 'landscape, chat closed');
        });

        it('chat open: the composer across the top is kept clear too', () => {
            const composer = box(59, 12, 726, 170);
            expectClear({ viewport, insets, margin: MARGIN, size, obstacles: [...deckParts, composer] }, 'landscape, chat open');
        });
    });

    it('a tablet (1180x820) with the chat open and the deck on its corners', () => {
        const viewport = { width: 1180, height: 820 };
        const size = { width: 560, height: 70 };
        const obstacles = [box(12, 12, 90, 48), box(1078, 12, 90, 48), box(40, 600, 160, 160), box(960, 580, 200, 200), box(12, 12, 700, 360)];
        expectClear({ viewport, insets: { top: 24, right: 0, bottom: 20, left: 0 }, margin: MARGIN, size, obstacles }, 'tablet');
    });

    it('keeps out of the safe-area insets even with nothing to avoid', () => {
        const viewport = { width: 844, height: 390 };
        const insets: NoticeInsets = { top: 10, right: 47, bottom: 21, left: 47 };
        const at = expectClear({ viewport, insets, margin: MARGIN, size: { width: 700, height: 60 }, obstacles: [] }, 'insets');
        expect(at.left).toBeGreaterThanOrEqual(59);
        expect(at.right).toBeLessThanOrEqual(844 - 59);
    });

    it('with no clear spot, covers the least it can and says so', () => {
        const viewport = { width: 400, height: 300 };
        const size = { width: 200, height: 60 };
        // Everything taken but a strip along the top that is too short for it.
        const obstacles = [box(0, 40, 400, 260)];
        const at = placed({ viewport, insets: NO_INSETS, margin: MARGIN, size, obstacles });
        expect(at.clear).toBe(false);
        expect(at.top).toBe(MARGIN);
    });

    it('ignores empty boxes (a folded panel, a display:none badge)', () => {
        const viewport = { width: 800, height: 600 };
        const size = { width: 300, height: 60 };
        const at = placed({ viewport, insets: NO_INSETS, margin: MARGIN, size, obstacles: [box(250, 528, 0, 0), box(0, 0, 0, 40)] });
        expect(at).toMatchObject({ left: 250, top: 528, clear: true });
    });

    it('keeps the start edge on screen when the notice is wider than the screen', () => {
        const at = placed({ viewport: { width: 300, height: 600 }, insets: NO_INSETS, margin: MARGIN, size: { width: 400, height: 60 }, obstacles: [] });
        expect(at.left).toBe(MARGIN);
    });
});

describe('noticeRectsIntersect', () => {
    it('counts shared area, not a shared edge', () => {
        expect(noticeRectsIntersect(box(0, 0, 10, 10), box(5, 5, 10, 10))).toBe(true);
        expect(noticeRectsIntersect(box(0, 0, 10, 10), box(10, 0, 10, 10))).toBe(false);
        expect(noticeRectsIntersect(box(0, 0, 10, 10), box(0, 10, 10, 10))).toBe(false);
    });

    it('stands at another anchor when the caller names one, and as near to it as is clear', () => {
        const input = {
            viewport: { width: 1000, height: 600 }, insets: { top: 20, right: 0, bottom: 0, left: 30 }, margin: 10,
            size: { width: 100, height: 50 }, anchor: { x: 0, y: 0 },
        };
        expect(placeScreenNotice({ ...input, obstacles: [] })).toEqual({ left: 40, top: 30, clear: true });
        const corner = { left: 0, top: 0, right: 400, bottom: 90 };
        expect(placeScreenNotice({ ...input, obstacles: [corner] })).toEqual({ left: 40, top: 100, clear: true });
    });
});
