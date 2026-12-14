import { describe, expect, it } from 'vitest';
import { emptyGateSnapshot } from '../../../shared/lib/progression-gate/gate';
import { BALANCE } from '../../../shared/config/balance.config';
import type { StorySnapshot } from './campaign';
import { ACT3_CAMPAIGN } from './campaigns/act3.campaign';
import {
    SQUARE_STUTTER_ENDS,
    SQUARE_STUTTER_STARTS,
    rollSquareStutter,
    squareStutterActive,
    squareStutterForVisit,
} from './square-stutter';

/**
 * The square's rare repeat stutter (doc 70 §3 A3-0a, §14 item 3): it runs
 * between A3-0a ("The square skips") and A3-2a (`act3.offer`), and a visit
 * gets at most one, by chance, after a delay in `BALANCE.squareStutter`'s
 * window.
 */

function at(beats: readonly string[], extra: Partial<StorySnapshot> = {}): StorySnapshot {
    return { ...emptyGateSnapshot(), beats: new Set(['act2.complete', ...beats]), ...extra };
}

/** A stream that hands out `values` in order, and counts the draws. */
function stream(...values: number[]) {
    let draws = 0;
    const next = () => {
        const value = values[draws] ?? 0;
        draws++;
        return value;
    };
    return { next, draws: () => draws };
}

const ALWAYS = () => 0;

describe('the square stutter window (doc 70 §3 A3-0a, until A3-2a)', () => {
    it('is the two beats the doc names', () => {
        expect(SQUARE_STUTTER_STARTS).toBe('act3.square-skips');
        expect(SQUARE_STUTTER_ENDS).toBe('act3.offer');
    });

    it('is closed before A3-0a has played', () => {
        expect(squareStutterActive(ACT3_CAMPAIGN, at([]))).toBe(false);
        expect(squareStutterForVisit(ACT3_CAMPAIGN, at([]), ALWAYS)).toBeNull();
    });

    it('is open between A3-0a and A3-2a', () => {
        expect(squareStutterActive(ACT3_CAMPAIGN, at(['act3.square-skips']))).toBe(true);
        expect(squareStutterActive(ACT3_CAMPAIGN, at(['act3.square-skips', 'act3.briefing', 'act3.dialga', 'act3.palkia']))).toBe(true);
        expect(squareStutterForVisit(ACT3_CAMPAIGN, at(['act3.square-skips']), ALWAYS)).not.toBeNull();
    });

    it('never fires once A3-2a has written act3.offer, whatever the roll', () => {
        const after = at(['act3.square-skips', 'act3.offer']);
        expect(squareStutterActive(ACT3_CAMPAIGN, after)).toBe(false);
        expect(squareStutterForVisit(ACT3_CAMPAIGN, after, ALWAYS)).toBeNull();
        expect(squareStutterForVisit(ACT3_CAMPAIGN, at(['act3.square-skips', 'act3.offer', 'act3.complete']), ALWAYS)).toBeNull();
    });

    it('is closed while Act 3 itself is not active', () => {
        const noAct3: StorySnapshot = { ...emptyGateSnapshot(), beats: new Set(['act3.square-skips']) };
        expect(squareStutterActive(ACT3_CAMPAIGN, noAct3)).toBe(false);
    });

    it('reads the save\'s own beats: A3-0a witnessed in someone else\'s party does not open it', () => {
        expect(squareStutterActive(ACT3_CAMPAIGN, at([], { witnessed: new Set(['act3.square-skips']) }))).toBe(false);
    });

    it('draws nothing from the stream outside the window', () => {
        const random = stream(0, 0);
        expect(squareStutterForVisit(ACT3_CAMPAIGN, at([]), random.next)).toBeNull();
        expect(squareStutterForVisit(ACT3_CAMPAIGN, at(['act3.square-skips', 'act3.offer']), random.next)).toBeNull();
        expect(random.draws()).toBe(0);
    });
});

describe('one visit\'s roll', () => {
    const odds = { chance: 0.3, delayMs: { min: 8_000, max: 40_000 } };

    it('is at most one stutter: a single plan with one delay, or none', () => {
        const hit = stream(0.1, 0.5);
        expect(rollSquareStutter(hit.next, odds)).toEqual({ delayMs: 24_000 });
        expect(hit.draws()).toBe(2);
        const miss = stream(0.3, 0.5);
        expect(rollSquareStutter(miss.next, odds)).toBeNull();
        expect(miss.draws()).toBe(1);
    });

    it('fires inside the delay window, from its start to its end', () => {
        expect(rollSquareStutter(stream(0, 0).next, odds)).toEqual({ delayMs: 8_000 });
        expect(rollSquareStutter(stream(0, 0.999999).next, odds)!.delayMs).toBeLessThanOrEqual(40_000);
        for (let i = 0; i < 50; i++) {
            const plan = rollSquareStutter(stream(0, i / 50).next, odds)!;
            expect(plan.delayMs).toBeGreaterThanOrEqual(8_000);
            expect(plan.delayMs).toBeLessThanOrEqual(40_000);
        }
    });

    it('takes its odds from BALANCE.squareStutter: rare, and a sane window', () => {
        const { chance, delayMs } = BALANCE.squareStutter;
        expect(chance).toBeGreaterThan(0);
        expect(chance).toBeLessThan(0.5);
        expect(delayMs.min).toBeGreaterThan(0);
        expect(delayMs.max).toBeGreaterThan(delayMs.min);
    });
});
