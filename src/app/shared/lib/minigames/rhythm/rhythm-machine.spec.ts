import { describe, expect, it } from 'vitest';

import { RHYTHM, type RhythmLane } from '../../../config/rhythm.config';
import { parseBeatmap, type Beatmap } from './beatmap';
import { RhythmMachine, type RhythmEvent } from './rhythm-machine';

const W = RHYTHM.windows;

/** A chart from (seconds, lane) pairs — the spec's own tiny generator. */
function chart(notes: readonly [number, RhythmLane][]): Beatmap {
    return parseBeatmap(
        {
            id: 'spec',
            track: 'custom/spec',
            durationSec: 60,
            notes: notes.map(([t, lane]) => ({ t, lane })),
        },
        'spec',
    );
}

describe('RhythmMachine — judgement', () => {
    it('judges a press against the note it is closest to', () => {
        const machine = new RhythmMachine(chart([[1, 'up']]));
        const event = machine.press('up', 1000);
        expect(event).toMatchObject({ kind: 'hit', judgement: 'perfect', deltaMs: 0, combo: 1 });
        expect(machine.snapshot().score).toBe(300);
    });

    it('reports the signed error so the HUD can say EARLY or LATE', () => {
        const machine = new RhythmMachine(chart([[1, 'up']]));
        expect(machine.press('up', 1000 - 60).deltaMs).toBe(-60);
        const late = new RhythmMachine(chart([[1, 'up']]));
        expect(late.press('up', 1000 + 60).deltaMs).toBe(60);
    });

    it('walks the windows out from the note', () => {
        const at = (delta: number) => {
            const machine = new RhythmMachine(chart([[1, 'up']]));
            return machine.press('up', 1000 + delta).judgement;
        };
        expect(at(W.perfect)).toBe('perfect');
        expect(at(W.perfect + 1)).toBe('great');
        expect(at(W.great + 1)).toBe('good');
        expect(at(W.good + 1)).toBe('miss');
    });

    it('calls a press with no note in reach a stray, not a miss', () => {
        const machine = new RhythmMachine(chart([[10, 'up']]));
        const event = machine.press('up', 1000);
        expect(event.kind).toBe('stray');
        expect(machine.snapshot().tally).toMatchObject({ stray: 1, miss: 0 });
        // And the note is still there to be hit.
        machine.tick(10_000);
        expect(machine.press('up', 10_000).judgement).toBe('perfect');
    });

    it('names the judged note by its chart index — on a hit, a late miss and a sweep — but never on a stray', () => {
        const machine = new RhythmMachine(
            chart([
                [1, 'up'],
                [1, 'down'],
                [2, 'up'],
                [3, 'left'],
            ]),
        );
        // Index order is the chart's (time, then lane order): `down` at 1s is index 0 or 1, never `up`'s.
        const down = machine.press('down', 1000);
        expect(down).toMatchObject({ kind: 'hit' });
        expect(machine.beatmap.notes[down.note!]).toMatchObject({ timeMs: 1000, lane: 'down' });
        expect(machine.press('up', 2000 + W.good + 1)).toMatchObject({ kind: 'miss', note: 2 });
        expect(machine.press('right', 2000).note).toBeUndefined();
        const swept = machine.tick(3000 + W.miss + 1);
        expect(swept.map(e => [e.kind, e.note])).toEqual([
            ['miss', machine.beatmap.notes.findIndex(n => n.timeMs === 1000 && n.lane === 'up')],
            ['miss', 3],
        ]);
    });

    it('judges the RIGHT lane only — a press in the wrong lane is a stray', () => {
        const machine = new RhythmMachine(chart([[1, 'up']]));
        expect(machine.press('down', 1000).kind).toBe('stray');
        expect(machine.press('up', 1000).judgement).toBe('perfect');
    });

    it('picks the nearest pending note when two are in reach', () => {
        // Both inside the miss window of the press; the later one is nearer.
        const machine = new RhythmMachine(
            chart([
                [1, 'up'],
                [1.15, 'up'],
            ]),
        );
        const event = machine.press('up', 1150);
        expect(event.judgement).toBe('perfect');
        // The earlier one is still pending and decays to a miss on its own.
        expect(machine.tick(1_000 + W.miss + 1).map(e => e.kind)).toEqual(['miss']);
    });

    it('never judges the same note twice', () => {
        const machine = new RhythmMachine(chart([[1, 'up']]));
        expect(machine.press('up', 1000).kind).toBe('hit');
        expect(machine.press('up', 1010).kind).toBe('stray');
        expect(machine.snapshot().tally.perfect).toBe(1);
    });
});

