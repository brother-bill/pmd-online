import { describe, expect, it } from 'vitest';

import { RHYTHM } from '../../../config/rhythm.config';
import {
    accuracy,
    comboMultiplier,
    emptyTally,
    gradeFor,
    hitScore,
    isFullCombo,
    judge,
    payout,
    summarize,
    type RhythmTally,
} from './rhythm-scoring';

function tally(partial: Partial<RhythmTally>): RhythmTally {
    return { ...emptyTally(), ...partial };
}

describe('judge', () => {
    const w = RHYTHM.windows;

    it('reads the windows inclusively, and symmetrically for early and late', () => {
        for (const sign of [1, -1]) {
            expect(judge(sign * 0)).toBe('perfect');
            expect(judge(sign * w.perfect)).toBe('perfect');
            expect(judge(sign * (w.perfect + 1))).toBe('great');
            expect(judge(sign * w.great)).toBe('great');
            expect(judge(sign * (w.great + 1))).toBe('good');
            expect(judge(sign * w.good)).toBe('good');
            expect(judge(sign * (w.good + 1))).toBe('miss');
            expect(judge(sign * w.miss)).toBe('miss');
        }
    });

    it('returns null past the miss window — a stray is not a miss', () => {
        expect(judge(w.miss + 1)).toBeNull();
        expect(judge(-(w.miss + 1))).toBeNull();
        expect(judge(10_000)).toBeNull();
    });
});

describe('comboMultiplier', () => {
    it('steps at each rung and holds the last one', () => {
        expect(comboMultiplier(0)).toBe(1);
        expect(comboMultiplier(9)).toBe(1);
        expect(comboMultiplier(10)).toBe(1.25);
        expect(comboMultiplier(24)).toBe(1.25);
        expect(comboMultiplier(25)).toBe(1.5);
        expect(comboMultiplier(50)).toBe(1.75);
        expect(comboMultiplier(100)).toBe(2);
        expect(comboMultiplier(10_000)).toBe(2);
    });

    it('never drops below 1 for a negative or absurd combo', () => {
        expect(comboMultiplier(-5)).toBe(1);
    });
});

describe('hitScore', () => {
    it('pays the judgement base times the multiplier AT that combo', () => {
        expect(hitScore('perfect', 1)).toBe(300);
        expect(hitScore('great', 1)).toBe(200);
        expect(hitScore('good', 1)).toBe(100);
        // The note that takes you TO 10 is the first paid at 1.25x.
        expect(hitScore('perfect', 10)).toBe(375);
        expect(hitScore('perfect', 100)).toBe(600);
    });
});

describe('accuracy', () => {
    it('is 0, not NaN, when nothing was judged', () => {
        expect(accuracy(emptyTally())).toBe(0);
    });

    it('weights the three hit grades and counts misses against you', () => {
        expect(accuracy(tally({ perfect: 10 }))).toBe(1);
        expect(accuracy(tally({ perfect: 5, miss: 5 }))).toBe(0.5);
        expect(accuracy(tally({ great: 4 }))).toBe(0.75);
        expect(accuracy(tally({ good: 4 }))).toBeCloseTo(0.4, 10);
    });

    it('ignores strays and skipped notes entirely', () => {
        const clean = accuracy(tally({ perfect: 4 }));
        expect(accuracy(tally({ perfect: 4, stray: 50, skipped: 200 }))).toBe(clean);
    });
});

describe('gradeFor', () => {
    it('lands on each threshold', () => {
        expect(gradeFor(1)).toBe('s');
        expect(gradeFor(0.95)).toBe('s');
        expect(gradeFor(0.9499)).toBe('a');
        expect(gradeFor(0.88)).toBe('a');
        expect(gradeFor(0.78)).toBe('b');
        expect(gradeFor(0.65)).toBe('c');
        expect(gradeFor(0)).toBe('d');
    });
});

