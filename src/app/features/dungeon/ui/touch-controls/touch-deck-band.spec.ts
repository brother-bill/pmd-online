import { readFileSync } from 'node:fs';
import { join } from 'node:path';

import type { DeckRect, StoryInsets, TouchDeckControls } from './touch-deck-band';
import { UI_TOUCH_TARGET_PX } from '../../../../shared/config/ui-scale.config';
import {
    BAR_BAND_VARS,
    DOCK_ROOM_VAR,
    END_BAND_VAR,
    START_ROOM_VAR,
    STORY_INSET_VARS,
    TOUCH_DECK_BAND,
    barBand,
    coveredControls,
    deckSides,
    dockRoom,
    endBand,
    publishBarBand,
    publishDockRoom,
    publishEndBand,
    publishStoryInsets,
    readStoryInsets,
    storyBandInsets,
    thumbRoom,
} from './touch-deck-band';

/**
 * The story box's band beside the touch deck (hub UI audit 2026-11-06: the
 * box sat on B, A and the stick on a phone held upright, and on START and
 * the corners held sideways).
 *
 * The decks below are the real client rects `app-touch-controls` measured in
 * Chromium with phone emulation (`isMobile`, `hasTouch`) on the square,
 * 2026-11-07, rounded to 0.1px: the shoulder row, the resting stick, the face
 * diamond, and the HUD dock (the chat bar) where it hangs under the row.
 * The browser half, the real box against the real deck, is
 * `ui-scale-probe.spec.ts`'s portrait phone.
 */

const rect = ([left, top, right, bottom]: readonly number[]): DeckRect => ({ left, top, right, bottom });

interface Measured {
    viewport: [number, number];
    L: number[];
    report: number[];
    start: number[];
    R: number[];
    stick: number[];
    faces: number[];
    dock: number[];
}

const MEASURED: Record<string, Measured> = {
    '360x640': {
        viewport: [360, 640],
        L: [16, 222.5, 88, 266.5], report: [110.7, 222.5, 154.7, 266.5], start: [177.3, 222.5, 249.3, 266.5], R: [272, 222.5, 344, 266.5],
        stick: [16, 485.6, 138.4, 608], faces: [178, 442, 344, 608], dock: [8, 274.5, 352, 324.4],
    },
    '390x844': {
        viewport: [390, 844],
        L: [16, 200.1, 88, 244.1], report: [120.7, 200.1, 164.7, 244.1], start: [197.3, 200.1, 269.3, 244.1], R: [302, 200.1, 374, 244.1],
        stick: [16, 679.4, 148.6, 812], faces: [194.5, 632.5, 374, 812], dock: [8, 252.1, 382, 333.7],
    },
    '430x932': {
        viewport: [430, 932],
        L: [16, 218.5, 88, 262.5], report: [134, 218.5, 178, 262.5], start: [224, 218.5, 296, 262.5], R: [342, 218.5, 414, 262.5],
        stick: [16, 753.8, 162.2, 900], faces: [216.5, 702.5, 414, 900], dock: [8, 270.5, 422, 325.9],
    },
    '844x390': {
        viewport: [844, 390],
        L: [24, 194, 96, 238], report: [328, 338, 372, 382], start: [380, 338, 464, 382], R: [748, 156, 820, 200],
        stick: [24, 256, 134, 366], faces: [672, 218, 820, 366], dock: [12, 12, 832, 67.8],
    },
};

function deckOf(m: Measured): TouchDeckControls {
    const [width, height] = m.viewport;
    return {
        orientation: height >= width ? 'portrait' : 'landscape',
        viewport: { width, height },
        shoulderL: rect(m.L),
        report: rect(m.report),
        start: rect(m.start),
        shoulderR: rect(m.R),
        stick: rect(m.stick),
        faces: rect(m.faces),
    };
}

/** The rect inside the insets: everything the box (and its pane) may cover. */
function band(insets: StoryInsets, [width, height]: [number, number]): DeckRect {
    return { left: insets.left, top: insets.top, right: width - insets.right, bottom: height - insets.bottom };
}

function intersects(a: DeckRect, b: DeckRect): boolean {
    return Math.min(a.right, b.right) > Math.max(a.left, b.left) && Math.min(a.bottom, b.bottom) > Math.max(a.top, b.top);
}