describe('RhythmMachine — the miss sweep', () => {
    it('retires a note once its window has closed', () => {
        const machine = new RhythmMachine(chart([[1, 'up']]));
        expect(machine.tick(1000 + W.miss)).toEqual([]);
        const events = machine.tick(1000 + W.miss + 1);
        expect(events).toHaveLength(1);
        expect(events[0]).toMatchObject({ kind: 'miss', lane: 'up', combo: 0 });
    });

    it('is idempotent and does not resurrect notes when time goes backwards', () => {
        const machine = new RhythmMachine(chart([[1, 'up']]));
        expect(machine.tick(5000)).toHaveLength(1);
        expect(machine.tick(5000)).toEqual([]);
        expect(machine.tick(0)).toEqual([]);
        expect(machine.snapshot().tally.miss).toBe(1);
    });

    it('does not miss a note that was already hit', () => {
        const machine = new RhythmMachine(chart([[1, 'up']]));
        machine.press('up', 1000);
        expect(machine.tick(9999)).toEqual([]);
        expect(machine.snapshot().tally).toMatchObject({ perfect: 1, miss: 0 });
    });
});

describe('RhythmMachine — combo', () => {
    it('builds, records its peak, and breaks on a miss but not on a stray', () => {
        const machine = new RhythmMachine(
            chart([
                [1, 'up'],
                [2, 'up'],
                [3, 'up'],
                [4, 'up'],
            ]),
        );
        machine.press('up', 1000);
        machine.press('up', 2000);
        machine.press('up', 3000);
        expect(machine.snapshot().combo).toBe(3);

        // A stray press between notes must not punish drumming.
        machine.press('down', 3500);
        expect(machine.snapshot().combo).toBe(3);

        machine.tick(4000 + W.miss + 1);
        const after = machine.snapshot();
        expect(after.combo).toBe(0);
        expect(after.maxCombo).toBe(3);
    });

    it('applies the multiplier to the score as the combo climbs', () => {
        const notes: [number, RhythmLane][] = [];
        for (let i = 0; i < 10; i++) notes.push([1 + i, 'up']);
        const machine = new RhythmMachine(chart(notes));
        for (let i = 0; i < 10; i++) machine.press('up', 1000 + i * 1000);
        // Nine notes at 1x plus the tenth at 1.25x.
        expect(machine.snapshot().score).toBe(9 * 300 + 375);
    });
});

describe('RhythmMachine — mid-song join (doc 26 §7.6)', () => {
    const song = chart([
        [1, 'up'],
        [2, 'down'],
        [3, 'left'],
        [4, 'right'],
    ]);

    it('skips what fell before you walked in, rather than missing it', () => {
        const machine = new RhythmMachine(song, RHYTHM, 3000);
        const snapshot = machine.snapshot();
        expect(snapshot.tally.skipped).toBe(2);
        expect(snapshot.accountable).toBe(2);
        // The sweep must not turn those into misses when time catches up.
        expect(machine.tick(5000).map(e => e.lane)).toEqual(['left', 'right']);
        expect(machine.snapshot().tally).toMatchObject({ skipped: 2, miss: 2 });
    });

    it('does not count skipped notes against accuracy', () => {
        const machine = new RhythmMachine(song, RHYTHM, 3000);
        machine.press('left', 3000);
        machine.press('right', 4000);
        const result = machine.result();
        expect(result.accuracy).toBe(1);
        expect(result.grade).toBe('s');
        expect(result.noteCount).toBe(4);
    });

    it('still leaves a late joiner behind on score — the whole point', () => {
        const full = new RhythmMachine(song);
        for (const [t, lane] of [
            [1, 'up'],
            [2, 'down'],
            [3, 'left'],
            [4, 'right'],
        ] as [number, RhythmLane][]) {
            full.press(lane, t * 1000);
        }
        const late = new RhythmMachine(song, RHYTHM, 3000);
        late.press('left', 3000);
        late.press('right', 4000);
        expect(late.result().score).toBeLessThan(full.result().score);
        expect(late.result().money).toBeLessThan(full.result().money);
    });

    it('joining at zero skips nothing', () => {
        expect(new RhythmMachine(song, RHYTHM, 0).snapshot().tally.skipped).toBe(0);
    });
});

