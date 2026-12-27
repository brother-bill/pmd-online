import { describe, expect, it } from 'vitest';
import { UI_SCALE_PREF_STEPS, UI_SHORT_WINDOW_MAX_HEIGHT_PX, computeUiScaleVars } from '../../../../shared/config/ui-scale.config';
import {
    hudBarPlan,
    hudBarStep,
    hudBoxSnug,
    hudBoxTight,
    hudLowOnSpace,
    hudTopNarrow,
    hudTopRow,
    scrollGap,
    slotRow,
    slotsOverBar,
    type HudBox,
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
                expect(hudTopNarrow(box), `${width}x${height} at ${pref}`).toBe(false);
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

    it('stands HP over Belly where the box is narrow', () => {
        expect(hudTopNarrow(boxOf(1920, 1080, 1.25))).toBe(false);
        expect(hudTopNarrow(boxOf(1920, 1080, 1.5))).toBe(true);
        expect(hudTopNarrow(boxOf(3440, 1440, 2))).toBe(false);
    });

    it('is neither before the HUD has measured itself', () => {
        for (const box of [null, { width: 0, height: 0 }]) {
            expect(hudBoxSnug(box)).toBe(false);
            expect(hudTopNarrow(box)).toBe(false);
            expect(hudBoxTight(box)).toBe(false);
        }
        expect(hudBarStep(0)).toBe('wide');
    });

    it('gives the bar up a step at a time as its room runs out', () => {
        expect([1350, 1200, 1199, 800, 799, 670, 669, 400].map(hudBarStep)).toEqual([
            'wide', 'wide', 'paired', 'paired', 'half', 'half', 'least', 'least',
        ]);
    });
});

describe('the bar layouts on trial', () => {
    const low = (width: number, height: number, pref: number, phone = false) =>
        hudLowOnSpace({ phone, shortWindow: height <= UI_SHORT_WINDOW_MAX_HEIGHT_PX, box: boxOf(width, height, pref) });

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

    it('leaves the bar alone with room to spare', () => {
        for (const option of ['a', 'b', 'c', 'd1', 'd2'] as const) {
            expect(hudBarPlan(option, { low: false, width: 1920, upright: false, uprightTouch: false })).toEqual({
                option, low: false, cards: null, slots: null, logOver: false, away: false, uprightMoves: null, lineLog: false,
            });
        }
    });

    it('puts the log over the bar only where it does not fit beside it', () => {
        const over = (option: 'a' | 'b' | 'c') =>
            [1536, 1280, 1097, 960].map(width => hudBarPlan(option, { low: true, width, upright: false, uprightTouch: false }).logOver);
        expect(over('a')).toEqual([false, true, true, true]);
        expect(over('b')).toEqual([false, false, false, false]);
        expect(over('c')).toEqual([false, false, true, true]);
    });

    it('puts the bar away for c on an upright touch phone, never in a narrow window with no L, R and START', () => {
        const away = (uprightTouch: boolean) => hudBarPlan('c', { low: true, width: 1000, upright: true, uprightTouch }).away;
        expect(away(true)).toBe(true);
        expect(away(false)).toBe(false);
    });

    it('d: the log over the bar at every size low on space, the slots open beside the cards, one layout on a computer', () => {
        for (const width of [1920, 1536, 1280, 960]) {
            const plans = (['d1', 'd2'] as const).map(option => hudBarPlan(option, { low: true, width, upright: false, uprightTouch: false }));
            for (const plan of plans) expect(plan).toMatchObject({ cards: 'tall', slots: 'docked', logOver: true, lineLog: true, away: false });
        }
    });

    it('d: an upright phone always draws the moves, beside the items or over them', () => {
        const at = (option: 'd1' | 'd2') => hudBarPlan(option, { low: true, width: 1000, upright: true, uprightTouch: true });
        expect(at('d1')).toMatchObject({ uprightMoves: 'beside', slots: 'scroll', away: false });
        expect(at('d2')).toMatchObject({ uprightMoves: 'over', slots: 'scroll', away: false });
    });

    it('a touch pad over the picture counts as low on space, on a screen of any size', () => {
        const box = boxOf(1180, 820, 1);
        expect(hudLowOnSpace({ phone: false, shortWindow: false, box })).toBe(false);
        expect(hudLowOnSpace({ phone: false, shortWindow: false, box, pad: true })).toBe(true);
    });

    it('keeps the eight slots in the bar wherever they fit, then over it in two rows, in one, or only while asked for', () => {
        expect([1888, 1248, 928].map(room => slotsOverBar(room, 540, 48)), 'a computer at every text size').toEqual([null, null, null]);
        expect(slotsOverBar(716, 762, 54)).toBe('block');
        expect(slotsOverBar(672, 540, 54)).toBe('row');
        expect(slotsOverBar(756, 443, 48)).toBe('popover');
        expect(slotsOverBar(0, 0, 48), 'not measured').toBeNull();
    });

    it('cuts the item at the edge of a row that scrolls, so that there is clearly more', () => {
        const shown = (view: number, gap: number) => {
            const whole = Math.floor(view / (76 + gap));
            return (view - whole * (76 + gap)) / 76;
        };
        for (let view = 180; view < 700; view += 7) {
            const gap = scrollGap(view, 76, 10);
            expect(gap, `${view}`).toBeGreaterThanOrEqual(6);
            expect(shown(view, gap), `${view}`).toBeGreaterThanOrEqual(0.24);
            expect(shown(view, gap), `${view}`).toBeLessThanOrEqual(0.76);
        }
        expect(scrollGap(984, 76, 10), 'all of them fit').toBe(6);
        expect(scrollGap(0, 76, 10), 'not measured').toBe(6);
    });

    it('shows as many slots in a row as fit, all eight on a computer', () => {
        expect(slotRow(1174, 1536, { least: 27, arrow: 27 }, false)).toEqual({ size: 48, perPage: 8 });
        expect(slotRow(928, 960, { least: 17, arrow: 17 }, false)).toEqual({ size: 36, perPage: 8 });
        expect(slotRow(756, 788, { least: 27, arrow: 27 }, false).perPage).toBeLessThan(8);
        // 393 CSS px upright: all eight at 30 CSS px, three at the largest HUD size
        expect(slotRow(984, 1000, { least: 76, arrow: 61 }, true)).toEqual({ size: 76, perPage: 8 });
        expect(slotRow(484, 500, { least: 76, arrow: 31 }, true).perPage).toBe(3);
        expect(slotRow(0, 960, { least: 17, arrow: 17 }, false).perPage, 'not measured').toBe(8);
        expect(slotRow(100, 960, { least: 17, arrow: 17 }, false).perPage, 'never none').toBe(1);
    });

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
