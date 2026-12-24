import { noticeRectsIntersect, type NoticeRect } from '../../../../shared/lib/screen-notice/screen-notice-placement';
import { BALANCE } from '../../../../shared/config/balance.config';
import {
    itemWheelShapes,
    joinRiders,
    moveWheelShapes,
    nearestClearSpot,
    quickWheelFloor,
    solveQuickWheel,
    wheelFontSteps,
    type QuickWheelLayout,
    type WheelShape,
} from './quick-wheel-layout';

/**
 * The quick wheels between the HUD's panels (owner 2026-12-24). The screens
 * below are the full HUD as `scripts/probe-quick-wheel.cjs` measured it on a
 * floor (an ally, two teammates, two requests, the log, the bar), at the
 * normal and the largest UI size, client px: the party panel with its tab,
 * HP and Belly, the floor pill, the minimap, the requests, the Face button,
 * the bottom bar and the log with the controls on its top edge. At the
 * largest size the HUD runs past the screen's right edge by itself.
 */

type Box = readonly [left: number, top: number, right: number, bottom: number];
const rect = ([left, top, right, bottom]: Box): NoticeRect => ({ left, top, right, bottom });

interface Screen {
    readonly width: number;
    readonly height: number;
    readonly size: string;
    /** The wheel's font size with nothing in the way. */
    readonly font: number;
    readonly hud: readonly Box[];
}

const SCREENS: readonly Screen[] = [
    {
        width: 1920, height: 1080, size: 'normal', font: 42,
        hud: [[16, 16, 381, 700], [549, 20, 1079, 74], [1089, 16, 1296, 78], [1554, 16, 1904, 222], [1584, 232, 1904, 396], [1722, 843, 1904, 902], [526, 908, 1904, 1064], [16, 716, 516, 1064]],
    },
    {
        width: 1920, height: 1080, size: 'largest', font: 84,
        hud: [[32, 32, 762, 596], [782, 32, 1842, 139], [1105, 155, 1519, 280], [536, 736, 3059, 1048], [32, 589, 892, 1048]],
    },
    {
        width: 1366, height: 768, size: 'normal', font: 29.9,
        hud: [[12, 11, 277, 498], [385, 14, 762, 53], [769, 11, 916, 56], [1105, 11, 1354, 158], [1127, 165, 1354, 281], [1225, 599, 1354, 641], [415, 646, 1354, 757], [12, 505, 408, 757]],
    },
    {
        width: 1366, height: 768, size: 'largest', font: 59.7,
        hud: [[23, 23, 542, 424], [556, 23, 1310, 99], [786, 110, 1081, 199], [423, 523, 2176, 745], [23, 418, 675, 745]],
    },
    {
        width: 1280, height: 720, size: 'normal', font: 28,
        hud: [[11, 11, 261, 467], [359, 14, 712, 49], [719, 11, 857, 52], [1036, 11, 1269, 148], [1056, 155, 1269, 264], [1148, 562, 1269, 601], [398, 605, 1269, 709], [11, 472, 391, 709]],
    },
    {
        width: 1280, height: 720, size: 'largest', font: 56,
        hud: [[21, 21, 508, 397], [521, 21, 1228, 93], [737, 103, 1013, 187], [404, 491, 2039, 699], [21, 392, 641, 699]],
    },
    {
        width: 2560, height: 1440, size: 'normal', font: 48.5,
        hud: [[18, 18, 440, 808], [849, 24, 1461, 85], [1472, 18, 1711, 91], [2137, 18, 2542, 256], [2172, 268, 2542, 457], [2332, 1166, 2542, 1234], [894, 1241, 2542, 1422], [18, 1019, 875, 1422]],
    },
    {
        width: 2560, height: 1440, size: 'largest', font: 97,
        hud: [[37, 37, 880, 881], [903, 37, 2127, 161], [1276, 179, 1754, 323], [598, 1043, 3532, 1403], [37, 815, 1008, 1403]],
    },
    {
        width: 3440, height: 1440, size: 'normal', font: 48.5,
        hud: [[18, 18, 440, 808], [1289, 24, 1901, 85], [1912, 18, 2151, 91], [3017, 18, 3422, 256], [3052, 268, 3422, 457], [3212, 1166, 3422, 1234], [1774, 1241, 3422, 1422], [18, 1019, 1016, 1422]],
    },
    {
        width: 3440, height: 1440, size: 'largest', font: 97,
        hud: [[37, 37, 880, 881], [903, 37, 2127, 161], [1276, 179, 1754, 323], [2724, 37, 3532, 513], [2793, 536, 3532, 874], [3112, 893, 3532, 1029], [598, 1043, 3532, 1403], [37, 815, 1093, 1403]],
    },
];

