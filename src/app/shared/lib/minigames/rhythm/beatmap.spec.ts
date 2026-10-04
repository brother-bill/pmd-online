import { describe, expect, it } from 'vitest';

import STADIUM_RAVE from '../../../../../../public/beatmaps/stadium-rave.json';
import { RHYTHM } from '../../../config/rhythm.config';
import { beatmapUrl, clipBeatmap, parseBeatmap } from './beatmap';
import { emptyTally, payout } from './rhythm-scoring';

const MINIMAL = {
    track: 'custom/stadium-rave',
    durationSec: 10,
    notes: [{ t: 1, lane: 'up' }],
};

describe('beatmapUrl', () => {
    it('resolves a chart id against public/beatmaps', () => {
        expect(beatmapUrl('stadium-rave')).toBe('beatmaps/stadium-rave.json');
    });
});

describe('parseBeatmap', () => {
    it('normalizes seconds to integer milliseconds', () => {
        const chart = parseBeatmap(
            { ...MINIMAL, notes: [{ t: 0.5573, lane: 'down', strength: 0.3413 }] },
            'x',
        );
        expect(chart.notes).toEqual([{ timeMs: 557, lane: 'down', strength: 0.3413 }]);
    });

    it('sorts by time, breaking ties by lane order for determinism', () => {
        const chart = parseBeatmap(
            {
                ...MINIMAL,
                notes: [
                    { t: 2, lane: 'up' },
                    { t: 1, lane: 'right' },
                    { t: 1, lane: 'left' },
                ],
            },
            'x',
        );
        expect(chart.notes.map(n => `${n.timeMs}:${n.lane}`)).toEqual([
            '1000:left',
            '1000:right',
            '2000:up',
        ]);
    });

    it('defaults a missing strength to 1 and clamps a wild one', () => {
        const chart = parseBeatmap(
            {
                ...MINIMAL,
                notes: [
                    { t: 1, lane: 'up' },
                    { t: 2, lane: 'up', strength: 9 },
                    { t: 3, lane: 'up', strength: -4 },
                ],
            },
            'x',
        );
        expect(chart.notes.map(n => n.strength)).toEqual([1, 1, 0]);
    });

    it('drops malformed rows instead of throwing', () => {
        const chart = parseBeatmap(
            {
                ...MINIMAL,
                notes: [
                    { t: 1, lane: 'up' },
                    { t: 'soon', lane: 'up' },
                    { t: 2, lane: 'diagonal' },
                    { t: -1, lane: 'up' },
                    { t: Number.NaN, lane: 'up' },
                    null,
                    { t: 3, lane: 'down' },
                ],
            },
            'x',
        );
        expect(chart.notes).toHaveLength(2);
    });

    it('throws only when there is nothing playable', () => {
        expect(() => parseBeatmap(null, 'x')).toThrow();
        expect(() => parseBeatmap({ durationSec: 1, notes: [{ t: 1, lane: 'up' }] }, 'x')).toThrow(
            /track/,
        );
        expect(() => parseBeatmap({ ...MINIMAL, notes: [] }, 'x')).toThrow(/notes/);
        expect(() => parseBeatmap({ ...MINIMAL, notes: [{ t: 1, lane: 'nope' }] }, 'x')).toThrow(
            /notes/,
        );
    });

    it('falls back to the file name for the id and title', () => {
        const chart = parseBeatmap(MINIMAL, 'stadium-rave');
        expect(chart.id).toBe('stadium-rave');
        expect(chart.title).toBe('stadium-rave');
        expect(chart.titleKey).toBeUndefined();
    });

    it('keeps the optional metadata when the generator emits it', () => {
        const chart = parseBeatmap(
            { ...MINIMAL, id: 'sr', title: 'Stadium Rave', titleKey: 'k', bpm: 83.35, generator: 'g' },
            'ignored',
        );
        expect(chart.id).toBe('sr');
        expect(chart.title).toBe('Stadium Rave');
        expect(chart.titleKey).toBe('k');
        expect(chart.bpm).toBe(83.35);
        expect(chart.generator).toBe('g');
    });

    it('never reports a duration shorter than its own last note', () => {
        const chart = parseBeatmap({ ...MINIMAL, durationSec: 1, notes: [{ t: 9, lane: 'up' }] }, 'x');
        expect(chart.durationMs).toBe(9000);
    });

    it('falls back to the last note when no duration is declared', () => {
        const chart = parseBeatmap({ track: 't', notes: [{ t: 4, lane: 'up' }] }, 'x');
        expect(chart.durationMs).toBe(4000);
    });

    it('reads the optional playable window, and survives a silly one', () => {
        expect(parseBeatmap({ ...MINIMAL, playableSec: 60 }, 'x').playableMs).toBe(60_000);
        expect(parseBeatmap(MINIMAL, 'x').playableMs).toBeUndefined();
        expect(parseBeatmap({ ...MINIMAL, playableSec: 0 }, 'x').playableMs).toBeUndefined();
        expect(parseBeatmap({ ...MINIMAL, playableSec: -5 }, 'x').playableMs).toBeUndefined();
        expect(parseBeatmap({ ...MINIMAL, playableSec: 'soon' }, 'x').playableMs).toBeUndefined();
    });
});

