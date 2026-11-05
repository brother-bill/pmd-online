import { describe, expect, it } from 'vitest';

import { beatmapFromChart } from './beatmap';
import { beatTimeMs, pickDifficulty, validateRhythmChart, type RhythmChartV2 } from './rhythm-chart';

/** A small valid v2 chart: 10 s at 120 BPM, two difficulties. */
function chart(overrides: Record<string, unknown> = {}): Record<string, unknown> {
    return {
        format: 'pmd-rhythm-chart',
        version: 2,
        id: 'test-song',
        title: 'Test Song',
        titleKey: 'story.rhythm.chart.test',
        credit: '"Test Song" by Nobody (CC0)',
        audio: { track: 'custom/test-song', durationMs: 10_000 },
        timing: { bpm: 120, offsetMs: 250, beatsPerBar: 4, downbeatBeat: 0, tempoChanges: [] },
        preview: { startMs: 2_000, lengthMs: 5_000 },
        sections: [
            { name: 'intro', startMs: 0, endMs: 4_000 },
            { name: 'drop', startMs: 4_000, endMs: 10_000 },
        ],
        difficulties: {
            easy: { notes: [[250, 'left', 'tap'], [1_250, 'down', 'tap']] },
            normal: {
                notes: [
                    [250, 'left', 'tap'],
                    [750, 'right', 'tap'],
                    [750, 'up', 'tap'],
                    [1_250, 'left', 'hold', 400],
                    [2_250, 'down', 'tap'],
                ],
            },
        },
        ...overrides,
    };
}

function errors(raw: unknown): string[] {
    const verdict = validateRhythmChart(raw);
    return verdict.ok ? [] : verdict.errors;
}

describe('validateRhythmChart (doc 72 format v2)', () => {
    it('accepts a well-formed chart', () => {
        expect(errors(chart())).toEqual([]);
    });

    it('names every problem with its path, not just the first', () => {
        const bad = errors(
            chart({
                format: 'something-else',
                id: 'Not Kebab',
                credit: '',
                titleKey: 'rhythm.title',
                audio: { track: 'no-slash', durationMs: 10_000 },
            }),
        );
        expect(bad).toEqual(
            expect.arrayContaining([
                expect.stringMatching(/^format:/),
                expect.stringMatching(/^id:/),
                expect.stringMatching(/^credit:/),
                expect.stringMatching(/^titleKey:/),
                expect.stringMatching(/^audio\.track:/),
            ]),
        );
    });

    it('requires the normal difficulty and refuses an unknown one', () => {
        const only = chart({ difficulties: { hard: { notes: [[250, 'left', 'tap']] }, extreme: { notes: [] } } });
        expect(errors(only)).toEqual(
            expect.arrayContaining([
                expect.stringMatching(/^difficulties\.normal:/),
                expect.stringMatching(/^difficulties\.extreme:/),
            ]),
        );
    });

    it('refuses notes out of order, in a busy lane, or of an unknown shape', () => {
        const notes = [
            [1_000, 'left', 'tap'],
            [500, 'down', 'tap'],
            [1_100, 'left', 'tap'],
            [2_000, 'sideways', 'tap'],
            [3_000, 'up', 'slide'],
            [4_000, 'up', 'hold'],
        ];
        const bad = errors(chart({ difficulties: { normal: { notes } } }));
        expect(bad).toEqual(
            expect.arrayContaining([
                expect.stringMatching(/normal\.notes\[1\]: notes must be in time order/),
                expect.stringMatching(/normal\.notes\[2\]: left is still busy/),
                expect.stringMatching(/normal\.notes\[3\]: lane one of/),
                expect.stringMatching(/normal\.notes\[4\]: type/),
                expect.stringMatching(/normal\.notes\[5\]: a hold needs lengthMs/),
            ]),
        );
    });

    it('a hold keeps its lane busy until it ends', () => {
        const notes = [
            [1_000, 'left', 'hold', 1_000],
            [1_900, 'left', 'tap'],
        ];
        expect(errors(chart({ difficulties: { normal: { notes } } }))).toEqual([
            expect.stringMatching(/normal\.notes\[1\]: left is still busy/),
        ]);
    });

    it('wants sections that tile the song with no gap', () => {
        const sections = [
            { name: 'intro', startMs: 0, endMs: 4_000 },
            { name: 'drop', startMs: 4_500, endMs: 9_000 },
        ];
        expect(errors(chart({ sections }))).toEqual(
            expect.arrayContaining([
                expect.stringMatching(/^sections\[1\]: starts at 4500/),
                expect.stringMatching(/^sections: end at 9000, the song at 10000/),
            ]),
        );
    });

    it('wants tempo changes ascending and inside the song', () => {
        const timing = {
            bpm: 120,
            offsetMs: 0,
            beatsPerBar: 4,
            tempoChanges: [
                { atMs: 5_000, bpm: 130 },
                { atMs: 4_000, bpm: 140 },
                { atMs: 99_000, bpm: 140 },
            ],
        };
        expect(errors(chart({ timing }))).toEqual(
            expect.arrayContaining([
                expect.stringMatching(/tempoChanges\[1\]: not ascending/),
                expect.stringMatching(/tempoChanges\[2\]: \{ atMs, bpm \} inside the song/),
            ]),
        );
    });

    it('is not an object: one error', () => {
        expect(errors(null)).toEqual(['chart: not an object']);
        expect(errors([])).toEqual(['chart: not an object']);
    });
});

