import { describe, expect, it } from 'vitest';
import { UI_SCALE_PREF_STEPS, UI_SHORT_WINDOW_MAX_HEIGHT_PX, computeUiScaleVars } from '../../../../shared/config/ui-scale.config';
import {
    SMALL_ROOM_PX,
    hudBoxSnug,
    hudBoxTight,
    hudLowOnSpace,
    hudRoomSmall,
    hudTopRow,
    inSight,
    itemRow,
    rowHeight,
    rowPage,
    rowShow,
    sideRoom,
    slimMost,
    slotsFitBar,
    type HudBox,
    type RowScroll,
} from './hud-fit';

/**
 * Which way the dungeon HUD gives way at which text size (#7763). The layout
 * itself is measured in a browser (`e2e/tests/hud-text-size.spec.ts`).
 */
const boxOf = (width: number, height: number, pref: number): HudBox => {
    const vars = computeUiScaleVars(width, height, pref);
    return { width: parseFloat(vars['--ui-box-w']), height: parseFloat(vars['--ui-box-h']) };
};

const WINDOWS = [[1366, 768], [1600, 900], [1920, 1080], [2560, 1440], [3440, 1440]] as const;

describe('hud-fit', () => {
    it('changes nothing at the normal text size or under it, on any window', () => {
        for (const [width, height] of [...WINDOWS, [1280, 720], [1024, 768], [960, 540]] as const) {
            for (const pref of UI_SCALE_PREF_STEPS.filter(step => step <= 1)) {
                const box = boxOf(width, height, pref);
                expect(hudBoxTight(box), `${width}x${height} at ${pref}`).toBe(false);
                expect(hudBoxSnug(box), `${width}x${height} at ${pref}`).toBe(false);
            }
        }
    });

    it('starts the panels folded at the largest text size, on every window', () => {
        for (const [width, height] of WINDOWS) expect(hudBoxSnug(boxOf(width, height, 2)), `${width}x${height}`).toBe(true);
        expect(hudBoxSnug(boxOf(1920, 1080, 1.5))).toBe(false);
    });

    it('lays out by its own rules from the first step up on a 16:9 window', () => {
        expect(hudBoxTight(boxOf(1920, 1080, 1.25))).toBe(true);
        expect(hudBoxTight(boxOf(1366, 768, 1.25))).toBe(true);
    });

    it('is neither before the HUD has measured itself', () => {
        for (const box of [null, { width: 0, height: 0 }]) {
            expect(hudBoxSnug(box)).toBe(false);
            expect(hudBoxTight(box)).toBe(false);
        }
        expect(slotsFitBar(0, 48)).toBe(true);
        expect(hudRoomSmall(0, false)).toBe(false);
    });
});

describe('the bottom bar’s shape', () => {
    const low = (width: number, height: number, pref: number, phone = false) =>
        hudLowOnSpace({ phone, shortWindow: height <= UI_SHORT_WINDOW_MAX_HEIGHT_PX, pad: false, box: boxOf(width, height, pref) });

    it('is low on space by one rule: a short window, a bigger text size, a narrow window or a phone', () => {
        expect(low(1920, 1080, 1)).toBe(false);
        expect(low(1536, 864, 1)).toBe(false);
        expect(low(2560, 1440, 1)).toBe(false);
        expect(low(1366, 768, 1), 'short').toBe(true);
        expect(low(1280, 720, 1), 'short').toBe(true);
        expect(low(1920, 1080, 1.25), 'bigger text').toBe(true);
        expect(low(768, 864, 1), 'narrow').toBe(true);
        expect(low(1920, 1080, 1, true), 'phone').toBe(true);
    });

    it('a touch pad over the picture counts as low on space, on a screen of any size', () => {
        const box = boxOf(1180, 820, 1);
        expect(hudLowOnSpace({ phone: false, shortWindow: false, pad: false, box })).toBe(false);
        expect(hudLowOnSpace({ phone: false, shortWindow: false, pad: true, box })).toBe(true);
    });

    it('is small room by the picture’s width alone, and does not flicker at the edge', () => {
        for (const phone of [320, 393, 430, 500]) expect(hudRoomSmall(phone, false), `${phone}`).toBe(true);
        expect(hudRoomSmall(700, false), 'a small computer window').toBe(true);
        expect(hudRoomSmall(960, false)).toBe(false);
        // Dragged wider and back: one change each way, not at the same width
        const drag = (widths: number[], from: boolean) => {
            let small = from;
            return widths.map(width => (small = hudRoomSmall(width, small)));
        };
        const near = [-1, 0, 10, 23, 24, 30].map(past => SMALL_ROOM_PX + past);
        expect(drag(near, true)).toEqual([true, true, true, true, false, false]);
        expect(drag([...near].reverse(), false)).toEqual([false, false, false, false, false, true]);
    });

    it('keeps the eight slots in the bar on a computer, but for a narrow window at the largest text', () => {
        const room = (width: number, height: number, pref: number) => boxOf(width, height, pref).width - 32;
        for (const [width, height] of [...WINDOWS, [1280, 720], [1000, 563]] as const) {
            for (const pref of UI_SCALE_PREF_STEPS) expect(slotsFitBar(room(width, height, pref), 48), `${width}x${height} at ${pref}`).toBe(true);
        }
        expect(slotsFitBar(room(760, 428, 1.5), 48)).toBe(true);
        expect(slotsFitBar(room(760, 428, 2), 48)).toBe(false);
    });
});