/** A card with a one-line name measured 4.4em on the page; a name that wraps adds a line. */
const plain = { up: 4.4, right: 4.4, down: 4.4, left: 4.4 };
/** An item's card: its icon, its name and its count, and the short form of it. */
const item = { up: 4.6, right: 4.6, down: 4.6, left: 4.6 };
const short = { up: 3.5, right: 3.5, down: 3.5, left: 3.5 };
/** The hint on its dark plate, one line of 0.8em text, two where it is narrow. */
const hint = (width: number) => (width < 6 ? 2.4 : 1.4);
const moveShapes = moveWheelShapes({ cards: () => plain, hint });
const itemShapes = itemWheelShapes({ cards: (_, compact) => (compact ? { face: short, dpad: short } : { face: item, dpad: item }), hint });

const boundsOf = ({ width, height }: { width: number; height: number }) => ({ left: 10, top: 10, right: width - 10, bottom: height - 10 });

const tuning = BALANCE.quickWheel;
/** The two smallest sizes on a screen: covering nothing, and at all. */
const floorsOf = ({ font, size }: Screen) => {
    const floor = (minOfChosen: number) => quickWheelFloor({ ...tuning, naturalFontPx: font, uiScale: size === 'largest' ? 2 : 1, minOfChosen });
    return { comfort: floor(tuning.comfortOfChosen), min: floor(tuning.minOfChosen) };
};

function solve(screen: Screen, shapes: readonly WheelShape[], leader: NoticeRect | null = null): QuickWheelLayout | null {
    return solveQuickWheel({
        shapes,
        naturalFontPx: screen.font,
        comfortFontPx: floorsOf(screen).comfort,
        minFontPx: floorsOf(screen).min,
        littleOverlapEm: tuning.littleOverlapEm,
        maxOverlapEm: tuning.maxOverlapEm,
        fontStep: BALANCE.quickWheel.fontStep,
        bounds: boundsOf(screen),
        center: { x: screen.width / 2, y: screen.height / 2 },
        obstacles: screen.hud.map(rect),
        margin: BALANCE.quickWheel.marginPx,
        offCenterCost: BALANCE.quickWheel.offCenterCost,
        leader,
        leaderCost: BALANCE.quickWheel.leaderCost,
    });
}

/** Every card and the hint of a layout, client px. */
const placed = ({ shape, fontPx, center }: QuickWheelLayout): NoticeRect[] =>
    [...shape.cards, shape.hint].map(part => ({
        left: center.x + part.left * fontPx,
        top: center.y + part.top * fontPx,
        right: center.x + part.right * fontPx,
        bottom: center.y + part.bottom * fontPx,
    }));

const middle = (r: NoticeRect) => ({ x: (r.left + r.right) / 2, y: (r.top + r.bottom) / 2 });
const WHEELS = [['move wheel', moveShapes], ['item wheel', itemShapes]] as const;

/** How deep a box stands into another, px: the least it would have to move to be clear of it. */
const depthInto = (a: NoticeRect, b: NoticeRect) => Math.max(0, Math.min(a.right - b.left, b.right - a.left, a.bottom - b.top, b.bottom - a.top));

/** The screens with less room than the wheel's comfortable size needs: only the largest UI size, up to full HD. */
const TIGHT = SCREENS.filter(({ size, width }) => size === 'largest' && width <= 1920);