function controlsOf(m: Measured): [string, DeckRect][] {
    return (['L', 'report', 'start', 'R', 'stick', 'faces'] as const).map(name => [name, rect(m[name])]);
}

describe('storyBandInsets', () => {
    for (const [size, m] of Object.entries(MEASURED)) {
        it(`${size}: the band touches no control and no part of the chat bar`, () => {
            const insets = storyBandInsets(deckOf(m), [rect(m.dock)])!;
            expect(insets).not.toBeNull();
            const free = band(insets, m.viewport);
            for (const [name, control] of [...controlsOf(m), ['dock', rect(m.dock)] as [string, DeckRect]]) {
                expect(intersects(free, control), `${size}: band ${JSON.stringify(free)} covers ${name}`).toBe(false);
            }
            expect(free.bottom - free.top).toBeGreaterThanOrEqual(TOUCH_DECK_BAND.minBandHeight);
        });
    }

    it('portrait: the band is the deck middle, under the chat bar and over the stick and diamond', () => {
        const m = MEASURED['390x844'];
        const insets = storyBandInsets(deckOf(m), [rect(m.dock)])!;
        expect(insets.top).toBeCloseTo(333.7 + TOUCH_DECK_BAND.gap);
        // The diamond's Y is the highest thumb control.
        expect(844 - insets.bottom).toBeCloseTo(632.5);
        expect(insets.left).toBe(0);
        expect(insets.right).toBe(0);
    });

    it('portrait: a chat bar that leaves no room is covered, never the deck', () => {
        const m = MEASURED['360x640'];
        const tallDock = rect([8, 274.5, 352, 400]);
        const insets = storyBandInsets(deckOf(m), [tallDock])!;
        expect(insets.top).toBeCloseTo(266.5 + TOUCH_DECK_BAND.gap);
        expect(640 - insets.bottom).toBeCloseTo(442);
    });

    it('portrait fill (the café): no band in the deck puts the box over the canvas, above the shoulder row', () => {
        const deck: TouchDeckControls = {
            ...deckOf(MEASURED['390x844']),
            // The deck shrunk to its controls: the diamond right under the row.
            stick: rect([16, 340, 148.6, 472]),
            faces: rect([194.5, 300, 374, 480]),
        };
        const insets = storyBandInsets(deck, [])!;
        expect(insets.top).toBe(0);
        expect(844 - insets.bottom).toBeCloseTo(200.1);
    });

    it('a tall phone held upright: over the canvas, above the chat icon that stands over the row (owner 2026-12-27)', () => {
        const deck: TouchDeckControls = {
            ...deckOf(MEASURED['390x844']),
            shoulderL: rect([16, 566.5, 88, 610.5]), report: rect([122, 566.5, 166, 610.5]),
            start: rect([200, 566.5, 272, 610.5]), shoulderR: rect([302, 566.5, 374, 610.5]),
        };
        const icon = rect([330, 502.5, 374, 546.5]);
        expect(844 - storyBandInsets(deck, [icon])!.bottom).toBeCloseTo(502.5);
        expect(844 - storyBandInsets(deck, [null])!.bottom).toBeCloseTo(566.5);
        // The floor's log is a band to stand on, not an icon.
        expect(844 - storyBandInsets(deck, [rect([8, 394.5, 382, 558.5])])!.bottom).toBeCloseTo(566.5);
    });

    it('landscape: the middle column, the same inset each side, above START and !', () => {
        const m = MEASURED['844x390'];
        const insets = storyBandInsets(deckOf(m), [rect(m.dock)])!;
        // The diamond reaches further in (172px from the right) than the stick (134px from the left).
        expect(insets.left).toBe(844 - 672 + TOUCH_DECK_BAND.gap);
        expect(insets.right).toBe(insets.left);
        expect(390 - insets.bottom).toBe(338);
        // Under the HUD dock, which spans the top.
        expect(insets.top).toBeCloseTo(67.8 + TOUCH_DECK_BAND.gap);
    });

    it('a deck that draws nothing has no band', () => {
        const none = { shoulderL: null, report: null, start: null, shoulderR: null, stick: null, faces: null };
        expect(storyBandInsets({ orientation: 'portrait', viewport: { width: 390, height: 844 }, ...none })).toBeNull();
        expect(storyBandInsets({ orientation: 'landscape', viewport: { width: 844, height: 390 }, ...none })).toBeNull();
        const zero = rect([10, 10, 10, 10]);
        expect(storyBandInsets({ orientation: 'portrait', viewport: { width: 390, height: 844 }, ...none, faces: zero })).toBeNull();
    });
});