describe('payout', () => {
    it('pays per judgement and adds the full-combo bonus', () => {
        const pay = RHYTHM.payout;
        expect(payout(tally({ perfect: 10 }))).toBe(10 * pay.perfect + pay.fullComboBonus);
        expect(payout(tally({ perfect: 10, miss: 1 }))).toBe(10 * pay.perfect);
        expect(payout(tally({ great: 4, good: 2, miss: 1 }))).toBe(4 * pay.great + 2 * pay.good);
    });

    it('pays nothing for an empty run and never pays for strays alone', () => {
        expect(payout(emptyTally())).toBe(0);
        expect(payout(tally({ stray: 500 }))).toBe(0);
    });

    it('is capped — a hand-authored chart cannot mint money', () => {
        expect(payout(tally({ perfect: 1_000_000 }))).toBe(RHYTHM.payout.max);
    });

    it('does NOT scale with the combo multiplier (score does, money does not)', () => {
        // Two runs with identical judgements pay identically however they
        // were ordered — the only combo-shaped term is the flat bonus.
        const a = payout(tally({ perfect: 50, miss: 1 }));
        const b = payout(tally({ perfect: 50, miss: 1 }));
        expect(a).toBe(b);
    });

    it('is a full run of Stadium Rave in the intended range', () => {
        // CHANGED 2026-09-20 with the one-minute cap (`RHYTHM.runCapMs`).
        // A run is now the first 60 s of the chart — 98 notes, not 245 — so
        // a flawless run pays 98*3 + 150 = 444 rather than 885. The RATE did
        // not move (3 Poké a note, a flat 150 for dropping nothing); the
        // song got shorter. Still comfortably above a pearl (140) and below
        // a big pearl (700) for a minute of play, which is the band this
        // assertion exists to hold.
        //
        //
        // CHANGED 2026-10-04: the chart was regenerated on the song's measured
        // 125 BPM grid (it had charted a 3:2 alias at 83 BPM), so the minute
        // holds 135 notes and pays 135*3 + 150 = 555. Same rate again.
        //
        // CHANGED 2026-11-04: format v2 (doc 72), re-measured with librosa.
        // The normal chart's intro is every other beat now, so the minute
        // holds 117 notes and pays 117*3 + 150 = 501. Same rate again.
        //
        // 117 is the shipped chart's own number, and `beatmap.spec.ts` is
        // where it is checked against the file. This is the arithmetic.
        expect(payout(tally({ perfect: 117 }))).toBe(501);
    });
});

describe('isFullCombo', () => {
    it('needs at least one judged note', () => {
        expect(isFullCombo(emptyTally())).toBe(false);
        expect(isFullCombo(tally({ skipped: 200 }))).toBe(false);
        expect(isFullCombo(tally({ good: 1, skipped: 200 }))).toBe(true);
        expect(isFullCombo(tally({ perfect: 10, miss: 1 }))).toBe(false);
    });
});

describe('summarize', () => {
    it('carries every derived field the results panel reads', () => {
        const result = summarize('stadium-rave', tally({ perfect: 90, great: 10 }), 31_000, 100, 245);
        expect(result.chartId).toBe('stadium-rave');
        expect(result.score).toBe(31_000);
        expect(result.maxCombo).toBe(100);
        expect(result.noteCount).toBe(245);
        expect(result.fullCombo).toBe(true);
        expect(result.grade).toBe('s');
        expect(result.money).toBe(90 * 3 + 10 * 2 + 150);
    });
});

describe('the config itself', () => {
    it('keeps the windows ordered — each grade strictly inside the next', () => {
        const w = RHYTHM.windows;
        expect(w.perfect).toBeLessThan(w.great);
        expect(w.great).toBeLessThan(w.good);
        expect(w.good).toBeLessThan(w.miss);
    });

    it('counts a note in before it is drawn', () => {
        // A lead-in shorter than the approach means the chart's first note is
        // already past the top of the highway when the run starts.
        expect(RHYTHM.leadInMs).toBeGreaterThan(RHYTHM.approachMs);
    });

    it('keeps the combo ladder ascending in both columns', () => {
        for (let i = 1; i < RHYTHM.comboLadder.length; i++) {
            expect(RHYTHM.comboLadder[i]!.at).toBeGreaterThan(RHYTHM.comboLadder[i - 1]!.at);
            expect(RHYTHM.comboLadder[i]!.multiplier).toBeGreaterThan(
                RHYTHM.comboLadder[i - 1]!.multiplier,
            );
        }
    });

    it('keeps the grade table descending and open at the bottom', () => {
        for (let i = 1; i < RHYTHM.grades.length; i++) {
            expect(RHYTHM.grades[i]!.minAccuracy).toBeLessThan(RHYTHM.grades[i - 1]!.minAccuracy);
        }
        expect(RHYTHM.grades[RHYTHM.grades.length - 1]!.minAccuracy).toBe(0);
    });
});
