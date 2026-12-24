import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { HUD_OBSTACLE_ATTR, WHEEL_AVOID_ATTR } from '../../../../shared/lib/hud-obstacle/hud-obstacle';
import { SCREEN_NOTICE_AVOID_ATTR, noticeRectsIntersect, type NoticeRect } from '../../../../shared/lib/screen-notice/screen-notice-placement';
import { DungeonConfig } from '../../../../shared/lib/floor-generator/tile-config';
import { fitQuickWheel, leaderScreenBox, type WheelShapes } from './quick-wheel-fit';
import { moveWheelShapes } from './quick-wheel-layout';

/**
 * The page half of the wheels' fit. jsdom lays nothing out, so each card's
 * box is worked out here from the styles the fit writes, as
 * `quick-wheel.scss` reads them: a card is `--wheel-card-w` wide and 4.4em
 * tall, by its middle once the wheel is `.fitted`, and on the screen's edges
 * before.
 */

const NATURAL_PX = 42;
const VIEW = { width: 1920, height: 1080 };
const GUTTER = 10;
const shapes: WheelShapes = measure =>
    moveWheelShapes({
        hint: measure.hint,
        cards: (width, compact) => {
            const [up, right, down, left] = measure.cards(width, compact);
            return { up, right, down, left };
        },
    });

const domRect = (r: NoticeRect): DOMRect =>
    ({ ...r, x: r.left, y: r.top, width: r.right - r.left, height: r.bottom - r.top, toJSON: () => r }) as DOMRect;
const round = (x: number, y: number, w: number, h: number): NoticeRect => ({ left: x - w / 2, top: y - h / 2, right: x + w / 2, bottom: y + h / 2 });
const px = (value: string) => Number.parseFloat(value);

/** A wheel of four cards and a hint in a `view`-sized window. */
function buildWheel(view: { width: number; height: number }, cardEm = 4.4) {
    vi.stubGlobal('innerWidth', view.width);
    vi.stubGlobal('innerHeight', view.height);
    const wheel = document.createElement('div');
    const bounds: NoticeRect = { left: GUTTER, top: GUTTER, right: view.width - GUTTER, bottom: view.height - GUTTER };
    wheel.getBoundingClientRect = () => domRect(bounds);
    const font = () => px(wheel.style.fontSize) || NATURAL_PX;
    const computed = window.getComputedStyle.bind(window);
    vi.spyOn(window, 'getComputedStyle').mockImplementation((el, pseudo) =>
        el === wheel ? ({ fontSize: `${font()}px` } as CSSStyleDeclaration) : computed(el, pseudo),
    );
    const edges: Record<string, (w: number, h: number) => NoticeRect> = {
        up: (w, h) => round(view.width / 2, bounds.top + h / 2, w, h),
        right: (w, h) => round(bounds.right - w / 2, view.height / 2, w, h),
        down: (w, h) => round(view.width / 2, bounds.bottom - h / 2, w, h),
        left: (w, h) => round(bounds.left + w / 2, view.height / 2, w, h),
        hint: (w, h) => round(view.width / 2, view.height / 2, w, h),
    };
    const parts = Object.entries(edges).map(([name, onEdge]) => {
        const part = document.createElement('div');
        part.className = name === 'hint' ? 'hint' : `spoke ${name}`;
        part.setAttribute(HUD_OBSTACLE_ATTR, '');
        part.getBoundingClientRect = () => {
            const hint = name === 'hint';
            const h = font() * (hint ? 1 : cardEm);
            if (!wheel.classList.contains('fitted')) return domRect(onEdge(hint ? 2 * font() : Math.min(11 * font(), 0.32 * view.width), h));
            const w = px(wheel.style.getPropertyValue(hint ? '--wheel-hint-w' : '--wheel-card-w'));
            return domRect(round(bounds.left + (px(part.style.left) || 0), bounds.top + (px(part.style.top) || 0), w, h));
        };
        wheel.append(part);
        return part;
    });
    document.body.append(wheel);
    return { wheel, parts, font, boxes: () => parts.map(part => part.getBoundingClientRect() as NoticeRect) };
}

function piece(attr: string, box: NoticeRect): NoticeRect {
    const el = document.createElement('div');
    el.setAttribute(attr, '');
    el.getBoundingClientRect = () => domRect(box);
    document.body.append(el);
    return box;
}

afterEach(() => {
    vi.restoreAllMocks();
    vi.unstubAllGlobals();
    document.body.innerHTML = '';
});