describe('the quick wheels stand between the HUD panels', () => {
    for (const [wheel, shapes] of WHEELS) {
        for (const screen of SCREENS) {
            const tight = TIGHT.includes(screen);
            it(`${wheel}, ${screen.width}x${screen.height}, ${screen.size} UI size: ${tight ? 'overlaps a little' : 'covers nothing'}, on screen, readable`, () => {
                const layout = solve(screen, shapes)!;
                expect(layout).not.toBeNull();
                const parts = placed(layout);
                const bounds = boundsOf(screen);
                for (const part of parts) {
                    expect(part.left).toBeGreaterThanOrEqual(bounds.left - 0.01);
                    expect(part.top).toBeGreaterThanOrEqual(bounds.top - 0.01);
                    expect(part.right).toBeLessThanOrEqual(bounds.right + 0.01);
                    expect(part.bottom).toBeLessThanOrEqual(bounds.bottom + 0.01);
                }
                const { comfort, min } = floorsOf(screen);
                if (tight) {
                    expect(layout.fontPx).toBeGreaterThanOrEqual(min);
                    // Under one line of the wheel's own text, into every panel alike.
                    expect(layout.overlapPx).toBeLessThanOrEqual(tuning.littleOverlapEm * layout.fontPx);
                    for (const panel of joinRiders(screen.hud.map(rect))) {
                        for (const part of parts) expect(depthInto(part, panel), JSON.stringify(panel)).toBeLessThanOrEqual(layout.overlapPx + 0.01);
                    }
                } else {
                    expect(layout.overlapPx).toBe(0);
                    expect(layout.fontPx).toBeGreaterThanOrEqual(comfort);
                    for (const part of parts) for (const piece of screen.hud) expect(noticeRectsIntersect(part, rect(piece)), `${piece}`).toBe(false);
                }
                // PP is drawn at 0.75 of the name, "Hits allies" at 0.7: 14px or more.
                expect(layout.fontPx * 0.7).toBeGreaterThanOrEqual(14);
            });
        }
    }

    it('presses into the panels on both sides alike, never all into one', () => {
        // Room for 300px between two walls: the wheel stands in the middle of it.
        const screen: Screen = { width: 1600, height: 900, size: 'normal', font: 30, hud: [[0, 0, 650, 900], [950, 0, 1600, 900]] };
        const layout = solve(screen, moveShapes)!;
        const parts = placed(layout);
        expect(layout.overlapPx).toBeGreaterThan(0);
        const [intoLeft, intoRight] = [650 - Math.min(...parts.map(p => p.left)), Math.max(...parts.map(p => p.right)) - 950];
        expect(Math.abs(intoLeft - intoRight)).toBeLessThan(2);
    });

    it('keeps the full text size on a big screen at the normal UI size', () => {
        for (const screen of SCREENS.filter(s => s.size === 'normal')) expect(solve(screen, moveShapes)!.fontPx, `${screen.width}`).toBe(screen.font);
    });

    it('gives an item card its short form only where whole cards do not fit', () => {
        const compact = SCREENS.filter(screen => solve(screen, itemShapes)!.shape.compact).map(({ width, size }) => `${width} ${size}`);
        expect(compact).toContain('1280 largest');
        for (const screen of compact) expect(screen).toMatch(/largest/);
    });

    it('stands together near the middle of an ultrawide, not at its edges', () => {
        const screen = SCREENS.find(s => s.width === 3440 && s.size === 'normal')!;
        const parts = placed(solve(screen, moveShapes)!);
        expect(Math.max(...parts.map(p => p.right)) - Math.min(...parts.map(p => p.left))).toBeLessThan(screen.width / 2);
        expect(Math.abs(middle(parts[0]).x - screen.width / 2)).toBeLessThan(1);
    });

    it('leaves the leader in sight where there is room, and stands over them where there is not', () => {
        const screen = SCREENS[0];
        const leader = rect([898, 331, 1021, 470]);
        for (const [wheel, shapes] of WHEELS) {
            const parts = placed(solve(screen, shapes, leader)!);
            for (const part of parts) expect(noticeRectsIntersect(part, leader), wheel).toBe(false);
        }
        // A figure as big as the free middle: the wheel still opens.
        const huge = rect([400, 100, 1540, 880]);
        expect(solve(screen, moveShapes, huge)).toEqual(solve(screen, moveShapes));
    });

    it('answers null when no size fits, and the stylesheet\'s compass stands', () => {
        const screen: Screen = { ...SCREENS[0], hud: [[0, 0, 1920, 500], [0, 560, 1920, 1080]] };
        expect(solve(screen, moveShapes)).toBeNull();
    });
});

describe('the shapes', () => {
    // Cards of four heights, as a wrapped name or "Hits allies" makes them.
    const uneven = { up: 6.4, right: 4.4, down: 5.5, left: 7 };
    const all: readonly (readonly [string, readonly WheelShape[]])[] = [
        ['move', moveWheelShapes({ cards: () => uneven, hint })],
        ['item', itemWheelShapes({ cards: () => ({ face: uneven, dpad: plain }), hint })],
    ];

    for (const [wheel, shapes] of all) {
        it(`${wheel}: no card touches another card or the hint, and every direction keeps its place`, () => {
            for (const shape of shapes) {
                const parts = [...shape.cards, shape.hint];
                parts.forEach((a, i) => parts.slice(i + 1).forEach(b => expect(noticeRectsIntersect(a, b)).toBe(false)));
                // Each diamond is four cards: up, right, down, left.
                for (let d = 0; d < shape.cards.length; d += 4) {
                    const [up, right, down, left] = shape.cards.slice(d, d + 4).map(middle);
                    expect(up.y).toBeLessThan(Math.min(left.y, right.y));
                    expect(down.y).toBeGreaterThan(Math.max(left.y, right.y));
                    expect(left.x).toBeLessThan(up.x);
                    expect(right.x).toBeGreaterThan(up.x);
                    expect(up.x).toBeCloseTo(down.x);
                    expect(left.y).toBeCloseTo(right.y);
                }
            }
        });
    }

    it('the item wheel keeps the d-pad on the left on a full HD screen and an ultrawide', () => {
        for (const screen of SCREENS.filter(s => s.size === 'normal')) {
            const cards = solve(screen, itemShapes)!.shape.cards;
            expect(middle(cards[4]).x, `${screen.width}`).toBeLessThan(middle(cards[0]).x);
            expect(middle(cards[4]).y).toBeCloseTo(middle(cards[0]).y);
        }
    });
});

