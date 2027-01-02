import type { HudPlace } from '../../../../core/services/ui-settings/hud-piece-prefs';
import { BALANCE } from '../../../../shared/config/balance.config';
import type { NoticeRect } from '../../../../shared/lib/screen-notice/screen-notice-placement';
import { layoutToRect } from '../../../../shared/lib/floating-panel/panel-geometry';
import { HUD_ARRANGE_PIECES, HUD_NINE, arrangeable, besideBar, canHide, canStand, growsTo, hiddenMovesBox, land, nineBox, nineOf, percent, resize, reveal, sameBox, sizeAxes, step, type HudArrangePiece, type HudChange } from './hud-arrange';
import type { HudArrangeLog, HudArrangeView } from './hud-arranger';
import { layoutHud, type HudLayoutInput, type HudLayoutPiece } from './hud-layout';

/** The real HUD's boxes at 1920x1080, normal text (`hud-arranger.spec.ts`). */
const box = (left: number, top: number, right: number, bottom: number): NoticeRect => ({ left, top, right, bottom });
const LEAST = { minimap: { width: 240, height: 120 }, requests: { width: 240, height: 48 } };
const WANT = 164;
const PIECES: HudLayoutInput['pieces'] = {
    'move-bar': { usual: box(477, 908, 1904, 1064) },
    vitals: { usual: box(573, 16, 847, 113) },
    minimap: { usual: box(1554, 16, 1904, 224), least: LEAST.minimap, keepsShape: true },
    party: { usual: box(16, 16, 381, 715) },
    log: { usual: box(16, 732, 318, 1064), fixed: true },
    requests: { usual: box(1584, 232, 1904, 232 + WANT), least: LEAST.requests, fullHeight: WANT },
    floor: { usual: box(857, 33, 1064, 96) },
    toolbar: { usual: box(1722, 843, 1904, 902) },
};
const RISE = 190 / 334;

const LOG: HudArrangeLog = {
    frame: { viewport: { width: 1920, height: 1080 }, insets: { left: 0, top: 14, right: 0, bottom: 0 }, emPx: 36, minSize: { width: 162, height: 162 } },
    left: 0, top: 0, scale: 1, head: 14, usual: { width: 302, height: 332 }, opensTo: null, line: false, onBar: null,
};
const MOVES = { width: 1002, least: 300, most: 1002 };

function view(changed: Partial<Record<HudArrangePiece, Partial<HudLayoutPiece>>> = {}, more: Partial<HudArrangeView> = {}): HudArrangeView {
    const pieces = { ...PIECES };
    for (const id of HUD_ARRANGE_PIECES) if (changed[id]) pieces[id] = { ...pieces[id]!, ...changed[id] };
    const input: HudLayoutInput = {
        box: { width: 1920, height: 1080 }, edges: { left: 16, top: 16, right: 16, bottom: 16 }, middle: box(780, 241, 1140, 601), pieces,
    };
    const { boxes, arranged } = layoutHud(input);
    return { input, boxes, arranged, requestsWant: WANT, mapRise: RISE, realPx: 1, partyFolded: false, moves: MOVES, log: LOG, hidden: HUD_ARRANGE_PIECES.filter(id => pieces[id]?.hidden), hiddenMoves: null, ...more };
}

/** The view once `change` is stored, as the arranger would measure it. */
function after(now: HudArrangeView, id: HudArrangePiece, { change }: HudChange): HudArrangeView {
    const piece = now.input.pieces[id]!;
    return view({ [id]: { place: 'place' in change ? change.place : piece.place, size: piece.size } });
}