describe('fitQuickWheel', () => {
    it('keeps every card off the marked HUD, the log and the wheel\'s own pieces, at the full text size', () => {
        const { wheel, font, boxes } = buildWheel(VIEW);
        const hud = [
            piece(HUD_OBSTACLE_ATTR, { left: 16, top: 16, right: 381, bottom: 700 }),
            piece(HUD_OBSTACLE_ATTR, { left: 549, top: 16, right: 1296, bottom: 78 }),
            piece(SCREEN_NOTICE_AVOID_ATTR, { left: 16, top: 716, right: 516, bottom: 1064 }),
            piece(WHEEL_AVOID_ATTR, { left: 526, top: 908, right: 1904, bottom: 1064 }),
        ];
        fitQuickWheel(wheel, shapes);
        expect(wheel.classList.contains('fitted')).toBe(true);
        expect(font()).toBe(NATURAL_PX);
        for (const box of boxes()) for (const other of hud) expect(noticeRectsIntersect(box, other)).toBe(false);
    });

    it('does not take its own cards for the HUD: a second fit stands where the first did', () => {
        const { wheel, boxes } = buildWheel(VIEW);
        fitQuickWheel(wheel, shapes);
        expect(wheel.classList.contains('fitted')).toBe(true);
        const first = boxes().map(b => ({ left: b.left, top: b.top }));
        fitQuickWheel(wheel, shapes);
        expect(boxes().map(b => ({ left: b.left, top: b.top }))).toEqual(first);
    });

    it('stands over the panels a little rather than shrink away, and then asks no chat to move', () => {
        const { wheel, parts, font, boxes } = buildWheel(VIEW);
        // Walls with less room between them than two cards need at 85%.
        const walls = [piece(HUD_OBSTACLE_ATTR, { left: 0, top: 0, right: 750, bottom: 1080 }), piece(HUD_OBSTACLE_ATTR, { left: 1170, top: 0, right: 1920, bottom: 1080 })];
        fitQuickWheel(wheel, shapes);
        expect(wheel.classList.contains('fitted')).toBe(true);
        expect(font()).toBeGreaterThanOrEqual(0.85 * NATURAL_PX - 1);
        expect(boxes().some(box => walls.some(wall => noticeRectsIntersect(box, wall)))).toBe(true);
        const cards = parts.filter(part => part.classList.contains('spoke'));
        expect(cards.some(card => card.hasAttribute(HUD_OBSTACLE_ATTR))).toBe(false);
        // Room again: the cards are HUD pieces again.
        document.querySelectorAll('body > div').forEach(el => el !== wheel && el.remove());
        fitQuickWheel(wheel, shapes);
        expect(cards.every(card => card.hasAttribute(HUD_OBSTACLE_ATTR))).toBe(true);
    });

    it('leaves the leader in sight', () => {
        const leader = { left: 898, top: 331, right: 1021, bottom: 470 };
        const { wheel, boxes } = buildWheel(VIEW);
        fitQuickWheel(wheel, shapes, { leader: () => leader });
        expect(wheel.classList.contains('fitted')).toBe(true);
        for (const box of boxes()) expect(noticeRectsIntersect(box, leader)).toBe(false);
    });

    it('keeps the stylesheet\'s compass on a phone, whatever it covers', () => {
        const { wheel } = buildWheel({ width: 390, height: 844 }, 1);
        piece(HUD_OBSTACLE_ATTR, { left: 0, top: 0, right: 390, bottom: 300 });
        fitQuickWheel(wheel, shapes);
        expect(wheel.classList.contains('fitted')).toBe(false);
        expect(wheel.style.getPropertyValue('--wheel-card-w')).toBe('');
    });

    it('shrinks that compass only until its cards are clear of each other and on the screen', () => {
        // A phone on its side at 2x: up, the hint and down want 9.8em of 370px.
        const { wheel, parts, font, boxes } = buildWheel({ width: 844, height: 390 });
        fitQuickWheel(wheel, shapes);
        expect(font()).toBeLessThan(NATURAL_PX);
        const placed = boxes();
        placed.forEach((a, i) => placed.slice(i + 1).forEach((b, j) => expect(noticeRectsIntersect(a, b), `${parts[i].className} ${parts[i + j + 1].className}`).toBe(false)));
        for (const box of placed) expect(box.top >= 0 && box.bottom <= 390 && box.left >= 0 && box.right <= 844).toBe(true);
    });

    it('goes back to that compass at full size when the HUD leaves no room', () => {
        const { wheel, font } = buildWheel(VIEW);
        piece(HUD_OBSTACLE_ATTR, { left: 0, top: 0, right: 1920, bottom: 1080 });
        fitQuickWheel(wheel, shapes);
        expect(wheel.classList.contains('fitted')).toBe(false);
        expect(font()).toBe(NATURAL_PX);
    });
});

describe('quick-wheel.scss', () => {
    it('never eases a card into place: the button\'s transform transition is off', () => {
        const css = readFileSync(join(import.meta.dirname, 'quick-wheel.scss'), 'utf8');
        expect(css).toMatch(/\.wheel \.spoke \{\s*transition: none;\s*\}/);
    });
});

describe('leaderScreenBox', () => {
    const canvas = document.createElement('canvas');
    canvas.getBoundingClientRect = () => domRect({ left: 100, top: 50, right: 1060, bottom: 590 });

    it('is a tile on the page: the camera\'s zoom, then the canvas\'s size', () => {
        // The canvas is drawn 1920 game px wide and shown at half that.
        const scene = { cameras: { main: { zoom: 4, width: 1920, worldView: { x: 48, y: 24 } } }, game: { canvas } };
        const tile = DungeonConfig.TILE.TILE_SIZE;
        const box = leaderScreenBox(scene, { x: 5, y: 3 })!;
        expect(box.right - box.left).toBeCloseTo(tile * 2);
        expect((box.left + box.right) / 2).toBeCloseTo(100 + (5.5 * tile - 48) * 2);
        // Feet on the tile's middle, the figure above them.
        const feet = 50 + (3.5 * tile - 24) * 2;
        expect(box.top).toBeLessThan(feet);
        expect(box.bottom).toBeGreaterThan(feet);
    });

    it('is null with no camera or no canvas on the page', () => {
        expect(leaderScreenBox({ cameras: {}, game: { canvas } }, { x: 1, y: 1 })).toBeNull();
        expect(leaderScreenBox({ cameras: { main: { zoom: 4, width: 1920, worldView: { x: 0, y: 0 } } }, game: {} }, { x: 1, y: 1 })).toBeNull();
    });
});