describe('RhythmMachine — the note highway', () => {
    it('reports progress from 0 at the top to 1 at the receptor', () => {
        const machine = new RhythmMachine(chart([[2, 'up']]));
        expect(machine.activeNotes(0)).toEqual([]);
        const spawn = 2000 - RHYTHM.approachMs;
        expect(machine.activeNotes(spawn)[0]?.progress).toBeCloseTo(0, 10);
        expect(machine.activeNotes(spawn + RHYTHM.approachMs / 2)[0]?.progress).toBeCloseTo(0.5, 10);
        expect(machine.activeNotes(2000)[0]?.progress).toBeCloseTo(1, 10);
        // Past the line but still hittable: the tail is what makes a late
        // press look late instead of the note vanishing at the receptor.
        expect(machine.activeNotes(2100)[0]!.progress).toBeGreaterThan(1);
    });

    it('drops a note from the highway the moment it is judged', () => {
        const machine = new RhythmMachine(chart([[2, 'up']]));
        expect(machine.activeNotes(2000)).toHaveLength(1);
        machine.press('up', 2000);
        expect(machine.activeNotes(2000)).toEqual([]);
    });

    it('never shows a note the joiner skipped', () => {
        const machine = new RhythmMachine(chart([[2, 'up']]), RHYTHM, 5000);
        expect(machine.activeNotes(2000)).toEqual([]);
    });

    it('carries the note strength through for the renderer', () => {
        const withStrength = parseBeatmap(
            { track: 't', durationSec: 5, notes: [{ t: 2, lane: 'up', strength: 0.25 }] },
            'spec',
        );
        expect(new RhythmMachine(withStrength).activeNotes(2000)[0]!.strength).toBe(0.25);
    });
});

describe('RhythmMachine — the end of the run', () => {
    it('is finished once the last window plus the tail has elapsed', () => {
        const machine = new RhythmMachine(chart([[1, 'up']]));
        expect(machine.finished(1000)).toBe(false);
        expect(machine.finished(1000 + W.miss + RHYTHM.tailMs - 1)).toBe(false);
        expect(machine.finished(1000 + W.miss + RHYTHM.tailMs)).toBe(true);
    });

    it('summarizes a walked-out run without waiting for the end', () => {
        const machine = new RhythmMachine(
            chart([
                [1, 'up'],
                [50, 'up'],
            ]),
        );
        machine.press('up', 1000);
        const result = machine.result();
        expect(result.tally.perfect).toBe(1);
        expect(result.money).toBe(RHYTHM.payout.perfect + RHYTHM.payout.fullComboBonus);
    });
});

describe('RhythmMachine — determinism', () => {
    it('two machines fed the identical press log agree exactly', () => {
        const song = chart(
            Array.from({ length: 40 }, (_, i): [number, RhythmLane] => [
                1 + i * 0.35,
                (['up', 'down', 'left', 'right'] as const)[i % 4]!,
            ]),
        );
        const log: [RhythmLane, number][] = [];
        for (let i = 0; i < 40; i++) {
            if (i % 7 === 0) continue; // drop some, to make misses happen
            log.push([
                (['up', 'down', 'left', 'right'] as const)[i % 4]!,
                Math.round(1000 + i * 350 + ((i * 37) % 60) - 30),
            ]);
        }
        const run = () => {
            const machine = new RhythmMachine(song);
            for (const [lane, at] of log) {
                machine.tick(at);
                machine.press(lane, at);
            }
            machine.tick(999_999);
            return machine.result();
        };
        expect(run()).toEqual(run());
        expect(run().tally.miss).toBeGreaterThan(0);
    });

    it('the same press log names the same notes — the hit relay is as deterministic as the score', () => {
        const song = chart(
            Array.from({ length: 24 }, (_, i): [number, RhythmLane] => [
                1 + i * 0.4,
                (['up', 'down', 'left', 'right'] as const)[i % 4]!,
            ]),
        );
        const run = () => {
            const machine = new RhythmMachine(song);
            const events: RhythmEvent[] = [];
            for (let i = 0; i < 24; i += 2) {
                const at = 1000 + i * 400 + ((i * 29) % 50) - 25;
                events.push(...machine.tick(at), machine.press((['up', 'down', 'left', 'right'] as const)[i % 4]!, at));
            }
            events.push(...machine.tick(999_999));
            return events;
        };
        const events = run();
        expect(events).toEqual(run());
        // Every judged note once — hits from the presses, misses from the sweep.
        const judged = events.filter(e => e.kind !== 'stray').map(e => e.note!);
        expect(new Set(judged).size).toBe(judged.length);
        expect([...judged].sort((a, b) => a - b)).toEqual(Array.from({ length: 24 }, (_, i) => i));
    });
});