/**
 * The one-minute run (doc 26 §10.3a). The owner's report was "it just keeps
 * going forever": the run did end, 2.5 minutes in, because the chart is the
 * whole track. `clipBeatmap` is how it ends after a minute instead.
 */
describe('clipBeatmap', () => {
    const full = parseBeatmap(
        {
            ...MINIMAL,
            durationSec: 100,
            notes: [
                { t: 1, lane: 'up' },
                { t: 30, lane: 'down' },
                { t: 60, lane: 'left' },
                { t: 61, lane: 'right' },
                { t: 90, lane: 'up' },
            ],
        },
        'x',
    );

    it('drops every note past the cap and pulls the duration in with them', () => {
        const clipped = clipBeatmap(full, 60_000);
        expect(clipped.notes.map(n => n.timeMs)).toEqual([1000, 30_000, 60_000]);
        expect(clipped.durationMs).toBe(60_000);
    });

    it('returns the chart itself when nothing needs dropping', () => {
        expect(clipBeatmap(full, 200_000)).toBe(full);
        expect(clipBeatmap(full, Number.POSITIVE_INFINITY)).toBe(full);
        expect(clipBeatmap(full, 0)).toBe(full);
    });

    it('lets a chart ask for less than the cap, but never for more', () => {
        const short = { ...full, playableMs: 40_000 };
        expect(clipBeatmap(short, 60_000).notes).toHaveLength(2);
        const greedy = { ...full, playableMs: 200_000 };
        expect(clipBeatmap(greedy, 60_000).notes).toHaveLength(3);
    });

    it('never produces an unplayable chart — a cap before the first note keeps it', () => {
        const clipped = clipBeatmap(full, 100);
        expect(clipped.notes).toHaveLength(1);
        expect(clipped.durationMs).toBeGreaterThanOrEqual(clipped.notes[0]!.timeMs);
    });

    it('leaves every other field alone', () => {
        const clipped = clipBeatmap(full, 60_000);
        expect(clipped.id).toBe(full.id);
        expect(clipped.track).toBe(full.track);
        expect(clipped.titleKey).toBe(full.titleKey);
    });
});

/**
 * The shipped chart, checked as DATA (doc 26 §10.2).
 *
 * The chart is generated (`scripts/beatmap.py`), so nobody reads it — which
 * makes it exactly the kind of file that can be replaced with something
 * unplayable and ship. These are the properties a regenerated Stadium Rave
 * has to keep, stated as bounds rather than as a golden so a re-run with a
 * different threshold does not go red for being different.
 */
