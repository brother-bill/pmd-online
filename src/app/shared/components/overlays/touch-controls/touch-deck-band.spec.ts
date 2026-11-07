import type { DeckRect, StoryInsets, TouchDeckControls } from './touch-deck-band';
import { STORY_INSET_VARS, TOUCH_DECK_BAND, publishStoryInsets, readStoryInsets, storyBandInsets } from './touch-deck-band';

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