describe('the slim row (owner 2026-12-27)', () => {
    /** The row on a picture `width` CSS px wide at HUD size `pref`, in CSS px. */
    const at = (width: number, pref = 1, items = 8) => {
        const scale = parseFloat(computeUiScaleVars(width, (width * 9) / 16, pref)['--ui-scale']);
        const room = width / scale - 16;
        const { cell, cells } = itemRow(room, items, 1 / scale);
        const [from, to] = inSight({ first: 0, cells, items });
        const move = (room * scale - (5 + cells) * 2 - (cells + 2) * cell * scale) / 4;
        return { cell: cell * scale, cells, move, seen: items ? to - from + 1 : 0 };
    };

    it('has the moves, Bag, Menu and three items on a phone at the normal size', () => {
        for (const width of [360, 393, 430]) expect(at(width).seen, `${width}`).toBe(3);
        expect(at(430, 0.75).seen).toBe(4);
        expect(at(700).seen, 'a small window: all eight').toBe(8);
    });

    it('keeps every button 24 CSS px or more and a move readable, at every phone and size', () => {
        for (const width of [320, 360, 393, 430, 500]) {
            for (const pref of UI_SCALE_PREF_STEPS) {
                for (const items of [0, 1, 3, 4, 5, 8]) {
                    const row = at(width, pref, items);
                    const label = `${width} at ${pref} with ${items}`;
                    expect(row.cell, label).toBeGreaterThanOrEqual(23.99);
                    expect(row.move, label).toBeGreaterThanOrEqual(width < 360 ? 42 : 46.9);
                    expect(row.cells, label).toBeLessThanOrEqual(items);
                    if (items > 1) expect(row.seen, label).toBeGreaterThanOrEqual(2);
                }
            }
        }
    });

    it('follows the HUD size, and stops short of HP and Belly on a low picture', () => {
        expect(at(393, 2).cell).toBeGreaterThan(at(393).cell);
        expect(rowHeight(562, 2.54)).toBe(76);
        expect(rowHeight(225, 1.27)).toBeCloseTo(72);
        expect(rowHeight(750, 3.4), 'the smallest HUD size: 24 CSS px').toBeCloseTo(81.6);
        expect(rowHeight(0, 1), 'not measured').toBe(76);
        expect(itemRow(0, 8, 1).cells, 'not measured').toBe(4);
    });

    it('goes through every item by its arrows, there and back, and shows none twice on the way', () => {
        const walk = (from: RowScroll, direction: 1 | -1) => {
            const views: number[][] = [];
            for (let row = from, i = 0; i < 12; i++) {
                const [first, last] = inSight(row);
                views.push(Array.from({ length: last - first + 1 }, (_, n) => first + n + 1));
                const next = rowPage(row, direction);
                if (next === row.first) break;
                row = { ...row, first: next };
            }
            return views;
        };
        expect(walk({ first: 0, cells: 4, items: 8 }, 1)).toEqual([[1, 2, 3], [4, 5], [6, 7, 8]]);
        expect(walk({ first: 4, cells: 4, items: 8 }, -1)).toEqual([[6, 7, 8], [4, 5], [1, 2, 3]]);
        for (const cells of [3, 4, 5]) {
            for (let items = cells + 1; items <= 8; items++) {
                const all = walk({ first: 0, cells, items }, 1).flat();
                expect([...new Set(all)], `${items} in ${cells}`).toHaveLength(items);
            }
        }
        expect(walk({ first: 0, cells: 4, items: 4 }, 1)).toEqual([[1, 2, 3, 4]]);
    });

    it('scrolls a focused item clear of both arrows, and no further than it takes', () => {
        for (const cells of [3, 4, 5]) {
            for (let first = 0; first <= 8 - cells; first++) {
                for (let item = 0; item < 8; item++) {
                    const to = rowShow({ first, cells, items: 8 }, item);
                    const [from, last] = inSight({ first: to, cells, items: 8 });
                    expect(item >= from && item <= last, `item ${item} from ${first} in ${cells}`).toBe(true);
                }
            }
        }
        expect(rowShow({ first: 2, cells: 4, items: 8 }, 3)).toBe(2);
    });
});