describe('moving a piece in the arrange mode (doc 116 §4, §7)', () => {
    it('lands where it is let go, and is drawn there once it is kept', () => {
        const now = view();
        const landing = land(now, 'minimap', box(400, 620, 750, 828))!;
        expect(sameBox(landing.box, box(400, 620, 750, 828))).toBe(true);
        expect(sameBox(after(now, 'minimap', landing).boxes.minimap!, landing.box)).toBe(true);
    });

    it('lands beside what it is let go on, and moves nothing else', () => {
        const now = view();
        for (const onto of [now.boxes.vitals!, now.boxes.party!, now.boxes.log!, now.input.middle]) {
            const landing = land(now, 'requests', onto)!;
            const then = after(now, 'requests', landing).boxes;
            for (const id of Object.keys(PIECES) as (keyof typeof PIECES)[]) {
                if (id !== 'requests') expect(then[id], `${id}`).toEqual(now.boxes[id]);
                const other = id === 'requests' ? now.input.middle : then[id]!;
                expect(Math.min(landing.box.right - other.left, other.right - landing.box.left, landing.box.bottom - other.top, other.bottom - landing.box.top), `${id}`).toBeLessThanOrEqual(1);
            }
        }
    });

    it('comes wholly onto the screen from past its edge', () => {
        expect(sameBox(land(view(), 'minimap', box(1700, 500, 2050, 708))!.box, box(1554, 500, 1904, 708))).toBe(true);
    });

    it('stores no place for a piece let go where it usually is', () => {
        const moved = view({ minimap: { place: { x: 'left', dxEm: 11, y: 'bottom', dyEm: 8 } } });
        expect(land(moved, 'minimap', PIECES.minimap!.usual)!.change).toEqual({ place: undefined });
        expect(land(moved, 'minimap', box(1500, 300, 1850, 508))!.change.place).toBeDefined();
    });

    it('takes a piece to each of the nine places, or as near as there is room', () => {
        const now = view();
        const at = HUD_NINE.map(nine => {
            const wanted = nineBox(now, 'minimap', nine)!;
            expect(nineOf(now, 'minimap', wanted)).toBe(nine);
            return { nine, exact: sameBox(land(now, 'minimap', wanted)!.box, wanted) };
        });
        // Free on a screen with today's layout: where it already is, and the right edge under the requests.
        expect(at.filter(each => each.exact).map(each => each.nine)).toEqual(['top-right', 'right']);
    });

    it('has only the pieces that are on the screen', () => {
        const now = view();
        expect(arrangeable(now)).toEqual(['party', 'vitals', 'floor', 'minimap', 'requests', 'toolbar', 'move-bar', 'log']);
        const { minimap: _hidden, ...boxes } = now.boxes;
        expect(arrangeable({ ...now, boxes, log: null })).toEqual(['party', 'vitals', 'floor', 'requests', 'toolbar', 'move-bar']);
        expect(land({ ...now, input: { ...now.input, pieces: {} } }, 'minimap', now.input.middle)).toBeNull();
    });
});

describe('a hidden piece in the arrange mode (doc 116 §10)', () => {
    const over = (a: NoticeRect, b: NoticeRect) => Math.min(a.right - b.left, b.right - a.left, a.bottom - b.top, b.bottom - a.top) > 1;

    it('gives its room to any other piece, which stands there and moves nothing', () => {
        const now = view({ requests: { hidden: true } });
        const landing = land(now, 'vitals', PIECES.requests!.usual)!;
        expect(landing.box.right, 'over the place of the requests').toBeGreaterThan(PIECES.requests!.usual.left);
        const then = view({ requests: { hidden: true }, vitals: { place: landing.change.place } });
        expect(sameBox(then.boxes.vitals!, landing.box)).toBe(true);
        expect(over(then.boxes.requests!, then.boxes.vitals!), 'its outline is beside what took its place').toBe(false);
    });

    it('comes back where it was, and to the nearest free place where that is taken', () => {
        const alone = view({ requests: { hidden: true } });
        expect(reveal(alone, 'requests')).toEqual({ change: {}, box: PIECES.requests!.usual });

        const place = land(alone, 'floor', PIECES.requests!.usual)!.change.place;
        const taken = view({ requests: { hidden: true }, floor: { place } });
        const back = reveal(taken, 'requests')!;
        expect(back.change.place).toBeDefined();
        const then = view({ requests: { place: back.change.place }, floor: { place } });
        expect(sameBox(then.boxes.floor!, taken.boxes.floor!), 'nothing else moved').toBe(true);
        expect(sameBox(then.boxes.requests!, back.box)).toBe(true);
    });

    it('shows the moves off the bar beside it, on the side the bar grows to', () => {
        const short = box(1479, 908, 1904, 1064);
        const at = (place?: HudPlace) => view({ 'move-bar': { usual: short, place } }, { moves: null, hiddenMoves: 1002 });
        expect(hiddenMovesBox(at())).toEqual(box(477, 908, 1479, 1064));
        const left = at({ x: 'left', dxEm: 0, y: 'bottom', dyEm: 0 });
        expect(hiddenMovesBox({ ...left, boxes: { ...left.boxes, 'move-bar': box(16, 908, 441, 1064) } })).toEqual(box(441, 908, 1443, 1064));
        expect(hiddenMovesBox(view())).toBeNull();
    });

    it('may be any piece but HP and Belly', () => {
        expect(HUD_ARRANGE_PIECES.filter(id => !canHide(id))).toEqual(['vitals']);
    });
});

