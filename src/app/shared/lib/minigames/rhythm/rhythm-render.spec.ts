import { describe, expect, it } from 'vitest';

import type { ActiveNote, RhythmSnapshot } from './rhythm-machine';
import {
    FrameGate,
    beatPulseLevel,
    notesEqual,
    poolNotes,
    quantize,
    rhythmLowEffects,
    snapshotsEqual,
} from './rhythm-render';

function snap(over: Partial<RhythmSnapshot> = {}): RhythmSnapshot {
    return {
        score: 100,
        combo: 3,
        maxCombo: 3,
        tally: { perfect: 2, great: 1, good: 0, miss: 0, stray: 0, skipped: 0 },
        last: null,
        judged: 3,
        accountable: 40,
        ...over,
    };
}

function note(index: number, lane: ActiveNote['lane'], progress = 0.5): ActiveNote {
    return { index, lane, progress, strength: 1 };
}

describe('rhythmLowEffects', () => {
    it('is on for a touch device and for a Low or software video verdict, off for a desktop', () => {
        expect(rhythmLowEffects({ touch: true, preset: 'ultra' })).toBe(true);
        expect(rhythmLowEffects({ touch: false, preset: 'low' })).toBe(true);
        expect(rhythmLowEffects({ touch: false, preset: 'software' })).toBe(true);
        expect(rhythmLowEffects({ touch: false, preset: 'high' })).toBe(false);
        expect(rhythmLowEffects({ touch: false, preset: 'medium' })).toBe(false);
        expect(rhythmLowEffects({ touch: false, preset: null })).toBe(false);
    });
});

describe('snapshotsEqual', () => {
    it('holds two fresh objects with the same numbers equal, so a quiet frame changes nothing', () => {
        expect(snapshotsEqual(snap(), snap())).toBe(true);
        expect(snapshotsEqual(null, null)).toBe(true);
    });

    it('sees every change a player can see', () => {
        const event = { kind: 'hit', lane: 'up', judgement: 'perfect', deltaMs: 2 } as unknown as RhythmSnapshot['last'];
        expect(snapshotsEqual(snap(), snap({ score: 101 }))).toBe(false);
        expect(snapshotsEqual(snap(), snap({ combo: 0 }))).toBe(false);
        expect(snapshotsEqual(snap(), snap({ last: event }))).toBe(false);
        expect(snapshotsEqual(snap(), snap({ accountable: 39 }))).toBe(false);
        expect(snapshotsEqual(snap(), snap({ tally: { ...snap().tally, stray: 1 } }))).toBe(false);
        expect(snapshotsEqual(snap(), null)).toBe(false);
    });
});

describe('notesEqual', () => {
    it('holds two empty lists equal and sees a note move', () => {
        expect(notesEqual([], [])).toBe(true);
        expect(notesEqual([note(1, 'up', 0.5)], [note(1, 'up', 0.5)])).toBe(true);
        expect(notesEqual([note(1, 'up', 0.5)], [note(1, 'up', 0.51)])).toBe(false);
        expect(notesEqual([note(1, 'up')], [note(2, 'up')])).toBe(false);
        expect(notesEqual([note(1, 'up')], [])).toBe(false);
    });
});

describe('beatPulseLevel', () => {
    it('is 1 on the beat, 0 from the middle of it on, in whole steps', () => {
        expect(beatPulseLevel(0, 20)).toBe(1);
        expect(beatPulseLevel(0.5, 20)).toBe(0);
        expect(beatPulseLevel(0.8, 20)).toBe(0);
        for (let phase = 0; phase < 1; phase += 0.013) {
            const level = beatPulseLevel(phase, 20);
            expect(Math.round(level * 20)).toBeCloseTo(level * 20, 9);
        }
    });

    it('takes few distinct values over a beat, so it restyles a handful of times, not every frame', () => {
        const levels = new Set<number>();
        for (let frame = 0; frame < 30; frame++) levels.add(beatPulseLevel(frame / 30, 20));
        expect(levels.size).toBeLessThan(16);
    });
});

describe('quantize', () => {
    it('rounds down to the step, and passes through with no step', () => {
        expect(quantize(42.37, 0.25)).toBe(42.25);
        expect(quantize(42.37, 0)).toBe(42.37);
    });
});

describe('poolNotes', () => {
    it('fills each lane in chart order and leaves the rest idle', () => {
        const pool = poolNotes([note(3, 'up'), note(5, 'left'), note(7, 'up')], null, 2);
        expect(pool.up.map(slot => slot?.index ?? null)).toEqual([3, 7]);
        expect(pool.left.map(slot => slot?.index ?? null)).toEqual([5, null]);
        expect(pool.down).toEqual([null, null]);
    });

    it('only ever grows, so an element built for a dense phrase is kept for the next', () => {
        const dense = poolNotes([note(1, 'down'), note(2, 'down'), note(3, 'down')], null, 2);
        expect(dense.down.length).toBe(3);
        const quiet = poolNotes([], dense, 2);
        expect(quiet.down).toEqual([null, null, null]);
        expect(quiet.up.length).toBe(2);
    });
});

describe('FrameGate', () => {
    function passes(gate: FrameGate, hz: number, frames: number): number {
        let drawn = 0;
        for (let i = 0; i < frames; i++) if (gate.pass((i * 1000) / hz + 1000)) drawn++;
        return drawn;
    }

    it('lets every frame of a 60 Hz screen through at a 60 cap, jitter included', () => {
        const gate = new FrameGate(() => 60);
        let drawn = 0;
        for (let i = 0; i < 120; i++) {
            const jitter = i % 2 ? 1.5 : -1.5;
            if (gate.pass(1000 + (i * 1000) / 60 + jitter)) drawn++;
        }
        expect(drawn).toBe(120);
    });

    it('draws 60 a second on a 120 Hz and a 90 Hz screen, not 45', () => {
        expect(passes(new FrameGate(() => 60), 120, 120)).toBe(60);
        expect(passes(new FrameGate(() => 60), 90, 90)).toBeGreaterThanOrEqual(59);
        expect(passes(new FrameGate(() => 60), 90, 90)).toBeLessThanOrEqual(61);
    });

    it('lets a slow screen draw every frame, and no cap means no gate', () => {
        expect(passes(new FrameGate(() => 60), 30, 30)).toBe(30);
        expect(passes(new FrameGate(() => 0), 144, 144)).toBe(144);
    });

    it('draws the first frame after a reset', () => {
        const gate = new FrameGate(() => 60);
        expect(gate.pass(1000)).toBe(true);
        expect(gate.pass(1001)).toBe(false);
        gate.reset();
        expect(gate.pass(1002)).toBe(true);
    });
});