describe('beatTimeMs', () => {
    const steady: RhythmChartV2['timing'] = { bpm: 120, offsetMs: 250, beatsPerBar: 4, tempoChanges: [] };

    it('is offset + beat × period on one tempo', () => {
        expect(beatTimeMs(steady, 0)).toBe(250);
        expect(beatTimeMs(steady, 4)).toBe(2_250);
        expect(beatTimeMs(steady, 2.5)).toBe(1_500);
    });

    it('follows a tempo change from the moment it happens', () => {
        // 120 BPM from 0 until 2 s (4 beats), then 60 BPM.
        const map: RhythmChartV2['timing'] = { ...steady, offsetMs: 0, tempoChanges: [{ atMs: 2_000, bpm: 60 }] };
        expect(beatTimeMs(map, 2)).toBe(1_000);
        expect(beatTimeMs(map, 4)).toBe(2_000);
        expect(beatTimeMs(map, 5)).toBe(3_000);
        expect(beatTimeMs(map, 6.5)).toBe(4_500);
    });

    it('is monotonic through several changes', () => {
        const map: RhythmChartV2['timing'] = {
            ...steady,
            tempoChanges: [
                { atMs: 3_000, bpm: 140 },
                { atMs: 6_000, bpm: 100 },
            ],
        };
        let last = -Infinity;
        for (let beat = 0; beat < 40; beat += 0.25) {
            const at = beatTimeMs(map, beat);
            expect(at).toBeGreaterThan(last);
            last = at;
        }
    });
});

describe('beatmapFromChart', () => {
    const valid = validateRhythmChart(chart());
    if (!valid.ok) throw new Error(valid.errors.join('\n'));

    it('is deterministic: the same chart gives byte-identical notes', () => {
        expect(JSON.stringify(beatmapFromChart(valid.chart))).toBe(JSON.stringify(beatmapFromChart(valid.chart)));
    });

    it('orders same-time notes by lane, keeps a hold as a tap on its head, and carries the grid', () => {
        const map = beatmapFromChart(valid.chart, 'normal');
        expect(map.notes.map(n => [n.timeMs, n.lane])).toEqual([
            [250, 'left'],
            [750, 'up'],
            [750, 'right'],
            [1_250, 'left'],
            [2_250, 'down'],
        ]);
        expect(map.holds?.get(3)).toBe(400);
        expect(map.offsetMs).toBe(250);
        expect(map.beatMs).toBe(500);
        expect(map.credit).toBe('"Test Song" by Nobody (CC0)');
        expect(map.difficulty).toBe('normal');
    });

    it('falls back to normal for a difficulty the chart lacks', () => {
        expect(pickDifficulty(valid.chart, 'hard')).toBe('normal');
        expect(pickDifficulty(valid.chart, 'easy')).toBe('easy');
        expect(beatmapFromChart(valid.chart, 'hard').notes).toHaveLength(5);
    });
});