describe('publishStoryInsets / readStoryInsets', () => {
    afterEach(() => publishStoryInsets(document.documentElement, null));

    it('writes whole px onto :root, reads them back, and clears them', () => {
        const root = document.documentElement;
        publishStoryInsets(root, { top: 341.7, right: 0, bottom: 211.5, left: 0 });
        expect(root.style.getPropertyValue(STORY_INSET_VARS.top)).toBe('342px');
        expect(root.style.getPropertyValue(STORY_INSET_VARS.bottom)).toBe('212px');
        expect(readStoryInsets(root)).toEqual({ top: 342, right: 0, bottom: 212, left: 0 });
        publishStoryInsets(root, null);
        for (const name of Object.values(STORY_INSET_VARS)) expect(root.style.getPropertyValue(name)).toBe('');
        expect(readStoryInsets(root)).toBeNull();
    });
});

/**
 * The room under the HUD dock (owner 2026-11-10: the chat log taller, and
 * "check at phone width that it doesn't cover the HUD or controls"). The
 * dock hangs from the top on a touch screen, so only its top edge is read:
 * the panel growing to the cap cannot move the cap.
 */
describe('dockRoom', () => {
    const roomOf = (m: Measured) => dockRoom(deckOf(m), rect(m.dock));

    it('stops above the first thumb control upright, and above R sideways', () => {
        // faces.top - gap - dock.top, from the decks measured above
        expect(roomOf(MEASURED['360x640'])).toBeCloseTo(442 - 8 - 274.5, 5);
        expect(roomOf(MEASURED['390x844'])).toBeCloseTo(632.5 - 8 - 252.1, 5);
        expect(roomOf(MEASURED['430x932'])).toBeCloseTo(702.5 - 8 - 270.5, 5);
        // Sideways R (top 156) stands over the diamond in the dock's corner.
        expect(roomOf(MEASURED['844x390'])).toBeCloseTo(156 - 8 - 12, 5);
    });

    it('gives a panel that fills it a gap clear of every control on every deck', () => {
        for (const [size, m] of Object.entries(MEASURED)) {
            const room = roomOf(m)!;
            const dock = rect(m.dock);
            const panel = { ...dock, bottom: dock.top + room + TOUCH_DECK_BAND.gap - 0.5 };
            for (const [name, control] of controlsOf(m)) {
                expect(intersects(panel, control), `${size}: the panel on ${name}`).toBe(false);
            }
        }
    });

    it('is the case the cap exists for: the old full log ran onto Y on the smallest phone', () => {
        // The resting panel on a phone with its transcript at the old cap,
        // min(9.8em, 30dvh) at the 16.56px floor = 162px, plus its 44px
        // head and footer and ~13px of padding, gaps and frame.
        const m = MEASURED['360x640'];
        const old = 162 + 44 + 44 + 13;
        expect(old).toBeGreaterThan(roomOf(m)!);
    });

    it('is null with no dock, or nothing under it', () => {
        const m = MEASURED['390x844'];
        expect(dockRoom(deckOf(m), null)).toBeNull();
        expect(dockRoom(deckOf(m), { left: 8, top: 820, right: 382, bottom: 830 })).toBeNull();
        expect(dockRoom({ ...deckOf(m), stick: null, faces: null }, rect(m.dock))).toBeNull();
    });

    it('never goes negative when a control is already inside the gap', () => {
        const m = MEASURED['390x844'];
        expect(dockRoom(deckOf(m), { left: 8, top: 630, right: 382, bottom: 640 })).toBe(0);
    });
});

describe('publishDockRoom', () => {
    afterEach(() => publishDockRoom(document.documentElement, null));

    it('writes whole px onto :root, rounded down so the panel stays inside it, and clears it', () => {
        const root = document.documentElement;
        publishDockRoom(root, 372.4);
        expect(root.style.getPropertyValue(DOCK_ROOM_VAR)).toBe('372px');
        publishDockRoom(root, null);
        expect(root.style.getPropertyValue(DOCK_ROOM_VAR)).toBe('');
    });
});

