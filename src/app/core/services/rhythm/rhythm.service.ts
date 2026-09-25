import { DestroyRef, Injectable, computed, inject, signal } from '@angular/core';
import { TranslationService } from '@singularity/ngx-utils';

import {
    DEFAULT_CHART_ID,
    RHYTHM,
    type RhythmLane,
} from '../../../shared/config/rhythm.config';
import { activeGamepad } from '../../../shared/lib/input/gamepad-poll';
import {
    beatmapUrl,
    clipBeatmap,
    parseBeatmap,
    type Beatmap,
} from '../../../shared/lib/minigames/rhythm/beatmap';
import {
    NO_LANES_HELD,
    laneStateFromPad,
    quitHeldOnPad,
    risingEdges,
    type LaneHeld,
} from '../../../shared/lib/minigames/rhythm/rhythm-input';
import {
    RhythmMachine,
    type ActiveNote,
    type RhythmEvent,
    type RhythmSnapshot,
} from '../../../shared/lib/minigames/rhythm/rhythm-machine';
import type { RhythmResult } from '../../../shared/lib/minigames/rhythm/rhythm-scoring';
import { MusicService } from '../music/music.service';
import { SaveService } from '../save/save.service';

/** Overlay-facing phase. `leadIn` is the count-in before the music starts. */
export type RhythmPhase = 'idle' | 'loading' | 'leadIn' | 'playing' | 'results' | 'error';

/**
 * A Stadium run, orchestrated (doc 26 §10.4).
 *
 * Owns the clock, the chart fetch, the music and the payout; owns NO rules.
 * Judgement, scoring and the note highway all live in
 * `shared/lib/minigames/rhythm/`, which is why they are covered by specs that
 * never build a canvas. Like fishing, the service owns results and the
 * component presents a separate pure time-stepped machine.
 *
 * ## The clock is the music
 *
 * A note is judged against `MusicService.positionMs()` — where the song
 * actually is — not against a frame counter. Those two diverge the moment the
 * tab is throttled or the mp3 stalls mid-stream, and when they diverge the
 * frame counter is the one that is wrong: the player is listening to the
 * audio. The wall clock is only the FALLBACK, for the lead-in (before the
 * music starts) and for a browser that will not tell us a position.
 *
 * ## Owner-authoritative, like everything else that pays (doc 10 bucket 2)
 *
 * The money comes out of our own machine's tally and goes into our own save.
 * Nothing a peer sends can change a Poké of it — which is exactly what makes
 * the multiplayer plan (doc 26 §10.6) safe to bolt on later: a peer's snapshot
 * is a scoreboard row, never an input to our payout.
 */
@Injectable({ providedIn: 'root' })
export class RhythmService {
    private readonly music = inject(MusicService);
    private readonly save = inject(SaveService);
    private readonly trans = inject(TranslationService);

    private machine: RhythmMachine | null = null;
    private frame: number | null = null;
    /** Wall time the run began, including the lead-in. */
    private runStartedAt = 0;
    /** True once `music.play()` has been called for this run. */
    private musicStarted = false;
    private padState: LaneHeld = NO_LANES_HELD;
    /** Was a pad's quit button down last frame? (Edge, like the lanes.) */
    private padQuitDown = false;
    private readonly charts = new Map<string, Beatmap>();
    private settling = false;

    private readonly _phase = signal<RhythmPhase>('idle');
    private readonly _chart = signal<Beatmap | null>(null);
    private readonly _songMs = signal(0);
    private readonly _snapshot = signal<RhythmSnapshot | null>(null);
    private readonly _notes = signal<readonly ActiveNote[]>([]);
    private readonly _result = signal<RhythmResult | null>(null);
    private readonly _message = signal('');

    readonly phase = this._phase.asReadonly();
    readonly chart = this._chart.asReadonly();
    readonly songMs = this._songMs.asReadonly();
    readonly snapshot = this._snapshot.asReadonly();
    /** Notes on the highway this frame, for the overlay. */
    readonly notes = this._notes.asReadonly();
    readonly result = this._result.asReadonly();
    /** Live-region line: the last judgement, already translated. */
    readonly message = this._message.asReadonly();

    /** The overlay is on screen (the club scene locks its prompt on this). */
    readonly active = computed(() => this._phase() !== 'idle');
    /** The player is being judged right now — the highway is live. */
    readonly running = computed(() => {
        const phase = this._phase();
        return phase === 'leadIn' || phase === 'playing';
    });

