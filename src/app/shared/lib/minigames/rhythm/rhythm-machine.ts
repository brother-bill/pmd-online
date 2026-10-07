/**
 * The rhythm run as a pure, time-stepped state machine (doc 26 §10.3).
 *
 * Sibling of `fishing-machine-3d.ts` and built on the same rule the minigame
 * contract's rule 4 states: **no wall clock inside**. The caller feeds an
 * absolute song position in milliseconds into `tick()` and `press()`, which
 * means
 *
 * - the overlay drives it from the audio element's own `currentTime`, so
 *   judgement is measured against the music rather than against a frame
 *   counter that drifts the moment the tab is throttled;
 * - a spec simulates a 154-second song in microseconds and can pin the exact
 *   millisecond at which a note stops being a `great` and starts being a
 *   `good`;
 * - and a future peer's run replays from a log of (lane, songMs) presses.
 *
 * ## Independence is the multiplayer design (doc 26 §10.6)
 *
 * One machine per player, scoring only its owner's presses. Nothing here
 * reads another player's state and nothing here needs an acknowledgement, so
 * adding presence later is adding a *broadcast of the snapshot* — a cosmetic
 * scoreboard — not a rewrite of scoring. `joinAtMs` is the whole of mid-song
 * join: notes that fell before you walked in are `skipped`, not missed.
 */
import { RHYTHM, type RhythmConfig, type RhythmLane } from '../../../config/rhythm.config';
import type { Beatmap, BeatmapNote } from './beatmap';
import {
    emptyTally,
    hitScore,
    judge,
    summarize,
    type RhythmHit,
    type RhythmJudgement,
    type RhythmResult,
    type RhythmTally,
} from './rhythm-scoring';

/** Per-note lifecycle. `skipped` is the mid-song-join state. */
type NoteState = 'pending' | 'hit' | 'missed' | 'skipped';

/** What just happened, for the live region, the SFX and the hit flash. */
export interface RhythmEvent {
    kind: 'hit' | 'miss' | 'stray';
    lane: RhythmLane;
    /**
     * The judged note's index into the chart, the same index `ActiveNote`
     * carries — what a peer's hit pips are keyed by. Absent on a stray.
     */
    note?: number;
    /** Absent on a stray (there was no note to judge). */
    judgement?: RhythmJudgement;
    /** Signed error, ms — negative is early. Absent on a stray. */
    deltaMs?: number;
    /** Combo AFTER this event. */
    combo: number;
    /** Points this event earned (0 for a miss or a stray). */
    points: number;
}

/** A note currently on screen, as the renderer wants it. */
export interface ActiveNote {
    /** Index into the chart — stable, so the DOM can track by it. */
    index: number;
    lane: RhythmLane;
    /**
     * 0 at the top of the highway, 1 at the receptor, >1 below it (a note
     * that has passed the line but is still inside its miss window). The
     * renderer clamps for layout; the extra tail is what makes a late hit
     * look late.
     */
    progress: number;
    strength: number;
}

/** Live state for the HUD. Plain JSON — this is what a peer would broadcast. */
export interface RhythmSnapshot {
    score: number;
    combo: number;
    maxCombo: number;
    tally: RhythmTally;
    /** The most recent judgement, for the flash/live region. */
    last: RhythmEvent | null;
    /** Notes judged so far, out of the ones this player was present for. */
    judged: number;
    /** Notes this player is accountable for (chart minus skipped). */
    accountable: number;
}

export class RhythmMachine {
    private readonly states: NoteState[];
    /** Note indices per lane, ascending — the press search space. */
    private readonly byLane: Record<RhythmLane, number[]>;
    /** First index in `byLane[lane]` that might still be pending. */
    private readonly laneCursor: Record<RhythmLane, number>;
    /** First index in the chart that might still be pending (miss sweep). */
    private sweepCursor = 0;

    private readonly tally: RhythmTally = emptyTally();
    private scoreValue = 0;
    private comboValue = 0;
    private maxComboValue = 0;
    private lastEvent: RhythmEvent | null = null;

    constructor(
        private readonly chart: Beatmap,
        private readonly config: RhythmConfig = RHYTHM,
        /**
         * Song position at which this player joined, ms. Everything already
         * past its miss window at that instant is `skipped`.
         */
        joinAtMs = 0,
    ) {
        const notes = chart.notes;
        this.states = new Array<NoteState>(notes.length).fill('pending');
        this.byLane = { left: [], down: [], up: [], right: [] };
        this.laneCursor = { left: 0, down: 0, up: 0, right: 0 };

        for (let i = 0; i < notes.length; i++) {
            const note = notes[i]!;
            this.byLane[note.lane].push(i);
            if (note.timeMs + this.config.windows.miss < joinAtMs) {
                this.states[i] = 'skipped';
                this.tally.skipped++;
            }
        }
    }

    /** The chart being played — the overlay reads its title and note count. */
    get beatmap(): Beatmap {
        return this.chart;
    }