/**
 * Owner 2026-12-09: on a phone on its side the floor's log docks in the
 * dock's START lane, top-left between the party column and HP / Belly
 * (hud-dock.component.ts), instead of top-right over the minimap. Its room is
 * `dockRoom` under the lane, whose first control is L or the stick, not R.
 * The lanes are the client rects a Chromium phone emulation measured on
 * Frosty Forest's first floor (2026-12-09), with the decks above (844x390)
 * and here (740x360).
 */
describe('the start lane\'s room, sideways on a floor', () => {
    const deck740: Measured = {
        viewport: [740, 360],
        L: [24, 164, 96, 208], report: [276, 308, 320, 352], start: [328, 308, 412, 352], R: [644, 126, 716, 170],
        stick: [24, 226, 134, 336], faces: [568, 188, 716, 336], dock: [72, 12, 236, 67],
    };

    it('stops above L, which stands under the lane, not above R across the screen', () => {
        const m = MEASURED['844x390'];
        const lane = rect([72, 12, 288, 67]);
        expect(dockRoom(deckOf(m), lane)).toBeCloseTo(194 - 8 - 12, 5);
        expect(dockRoom(deckOf(deck740), rect(deck740.dock))).toBeCloseTo(164 - 8 - 12, 5);
    });

    it('gives a log that fills it a gap clear of every control', () => {
        for (const [size, m, lane] of [
            ['844x390', MEASURED['844x390'], rect([72, 12, 288, 67])],
            ['740x360', deck740, rect(deck740.dock)],
        ] as const) {
            const room = dockRoom(deckOf(m), lane)!;
            const log = { ...lane, bottom: lane.top + room + TOUCH_DECK_BAND.gap - 0.5 };
            for (const [name, control] of controlsOf(m)) {
                expect(intersects(log, control), `${size}: the log on ${name}`).toBe(false);
            }
        }
    });

    it('is null for a lane past the stick and L (the party panel open), which then keeps its own cap', () => {
        expect(dockRoom(deckOf(MEASURED['844x390']), rect([140, 34, 289, 89]))).toBeNull();
    });

    it('is published under its own name, beside the end row\'s', () => {
        const root = document.documentElement;
        publishDockRoom(root, 136.6);
        publishDockRoom(root, 174.4, START_ROOM_VAR);
        expect(root.style.getPropertyValue(DOCK_ROOM_VAR)).toBe('136px');
        expect(root.style.getPropertyValue(START_ROOM_VAR)).toBe('174px');
        publishDockRoom(root, null, START_ROOM_VAR);
        expect(root.style.getPropertyValue(START_ROOM_VAR)).toBe('');
        expect(root.style.getPropertyValue(DOCK_ROOM_VAR)).toBe('136px');
        publishDockRoom(root, null);
    });
});

describe('START and ! along the top (a layout on trial, sideways-trial.service.ts)', () => {
    const at = deckOf(MEASURED['844x390']);
    const moved = { ...at, report: rect([122, 4, 166, 48]), start: rect([172, 4, 256, 48]) };

    it('are not the foot the bar and the story box stand over', () => {
        expect(barBand(moved)).toEqual({ ...barBand(at), bottom: 0 });
        expect(storyBandInsets(moved)).toEqual({ ...storyBandInsets(at), bottom: 0 });
    });
});

/**
 * The landscape pass (2026-11-30): on a phone on its side, off a floor, the
 * HUD dock stands left of the deck's end column (hud-dock.component.ts),
 * whose band this is. At 844x300 R is at the column's top, where the dock's
 * corner was; the browser half is `e2e/tests/camp-phone-layout.spec.ts`.
 */