    constructor() {
        inject(DestroyRef).onDestroy(() => this.stopLoop());
    }

    /**
     * Start a run. Safe to call while one is already running (no-op), which
     * matters because the club's `[E]` prompt and a pad button can both fire
     * on the same frame.
     */
    async start(chartId: string = DEFAULT_CHART_ID): Promise<void> {
        if (this._phase() !== 'idle' && this._phase() !== 'results') return;
        this._phase.set('loading');
        this._result.set(null);
        this._message.set('');

        let chart: Beatmap;
        try {
            // Clipped, not played whole: a run is `RHYTHM.runCapMs` long and
            // the chart it is scored against has to be the same length, or
            // the notes after the cap arrive in the tally as misses. See
            // `clipBeatmap`.
            chart = clipBeatmap(await this.loadChart(chartId), RHYTHM.runCapMs);
        } catch {
            // A chart that will not load is a station that is closed today,
            // not a crash: the club keeps dancing and says so.
            this._phase.set('error');
            this._message.set(this.trans.instant('story.rhythm.ui.chartFailed'));
            return;
        }

        this._chart.set(chart);
        this.machine = new RhythmMachine(chart, RHYTHM);
        this.padState = NO_LANES_HELD;
        // A START still held from whatever launched the run must not leave it
        // on frame one: the edge is re-armed here, not carried over.
        this.padQuitDown = quitHeldOnPad(activeGamepad());
        this.musicStarted = false;
        this.settling = false;
        this.runStartedAt = this.now();
        this._songMs.set(-RHYTHM.leadInMs);
        this._snapshot.set(this.machine.snapshot());
        this._notes.set([]);
        this._phase.set('leadIn');
        this._message.set(this.trans.instant('story.rhythm.ui.getReady'));
        this.startLoop();
    }

    /**
     * A lane press from the keyboard. The pad's presses come from the loop's
     * own polling — see `rhythm-input.ts` for why the two differ.
     */
    press(lane: RhythmLane): void {
        if (!this.machine || !this.running()) return;
        this.judge(this.machine.press(lane, this._songMs()));
    }

    /**
     * Leave mid-song. The run is settled with whatever was earned so far —
     * walking out of a song you were doing well at should not confiscate the
     * money, and a player who quits after one note is paid for one note.
     *
     * THE one way out, for all four of them: Escape, the pad's START/SELECT
     * (`quitHeldOnPad`, polled in `tick`), the overlay's on-screen Leave
     * control, and a room tearing itself down (`abandon`). There is
     * deliberately no second exit, because a second exit is a second payout
     * rule nobody remembers to keep in step with this one.
     *
     * ## Safe against a double fire
     *
     * Two quits can genuinely land on one run — START tapped twice, or Leave
     * tapped in the same frame the last note retires and the song settles
     * itself. `settle()` already pays exactly once; what this guard adds is
     * that the SECOND call does not then fall through to `close()` and dismiss
     * the results panel the first one just earned. Dismissing results is
     * `close()`'s job, and the panel's own Leave button and Escape-on-results
     * call it directly.
     */
    async quit(): Promise<void> {
        if (this._phase() === 'idle') return;
        if (this.running()) {
            await this.settle();
            return;
        }
        // Already left: the results ARE the answer to "leave".
        if (this.settling) return;
        this.close();
    }

    /**
     * The room is going away — settle whatever was earned, then take the
     * overlay with it. The club's `onShutdown` path: a run must not outlive
     * the scene it was started in, and `quit()` on its own leaves the results
     * panel standing on purpose (see above), which over a scene change would
     * be a panel floating on the next map.
     */
    async abandon(): Promise<void> {
        await this.quit();
        this.close();
    }

    /** Dismiss the results panel and return to the club floor. */
    close(): void {
        this.stopLoop();
        this.machine = null;
        this.settling = false;
        this._phase.set('idle');
        this._notes.set([]);
        this._snapshot.set(null);
        this._songMs.set(0);
    }

