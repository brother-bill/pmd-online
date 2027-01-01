import { TRIAL_MAP_MIN, type TrialCard, type TrialTopRoom, trialCards, trialTop } from './sideways-trial-fit';

interface Box { left: number; right: number; top: number; bottom: number }

/** A phone's top row, as measured in the built game (CSS px), by HUD size. */
const HUD = {
    1: { top: 4, map: 150, vitals: { width: 170, height: 22 }, pill: { width: 77, height: 22 }, start: 84, log: 28, party: { folded: 64, open: 132 } },
    1.5: { top: 5, map: 225, vitals: { width: 255, height: 32 }, pill: { width: 116, height: 33 }, start: 84, log: 36, party: { folded: 84, open: 186 } },
    2: { top: 7, map: 300, vitals: { width: 340, height: 43 }, pill: { width: 154, height: 44 }, start: 100, log: 46, party: { folded: 104, open: 186 } },
} as const;
const PHONES = [[640, 360], [667, 375], [794, 305], [844, 390]] as const;

function room(width: number, height: number, hud: keyof typeof HUD, party: 'folded' | 'open', more: Partial<TrialTopRoom> = {}): TrialTopRoom {
    const { top, map, vitals, pill, start, log, party: ends } = HUD[hud];
    const shoulder = { top: height - 216, bottom: height - 172 };
    return {
        start: ends[party] + 8,
        left: [{ left: 43, right: 115, ...shoulder }],
        right: [{ left: width - 134, right: width - 62, ...shoulder }],
        top,
        end: width - top,
        map: Math.min(map, (shoulder.top - top) * 1.7),
        buttons: { width: 100 + start, foot: 48 },
        vitals,
        pill,
        log,
        ...more,
    };
}

/** What the answer draws, one box each. */
function boxes(at: TrialTopRoom): Record<string, Box> {
    const top = trialTop(at);
    const box = (x: number, y: number, width: number, height: number): Box => ({ left: x, right: x + width, top: y, bottom: y + height });
    return {
        // Its tab, which is as wide as the panel ever is at the top
        party: { left: 0, right: at.start - 8, top: 0, bottom: 50 },
        buttons: box(at.start, 4, at.buttons.width, at.buttons.foot - 4),
        vitals: box(top.vitals.x, top.vitals.y, at.vitals.width, at.vitals.height),
        pill: box(top.pill.x, top.pill.y, Math.min(at.pill.width, top.pillMax), at.pill.height),
        map: box(at.end - top.map, at.top, top.map, 60),
        log: box(top.log.x, top.log.y, top.log.end - top.log.x, at.log),
        ...Object.fromEntries([...at.left, ...at.right].map((edge, i) => [`edge ${i}`, edge])),
    };
}

function overlaps(all: Record<string, Box>): string[] {
    const names = Object.keys(all);
    return names.flatMap((a, i) => names.slice(i + 1).filter(b =>
        Math.min(all[a].right, all[b].right) > Math.max(all[a].left, all[b].left) &&
        Math.min(all[a].bottom, all[b].bottom) > Math.max(all[a].top, all[b].top)).map(b => `${a} over ${b}`));
}

describe('trialTop', () => {
    const cases = PHONES.flatMap(([width, height]) => ([1, 1.5, 2] as const).flatMap(hud =>
        (['folded', 'open'] as const).map(party => ({ name: `${width}x${height}, HUD size ${hud}, party panel ${party}`, at: room(width, height, hud, party) }))));

    it.each(cases)('$name: no piece is over another', ({ at }) => {
        expect(overlaps(boxes(at))).toEqual([]);
        expect(trialTop(at).log.end - trialTop(at).log.x).toBeGreaterThan(150);
    });

    it('keeps the map whole while the rest can stack, then takes only what is missing', () => {
        const whole = room(640, 360, 1, 'open');
        expect(trialTop(whole).map).toBe(whole.map);
        const short = room(640, 360, 2, 'open', { start: 170 });
        expect(trialTop(short).map).toBe(short.end - (170 + 200 + 6 + 154) - 6);
        expect(trialTop({ ...short, end: 500 }).map).toBe(TRIAL_MAP_MIN);
    });

    it('wraps a long floor counter before it takes the map', () => {
        const at = room(640, 360, 1.5, 'folded', { pill: { width: 300, height: 33 } });
        const { pillMax, map } = trialTop(at);
        expect(pillMax).toBeLessThan(300);
        // On one line the counter would have left it 47px.
        expect(map).toBeGreaterThan(190);
    });

    it('starts a lower row past the ring of a queued move', () => {
        const ring = { left: 108, right: 152, top: 56, bottom: 100 };
        const at = room(640, 360, 1, 'open', { left: [ring] });
        expect(overlaps(boxes(at))).toEqual([]);
        expect(trialTop(at).log.x).toBe(158);
    });
});

describe('trialCards', () => {
    const word = (letters: number) => letters * 0.36;
    const move = (...letters: number[]): TrialCard => ({ words: letters.map(word), left: word(2), full: word(5) });
    const FOUR = [move(11), move(6, 5), move(5, 6), move(7, 4)];
    const at = { room: 480, font: 14, minFont: 14, icon: 16, gap: 3, pads: 11, least: 44, space: 0.2 };
    const wide = ({ widths }: { widths: readonly number[] }, gap = 3) => widths.reduce((total, one) => total + one, 0) + gap * (widths.length - 1);

    it('is one line with the whole count where every name fits', () => {
        const row = trialCards(FOUR, at);
        expect(row).toMatchObject({ tall: false, full: true, font: 14 });
        expect(wide(row)).toBeLessThanOrEqual(480);
    });

    it('drops "/max" before it takes a second line', () => {
        expect(trialCards(FOUR, { ...at, room: 440 })).toMatchObject({ tall: false, full: false });
    });

    it('is two lines and evenly wide where one name does not fit', () => {
        const row = trialCards(FOUR, { ...at, room: 300 });
        expect(row).toMatchObject({ tall: true, font: 14 });
        expect(new Set(row.widths).size).toBe(1);
        expect(wide(row)).toBeLessThanOrEqual(300);
    });

    it('at a big HUD size gives a long word its room, and shrinks the text only where that is not enough', () => {
        const big = { ...at, icon: 28, font: 24 };
        const roomy = trialCards(FOUR, { ...big, room: 330 });
        expect(roomy).toMatchObject({ tall: true, font: 24 });
        expect(roomy.widths[0]).toBeGreaterThan(roomy.widths[1]);
        const tight = trialCards(FOUR, { ...big, room: 274 });
        expect(tight.font).toBeLessThan(24);
        expect(tight.font).toBeGreaterThanOrEqual(14);
        for (const row of [roomy, tight]) expect(Math.min(...row.widths)).toBeGreaterThanOrEqual(44);
        expect(wide(tight)).toBeLessThanOrEqual(274);
    });

    it('never draws text under the smallest, nor a row wider than its room', () => {
        const row = trialCards([move(14), move(14), move(14), move(14)], { ...at, font: 24, room: 230 });
        expect(row.font).toBe(14);
        expect(wide(row)).toBeLessThanOrEqual(230);
    });
});