describe('endBand / publishEndBand', () => {
    afterEach(() => publishEndBand(document.documentElement, null));

    it('sideways, is the end column (R and the diamond) in from the right edge, plus the gap', () => {
        const m = MEASURED['844x390'];
        // The diamond's left edge (672) is the column's.
        expect(endBand(deckOf(m))).toBe(844 - 672 + TOUCH_DECK_BAND.gap);
        // A dock as wide as the screen less that band misses R and the diamond.
        const dockRight = 844 - endBand(deckOf(m))!;
        for (const name of ['R', 'faces'] as const) expect(rect(m[name]).left).toBeGreaterThanOrEqual(dockRight + TOUCH_DECK_BAND.gap);
    });

    it('is nothing upright, or with no end column drawn', () => {
        expect(endBand(deckOf(MEASURED['390x844']))).toBeNull();
        expect(endBand({ ...deckOf(MEASURED['844x390']), shoulderR: null, faces: null })).toBeNull();
    });

    it('writes whole px onto :root, rounded up so the dock clears it, and clears it', () => {
        const root = document.documentElement;
        publishEndBand(root, 180.2);
        expect(root.style.getPropertyValue(END_BAND_VAR)).toBe('181px');
        publishEndBand(root, null);
        expect(root.style.getPropertyValue(END_BAND_VAR)).toBe('');
    });

    it('the dock reads it on a phone on its side with the chat resting as its icon only', () => {
        const dock = readFileSync(join(process.cwd(), 'src/app/shared/components/overlays/hud-dock/hud-dock.component.ts'), 'utf-8');
        const at = dock.indexOf(':host(.deck-corners:has(.chat-icon)) {');
        expect(at).toBeGreaterThan(-1);
        expect(dock.slice(dock.lastIndexOf('@media', at), at)).toContain('(hover: none) and (pointer: coarse) and (orientation: landscape) and (max-height: 500px)');
        expect(dock.slice(at, dock.indexOf('}', at))).toContain(`var(${END_BAND_VAR}, 0px)`);
    });
});