describe('sizing a piece in the arrange mode (doc 116 §3)', () => {
    it('steps the map in its own shape, away from the edge it stands at', () => {
        const now = view();
        expect(growsTo(now, 'minimap')).toEqual({ x: 'left', y: 'down' });
        const larger = step(now, 'minimap', 'width', 1)!;
        expect(larger.change.widthEm).toBeCloseTo(374 / 36, 3);
        expect([larger.box.left, larger.box.top, larger.box.right]).toEqual([1530, 16, 1904]);
        expect(larger.box.bottom).toBeCloseTo(224 + 24 * RISE, 1);
    });

    it('stops at the least and the most, and stores nothing at the usual size', () => {
        const now = view();
        expect(resize(now, 'minimap', { width: 5000 })!.change.widthEm).toBeCloseTo(600 / 36, 3);
        expect(resize(now, 'minimap', { width: 1 })!.change.widthEm).toBeCloseTo(240 / 36, 3);
        const small = view({ minimap: { size: { width: 240, height: 224 - 110 * RISE - 16 } } });
        expect(step(small, 'minimap', 'width', -1)).toBeNull();
        expect(resize(small, 'minimap', { width: 350 })!.change).toEqual({ widthEm: undefined });
        expect(percent(small, 'minimap', 'width')).toBe(69);
        expect(percent(now, 'minimap', 'width')).toBe(100);
    });

    it('gives the requests a width and a height of their own', () => {
        const now = view();
        const lower = step(now, 'requests', 'height', -1)!;
        expect(lower.change).toEqual({ heightEm: expect.closeTo(140 / 36, 3) });
        expect(lower.box.bottom - lower.box.top).toBe(140);
        expect(step(now, 'requests', 'height', 1), 'all of the list is there').toBeNull();
        const wider = resize(now, 'requests', { width: 400 })!;
        expect(wider.change).toEqual({ widthEm: expect.closeTo(400 / 36, 3) });
        expect(wider.box.left).toBe(1504);

        // Less high by choice: a wider one stays so, and all of the list back is no height at all.
        const cut = view({ requests: { size: { width: 320, height: 100 }, fullHeight: undefined } });
        expect(percent(cut, 'requests', 'height')).toBe(61);
        expect(resize(cut, 'requests', { width: 400 })!.box).toEqual(box(1504, 232, 1904, 332));
        expect(resize(cut, 'requests', { height: 900 })!.change).toEqual({ heightEm: undefined });
        expect(resize(cut, 'requests', { height: 3 })!.change.heightEm).toBeCloseTo(48 / 36, 3);
    });

    it('takes no step that draws nothing new', () => {
        // Nothing free beside it: HP and Belly on its left, the edge on its right.
        const now = view();
        const walled: HudArrangeView = { ...now, input: { ...now.input, pieces: { ...now.input.pieces, vitals: { usual: box(1000, 16, 1544, 900) } } } };
        expect(step(walled, 'minimap', 'width', 1)).toBeNull();
        expect(step(walled, 'minimap', 'width', -1)).not.toBeNull();
    });
});

/** The view once the log is stored as `change` has it: it stands where the chat's own layout says. */
function afterLog({ log }: HudChange): NoticeRect {
    const rect = layoutToRect(log!, LOG.frame);
    return { ...rect, top: rect.top - LOG.head };
}