describe('the top row', () => {
    it('gives the floor counter the middle, and HP and Belly what is left beside it or under it', () => {
        const at = { row: 530, stack: 274, pill: 205 };
        expect(hudTopRow({ ...at, width: 1888, partyRight: 110, mapLeft: 1514 })).toMatchObject({ vitals: 'row', shift: 0 });
        expect(hudTopRow({ ...at, width: 1888, partyRight: 366, mapLeft: 1514 })).toMatchObject({ vitals: 'stack', shift: 0 });
        expect(hudTopRow({ ...at, width: 928, partyRight: 110, mapLeft: 674 }).vitals).toBe('under-row');
        expect(hudTopRow({ ...at, width: 928, partyRight: 366, mapLeft: 674 }).vitals).toBe('under-stack');
        // Under it they keep off the map and the party panel.
        const { shift } = hudTopRow({ ...at, width: 928, partyRight: 110, mapLeft: 674 });
        expect(464 + shift + 530 / 2).toBeLessThanOrEqual(674);
        expect(464 + shift - 530 / 2).toBeGreaterThanOrEqual(110);
    });
});

describe('the right side of a phone on its side, over the touch button R (#8414)', () => {
    it('with no requests the map leaves room only for its own plate and words', () => {
        expect(sideRoom({ round: 12, mapFoot: 200, requests: 0, requestsTop: 206 })).toEqual({ under: 12, foot: 0, slack: 0 });
    });

    it('with some, the map leaves their title and the gap to it too', () => {
        expect(sideRoom({ round: 12, mapFoot: 200, requests: 40, requestsTop: 206 })).toEqual({ under: 60, foot: 248, slack: 0 });
    });

    it('a row pushed down by the floor counter says how far up to the map there is', () => {
        expect(sideRoom({ round: 12, mapFoot: 50, requests: 40, requestsTop: 120 })).toEqual({ under: 60, foot: 162, slack: 64 });
    });

    it('a map put away, or one lower than the requests, asks for nothing that is not there', () => {
        expect(sideRoom({ round: 0, mapFoot: 0, requests: 40, requestsTop: 4 }).slack).toBe(0);
        expect(sideRoom({ round: 12, mapFoot: 200, requests: 40, requestsTop: 190 }).slack).toBe(0);
    });
});

describe('the buttons of a sideways phone’s row (#8414)', () => {
    /** The narrowest row, 568x320's: 246 CSS px between the touch buttons. */
    const ROOM_PX = 246;

    it('keep their 96 design px there at the normal text', () => {
        expect(slimMost(ROOM_PX * 2.286, 4, 1, 2.286)).toBeGreaterThanOrEqual(96);
    });

    it('fit it at double text, gaps and all', () => {
        const most = slimMost(ROOM_PX * 1.2, 4, 1, 1.2)!;
        expect(most).toBeLessThan(96);
        expect(5 * most + 4 * 3 * 1.2).toBeLessThanOrEqual(ROOM_PX * 1.2);
    });

    it('say nothing before the row is measured', () => {
        expect(slimMost(0, 4, 1, 1)).toBeNull();
        expect(slimMost(500, 0, 0, 1)).toBeNull();
    });
});