describe('barBand / publishBarBand (the dungeon bar on a phone on its side, doc 69 §7)', () => {
    afterEach(() => publishBarBand(document.documentElement, null));

    /**
     * The smallest phone on its side the bar is held to, 640x360. Not
     * measured: worked out from the landscape stylesheet the 844x390 row
     * above WAS measured against (24px edges; the stick's 110px floor; the
     * 48px face floor, three faces and two 2px gaps; R 22px over the
     * diamond, L 18px over the stick; START 84px centered and ! 50px left
     * of center, both 8px up), which reproduces that row to the px.
     */
    const SIDEWAYS_640: Measured = {
        viewport: [640, 360],
        L: [24, 164, 96, 208], report: [226, 308, 270, 352], start: [278, 308, 362, 352], R: [544, 126, 616, 170],
        stick: [24, 226, 134, 336], faces: [468, 188, 616, 336], dock: [12, 12, 628, 60],
    };
    const decks: [string, Measured][] = [['640x360', SIDEWAYS_640], ['844x390', MEASURED['844x390']]];
    /** The bar's widest row there: four quick slots and the two page arrows, each a finger's target. */
    const QUICK_ROW_PX = 6 * UI_TOUCH_TARGET_PX;

    for (const [size, m] of decks) {
        it(`${size}: the column between the stick and the diamond, above START, touches no control`, () => {
            const b = barBand(deckOf(m))!;
            expect(b).not.toBeNull();
            const [width, height] = m.viewport;
            const free = { left: b.left, top: 0, right: width - b.right, bottom: height - b.bottom };
            for (const [name, control] of controlsOf(m)) {
                expect(intersects(free, control), `${size}: bar band ${JSON.stringify(free)} covers ${name}`).toBe(false);
            }
            // Each side its own: the stick ends 134px in, the diamond starts further from its edge
            expect(b.left).toBe(m.stick[2] + TOUCH_DECK_BAND.gap);
            expect(b.right).toBe(width - m.faces[0] + TOUCH_DECK_BAND.gap);
            expect(b.bottom).toBe(height - m.start[1] + TOUCH_DECK_BAND.gap);
            // Room for the row of four and its arrows, with gaps to spare
            expect(free.right - free.left).toBeGreaterThanOrEqual(QUICK_ROW_PX + 24);
        });
    }

    it('640x360: the story box\'s evened-out column would be too narrow for the quick row', () => {
        const story = storyBandInsets(deckOf(SIDEWAYS_640))!;
        expect(640 - story.left - story.right).toBeLessThan(QUICK_ROW_PX + 24);
        const b = barBand(deckOf(SIDEWAYS_640))!;
        expect(640 - b.left - b.right).toBe(318);
    });

    it('is nothing upright, or with nothing drawn', () => {
        expect(barBand(deckOf(MEASURED['390x844']))).toBeNull();
        const none = { shoulderL: null, report: null, start: null, shoulderR: null, stick: null, faces: null };
        expect(barBand({ orientation: 'landscape', viewport: { width: 844, height: 390 }, ...none })).toBeNull();
    });

    it('writes whole px onto :root, rounded up so the bar clears the deck, and clears them', () => {
        const root = document.documentElement;
        publishBarBand(root, { left: 142, right: 180.2, bottom: 60, shoulderRoom: 137.6, edgeRoom: 230, edgeLane: 46.7 });
        expect(root.style.getPropertyValue(BAR_BAND_VARS.left)).toBe('142px');
        expect(root.style.getPropertyValue(BAR_BAND_VARS.right)).toBe('181px');
        expect(root.style.getPropertyValue(BAR_BAND_VARS.bottom)).toBe('60px');
        // A room rounds down: a panel that fills it still clears L and R
        expect(root.style.getPropertyValue(BAR_BAND_VARS.shoulderRoom)).toBe('137px');
        expect(root.style.getPropertyValue(BAR_BAND_VARS.edgeRoom)).toBe('230px');
        expect(root.style.getPropertyValue(BAR_BAND_VARS.edgeLane)).toBe('46px');
        publishBarBand(root, null);
        for (const name of Object.values(BAR_BAND_VARS)) expect(root.style.getPropertyValue(name)).toBe('');
    });

    it('says how far down each edge is free: to L and R, and past L to the stick', () => {
        const b = barBand(deckOf(SIDEWAYS_640))!;
        expect(b.shoulderRoom).toBe(Math.min(SIDEWAYS_640.L[1], SIDEWAYS_640.R[1]) - TOUCH_DECK_BAND.gap);
        expect(b.edgeRoom).toBe(SIDEWAYS_640.stick[1] - TOUCH_DECK_BAND.gap);
        // ...and how wide the lane past L is
        expect(b.edgeLane).toBe(SIDEWAYS_640.L[0]);
    });

    it('the dungeon HUD reads the first three for its bar on a touch phone on its side', () => {
        const hud = readFileSync(join(process.cwd(), 'src/app/features/dungeon/ui/hud/dungeon-hud-overlay.component.ts'), 'utf-8');
        const at = hud.indexOf('.hud-frame.sideways .bar-slot {');
        expect(at).toBeGreaterThan(-1);
        expect(hud.slice(hud.lastIndexOf('@media', at), at)).toContain('(hover: none) and (pointer: coarse) and (orientation: landscape)');
        // The frame's shared lengths ($deck-bar-*), which that rule uses
        const lengths = readFileSync(join(process.cwd(), 'src/app/features/dungeon/ui/hud/_dungeon-hud-frame.scss'), 'utf-8');
        for (const name of [BAR_BAND_VARS.left, BAR_BAND_VARS.right, BAR_BAND_VARS.bottom]) expect(lengths).toContain(`var(${name}, 0px)`);
        expect(hud.slice(at, at + 700)).toMatch(/\$deck-bar-left[\s\S]*\$deck-bar-right[\s\S]*\$deck-bar-bottom/);
        for (const name of [BAR_BAND_VARS.shoulderRoom, BAR_BAND_VARS.edgeRoom]) expect(hud).toContain(`var(${name}, 50vh)`);
        expect(hud).toContain(`var(${BAR_BAND_VARS.edgeLane}, 0px)`);
    });
});

/**
 * Settings, Swap sides (doc 116 §6): the stick under R and the diamond under
 * L. The rects are Chromium's, phone emulation, 2027-01-01, at the usual size
 * and, on the wider screen, at 130%.
 */