    /**
     * Fetch and parse a chart, memoized. Charts are small (13 KB for Stadium
     * Rave) and immutable for the session, so a second run is instant.
     */
    async loadChart(chartId: string): Promise<Beatmap> {
        const cached = this.charts.get(chartId);
        if (cached) return cached;
        const response = await fetch(beatmapUrl(chartId));
        if (!response.ok) throw new Error(`beatmap ${chartId}: HTTP ${response.status}`);
        const chart = parseBeatmap(await response.json(), chartId);
        this.charts.set(chartId, chart);
        return chart;
    }

    // ---------------------------------------------------------------- loop

    private startLoop(): void {
        this.stopLoop();
        const step = (): void => {
            this.frame = requestAnimationFrame(step);
            this.tick();
        };
        this.frame = requestAnimationFrame(step);
    }

    private stopLoop(): void {
        if (this.frame !== null) cancelAnimationFrame(this.frame);
        this.frame = null;
    }

    private tick(): void {
        const machine = this.machine;
        const chart = this._chart();
        if (!machine || !chart || !this.running()) return;

        // The pad is sampled ONCE a frame and read twice — for the way out
        // and for the lanes — so a START that arrives with an arrow cannot see
        // two different pads.
        const gamepad = activeGamepad();

        // The way out, edge-detected like a lane and checked BEFORE the clock
        // is read: leaving is the whole of this frame's business, and a frame
        // a player left on must not also be a frame they were judged on.
        const quitHeld = quitHeldOnPad(gamepad);
        const quitPressed = quitHeld && !this.padQuitDown;
        this.padQuitDown = quitHeld;
        if (quitPressed) {
            void this.quit();
            return;
        }

        const songMs = this.readClock(chart);
        this._songMs.set(songMs);

        // The count-in ends when the clock reaches zero; that is also when the
        // music starts, so the first note's approach is already on screen.
        if (this._phase() === 'leadIn' && songMs >= 0) {
            this._phase.set('playing');
            this._message.set(this.trans.instant('story.rhythm.ui.go'));
        }

        for (const event of machine.tick(songMs)) this.judge(event);

        const pad = laneStateFromPad(gamepad);
        for (const lane of risingEdges(this.padState, pad)) {
            this.judge(machine.press(lane, songMs));
        }
        this.padState = pad;

        this._notes.set(machine.activeNotes(songMs));
        this._snapshot.set(machine.snapshot());

        if (machine.finished(songMs)) void this.settle();
    }

    /**
     * Where the song is, in ms, negative during the count-in.
     *
     * Starts the music exactly once, on the first frame at or after zero.
     * After that the audio element is the authority whenever it will answer;
     * the wall clock covers the gap between `play()` and the first decoded
     * frame, and a browser that reports nothing at all.
     */
    private readClock(chart: Beatmap): number {
        const wall = this.now() - this.runStartedAt - RHYTHM.leadInMs;
        if (wall < 0) return wall;

        if (!this.musicStarted) {
            this.musicStarted = true;
            // stop() first: MusicService no-ops a play() of the track already
            // looping as club ambience, and the run needs it from the top.
            void this.music.stop();
            this.music.play(chart.track, { loop: false });
            return 0;
        }
        if (this.music.current() !== chart.track) return wall;
        const position = this.music.positionMs();
        return position === null ? wall : position;
    }

    private now(): number {
        return typeof performance !== 'undefined' ? performance.now() : Date.now();
    }

    // ------------------------------------------------------------- results

    private judge(event: RhythmEvent): void {
        // A stray press is not worth a line in the live region — a screen
        // reader announcing "miss" for every rest would bury the real ones.
        if (event.kind === 'stray') return;
        const key =
            event.kind === 'miss'
                ? 'story.rhythm.ui.judge.miss'
                : `story.rhythm.ui.judge.${event.judgement}`;
        this._message.set(this.trans.instant(key, { combo: event.combo }));
    }

    /** End the run, pay it out, and show the results. Idempotent. */
    private async settle(): Promise<void> {
        const machine = this.machine;
        if (!machine || this.settling) return;
        this.settling = true;
        this.stopLoop();

        const result = machine.result();
        this._result.set(result);
        this._snapshot.set(machine.snapshot());
        this._notes.set([]);
        this._phase.set('results');
        this._message.set(
            this.trans.instant('story.rhythm.ui.payout', { money: result.money }),
        );
        // The song is over (or abandoned) — hand the room back to its own
        // ambience rather than leaving a non-looping track dead in the air.
        void this.music.stop(400);

        if (result.money > 0) await this.save.earnMoney(result.money);
    }
}