describe('the other pieces in the arrange mode (doc 116 §8, step 4)', () => {
    const FREE = { log: { usual: box(1602, 425, 1904, 757) } };

    it('puts the bar at the bottom edge\'s left, middle or right, where nothing is in its way', () => {
        const cornered = view();
        expect(HUD_NINE.filter(nine => canStand(cornered, 'move-bar', nine)), 'the log is in its corner').toEqual(['bottom-right']);
        expect([besideBar(cornered, -1), besideBar(cornered, 1)]).toEqual([null, null]);

        const now = view(FREE);
        expect(HUD_NINE.filter(nine => canStand(now, 'move-bar', nine))).toEqual(['bottom-left', 'bottom', 'bottom-right']);
        const middle = land(now, 'move-bar', besideBar(now, -1)!)!;
        expect(middle.change.place).toEqual({ x: 'middle', dxEm: 0, y: 'bottom', dyEm: 0 });
        const then = view({ ...FREE, 'move-bar': { place: middle.change.place } });
        expect(nineOf(then, 'move-bar', then.boxes['move-bar']!)).toBe('bottom');
        const left = land(then, 'move-bar', besideBar(then, -1)!)!;
        expect(nineOf(then, 'move-bar', left.box), 'over half the screen, and still the left').toBe('bottom-left');
        expect(land(then, 'move-bar', besideBar(then, 1)!)!.change, 'back where it usually is').toEqual({ place: undefined });
    });

    it('sizes the bar by its moves, away from the edge it stands at', () => {
        const now = view();
        const less = step(now, 'move-bar', 'width', -1)!;
        expect(less.change.widthEm).toBeCloseTo(978 / 36, 3);
        expect([less.box.left, less.box.right]).toEqual([501, 1904]);
        expect(step(now, 'move-bar', 'width', 1), 'all of it is there').toBeNull();
        expect(percent(view({}, { moves: { ...MOVES, width: 859 } }), 'move-bar', 'width')).toBe(91);
        const narrow = view({ 'move-bar': { usual: box(1179, 908, 1904, 1064) } }, { moves: { ...MOVES, width: 300 } });
        expect(step(narrow, 'move-bar', 'width', -1)).toBeNull();
        expect(resize(narrow, 'move-bar', { width: 5000 })!.change).toEqual({ widthEm: undefined });
        expect(sizeAxes(view({}, { moves: null }), 'move-bar')).toEqual([]);
    });

    it('lets Face go back on the bar, wherever that is', () => {
        const place = { x: 'middle', dxEm: 0, y: 'bottom', dyEm: 0 } as const;
        const now = view({ ...FREE, 'move-bar': { place }, toolbar: { place: { x: 'left', dxEm: 0, y: 'bottom', dyEm: 14 } } });
        const rides = view({ ...FREE, 'move-bar': { place } }).boxes.toolbar!;
        expect(land(now, 'toolbar', rides)!.change).toEqual({ place: undefined });
        expect(land(now, 'toolbar', PIECES.toolbar!.usual)!.change.place, 'its place on a bar that is elsewhere').toBeDefined();
    });

    it('sizes the party panel while it is open, and nothing that has no size', () => {
        const now = view({ party: { fullHeight: 699 } });
        const wider = step(now, 'party', 'width', 1)!;
        expect(wider.change.widthEm).toBeCloseTo(389 / 36, 3);
        expect(wider.box.left).toBe(16);
        expect(wider.box.bottom, 'over the log').toBeLessThan(732);
        expect(sizeAxes({ ...now, partyFolded: true }, 'party')).toEqual([]);
        for (const id of ['vitals', 'floor', 'toolbar'] as const) expect([sizeAxes(now, id), step(now, id, 'width', 1)]).toEqual([[], null]);
    });

    it('takes the party panel only where its whole height leaves the others be', () => {
        // Under the map there is room for what is drawn of it now, and the requests have their turn after it.
        const cut = { usual: box(16, 16, 381, 316), fullHeight: 699 };
        const now = view({ party: cut, log: { usual: box(700, 620, 1002, 890), fixed: true } });
        const landed = land(now, 'party', box(1539, 420, 1904, 720));
        expect(landed).not.toBeNull();
        const then = view({ party: { ...cut, place: landed!.change.place, size: { width: 365, height: 699 } }, log: now.input.pieces.log! });
        expect(then.arranged).toBe(true);
        for (const id of ['requests', 'minimap', 'vitals', 'log', 'toolbar'] as const) expect(then.boxes[id], id).toEqual(now.boxes[id]);
        expect(sameBox(then.boxes.party!, landed!.box), 'as tall as the shadow was').toBe(true);
    });
});

