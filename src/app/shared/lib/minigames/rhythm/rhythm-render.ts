/**
 * What the Stadium's highway DRAWS each frame, kept apart from what it
 * JUDGES (owner report 2026-11-06: the phone got hot during a song).
 *
 * Judging never reads anything here. A press is judged at its own event
 * time against the audio clock (`RhythmService.press`), and the machine's
 * misses are swept every frame whatever is drawn. So everything in this file
 * may skip, round or hold a value back without moving a single judgement:
 * it decides how often, and how finely, the DOM is told about a clock that
 * keeps running underneath.
 *
 * Pure and DOM-free so each rule is a spec.
 */
import { RHYTHM_LANES, type RhythmLane } from '../../../config/rhythm.config';
import type { ActiveNote, RhythmSnapshot } from './rhythm-machine';

/**
 * The lower-effects path: no glows or blurred shadows on the highway, the
 * club behind it drawn at a fraction of the frame rate, and the highway's
 * own redraws capped at 60 a second. For a phone or tablet (the touch
 * query), and for a device whose video verdict is already Low or the
 * software rasteriser (Settings → Video), whatever its input.
 */
export function rhythmLowEffects(device: { touch: boolean; preset: string | null }): boolean {
    return device.touch || device.preset === 'low' || device.preset === 'software';
}

/**
 * Two snapshots that draw the same. The machine builds a fresh object every
 * frame; held to this, the snapshot signal only changes when a note is
 * judged, so the score, the combo and the judgement pop re-render a few
 * times a second instead of every frame.
 */
export function snapshotsEqual(a: RhythmSnapshot | null, b: RhythmSnapshot | null): boolean {
    if (a === b) return true;
    if (!a || !b) return false;
    return (
        a.score === b.score &&
        a.combo === b.combo &&
        a.maxCombo === b.maxCombo &&
        a.last === b.last &&
        a.judged === b.judged &&
        a.accountable === b.accountable &&
        a.tally.perfect === b.tally.perfect &&
        a.tally.great === b.tally.great &&
        a.tally.good === b.tally.good &&
        a.tally.miss === b.tally.miss &&
        a.tally.stray === b.tally.stray &&
        a.tally.skipped === b.tally.skipped
    );
}

/** Two note lists that draw the same: both empty (the gaps between phrases), or the same notes at the same places. */
export function notesEqual(a: readonly ActiveNote[], b: readonly ActiveNote[]): boolean {
    if (a === b) return true;
    if (a.length !== b.length) return false;
    for (let i = 0; i < a.length; i++) {
        const x = a[i]!;
        const y = b[i]!;
        if (x.index !== y.index || x.progress !== y.progress || x.strength !== y.strength) return false;
    }
    return true;
}

/**
 * The receptors' breath on the beat: 1 on the beat, decaying to 0 by the
 * beat's middle, rounded to `steps` levels. Rounded because it reaches the
 * DOM as a style: a value that changes every frame restyles every frame,
 * and at 20 levels the swell (7% of the arrow at most) moves in steps under
 * half a device pixel. Half of every beat is a flat 0, which is no writes.
 */
export function beatPulseLevel(beatPhase: number, steps: number): number {
    const into = Math.max(0, Math.min(1, beatPhase));
    const pulse = Math.max(0, 1 - into * 2) ** 2;
    return Math.round(pulse * steps) / steps;
}

/** `value`, rounded down to a multiple of `step` (the progress bar: one step is under a device pixel). */
export function quantize(value: number, step: number): number {
    return step > 0 ? Math.floor(value / step) * step : value;
}

/**
 * A fixed set of note slots per lane, which only ever grows. The highway
 * draws one arrow per SLOT (tracked by slot index), so an arrow element is
 * built once and then re-used by every note that falls through that slot,
 * instead of one component built and torn down per note. `null` is an idle
 * slot: drawn hidden, kept in the DOM for the next note.
 *
 * A lane's notes fill its slots in chart order. When the front note is
 * judged the rest shift down a slot; nothing animates between positions
 * (the transform IS the clock), so the shift never shows.
 */
export type NotePool = Readonly<Record<RhythmLane, readonly (ActiveNote | null)[]>>;

export function poolNotes(notes: readonly ActiveNote[], previous: NotePool | null, minSlots: number): NotePool {
    const byLane = {} as Record<RhythmLane, ActiveNote[]>;
    for (const lane of RHYTHM_LANES) byLane[lane] = [];
    for (const note of notes) byLane[note.lane].push(note);
    const pool = {} as Record<RhythmLane, (ActiveNote | null)[]>;
    for (const lane of RHYTHM_LANES) {
        const live = byLane[lane];
        const size = Math.max(minSlots, previous?.[lane].length ?? 0, live.length);
        const slots: (ActiveNote | null)[] = new Array(size).fill(null);
        for (let i = 0; i < live.length; i++) slots[i] = live[i]!;
        pool[lane] = slots;
    }
    return pool;
}

/**
 * Lets a frame's drawing through at most `maxFps` times a second on
 * average, judged on the frame's own timestamp. On a 120 Hz screen the
 * low-effects path draws the highway every other frame, on a 90 Hz one two
 * frames in three, and on a 60 Hz one every frame. It keeps a deadline
 * rather than "time since the last draw", which would halve 90 Hz to 45. A
 * quarter frame of slack keeps a 60 Hz display from losing a frame to
 * timestamp jitter. `maxFps` 0 lets every frame through.
 */
export class FrameGate {
    private next = Number.NEGATIVE_INFINITY;

    constructor(private readonly maxFps: () => number) {}

    pass(now: number): boolean {
        const fps = this.maxFps();
        if (fps <= 0) return true;
        const interval = 1000 / fps;
        if (now < this.next - interval / 4) return false;
        this.next = Math.max(this.next + interval, now);
        if (this.next < now + interval / 4) this.next = now + interval;
        return true;
    }

    /** Forget the deadline, so the next frame always draws (a run starting). */
    reset(): void {
        this.next = Number.NEGATIVE_INFINITY;
    }
}