describe('quickWheelFloor', () => {
    const floor = (naturalFontPx: number, uiScale: number, minOfChosen: number = tuning.minOfChosen) => quickWheelFloor({ ...tuning, naturalFontPx, uiScale, minOfChosen });

    it('is 85% of the size at the normal UI size', () => {
        expect(floor(42, 1)).toBe(36);
        expect(floor(28, 1)).toBe(24);
    });

    it('is a share of the size the player chose at a larger one, 46%, and 55% to cover nothing', () => {
        expect(floor(84, 2)).toBe(39);
        expect(floor(56, 2)).toBe(26);
        expect(floor(56, 2, tuning.comfortOfChosen)).toBe(31);
    });

    it('is never under 20px, and never over a natural size that is', () => {
        expect(floor(22, 1)).toBe(20);
        expect(floor(18.2, 1)).toBe(18.2);
        expect(floor(21, 0.75)).toBe(20);
    });
});

describe('joinRiders', () => {
    it('makes the cards in the bar, and a control on the log\'s edge, part of their panel', () => {
        const bar = rect([404, 491, 2039, 699]);
        const log = rect([21, 411, 641, 699]);
        const joined = joinRiders([rect([414, 505, 1400, 690]), bar, log, rect([515, 392, 640, 430])]);
        expect(joined).toHaveLength(2);
        expect(joined).toContainEqual(bar);
        expect(joined).toContainEqual({ ...log, top: 392 });
    });

    it('leaves two panels that only touch apart', () => {
        const panels = [rect([0, 0, 100, 100]), rect([90, 0, 200, 100])];
        expect(joinRiders(panels)).toHaveLength(2);
    });
});

describe('wheelFontSteps', () => {
    it('runs from the natural size down to the smallest, each once', () => {
        const steps = wheelFontSteps(42, 20, 0.9);
        expect(steps[0]).toBe(42);
        expect(steps.at(-1)).toBe(20);
        expect(steps).toEqual([...new Set(steps)].sort((a, b) => b - a));
    });

    it('never enlarges text that starts under the smallest', () => {
        expect(wheelFontSteps(18.2, 20, 0.9)).toEqual([18.2]);
    });
});

describe('nearestClearSpot', () => {
    const bounds = rect([0, 0, 100, 100]);
    const part = [rect([-10, -10, 10, 10])];

    it('is the wanted spot when that is clear', () => {
        expect(nearestClearSpot(part, bounds, [], { x: 50, y: 50 })).toEqual({ x: 50, y: 50 });
    });

    it('moves the least that clears the obstacles, and may touch them', () => {
        expect(nearestClearSpot(part, bounds, [rect([45, 30, 100, 70])], { x: 50, y: 50 })).toEqual({ x: 35, y: 50 });
        expect(nearestClearSpot(part, bounds, [rect([0, 45, 100, 100])], { x: 50, y: 50 })).toEqual({ x: 50, y: 35 });
    });

    it('is null when the parts are larger than the bounds, or every spot is taken', () => {
        expect(nearestClearSpot([rect([-60, -10, 60, 10])], bounds, [], { x: 50, y: 50 })).toBeNull();
        expect(nearestClearSpot(part, bounds, [rect([15, 15, 85, 85])], { x: 50, y: 50 })).toBeNull();
    });

    it('agrees with a search of every spot', () => {
        const obstacles = [rect([0, 0, 30, 60]), rect([60, 0, 100, 25]), rect([40, 70, 100, 100]), rect([48, 40, 58, 55])];
        const parts = [rect([-10, -14, 10, -4]), rect([-16, -4, -4, 6])];
        for (const want of [{ x: 50, y: 50 }, { x: 20, y: 20 }, { x: 90, y: 90 }, { x: 52, y: 30 }]) {
            let best = Infinity;
            for (let x = 0; x <= 100; x++) {
                for (let y = 0; y <= 100; y++) {
                    const at = parts.map(p => rect([p.left + x, p.top + y, p.right + x, p.bottom + y]));
                    const inside = at.every(p => p.left >= 0 && p.top >= 0 && p.right <= 100 && p.bottom <= 100);
                    if (inside && !at.some(p => obstacles.some(o => noticeRectsIntersect(p, o)))) best = Math.min(best, Math.hypot(x - want.x, y - want.y));
                }
            }
            const spot = nearestClearSpot(parts, bounds, obstacles, want)!;
            expect(Math.hypot(spot.x - want.x, spot.y - want.y), JSON.stringify(want)).toBeCloseTo(best);
        }
    });
});