describe('with the sides swapped', () => {
    const SWAPPED: Record<string, Measured> = {
        '640x360': {
            viewport: [640, 360],
            L: [62, 144, 134, 188], report: [246, 308, 290, 352], start: [350, 308, 434, 352], R: [525, 144, 597, 188],
            stick: [506, 238, 616, 348], faces: [24, 200, 172, 348], dock: [12, 12, 628, 60],
        },
        '844x390': {
            viewport: [844, 390],
            L: [62, 174, 134, 218], report: [348, 338, 392, 382], start: [452, 338, 536, 382], R: [729, 174, 801, 218],
            stick: [710, 268, 820, 378], faces: [24, 230, 172, 378], dock: [12, 12, 832, 67.8],
        },
        '844x390 at 130%': {
            viewport: [844, 390],
            L: [83.6, 130.8, 155.6, 174.8], report: [348, 338, 392, 382], start: [452, 338, 536, 382], R: [712.5, 130.8, 784.5, 174.8],
            stick: [677, 235, 820, 378], faces: [24, 186.8, 215.2, 378], dock: [12, 12, 832, 67.8],
        },
    };

    it.each(Object.keys(SWAPPED))('%s: both bands touch no control', size => {
        const m = SWAPPED[size];
        const deck = deckOf(m);
        const [width, height] = m.viewport;
        const b = barBand(deck)!;
        const free = [
            band(storyBandInsets(deck)!, m.viewport),
            { left: b.left, top: 0, right: width - b.right, bottom: height - b.bottom },
            // Down the left edge, and down either half, as far as each says.
            { left: 0, top: 0, right: b.edgeLane, bottom: b.edgeRoom },
            { left: 0, top: 0, right: width, bottom: b.shoulderRoom },
        ];
        for (const [name, control] of controlsOf(m)) {
            for (const box of free) expect(intersects(box, control), `${JSON.stringify(box)} covers ${name}`).toBe(false);
        }
    });

    it('gives each edge what stands there: the diamond on the left, the stick on the right', () => {
        const m = SWAPPED['844x390'];
        const deck = deckOf(m);
        expect(deckSides(deck)).toEqual({ left: [rect(m.L), rect(m.faces)], right: [rect(m.R), rect(m.stick)] });
        const b = barBand(deck)!;
        expect(b.left).toBe(m.faces[2] + TOUCH_DECK_BAND.gap);
        expect(b.right).toBe(844 - m.stick[0] + TOUCH_DECK_BAND.gap);
        expect(b.edgeRoom).toBe(m.faces[1] - TOUCH_DECK_BAND.gap);
        expect(endBand(deck)).toBe(844 - Math.min(m.R[0], m.stick[0]) + TOUCH_DECK_BAND.gap);
    });

    it('is the usual deck the other way round', () => {
        const deck = deckOf(SWAPPED['844x390']);
        const mirror = ({ left, top, right, bottom }: DeckRect): DeckRect => ({ left: 844 - right, top, right: 844 - left, bottom });
        const usual = { ...deck, shoulderL: mirror(deck.shoulderR!), shoulderR: mirror(deck.shoulderL!), stick: mirror(deck.stick!), faces: mirror(deck.faces!) };
        expect(barBand(deck)!.left).toBe(barBand(usual)!.right);
        expect(barBand(deck)!.right).toBe(barBand(usual)!.left);
        expect(storyBandInsets(deck)).toEqual(storyBandInsets(usual));
    });
});

/**
 * The chat's composer on a floor, a phone on its side: L and R stood on Quick
 * Chat and the keyboard button while the player wrote. The boxes are what
 * Chromium laid out with phone emulation on 2026-12-26: the open panel, its
 * bottom row, and the deck's controls.
 */
