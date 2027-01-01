import type { NoticeRect } from '../../../../shared/lib/screen-notice/screen-notice-placement';
import { HUD_NINE, arrangeable, growsTo, land, nineBox, nineOf, percent, resize, sameBox, step, type HudArrangePiece, type HudChange } from './hud-arrange';
import type { HudArrangeView } from './hud-arranger';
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

function view(changed: Partial<Record<HudArrangePiece, Partial<HudLayoutPiece>>> = {}, requestsWant = WANT): HudArrangeView {
    const pieces = { ...PIECES };
    for (const id of ['minimap', 'requests'] as const) if (changed[id]) pieces[id] = { ...pieces[id]!, ...changed[id] };
    const input: HudLayoutInput = {
        box: { width: 1920, height: 1080 }, edges: { left: 16, top: 16, right: 16, bottom: 16 }, middle: box(780, 241, 1140, 601), pieces,
    };
    const { boxes, arranged } = layoutHud(input);
    return { input, boxes, arranged, requestsWant, mapRise: RISE, realPx: 1 };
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
            expect(nineOf(now, wanted)).toBe(nine);
            return { nine, exact: sameBox(land(now, 'minimap', wanted)!.box, wanted) };
        });
        // Free on a screen with today's layout: where it already is, and the right edge under the requests.
        expect(at.filter(each => each.exact).map(each => each.nine)).toEqual(['top-right', 'right']);
    });

    it('has only the pieces that are on the screen', () => {
        const now = view();
        expect(arrangeable(now)).toEqual(['minimap', 'requests']);
        const { minimap: _hidden, ...boxes } = now.boxes;
        expect(arrangeable({ ...now, boxes })).toEqual(['requests']);
        expect(land({ ...now, input: { ...now.input, pieces: {} } }, 'minimap', now.input.middle)).toBeNull();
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
