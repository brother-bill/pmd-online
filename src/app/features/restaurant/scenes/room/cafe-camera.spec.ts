import { gameWidthForBox, gameWidthForViewport, GAME_HEIGHT } from '../../../../core/components/phaser-game/game-aspect';
import { BLUEPRINTS } from '../../config/restaurant/blueprints';
import { restaurantLayout } from '../restaurant-map';
import { CLOSE_ART_CSS_PX, COMPACT_BAR, ROOM_MIN_ART_CSS_PX, cafeFrame, closeCentre, compactBarCssPx } from './cafe-camera';

/**
 * The café's camera on every screen the owner named (2026-11-06: phones at
 * 360×640, 390×844 and 430×932 either way up, and 1080p): the whole room
 * where an art pixel stays legible, otherwise close on the chef at ≥ 2.5 CSS
 * px an art pixel. The canvas a phone shows is `game-aspect.ts`'s: full
 * width, 1080 game px tall, so upright it is a short strip over the deck.
 */
interface Screen {
    name: string;
    w: number;
    h: number;
    touch: boolean;
}

const SCREENS: readonly Screen[] = [
    { name: '360×640 upright', w: 360, h: 640, touch: true },
    { name: '640×360 on its side', w: 640, h: 360, touch: true },
    { name: '390×844 upright', w: 390, h: 844, touch: true },
    { name: '844×390 on its side', w: 844, h: 390, touch: true },
    { name: '430×932 upright', w: 430, h: 932, touch: true },
    { name: '932×430 on its side', w: 932, h: 430, touch: true },
];

/** The canvas a viewport shows, CSS px, and the game behind it (phaser-game.component.scss). */
function canvasOf(screen: Screen): { cssW: number; cssH: number; gameW: number; gameH: number } {
    const gameW = gameWidthForViewport(screen.w, screen.h, screen.touch);
    const portrait = screen.touch && screen.h > screen.w;
    const fit = Math.min(screen.w / gameW, screen.h / GAME_HEIGHT);
    const scale = portrait ? screen.w / gameW : fit;
    return { cssW: gameW * scale, cssH: GAME_HEIGHT * scale, gameW, gameH: GAME_HEIGHT };
}

describe.each(BLUEPRINTS.map(b => [b.id] as const))('the %s room’s camera', id => {
    const layout = restaurantLayout(id);
    const frameOn = (screen: Screen) =>
        cafeFrame({ ...canvasOf(screen), roomZoom: layout.zoom, cols: layout.w, rows: layout.h });

    it.each(SCREENS.map(s => [s.name, s] as const))('goes close on a phone (%s), an art pixel at least 2.5 CSS px', (_name, screen) => {
        const frame = frameOn(screen);
        expect(frame.mode).toBe('close');
        expect(frame.artCssPx).toBeGreaterThanOrEqual(CLOSE_ART_CSS_PX);
        expect(Number.isInteger(frame.zoom)).toBe(true);
        // Glance shows the whole room at an integer zoom that fits it.
        expect(Number.isInteger(frame.fitZoom)).toBe(true);
        expect(frame.fitZoom * layout.w * 16).toBeLessThanOrEqual(canvasOf(screen).gameW);
    });

    it('frames the whole room at ×4 on a 1080p desktop and on a tablet', () => {
        for (const screen of [
            { name: '1920×1080', w: 1920, h: 1080, touch: false },
            { name: 'a 1366×768 laptop', w: 1366, h: 768, touch: false },
            { name: 'an iPad on its side', w: 1024, h: 768, touch: true },
        ]) {
            const frame = frameOn(screen);
            expect(frame.mode, screen.name).toBe('room');
            expect(frame.zoom, screen.name).toBe(4);
            expect(frame.artCssPx, screen.name).toBeGreaterThanOrEqual(ROOM_MIN_ART_CSS_PX);
        }
    });
});