describe('coveredControls: what the open composer reaches steps aside', () => {
    interface Laid {
        viewport: [number, number];
        panel: number[];
        L: number[];
        R: number[];
        stick: number[];
        faces: number[];
        report: number[];
        start: number[];
        /** The bottom row: Quick Chat, the field, the keyboard button, Send. */
        row: number[][];
    }
    const LAID: Record<string, Laid> = {
        '844x390': {
            viewport: [844, 390], panel: [12, 12, 832, 194],
            L: [43, 174, 115, 218], R: [710, 174, 782, 218], stick: [24, 268, 134, 378], faces: [672, 230, 820, 378],
            report: [328, 338, 372, 382], start: [380, 338, 464, 382],
            row: [[18, 144, 111, 188], [114, 144, 733, 188], [736, 144, 780, 188], [782, 144, 826, 188]],
        },
        '844x300': {
            viewport: [844, 300], panel: [12, 12, 832, 162],
            L: [43, 84, 115, 128], R: [710, 84, 782, 128], stick: [24, 178, 134, 288], faces: [672, 140, 820, 288],
            report: [328, 248, 372, 292], start: [380, 248, 464, 292],
            row: [[18, 112, 111, 156], [114, 112, 733, 156], [736, 112, 780, 156], [782, 112, 826, 156]],
        },
        '568x320': {
            viewport: [568, 320], panel: [12, 12, 556, 172],
            L: [43, 104, 115, 148], R: [434, 104, 506, 148], stick: [24, 198, 134, 308], faces: [396, 160, 544, 308],
            report: [190, 268, 234, 312], start: [242, 268, 326, 312],
            row: [[18, 122, 111, 166], [114, 122, 457, 166], [460, 122, 504, 166], [506, 122, 550, 166]],
        },
        '1024x768': {
            viewport: [1024, 768], panel: [12, 12, 1012, 206],
            L: [24, 532, 96, 576], R: [928, 486, 1000, 530], stick: [24, 594, 174, 744], faces: [804, 548, 1000, 744],
            report: [418, 716, 462, 760], start: [470, 716, 554, 760],
            row: [[18, 156, 112, 200], [115, 156, 911, 200], [914, 156, 958, 200], [962, 156, 1006, 200]],
        },
    };
    const laidDeck = (m: Laid): TouchDeckControls => ({
        orientation: 'landscape',
        viewport: { width: m.viewport[0], height: m.viewport[1] },
        shoulderL: rect(m.L), shoulderR: rect(m.R), stick: rect(m.stick), faces: rect(m.faces), report: rect(m.report), start: rect(m.start),
    });
    const NONE = { shoulders: false, stick: false, faces: false, foot: false };

    it.each([
        ['844x390', { ...NONE, shoulders: true }],
        // Short of height (a browser's bars): X stands on the keyboard button too.
        ['844x300', { ...NONE, shoulders: true, faces: true }],
        ['568x320', { ...NONE, shoulders: true, faces: true }],
        // A tablet has the height for both.
        ['1024x768', NONE],
    ])('%s', (size, expected) => {
        const m = LAID[size];
        expect(coveredControls(laidDeck(m), [rect(m.panel)])).toEqual(expected);
    });

    it.each(Object.keys(LAID))('%s: nothing left on screen touches the row, whose every control is 44px or more', size => {
        const m = LAID[size];
        const covered = coveredControls(laidDeck(m), [rect(m.panel)]);
        const left = [
            ...(covered.shoulders ? [] : [m.L, m.R]),
            ...(covered.stick ? [] : [m.stick]),
            ...(covered.faces ? [] : [m.faces]),
            ...(covered.foot ? [] : [m.report, m.start]),
        ].map(rect);
        for (const control of m.row.map(rect)) {
            expect(Math.min(control.right - control.left, control.bottom - control.top)).toBeGreaterThanOrEqual(UI_TOUCH_TARGET_PX);
            const on = left.filter(r => r.left < control.right && r.right > control.left && r.top < control.bottom && r.bottom > control.top);
            expect(on).toEqual([]);
        }
    });

    it('takes the whole deck while the on-screen keyboard fills the screen, and nothing once it is closed', () => {
        const deck = laidDeck(LAID['844x390']);
        expect(coveredControls(deck, [rect([12, 12, 832, 378])])).toEqual({ shoulders: true, stick: true, faces: true, foot: true });
        expect(coveredControls(deck, [])).toEqual(NONE);
    });

    it('takes L and R together, though the box reaches one', () => {
        expect(coveredControls(laidDeck(LAID['844x390']), [rect([12, 12, 400, 194])])).toEqual({ ...NONE, shoulders: true });
    });

    it('upright: the open log takes L, !, START and R, never the stick or the face buttons', () => {
        const upright = deckOf(MEASURED['390x844']);
        const row = { ...NONE, shoulders: true, foot: true };
        expect(coveredControls(upright, [rect([4, 100, 386, 620])])).toEqual(row);
        expect(coveredControls(upright, [rect([0, 0, 390, 844])])).toEqual(row);
        expect(coveredControls(upright, [rect([4, 10, 386, 150])]), 'over the picture alone').toEqual(NONE);
        expect(coveredControls(null, [rect([0, 0, 390, 844])])).toEqual(NONE);
    });
});

describe('thumbRoom: where the open log stops over an upright deck', () => {
    it('is the screen under the higher of the stick and the face buttons, and the gap', () => {
        const deck = deckOf(MEASURED['390x844']);
        const top = Math.min(deck.stick!.top, deck.faces!.top);
        expect(thumbRoom(deck)).toBeCloseTo(844 - top + TOUCH_DECK_BAND.gap);
    });

    it('is nothing sideways, or with neither drawn', () => {
        expect(thumbRoom(deckOf(MEASURED['844x390']))).toBeNull();
        expect(thumbRoom({ ...deckOf(MEASURED['390x844']), stick: null, faces: null })).toBeNull();
    });
});