    /**
     * Retire every note whose miss window has closed. Idempotent and
     * monotonic: calling it twice with the same `songMs` emits nothing the
     * second time, and calling it with a smaller `songMs` (a seek backwards)
     * emits nothing rather than resurrecting notes.
     */
    tick(songMs: number): RhythmEvent[] {
        const events: RhythmEvent[] = [];
        const notes = this.chart.notes;
        const deadline = songMs - this.config.windows.miss;
        // Strictly past, not at: a press at exactly `t + miss` is still a
        // (late) `miss` judgement per `judge`, so the sweep must not have
        // taken the note one millisecond earlier than the window says.
        while (this.sweepCursor < notes.length && notes[this.sweepCursor]!.timeMs < deadline) {
            const index = this.sweepCursor++;
            if (this.states[index] !== 'pending') continue;
            this.states[index] = 'missed';
            this.tally.miss++;
            this.comboValue = 0;
            const event: RhythmEvent = {
                kind: 'miss',
                lane: notes[index]!.lane,
                note: index,
                judgement: 'miss',
                combo: 0,
                points: 0,
            };
            this.lastEvent = event;
            events.push(event);
        }
        return events;
    }

    /**
     * A press in `lane` at song position `songMs`.
     *
     * Always judges the CLOSEST pending note in that lane, not the earliest:
     * on a dense chart the two differ, and judging the earliest turns one
     * slightly-late press into a miss plus a stray instead of a `good`.
     */
    press(lane: RhythmLane, songMs: number): RhythmEvent {
        const notes = this.chart.notes;
        const indices = this.byLane[lane];
        const window = this.config.windows.miss;

        // Advance the lane cursor past everything already resolved.
        while (
            this.laneCursor[lane] < indices.length &&
            this.states[indices[this.laneCursor[lane]]!] !== 'pending'
        ) {
            this.laneCursor[lane]++;
        }

        let best = -1;
        let bestError = Number.POSITIVE_INFINITY;
        for (let i = this.laneCursor[lane]; i < indices.length; i++) {
            const index = indices[i]!;
            if (this.states[index] !== 'pending') continue;
            const delta = notes[index]!.timeMs - songMs;
            // Notes are ascending, so once one is too far in the FUTURE every
            // later one is too — nothing after it can beat the current best.
            if (delta > window) break;
            const error = Math.abs(delta);
            // A note left pending from BEFORE the window (the caller skipped a
            // tick) is not a candidate — judging it here would turn a stray
            // press into a miss for a note the sweep is about to retire anyway.
            if (error > window) continue;
            if (error < bestError) {
                bestError = error;
                best = index;
            }
        }

        if (best < 0) {
            this.tally.stray++;
            const event: RhythmEvent = { kind: 'stray', lane, combo: this.comboValue, points: 0 };
            this.lastEvent = event;
            return event;
        }

        const deltaMs = songMs - notes[best]!.timeMs;
        const judgement = judge(deltaMs, this.config.windows);
        // `judge` cannot return null here — `best` was selected inside the
        // miss window — but the machine must not depend on that: a config
        // whose `miss` is wider than its `good` would make it reachable.
        if (judgement === null || judgement === 'miss') {
            this.states[best] = 'missed';
            this.tally.miss++;
            this.comboValue = 0;
            const event: RhythmEvent = {
                kind: 'miss',
                lane,
                note: best,
                judgement: 'miss',
                deltaMs,
                combo: 0,
                points: 0,
            };
            this.lastEvent = event;
            return event;
        }

        const hit = judgement as RhythmHit;
        this.states[best] = 'hit';
        this.tally[hit]++;
        this.comboValue++;
        this.maxComboValue = Math.max(this.maxComboValue, this.comboValue);
        const points = hitScore(hit, this.comboValue, this.config);
        this.scoreValue += points;
        const event: RhythmEvent = {
            kind: 'hit',
            lane,
            note: best,
            judgement: hit,
            deltaMs,
            combo: this.comboValue,
            points,
        };
        this.lastEvent = event;
        return event;
    }

    /** Notes on screen right now, nearest the receptor last. */
    activeNotes(songMs: number): ActiveNote[] {
        const approach = this.config.approachMs;
        const out: ActiveNote[] = [];
        const notes = this.chart.notes;
        // Start from the miss sweep: everything before it is resolved.
        for (let i = this.sweepCursor; i < notes.length; i++) {
            const note: BeatmapNote = notes[i]!;
            const remaining = note.timeMs - songMs;
            if (remaining > approach) break;
            if (this.states[i] !== 'pending') continue;
            out.push({
                index: i,
                lane: note.lane,
                progress: 1 - remaining / approach,
                strength: note.strength,
            });
        }
        return out;
    }

    snapshot(): RhythmSnapshot {
        const accountable = this.chart.notes.length - this.tally.skipped;
        return {
            score: this.scoreValue,
            combo: this.comboValue,
            maxCombo: this.maxComboValue,
            tally: { ...this.tally },
            last: this.lastEvent,
            judged: this.tally.perfect + this.tally.great + this.tally.good + this.tally.miss,
            accountable,
        };
    }

    /** True once the last note's window has closed and the tail has elapsed. */
    finished(songMs: number): boolean {
        const notes = this.chart.notes;
        const last = notes[notes.length - 1]?.timeMs ?? 0;
        return songMs >= last + this.config.windows.miss + this.config.tailMs;
    }

    /** The run, summarized. Safe to call mid-run (a player who walks out). */
    result(): RhythmResult {
        return summarize(
            this.chart.id,
            { ...this.tally },
            this.scoreValue,
            this.maxComboValue,
            this.chart.notes.length,
            this.config,
        );
    }
}