/**
 * The portrait fill (#1341's review): upright, the café's canvas is the
 * screen above the deck's controls, not a 16:9 strip, and the game is that
 * box's shape (`gameWidthForBox`). The boxes are the ones measured in the
 * e2e build at each phone size (the deck at its controls, the chat's icon
 * band under its shoulder row).
 */
describe.each(BLUEPRINTS.map(b => [b.id] as const))('the %s room in the portrait fill', id => {
    const layout = restaurantLayout(id);
    const boxes = [
        { name: '360×640', w: 360, h: 304 },
        { name: '390×844', w: 390, h: 495 },
        { name: '430×932', w: 430, h: 565 },
        { name: 'an iPad upright', w: 820, h: 790 },
    ];

    it.each(boxes.map(b => [b.name, b] as const))('goes close at ≥ 2.5 CSS px an art pixel, and shows more of the room (%s)', (_name, box) => {
        const gameW = gameWidthForBox(box.w, box.h);
        const frame = cafeFrame({ cssW: box.w, cssH: box.h, gameW, gameH: GAME_HEIGHT, roomZoom: layout.zoom, cols: layout.w, rows: layout.h });
        expect(frame.mode).toBe('close');
        expect(frame.artCssPx).toBeGreaterThanOrEqual(CLOSE_ART_CSS_PX);
        expect(frame.fitZoom * layout.w * 16).toBeLessThanOrEqual(gameW);
        // Rows of the room the close view shows, against the old strip's.
        const rows = GAME_HEIGHT / frame.zoom / 16;
        const strip = canvasOf({ name: box.name, w: box.w, h: box.w * 2, touch: true });
        const stripFrame = cafeFrame({ ...strip, roomZoom: layout.zoom, cols: layout.w, rows: layout.h });
        expect(rows).toBeGreaterThan(GAME_HEIGHT / stripFrame.zoom / 16);
    });

    it('never frames the room whole at a zoom wider than the game', () => {
        // The layout's ×4 is for a 1920-wide game; an upright tablet's fill is ~1100 wide.
        const frame = cafeFrame({ cssW: 820, cssH: 790, gameW: gameWidthForBox(820, 790), gameH: GAME_HEIGHT, roomZoom: layout.zoom, cols: layout.w, rows: layout.h });
        expect(frame.mode === 'room' ? layout.w * 16 * frame.zoom : 0).toBeLessThanOrEqual(gameWidthForBox(820, 790));
    });
});

describe('the compact bar the close camera keeps the chef under', () => {
    it('has a row for the orders on every upright phone, and one row on its side', () => {
        for (const screen of SCREENS) {
            expect(compactBarCssPx(canvasOf(screen).cssW), screen.name).toBe(screen.h > screen.w ? COMPACT_BAR.twoRows : COMPACT_BAR.oneRow);
        }
    });

    it('leaves more than half of the smallest upright canvas to the room', () => {
        expect(COMPACT_BAR.twoRows).toBeLessThan(304 / 2);
    });
});

describe('the close camera’s framing', () => {
    const room = { x: 0, y: -16, w: 384, h: 208 };

    it('keeps the chef in the middle of what the bar leaves', () => {
        const centre = closeCentre({ x: 192, y: 100 }, { w: 160, h: 80 }, room, 20);
        expect(centre.x).toBe(192);
        // The view's visible part (below the bar) is centred on the chef.
        expect(centre.y + 20 / 2).toBe(100);
    });

    it('never runs past the room’s walls, and centres a room smaller than the view', () => {
        const corner = closeCentre({ x: 0, y: -16 }, { w: 160, h: 80 }, room, 20);
        expect(corner.x - 80).toBe(room.x);
        expect(corner.y - 40 + 20).toBe(room.y);
        const far = closeCentre({ x: 999, y: 999 }, { w: 160, h: 80 }, room, 20);
        expect(far.x + 80).toBe(room.x + room.w);
        expect(far.y + 40).toBe(room.y + room.h);
        const small = closeCentre({ x: 0, y: 0 }, { w: 600, h: 400 }, room, 20);
        expect(small.x).toBe(room.x + room.w / 2);
    });
});