describe('the log in the arrange mode (doc 116 §8, step 4)', () => {
    it('lands clear of the pieces by the chat\'s own gap, and is stored as the chat keeps it', () => {
        const now = view();
        const landing = land(now, 'log', box(400, 100, 702, 446))!;
        expect(landing.change).toEqual({});
        expect(landing.log).not.toHaveProperty('corner');
        for (const id of ['party', 'vitals', 'move-bar'] as const) {
            const other = now.boxes[id]!;
            const gap = Math.max(other.left - landing.box.right, landing.box.left - other.right, other.top - landing.box.bottom, landing.box.top - other.bottom);
            expect(gap, id).toBeGreaterThanOrEqual(15);
        }
        expect(sameBox(afterLog(landing), landing.box), 'drawn where the shadow was').toBe(true);
    });

    it('goes back in its corner, beside the bar and under a party panel that usually stops over it', () => {
        const away = { log: { usual: box(1602, 425, 1904, 771) } };
        const now = view({ ...away, party: { usual: box(16, 16, 381, 1050) } });
        const landing = land(now, 'log', nineBox(now, 'log', 'bottom-left')!)!;
        expect(landing.log?.corner).toBe(true);
        expect([landing.box.left, landing.box.bottom]).toEqual([16, 1064]);
        // Wider than what the bar leaves, it is cut to that.
        const wide = view({ log: { usual: box(1100, 425, 1700, 771) } });
        const cut = land(wide, 'log', nineBox(wide, 'log', 'bottom-left')!)!;
        expect(cut.log?.corner).toBe(true);
        expect(cut.box.right).toBeCloseTo(477 - 16, 0);
        // A party panel the player put there is not pushed.
        const placed = view({ ...away, party: { usual: box(16, 16, 381, 715), place: { x: 'left', dxEm: 0, y: 'bottom', dyEm: 0 } } });
        expect(land(placed, 'log', nineBox(placed, 'log', 'bottom-left')!)?.log).not.toHaveProperty('corner');
    });

    it('leaves the party panel the room it takes once the log is out of its way', () => {
        const now = view({ party: { usual: box(16, 16, 381, 400), fullHeight: 860 } });
        const landing = land(now, 'log', box(20, 430, 322, 776))!;
        expect(landing.box.left).toBeGreaterThanOrEqual(381 + 15);
    });

    it('is not pulled back into the corner by a step out of it', () => {
        const now = view({ party: { usual: box(16, 16, 381, 600) } });
        const step16 = land(now, 'log', box(32, 718, 334, 1064))!;
        expect(step16.log).not.toHaveProperty('corner');
        expect(step16.box.left).toBeCloseTo(32, 1);
    });

    it('has a width and a height, on the edges it stands at', () => {
        const now = view({ log: { usual: box(16, 718, 318, 1064) } });
        expect(growsTo(now, 'log')).toEqual({ x: 'right', y: 'up' });
        const wider = step(now, 'log', 'width', 1)!;
        expect([wider.box.left, wider.box.right, wider.box.bottom]).toEqual([16, 342, 1064]);
        expect(wider.log).toMatchObject({ corner: true, widthEm: expect.closeTo(326 / 36, 2) });
        const lower = step(now, 'log', 'height', -1)!;
        expect([lower.box.top, lower.box.bottom]).toEqual([742, 1064]);
        expect(percent(now, 'log', 'width')).toBe(100);
        const least = resize(now, 'log', { width: 10, height: 10 })!.box;
        expect([least.right - least.left, least.bottom - least.top]).toEqual([162, 176]);
    });

    it('folded, keeps the height it opens to, and the line over the bar is as high as it is elsewhere', () => {
        const now = view({ log: { usual: box(16, 840, 660, 900) } }, { log: { ...LOG, opensTo: 400, line: true } });
        expect(sizeAxes(now, 'log')).toEqual(['width']);
        const landing = land(now, 'log', box(600, 740, 1244, 800))!;
        expect(landing.box.bottom - landing.box.top).toBe(BALANCE.hudPieces.log.folded + 14);
        expect(landing.log!.heightEm).toBeCloseTo(400 / 36, 2);
        // Near the top it opens as far as there is room over its foot.
        const high = land(now, 'log', box(1100, 16, 1540, 76))!;
        expect(high.box.bottom).toBeCloseTo(16 + 14 + 162, 1);
        expect(high.log!.heightEm).toBeCloseTo(162 / 36, 2);
    });

    describe('resting on a bar as wide as the screen', () => {
        // 1920x1080 at 1.5 times text: the party panel stops over the log, and asks for more.
        const usual = { usual: box(16, 302, 622, 556) };
        const ROOM: Partial<Record<HudArrangePiece, Partial<HudLayoutPiece>>> = {
            'move-bar': { usual: box(16, 564, 1264, 704) },
            party: { usual: box(16, 16, 381, 292), fullHeight: 500 },
            vitals: { usual: box(503, 84, 777, 150) },
            minimap: { usual: box(930, 16, 1264, 214) },
            requests: { usual: box(944, 222, 1264, 384) },
            floor: { usual: box(537, 16, 743, 76) },
            toolbar: { usual: box(1125, 516, 1264, 560) },
            log: usual,
        };
        const input = { box: { width: 1280, height: 720 }, edges: { left: 16, top: 16, right: 16, bottom: 16 }, middle: box(520, 162, 760, 402) };
        const onBar = (log: NoticeRect = usual.usual, more: Partial<HudArrangeLog> = {}) => {
            const made = view({ ...ROOM, log: { usual: log } });
            const room = { ...made.input, ...input };
            return { ...made, input: room, boxes: layoutHud(room).boxes, log: { ...LOG, usual: { width: 606, height: 254 }, onBar: { least: 255, past: 0 }, ...more } };
        };
        const over = (a: NoticeRect, b: NoticeRect) => Math.min(a.right - b.left, b.right - a.left, a.bottom - b.top, b.bottom - a.top) > 1;

        it('has a width and a height there, and stays', () => {
            const now = onBar();
            expect(growsTo(now, 'log')).toEqual({ x: 'right', y: 'up' });
            const less = step(now, 'log', 'width', -1)!;
            expect(less.box).toEqual(box(16, 302, 598, 556));
            expect(less.log).toMatchObject({ corner: true, overBar: true, widthEm: expect.closeTo(582 / 36, 2) });
            const lower = step(now, 'log', 'height', -1)!;
            expect(lower.box).toEqual(box(16, 326, 622, 556));
            expect(resize(now, 'log', { width: 10 })!.box.right, 'its footer needs that much').toBe(16 + 255);
        });

        it('takes no more of the leader than it usually does, and goes up beside them', () => {
            const now = onBar();
            expect([step(now, 'log', 'width', 1), step(now, 'log', 'height', 1)]).toEqual([null, null]);
            // Small again, it goes back to its usual size and no further.
            const small = onBar(box(16, 400, 300, 556));
            expect(resize(small, 'log', { width: 606 })!.box.right).toBe(622);
            const high = resize(small, 'log', { height: 700 })!.box;
            expect(high.top, 'the party panel keeps its room').toBe(BALANCE.chatFloat.overBarTopEm * 36 - LOG.head);
            expect(over(high, now.boxes.vitals!)).toBe(false);
        });

        it('stops short of another piece, its own buttons counted', () => {
            const line = box(16, 510, 300, 556);
            const now = onBar(line, { opensTo: 260, line: true, onBar: { least: 255, past: 64 } });
            now.boxes = { ...now.boxes, toolbar: box(700, 516, 839, 560) };
            const wide = resize(now, 'log', { width: 5000 })!;
            expect(wide.box).toEqual({ ...line, right: 700 - 10 - 64 });
            expect(wide.log!.heightEm, 'the height it opens to').toBeCloseTo(260 / 36, 2);
            now.boxes = { ...now.boxes, toolbar: ROOM.toolbar!.usual! };
            expect(resize(now, 'log', { width: 5000 })!.box.right).toBeCloseTo(16 + 1280 * BALANCE.chatFloat.overBarMaxShare, 1);
        });
    });

    it('stays where it is where the chat may not be moved', () => {
        const now = view({}, { log: null });
        expect([land(now, 'log', box(400, 100, 700, 400)), step(now, 'log', 'width', 1)]).toEqual([null, null]);
    });
});