describe('public/beatmaps/stadium-rave.json', () => {
    const chart = parseBeatmap(STADIUM_RAVE, 'stadium-rave');

    it('parses with every note intact — no row is dropped', () => {
        expect(chart.notes).toHaveLength(STADIUM_RAVE.notes.length);
        expect(chart.track).toBe('custom/stadium-rave');
        expect(chart.titleKey).toBe('story.rhythm.chart.stadiumRave');
    });

    it('covers the track without running past it', () => {
        expect(chart.durationMs).toBe(154_360);
        expect(chart.notes[0]!.timeMs).toBeGreaterThan(0);
        expect(chart.notes[chart.notes.length - 1]!.timeMs).toBeLessThan(chart.durationMs);
    });

    it('uses every lane — a chart on one arrow is not a rhythm game', () => {
        const used = new Set(chart.notes.map(note => note.lane));
        expect([...used].sort()).toEqual(['down', 'left', 'right', 'up']);
    });

    it('is physically playable: no two notes closer than the perfect window', () => {
        let minGap = Number.POSITIVE_INFINITY;
        for (let i = 1; i < chart.notes.length; i++) {
            minGap = Math.min(minGap, chart.notes[i]!.timeMs - chart.notes[i - 1]!.timeMs);
        }
        // Two notes inside one perfect window cannot both be hit cleanly.
        expect(minGap).toBeGreaterThan(RHYTHM.windows.perfect);
    });

    it('never asks one hand for the same arrow twice inside its own window', () => {
        const lastByLane = new Map<string, number>();
        for (const note of chart.notes) {
            const previous = lastByLane.get(note.lane);
            if (previous !== undefined) {
                expect(note.timeMs - previous).toBeGreaterThan(RHYTHM.windows.good);
            }
            lastByLane.set(note.lane, note.timeMs);
        }
    });

    it("sits on its own measured grid: every note a beat or a half-beat", () => {
        // The generator emits `offsetSec + n * beatSec` (or that plus half a
        // beat for an accent), never an onset's frame time — which is what
        // keeps the last note as tight to the kick as the first.
        const beatMs = STADIUM_RAVE.beatSec * 1000;
        const offsetMs = STADIUM_RAVE.offsetSec * 1000;
        let onBeat = 0;
        for (const note of chart.notes) {
            const halves = ((note.timeMs - offsetMs) / beatMs) * 2;
            // Within the parser's own 1 ms rounding of the 0.1 ms written.
            expect(Math.abs(halves - Math.round(halves)) * (beatMs / 2)).toBeLessThanOrEqual(1);
            if (Math.round(halves) % 2 === 0) onBeat++;
        }
        // Mostly beats: the half-beat notes are accents, not a second grid.
        expect(onBeat / chart.notes.length).toBeGreaterThan(0.85);
    });

    it('is dense enough to be a song and sparse enough to be a game', () => {
        const perSecond = chart.notes.length / (chart.durationMs / 1000);
        expect(perSecond).toBeGreaterThan(0.8);
        expect(perSecond).toBeLessThan(6);
    });

    /**
     * The RUN, as opposed to the file. The owner asked for a one-minute
     * game; these are the properties that survive the cut.
     */
    describe('clipped to a run', () => {
        const run = clipBeatmap(chart, RHYTHM.runCapMs);

        it('declares its own one-minute window, so the cut is data', () => {
            expect(chart.playableMs).toBe(60_000);
        });

        it('ends inside the cap — with the tail, under 65 seconds of play', () => {
            const last = run.notes[run.notes.length - 1]!.timeMs;
            expect(last).toBeLessThanOrEqual(RHYTHM.runCapMs);
            const endsAt = last + RHYTHM.windows.miss + RHYTHM.tailMs;
            expect(endsAt).toBeLessThan(65_000);
        });

        it('is still a real chart after the cut, not a stub', () => {
            expect(run.notes.length).toBeGreaterThan(50);
            expect(new Set(run.notes.map(n => n.lane)).size).toBe(4);
            const perSecond = run.notes.length / (run.durationMs / 1000);
            expect(perSecond).toBeGreaterThan(0.8);
            expect(perSecond).toBeLessThan(6);
        });

        it('pays a flawless minute between a pearl and a big pearl', () => {
            // 135 notes in the minute since the 2026-10-04 regeneration on
            // the measured 125 BPM grid (98 on the old 83 BPM alias).
            expect(run.notes).toHaveLength(135);
            const money = payout({ ...emptyTally(), perfect: run.notes.length });
            expect(money).toBeGreaterThan(140);
            expect(money).toBeLessThan(700);
            // The number `rhythm-scoring.spec.ts` asserts the arithmetic for.
            expect(money).toBe(555);
        });
    });
});
