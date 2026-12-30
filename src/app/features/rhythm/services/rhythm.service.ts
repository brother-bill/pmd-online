import { DestroyRef, Injectable, computed, effect, inject, isDevMode, signal, untracked } from '@angular/core';
import { canonicalHash } from '@singularity/pmd-contracts';
import { TranslationService } from '@singularity/ngx-utils';

import { BALANCE } from '../../../shared/config/balance.config';
import {
    DEFAULT_CHART_ID,
    RHYTHM,
    RHYTHM_RULES_VERSION,
    rhythmSong,
    type RhythmLane,
} from '../config/rhythm.config';
import type { RhythmNudgeAct, RhythmNudgeReceived } from '../lib/rhythm-nudge';
import { activeGamepad } from '../../../shared/lib/input/gamepad-poll';
import {
    beatmapUrl,
    chartBeatMs,
    clipBeatmap,
    parseBeatmap,
    type Beatmap,
} from '../lib/beatmap';
import {
    AudioClockFilter,
    heardMs,
    summarizeDrift,
    type DriftSample,
} from '../lib/rhythm-clock';
import { AudioGraphService } from '../../../core/services/audio-graph/audio-graph.service';
import { RhythmCalibrationService } from './rhythm-calibration.service';
import { RhythmEffectsService } from './rhythm-effects.service';
import {
    FrameGate,
    notesEqual,
    snapshotsEqual,
} from '../lib/rhythm-render';
import { environment } from '../../../../environments/environment';
import {
    NO_LANES_HELD,
    laneStateFromPad,
    quitHeldOnPad,
    risingEdges,
    NO_NUDGES_HELD,
    nudgeEdges,
    nudgeStateFromPad,
    type NudgeHeld,
    type RhythmPadNudge,
    type LaneHeld,
} from '../lib/rhythm-input';
import {
    RhythmMachine,
    type ActiveNote,
    type RhythmEvent,
    type RhythmSnapshot,
} from '../lib/rhythm-machine';
import type { RhythmResult } from '../lib/rhythm-scoring';
import {
    driftCorrection,
    gameplayFingerprintInput,
    hasPlayableNotes,
    type RhythmChartIdentity,
    type RhythmHit,
} from '../lib/rhythm-sync';
import type { RhythmRejection } from '../../multiplayer/lib/rhythm-protocol';
import { MusicService, type SyncedPrepareResult } from '../../../core/services/music/music.service';
import { MINIGAME_VISITS, type MinigameVisit } from '../../../core/services/play-numbers/minigame-visits';
import { SaveService } from '../../../core/services/save/save.service';
import {
    RhythmSessionService,
    type RhythmActiveRun,
    type RhythmLobby,
    type RhythmParticipantRow,
    type RhythmRoomRun,
} from './rhythm-session.service';
import { RHYTHM_CLOCK } from './rhythm-transport';

/**
 * Overlay-facing phase. `leadIn` is the count-in before the music starts.
 * `choose`: the star's choices, offered when there is company on the floor
 * (`choose()`) — nothing is loaded or sent until one is picked.
 * `lobby`: in a session lobby (`openLobby`), or just turned away from one —
 * `lobby` and `syncStatus` say which. Nothing is judged and the club's music
 * is left alone in either.
 */
export type RhythmPhase = 'idle' | 'choose' | 'loading' | 'lobby' | 'leadIn' | 'playing' | 'results' | 'error';

/** Why a synchronized run would not have us. */
export type RhythmRefusal = RhythmRejection | 'clock' | 'too-late';

/**
 * Where a run stands with the party (doc 26 §10.6), for the overlay.
 *
 * - `off`: no synchronized run — idle, or an ordinary solo run outside a party.
 * - `discovering` / `clock` / `loading`: entering a shared run.
 * - `synced`: playing on the shared timeline; `driftMs` is audio − shared.
 * - `blocked`: the browser refused to play. RETRYABLE, and only from a local
 *   gesture (`retryAudio`, which a lane press or the overlay's button calls).
 * - `stalled`: the audio stopped advancing; judging is paused until it resumes.
 * - `refused`: the run could not be joined; ours plays unsynchronized (or, for
 *   `too-late`, not at all).
 * - `failed`: a prolonged stall — settled locally, left the run.
 * - `settled`: we were already paid for the run that is still going; its
 *   results stand until it ends.
 * - `lobby-started`: our lobby's song started while we were not ready, or the
 *   room's run was already playing when we asked for a lobby. We are not in
 *   it; `start()` joins it late, if the player wants to.
 */
export type RhythmSyncStatus =
    | { kind: 'off' }
    | { kind: 'discovering' }
    | { kind: 'clock' }
    | { kind: 'loading' }
    | { kind: 'synced'; role: 'coordinator' | 'participant' | 'alone'; driftMs: number }
    | { kind: 'blocked' }
    | { kind: 'stalled' }
    | { kind: 'refused'; reason: RhythmRefusal }
    | { kind: 'failed' }
    | { kind: 'settled'; runId: string }
    | { kind: 'lobby-started' };

/** The synchronized run's own state, between `start` and `close`. */
interface SyncedRun {
    runId: string;
    /** True once the local audio has played on the shared timeline. */
    audioStarted: boolean;
    /** An audio start/seek is in flight — no second one until it answers. */
    audioBusy: boolean;
    blocked: boolean;
    /** Audio position last frame, and the local time it last moved. */
    lastAudioMs: number;
    lastAdvanceAt: number;
    /** When the current stall began, or null while the audio is healthy. */
    stallSince: number | null;
    lastSeekAt: number;
    /** The machine has not judged a note against audio yet (see `beginAudio`). */
    joinPending: boolean;
}

/** The lobby we are a member of, with everything its song needs already in hand. */
interface LobbyEntry {
    runId: string;
    chart: Beatmap;
    identity: RhythmChartIdentity;
    /** `MusicService.prepareSynced`, started on `openLobby` so the count-in waits on nothing. */
    prepared: Promise<SyncedPrepareResult>;
}

/**
 * A Stadium run, orchestrated (doc 26 §10.4).
 *
 * Owns the clock, the chart fetch, the music and the payout; owns NO rules.
 * Judgement, scoring and the note highway all live in
 * `features/rhythm/lib/`, which is why they are covered by specs that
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
    private readonly visits = inject(MINIGAME_VISITS);
    /** This stay in the club from its first song, for the player numbers. A song danced to its end is a round. */
    private visit: MinigameVisit | null = null;
    private readonly trans = inject(TranslationService);
    private readonly session = inject(RhythmSessionService);
    private readonly clock = inject(RHYTHM_CLOCK);
    private readonly graph = inject(AudioGraphService);
    private readonly calibration = inject(RhythmCalibrationService);
    private readonly effects = inject(RhythmEffectsService);
    /**
     * Which frames are DRAWN (`drawMs`, `notes`): every one, or on the
     * low-effects path at most `lowEffectsMaxFps` a second. The clock,
     * the misses and the pad are still read every frame.
     */
    private readonly drawGate = new FrameGate(() =>
        this.effects.low() ? BALANCE.stadiumRender.lowEffectsMaxFps : 0,
    );
    private readonly sync = BALANCE.stadiumSync;
    /**
     * The smoothed song clock through the element's readings (doc 72 §4):
     * notes are drawn and presses judged on it, never on a raw `currentTime`.
     */
    private readonly audioClock = new AudioClockFilter();
    /** The playback rate last asked of the synced element (drift nudges), for the clock's slope. */
    private audioRate = 1;
    /** Solo: when the count-in ended and the music was asked to start; null before. */
    private musicAskedAt: number | null = null;
    /** Solo: the start to 0 has landed, so the element's position is this run's. */
    private musicPlaying = false;
    /** Solo: the start was refused or failed — the run plays on the wall clock. */
    private musicFallback = false;
    /**
     * Solo, on fallback: the wall clock continues from this song position at
     * this `performance.now()`, so falling back never jumps the notes.
     */
    private wallFrom: { perfMs: number; songMs: number } | null = null;
    /** Solo: the last raw element reading, and when it last moved — a stall detector. */
    private lastRaw = Number.NaN;
    private lastAdvanceAt = 0;
    /** Solo: the clock's last answer, where a fallback continues from. */
    private lastClockMs = 0;
    /** Solo: when that answer was given, on `performance.now()`. */
    private lastClockAt = 0;
    /** Solo: the browser would not start paused music again; the next press asks once more. */
    private resumeRefused = false;
    /** Solo: a seek to bring recovered music back to the run is in flight. */
    private reseeking = false;
    /** The drift log (doc 72 §4): one sample per beat crossed while the audio clock runs. */
    private drift: DriftSample[] = [];
    private lastBeat = Number.NEGATIVE_INFINITY;
    /** The context clock and the raw element reading at the first audio sample, for the witness column. */
    private contextAnchor: { contextMs: number; elementMs: number } | null = null;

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
    /**
     * Bumped by every `start()` and `close()`. An await that wakes to a
     * different number belongs to a run that is gone, and must not touch the
     * overlay, the session or the music — the scene may have changed.
     */
    private runToken = 0;
    /** Non-null while this run is on the shared timeline. */
    private synced: SyncedRun | null = null;
    /** Runs already paid for, by id, with their results — the per-run payout guard. */
    private readonly settledRuns = new Map<string, RhythmResult>();
    /** Non-null while we are a member of an open lobby (phase `lobby`). */
    private lobbyEntry: LobbyEntry | null = null;

    private readonly _phase = signal<RhythmPhase>('idle');
    private readonly _chart = signal<Beatmap | null>(null);
    private readonly _songMs = signal(0);
    private readonly _drawMs = signal(0);
    private readonly _snapshot = signal<RhythmSnapshot | null>(null, { equal: snapshotsEqual });
    private readonly _notes = signal<readonly ActiveNote[]>([], { equal: notesEqual });
    private readonly _result = signal<RhythmResult | null>(null);
    private readonly _message = signal('');
    private readonly _syncStatus = signal<RhythmSyncStatus>({ kind: 'off' });
    private readonly _chartId = signal(DEFAULT_CHART_ID);
    private readonly _resultRunId = signal<string | null>(null);
    /** How many others the club can see on its floor, while a club is up (`setFloorCompany`). */
    private floorCompanyRead: (() => number) | null = null;

    readonly phase = this._phase.asReadonly();
    readonly chart = this._chart.asReadonly();
    readonly songMs = this._songMs.asReadonly();
    /**
     * `songMs` as last DRAWN: what the overlay's readouts (the progress bar,
     * the count-in, the beat breath, the peer previews) are drawn from. The
     * same clock, published only on the frames that draw (`drawGate`).
     * Nothing is judged on it.
     */
    readonly drawMs = this._drawMs.asReadonly();
    readonly snapshot = this._snapshot.asReadonly();
    /** Notes on the highway this frame, for the overlay. */
    readonly notes = this._notes.asReadonly();
    readonly result = this._result.asReadonly();
    /**
     * The shared run `result` is from, or null for a solo one. The session
     * keeps a run's rows after we leave it, so this is what tells the
     * results' standings that the rows on hand are THIS result's dancers.
     */
    readonly resultRunId = this._resultRunId.asReadonly();
    /** Live-region line: the last judgement, already translated. */
    readonly message = this._message.asReadonly();

    /** The overlay is on screen (the club scene locks its prompt on this). */
    readonly active = computed(() => this._phase() !== 'idle');
    /** The player is being judged right now — the highway is live. */
    readonly running = computed(() => {
        const phase = this._phase();
        return phase === 'leadIn' || phase === 'playing';
    });
    /** Where the run stands with the party — see `RhythmSyncStatus`. */
    readonly syncStatus = this._syncStatus.asReadonly();
    /** The shared run's metadata (`RhythmSessionService.activeRun`). */
    readonly activeRun: () => RhythmActiveRun | null = this.session.activeRun;
    /** The shared run's cosmetic scoreboard (`RhythmSessionService.participants`). */
    readonly participants: () => readonly RhythmParticipantRow[] = this.session.participants;
    /** The lobby we opened or joined (`RhythmSessionService.lobby`). */
    readonly lobby: () => RhythmLobby | null = this.session.lobby;
    /** The run the room advertises (`RhythmSessionService.roomRun`), for the star's choices. */
    readonly roomRun: () => RhythmRoomRun | null = this.session.roomRun;
    /** The chart the last run, lobby or choice was for — what the next one from the overlay is for. */
    readonly chartId = this._chartId.asReadonly();
    /** Each peer's last judged notes in the shared run (`RhythmSessionService.peerHits`). Cosmetic. */
    readonly peerHits: () => ReadonlyMap<string, readonly RhythmHit[]> = this.session.peerHits;
    /** Is this dancer in our party room right now (`RhythmSessionService.isPartyMate`)? */
    readonly isPartyMate = (peerId: string): boolean => this.session.isPartyMate(peerId);
    /** The last shake or cheer a dancer sent us (doc 72 §6). Cosmetic. */
    readonly nudge: () => RhythmNudgeReceived | null = this.session.nudge;
    private readonly _padNudge = signal<{ id: number; action: RhythmPadNudge } | null>(null);
    /** The last shoulder-button nudge pressed on the pad, for the overlay to act on. */
    readonly padNudge = this._padNudge.asReadonly();
    private padNudgeId = 0;
    private padNudgeState: NudgeHeld = NO_NUDGES_HELD;
    /** Shake one dancer's screen, or cheer the floor; false when nothing was sent (cooldown, no run). */
    sendNudge(act: RhythmNudgeAct, peerId?: string): boolean {
        if (!this.running()) return false;
        return this.session.sendNudge(act, peerId);
    }
    /** Ms until `act` (at `peerId`) is off cooldown, 0 when it is ready. */
    nudgeWaitMs(act: RhythmNudgeAct, peerId?: string): number {
        return Math.max(0, this.session.nudgeReadyAt(act, peerId) - this.session.nudgeNow());
    }
    /**
     * A synchronized run holds the music: the club must not restart its
     * ambience over a synced start or a recovery seek.
     */
    readonly holdsMusic = computed(() => {
        const phase = this._phase();
        const status = this._syncStatus().kind;
        return (phase === 'loading' || this.running()) && status !== 'off' && status !== 'refused';
    });

    constructor() {
        inject(DestroyRef).onDestroy(() => this.stopLoop());
        // The lobby's start arrives off the wire (or off the all-ready timer),
        // not from anything we call: follow it.
        effect(() => {
            const lobby = this.session.lobby();
            untracked(() => this.followLobby(lobby));
        });
    }

    /**
     * The club says who else is on its floor, by the same rule its star uses
     * (`starEntry`), so the results' Again can tell a lobby from a solo
     * restart. Returns the release; the club calls it on shutdown.
     */
    setFloorCompany(read: () => number): () => void {
        this.floorCompanyRead = read;
        return () => {
            if (this.floorCompanyRead === read) this.floorCompanyRead = null;
        };
    }

    /** Others on the club floor right now; 0 with no club up. */
    floorCompany(): number {
        return this.floorCompanyRead?.() ?? 0;
    }

    /** The club is on screen: let the party's runs be discovered (no run starts). */
    openDiscovery(): void {
        this.session.openDiscovery();
    }

    /** The club is gone: leave and forget every shared run. */
    closeDiscovery(): void {
        this.visit?.close();
        this.visit = null;
        this.session.closeDiscovery();
    }

    /**
     * Offer the star's choices (doc 26 §10.6): the club calls this instead of
     * `start()` when somebody else is on the floor, and the overlay's lobby
     * panel offers a lobby, a song already playing, or a dance alone. Nothing
     * is loaded and nothing goes on the wire until one is picked; `close()`
     * is the way back out, like every other phase.
     */
    choose(chartId: string = DEFAULT_CHART_ID): void {
        const phase = this._phase();
        if (phase !== 'idle' && phase !== 'results') return;
        // From the results: they are dismissed, exactly as Leave would.
        if (phase === 'results') this.close();
        this._chartId.set(chartId);
        this._phase.set('choose');
    }

    /**
     * Start a run. Safe to call while one is already running (no-op), which
     * matters because the club's `[E]` prompt and a pad button can both fire
     * on the same frame.
     */
    async start(chartId: string = DEFAULT_CHART_ID): Promise<void> {
        const token = this.begin(chartId);
        if (token === null) return;
        const chart = await this.loadRunChart(chartId, token);
        if (!chart) return;

        if (this.session.available()) {
            await this.startSynced(chart, token);
            return;
        }
        this.startSolo(chart);
    }

    /**
     * Open a session lobby for this chart (doc 26 §10.6): join the one the
     * room advertises, or open one. The chart is loaded and clipped, and its
     * audio prepared, NOW — so when the lobby goes to its count-in, the
     * count-in is spent on nothing else.
     *
     * Outside a party this is an ordinary run, exactly as `start()` would be.
     * A lobby that is full, or a run already playing, leaves us in phase
     * `lobby` with `syncStatus` saying which (`refused`, `lobby-started`).
     */
    async openLobby(chartId: string = DEFAULT_CHART_ID): Promise<void> {
        const token = this.begin(chartId);
        if (token === null) return;
        const chart = await this.loadRunChart(chartId, token);
        if (!chart) return;
        if (!this.session.available()) {
            this.startSolo(chart);
            return;
        }

        this._chart.set(chart);
        this._syncStatus.set({ kind: 'discovering' });
        const identity = await chartIdentity(chart);
        if (token !== this.runToken) return;
        const prepared = this.music.prepareSynced(chart.track);
        const entry = await this.session.openLobby(identity);
        if (token !== this.runToken) return;

        switch (entry.kind) {
            case 'cancelled':
                return;
            case 'solo':
                this.startSolo(chart);
                return;
            case 'refused':
                this.inLobby({ kind: 'refused', reason: entry.reason });
                return;
            case 'started':
                this.inLobby({ kind: 'lobby-started' });
                return;
            case 'lobby':
                this.lobbyEntry = { runId: entry.runId, chart, identity, prepared };
                this.inLobby({ kind: 'off' });
                // It may already have started while we were seated.
                this.followLobby(this.session.lobby());
                return;
        }
    }

    /** Ready (or not) in our lobby. Ignored outside one. */
    setReady(ready: boolean): void {
        if (this._phase() !== 'lobby' || !this.lobbyEntry) return;
        this.session.setReady(ready);
    }

    /** The lobby host's Start (it counts as our Ready). False when it is not ours to start. */
    startLobby(): boolean {
        if (this._phase() !== 'lobby' || !this.lobbyEntry) return false;
        const started = this.session.startLobby();
        if (started) this.followLobby(this.session.lobby());
        return started;
    }

    /** Out of the lobby, back to the club floor. The same way out as `close()`. */
    leaveLobby(): void {
        if (this._phase() === 'lobby') this.close();
    }

    /**
     * Dance on our own, at once: our own count-in, nothing on the wire. The
     * run is never advertised, so nobody late-joins it — which is what makes
     * it the way out of a full lobby, or of not wanting one.
     */
    async danceAlone(chartId: string = DEFAULT_CHART_ID): Promise<void> {
        const token = this.begin(chartId);
        if (token === null) return;
        const chart = await this.loadRunChart(chartId, token);
        if (!chart) return;
        this.startSolo(chart);
    }

    /**
     * Clear the floor for a new run or lobby, and return its token — or null
     * when one is already under way (the club's `[E]` prompt and a pad button
     * can both fire on the same frame). From a lobby, the lobby is left first.
     */
    private begin(chartId: string): number | null {
        const phase = this._phase();
        if (phase !== 'idle' && phase !== 'results' && phase !== 'lobby' && phase !== 'choose') return null;
        this._chartId.set(chartId);
        const token = ++this.runToken;
        this.lobbyEntry = null;
        if (phase === 'lobby') this.session.leaveLobby();
        this.machine = null;
        this.synced = null;
        this.stopLoop();
        this._phase.set('loading');
        this._result.set(null);
        this._resultRunId.set(null);
        this._message.set('');
        this._syncStatus.set({ kind: 'off' });
        return token;
    }

    /** The chart a run is scored against, or null (the error is already on screen, or the run is gone). */
    private async loadRunChart(chartId: string, token: number): Promise<Beatmap | null> {
        let chart: Beatmap;
        try {
            // Clipped, not played whole: a run is `RHYTHM.runCapMs` long and
            // the chart it is scored against has to be the same length, or
            // the notes after the cap arrive in the tally as misses. See
            // `clipBeatmap`.
            chart = clipBeatmap(await this.loadChart(chartId), RHYTHM.runCapMs);
        } catch {
            if (token !== this.runToken) return null;
            // A chart that will not load is a station that is closed today,
            // not a crash: the club keeps dancing and says so.
            this._phase.set('error');
            this._message.set(this.trans.instant('story.rhythm.ui.chartFailed'));
            return null;
        }
        return token === this.runToken ? chart : null;
    }

    private inLobby(status: RhythmSyncStatus): void {
        this._syncStatus.set(status);
        this._phase.set('lobby');
    }

    /**
     * The lobby moved. Once it has started: if we were ready we are in its
     * song, and the join runs exactly as `start()`'s does from the prepare on
     * (the session hands `enter()` the started run, so nothing is searched
     * for); if we were still waiting, we were not pulled in, and say so.
     */
    private followLobby(lobby: RhythmLobby | null): void {
        const entry = this.lobbyEntry;
        if (!entry || this._phase() !== 'lobby') return;
        if (lobby === null) {
            // The session drops a lobby we did not leave on one path only: the
            // host turned down a seat it was slow to refuse (a late `full`).
            // The room going away also lands here, and the club's `abandon()`
            // follows it at once.
            this.lobbyEntry = null;
            this._syncStatus.set({ kind: 'refused', reason: 'full' });
            return;
        }
        if (lobby.runId !== entry.runId || lobby.state !== 'started') return;
        this.lobbyEntry = null;
        if (!lobby.playing) {
            this._syncStatus.set({ kind: 'lobby-started' });
            return;
        }
        this._phase.set('loading');
        this._syncStatus.set({ kind: 'loading' });
        void this.joinSynced(entry.chart, entry.identity, entry.prepared, this.runToken);
    }

    /** An ordinary run: our own count-in, our own clock, nobody else's song. */
    private startSolo(chart: Beatmap): void {
        this._chart.set(chart);
        this.machine = new RhythmMachine(chart, RHYTHM);
        this.padState = NO_LANES_HELD;
        // A START still held from whatever launched the run must not leave it
        // on frame one: the edge is re-armed here, not carried over.
        this.padQuitDown = quitHeldOnPad(activeGamepad());
        this.musicStarted = false;
        this.musicAskedAt = null;
        this.musicPlaying = false;
        this.musicFallback = false;
        this.wallFrom = null;
        this.lastRaw = Number.NaN;
        this.lastClockMs = 0;
        this.lastClockAt = 0;
        this.resumeRefused = false;
        this.reseeking = false;
        this.resetClock();
        // Warm the track during the count-in, so the start costs a seek, not a fetch.
        void this.music.prepareSynced(chart.track);
        this.settling = false;
        this.runStartedAt = this.now();
        this.setSongMs(-RHYTHM.leadInMs);
        this._snapshot.set(this.machine.snapshot());
        this._notes.set([]);
        this._phase.set('leadIn');
        this.songStarted();
        this._message.set(this.trans.instant('story.rhythm.ui.getReady'));
        this.startLoop();
    }

    /**
     * A lane press from the keyboard. The pad's presses come from the loop's
     * own polling — see `rhythm-input.ts` for why the two differ.
     */
    press(lane: RhythmLane, atPerfMs?: number): void {
        // A refused start is waiting for exactly this: a local gesture.
        if (this.synced?.blocked) {
            this.retryAudio();
            return;
        }
        if (!this.machine || !this.running()) return;
        // The same gesture for a solo run whose music stopped in the background.
        if (this.resumeRefused) this.rejoinMusic();
        // Judging is paused while the shared audio is stalled or re-seeking.
        if (this.synced && !this.judgingLive()) return;
        this.judge(this.machine.press(lane, this.songAt(atPerfMs)));
    }

    /**
     * The song position at an input's own timestamp (`Event.timeStamp`, the
     * `performance.now()` clock), so a key is judged when it was pressed and
     * not on the next frame. Falls back to the frame's reading when the audio
     * clock is not running (the count-in, a wall-clock fallback) or the stamp
     * is not on this clock (a spec's fake clock).
     */
    private songAt(atPerfMs: number | undefined): number {
        const frame = this._songMs();
        if (atPerfMs === undefined || !this.audioClock.ready || this.musicFallback) return frame;
        const now = this.clock.now();
        // A stamp from another clock, or from long ago, is not a time to judge at.
        if (!(atPerfMs <= now + 1 && atPerfMs >= now - 250)) return frame;
        const at = this.heard(this.audioClock.at(atPerfMs));
        return Number.isFinite(at) ? at : frame;
    }

    /** Element position → what the player hears: output latency and calibration taken off. */
    private heard(elementMs: number): number {
        return heardMs(elementMs, this.graph.outputLatencyMs(), this.calibration.offsetMs());
    }

    /**
     * The drift log for the last run: per beat, the clock against the chart's
     * beat grid, plus its summary. Read by `__pmdTestApi.rhythmDrift()` and
     * printed every few beats in dev builds.
     */
    driftReport(): { samples: readonly DriftSample[]; summary: ReturnType<typeof summarizeDrift> } {
        return { samples: this.drift, summary: summarizeDrift(this.drift) };
    }

    /**
     * Try the music again after the browser refused it — call from a local
     * gesture (that is what the browser wants). Seeks to wherever the shared
     * song has got to NOW, not to where it was refused.
     */
    retryAudio(): void {
        const run = this.synced;
        if (!run || !run.blocked || run.audioBusy) return;
        run.blocked = false;
        void this.beginAudio(this.runToken);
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
        this.runToken++;
        this.stopLoop();
        this.session.cancelEnter();
        // Dismissing a run is leaving it (idempotent; a no-op outside a party),
        // and leaving a lobby, whether or not its song started without us.
        this.session.leaveRun();
        this.session.leaveLobby();
        this.lobbyEntry = null;
        if (this.synced && !this.settling) {
            // Not yet settled (cancelled while loading): nothing to pay, but
            // the music we were holding goes back to the room.
            this.music.releaseSynced();
            if (this.synced.audioStarted || this.synced.audioBusy) void this.music.stop(400);
        }
        this.synced = null;
        this.machine = null;
        this.settling = false;
        this._syncStatus.set({ kind: 'off' });
        this._phase.set('idle');
        this._notes.set([]);
        this._snapshot.set(null);
        this.setSongMs(0);
    }

    /**
     * Fetch and parse a chart, memoized. Charts are small (13 KB for Stadium
     * Rave) and immutable for the session, so a second run is instant.
     */
    async loadChart(chartId: string): Promise<Beatmap> {
        const cached = this.charts.get(chartId);
        if (cached) return cached;
        // The registry row says which difficulty a run plays (doc 72); a chart
        // with no row yet plays its normal one.
        const difficulty = rhythmSong(chartId)?.difficulty ?? 'normal';
        const response = await fetch(beatmapUrl(chartId));
        if (!response.ok) throw new Error(`beatmap ${chartId}: HTTP ${response.status}`);
        const chart = parseBeatmap(await response.json(), chartId, difficulty);
        this.charts.set(chartId, chart);
        return chart;
    }

    // ---------------------------------------------------------------- loop

    private startLoop(): void {
        this.stopLoop();
        this.drawGate.reset();
        const step = (frameAt: number): void => {
            this.frame = requestAnimationFrame(step);
            this.tick(frameAt);
        };
        this.frame = requestAnimationFrame(step);
    }

    /** The song position, and what is drawn of it, set together (everywhere but the frame loop). */
    private setSongMs(ms: number): void {
        this._songMs.set(ms);
        this._drawMs.set(ms);
    }

    private stopLoop(): void {
        if (this.frame !== null) cancelAnimationFrame(this.frame);
        this.frame = null;
    }

    private tick(frameAt: number = this.clock.now()): void {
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

        const songMs = this.synced ? this.readSharedClock(chart) : this.readClock(chart);
        if (songMs === null) return;
        this._songMs.set(songMs);
        const draw = this.drawGate.pass(frameAt);

        // The count-in ends when the clock reaches zero; that is also when the
        // music starts, so the first note's approach is already on screen.
        // (A synced run switches when its audio actually starts — `beginAudio`.)
        if (this._phase() === 'leadIn' && songMs >= 0 && !this.synced) {
            this._phase.set('playing');
            this._message.set(this.trans.instant('story.rhythm.ui.go'));
        }

        for (const event of machine.tick(songMs)) this.judge(event);

        const pad = laneStateFromPad(gamepad);
        for (const lane of risingEdges(this.padState, pad)) {
            this.judge(machine.press(lane, songMs));
        }
        this.padState = pad;

        // The shoulders are the nudges (doc 72 §6). Handed to the overlay,
        // which knows whose preview is targeted; never judged, never scored.
        const nudges = nudgeStateFromPad(gamepad);
        for (const action of nudgeEdges(this.padNudgeState, nudges)) {
            this._padNudge.set({ id: ++this.padNudgeId, action });
        }
        this.padNudgeState = nudges;

        if (draw) {
            this._drawMs.set(songMs);
            this._notes.set(machine.activeNotes(songMs));
        }
        const snapshot = machine.snapshot();
        this._snapshot.set(snapshot);
        if (this.synced) this.session.report(snapshot);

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
        const now = this.now();
        const wall = now - this.runStartedAt - RHYTHM.leadInMs;
        if (wall < 0) return wall;

        if (!this.musicStarted) {
            this.musicStarted = true;
            this.musicAskedAt = now;
            // The stall detector's grace runs from the ask: an element that
            // never moves after it is a stall from the start.
            this.lastAdvanceAt = now;
            // From the top, on the element the club's ambience is already
            // using when it is this track (a seek, not a new fetch), and with
            // the result in hand: a refusal is a wall-clock run, not a guess.
            const token = this.runToken;
            void this.music.startSynced(chart.track, () => 0).then(result => {
                if (token !== this.runToken) return;
                if (result === 'playing') this.musicPlaying = true;
                else if (result !== 'superseded') this.musicFallback = true;
            });
        }
        // The music was paused under the run: the page went to the background
        // (`AudioGraphService`), or the system stopped it. No frame ran
        // meanwhile and the song did not wait, as it never did: the run goes
        // on from where the clock says, and `followWall` brings the music there.
        if (!this.wallFrom && this.musicPlaying && this.music.syncedHealth() === 'paused') {
            this.fallBackToWall(now, this.lastClockMs + (now - this.lastClockAt));
        }
        if (this.wallFrom) return this.followWall(chart, now);
        const grace = BALANCE.stadiumClock.audioStartGraceMs;
        // Only once the seek to 0 has landed: until then the element may still
        // be the club's ambience, minutes into its loop.
        const position =
            this.musicPlaying && this.music.current() === chart.track ? this.music.positionMs() : null;
        if (position !== null && !this.musicFallback) {
            if (position !== this.lastRaw) {
                if (!Number.isNaN(this.lastRaw)) this.lastAdvanceAt = now;
                this.lastRaw = position;
            }
            // An element that says it is playing but does not move (no
            // device, a fetch that never arrives, a stall mid-song) holds the
            // notes for the grace, then hands the run to the wall clock from
            // where it stands — never a frozen song.
            if (now - this.lastAdvanceAt <= grace) {
                const smoothed = this.audioClock.sample(position, now, 1);
                this.logDrift(chart, smoothed, position);
                this.lastClockMs = this.heard(smoothed);
                this.lastClockAt = now;
                return this.lastClockMs;
            }
            return this.fallBackToWall(now, this.lastClockMs);
        }
        // Asked, not yet playing: hold the clock where the audio will begin,
        // rather than letting the wall clock run notes past a silent song. A
        // start that never comes (refused, muted tab) falls back to the wall
        // clock, continuing from where the hold left off.
        const waited = now - (this.musicAskedAt ?? now);
        const hold = Math.min(this.heard(0), wall);
        if (!this.musicFallback && waited < grace) {
            this.lastClockMs = hold;
            this.lastClockAt = now;
            return hold;
        }
        return this.fallBackToWall(now, hold);
    }

    /**
     * Solo, on the wall clock. If the music starts moving again (a stall
     * that recovered, a late fetch), or was paused and can be started, it is
     * seeked to where the run now is and the audio clock takes over again;
     * until then the wall clock runs.
     */
    private followWall(chart: Beatmap, now: number): number {
        const from = this.wallFrom!;
        const songMs = from.songMs + (now - from.perfMs);
        const ours = this.musicPlaying && this.music.current() === chart.track;
        const raw = ours ? this.music.positionMs() : null;
        const paused = ours && !this.resumeRefused && this.music.syncedHealth() === 'paused';
        if (paused || (raw !== null && raw !== this.lastRaw)) this.rejoinMusic();
        return songMs;
    }

    /** Solo, on the wall clock: seek the music to where the run is, and follow it again if it plays. */
    private rejoinMusic(): void {
        const from = this.wallFrom;
        if (!from || this.reseeking) return;
        this.reseeking = true;
        this.resumeRefused = false;
        const token = this.runToken;
        const elementAt = () => {
            const at = from.songMs + (this.now() - from.perfMs);
            return at + (at - this.heard(at));
        };
        void this.music.seekSynced(elementAt).then(result => {
            if (token !== this.runToken) return;
            this.reseeking = false;
            if (result !== 'playing') {
                this.resumeRefused = result !== 'superseded' && this.music.syncedHealth() === 'paused';
                this.lastRaw = this.music.positionMs() ?? this.lastRaw;
                return;
            }
            this.wallFrom = null;
            this.musicFallback = false;
            this.lastRaw = Number.NaN;
            this.lastAdvanceAt = this.now();
            this.contextAnchor = null;
        });
    }

    /** Solo: from here on the run is timed by the wall clock, continuing from `songMs`. */
    private fallBackToWall(now: number, songMs: number): number {
        this.musicFallback = true;
        this.wallFrom = { perfMs: now, songMs };
        if (isDevMode() || environment.debugHooks) {
            console.info(`[rhythm-drift] the music is not advancing; wall clock from ${Math.round(songMs)} ms`);
        }
        return songMs;
    }

    private resetClock(): void {
        this.audioClock.reset();
        this.audioRate = 1;
        this.drift = [];
        this.lastBeat = Number.NEGATIVE_INFINITY;
        this.contextAnchor = null;
    }

    /**
     * One drift-log sample per beat the clock crosses (doc 72 §4): the beat's
     * chart time, the smoothed clock and the raw element on the frame it was
     * crossed, and the AudioContext's own clock projected from the first
     * sample — an independent witness that the element is not drifting.
     */
    private logDrift(chart: Beatmap, smoothedMs: number, rawMs: number): void {
        if (chart.offsetMs === undefined || !chart.beatMs) return;
        const contextNow = this.graph.contextTimeMs();
        if (!this.contextAnchor && contextNow !== null) this.contextAnchor = { contextMs: contextNow, elementMs: rawMs };
        const beat = Math.floor((smoothedMs - chart.offsetMs) / chart.beatMs);
        if (beat <= this.lastBeat || beat < 0) return;
        const first = this.lastBeat === Number.NEGATIVE_INFINITY;
        this.lastBeat = beat;
        if (first) return;
        const expectedMs = chartBeatMs(chart, beat);
        if (expectedMs === null) return;
        const anchor = this.contextAnchor;
        const sample: DriftSample = {
            beat,
            expectedMs,
            clockMs: smoothedMs,
            rawMs,
            contextMs: anchor && contextNow !== null ? anchor.elementMs + (contextNow - anchor.contextMs) : null,
        };
        this.drift.push(sample);
        const every = BALANCE.stadiumClock.driftLogEveryBeats;
        if ((isDevMode() || environment.debugHooks) && beat % every === 0) {
            const sum = summarizeDrift(this.drift);
            console.info(
                `[rhythm-drift] beat ${beat} expected ${expectedMs.toFixed(1)} clock ${smoothedMs.toFixed(1)} ` +
                    `raw ${rawMs.toFixed(1)} ctx ${sample.contextMs?.toFixed(1) ?? '-'} | ` +
                    `median ${sum.medianMs.toFixed(1)} max ${sum.maxAbsMs.toFixed(1)} trend ${sum.trendMsPerMin.toFixed(2)} ms/min`,
            );
        }
    }

    private now(): number {
        return this.clock.now();
    }

    // ------------------------------------------------------- the shared run

    /**
     * A run in a party (doc 26 §10.6): join the room's run or start one, on
     * the shared timeline. Chart and audio are prepared while the session
     * looks for a run, and the join position is computed only AFTER both are
     * ready — a position read on arrival is stale by however long they took.
     */
    private async startSynced(chart: Beatmap, token: number): Promise<void> {
        this._chart.set(chart);
        this._syncStatus.set({ kind: 'discovering' });
        const identity = await chartIdentity(chart);
        if (token !== this.runToken) return;
        await this.joinSynced(chart, identity, this.music.prepareSynced(chart.track), token);
    }

    /**
     * The join itself, from the audio prepare onward: `start()` comes here
     * straight after the fingerprint, a lobby when its song starts.
     */
    private async joinSynced(
        chart: Beatmap,
        identity: RhythmChartIdentity,
        prepared: Promise<SyncedPrepareResult>,
        token: number,
    ): Promise<void> {
        const entry = await this.session.enter(identity, { settledRunIds: new Set(this.settledRuns.keys()) });
        if (token !== this.runToken) return;

        switch (entry.kind) {
            case 'cancelled':
                return;
            case 'solo':
                this.startSolo(chart);
                return;
            case 'refused':
                // Not this run: ours plays on its own, unsynchronized.
                this.startSolo(chart);
                this._syncStatus.set({ kind: 'refused', reason: entry.reason });
                return;
            case 'settled': {
                // Already paid for a run still going: its results, not a re-entry.
                const result = this.settledRuns.get(entry.runId) ?? null;
                this._result.set(result);
                this._resultRunId.set(result ? entry.runId : null);
                this._phase.set(result ? 'results' : 'idle');
                this._syncStatus.set({ kind: 'settled', runId: entry.runId });
                return;
            }
            case 'joined':
                break;
        }

        this.resetClock();
        this.musicFallback = false;
        this.synced = {
            runId: entry.run.runId,
            audioStarted: false,
            audioBusy: false,
            blocked: false,
            lastAudioMs: 0,
            lastAdvanceAt: this.clock.now(),
            stallSince: null,
            lastSeekAt: Number.NEGATIVE_INFINITY,
            joinPending: true,
        };
        this._syncStatus.set({ kind: 'loading' });
        const ready = await prepared;
        if (token !== this.runToken) return;
        if (ready === 'failed') {
            this.refuseEntry('story.rhythm.ui.chartFailed');
            return;
        }

        // Recomputed now, after the load — never the position on arrival.
        const position = this.session.songPositionMs();
        if (position === null || !hasPlayableNotes(chart, position, RHYTHM.windows.miss)) {
            this.refuseEntry('story.rhythm.ui.syncTooLate', 'too-late');
            return;
        }

        this.padState = NO_LANES_HELD;
        this.padQuitDown = quitHeldOnPad(activeGamepad());
        this.settling = false;
        this._result.set(null);
        if (position < 0) {
            // In the count-in: nothing has been played, nothing is skipped.
            this.machine = new RhythmMachine(chart, RHYTHM, 0);
            this.session.joined(0, false);
            this.songStarted();
            this.setSongMs(position);
            this._snapshot.set(this.machine.snapshot());
            this._notes.set([]);
            this._phase.set('leadIn');
            this._message.set(this.trans.instant('story.rhythm.ui.getReady'));
            this.syncedStatus(0);
            this.startLoop();
            return;
        }
        // Mid-song: the machine is built once the audio is really playing.
        await this.beginAudio(token);
    }

    /**
     * Start (or restart, after a refusal) the local audio at the shared
     * position. On the FIRST success the join is completed: the machine is
     * built at the audio's actual position, which is the only time notes are
     * ever `skipped`. Every later start is a recovery and keeps the tally.
     */
    private async beginAudio(token: number): Promise<void> {
        const run = this.synced;
        const chart = this._chart();
        if (!run || !chart || run.audioBusy) return;
        run.audioBusy = true;
        if (!run.audioStarted) this._syncStatus.set({ kind: 'loading' });
        const result = run.audioStarted
            ? await this.music.seekSynced(() => this.sharedPosition())
            : await this.music.startSynced(chart.track, () => this.sharedPosition());
        if (token !== this.runToken || this.synced !== run) return;
        run.audioBusy = false;
        const now = this.clock.now();

        if (result === 'superseded') return;
        if (result === 'blocked') {
            run.blocked = true;
            run.stallSince ??= now;
            this._syncStatus.set({ kind: 'blocked' });
            if (!this.machine) this._message.set(this.trans.instant('story.rhythm.ui.tapToPlay'));
            return;
        }
        if (result === 'failed') {
            if (this.machine && !run.joinPending) {
                void this.settle(true);
            } else {
                this.refuseEntry('story.rhythm.ui.chartFailed');
            }
            return;
        }

        const audioMs = this.music.positionMs() ?? this.sharedPosition();
        run.audioStarted = true;
        run.lastAudioMs = audioMs;
        run.lastAdvanceAt = now;
        run.stallSince = null;
        run.lastSeekAt = now;
        this.contextAnchor = null;

        if (run.joinPending) {
            run.joinPending = false;
            if (!hasPlayableNotes(chart, audioMs, RHYTHM.windows.miss)) {
                this.refuseEntry('story.rhythm.ui.syncTooLate', 'too-late');
                return;
            }
            // THE initial join: earlier notes are skipped, here and only here.
            // A count-in machine that has judged nothing is the same join
            // completing late (the start at 0 was refused), so it is rebuilt.
            const fresh = this.machine === null || this.machine.snapshot().judged === 0;
            if (fresh) {
                this.machine = new RhythmMachine(chart, RHYTHM, Math.max(0, audioMs));
                this.padState = NO_LANES_HELD;
                this.padQuitDown = quitHeldOnPad(activeGamepad());
                this._snapshot.set(this.machine.snapshot());
            }
            this.session.joined(Math.max(0, audioMs), true);
            this.songStarted();
        }
        this.setSongMs(audioMs);
        if (this._phase() !== 'playing') {
            this._phase.set('playing');
            this._message.set(this.trans.instant('story.rhythm.ui.go'));
        }
        this.syncedStatus(audioMs - this.sharedPosition());
        if (this.frame === null) this.startLoop();
    }

    /**
     * The judgement clock of a synchronized run, or null for "do not judge
     * this frame".
     *
     * During the count-in it is the shared timeline. Once the music is up it
     * is the LOCAL AUDIO, steered toward the timeline by a bounded rate nudge
     * (`driftCorrection`) and re-seeked only past a threshold. When the audio
     * stops advancing — buffering, paused by the browser, refused — judging
     * pauses rather than scoring against a wall clock nobody can hear.
     */
    private readSharedClock(chart: Beatmap): number | null {
        const run = this.synced!;
        const shared = this.sharedPosition();
        const now = this.clock.now();

        if (!run.audioStarted) {
            if (shared < 0) return shared;
            if (!run.audioBusy && !run.blocked) void this.beginAudio(this.runToken);
            this.checkGiveUp(run, now, chart);
            return null;
        }

        const health = this.music.syncedHealth();
        const position = this.music.positionMs();
        if (health === 'ended') return Math.max(run.lastAudioMs, shared);

        if (health === 'playing' && position !== null) {
            const advanced = position > run.lastAudioMs + 1;
            if (advanced) {
                const wasStalled = run.stallSince !== null;
                run.lastAudioMs = position;
                run.lastAdvanceAt = now;
                if (wasStalled && !run.audioBusy) {
                    // Recovered: back to the shared position, then judging
                    // resumes — the elapsed notes retire once, as misses.
                    void this.beginAudio(this.runToken);
                    return null;
                }
            }
        }

        const stalled =
            run.blocked ||
            run.audioBusy ||
            health !== 'playing' ||
            position === null ||
            now - run.lastAdvanceAt > this.sync.stallDetectMs;
        if (stalled) {
            if (run.stallSince === null) {
                run.stallSince = now;
                if (!run.blocked) this._syncStatus.set({ kind: 'stalled' });
            }
            // An element the browser PAUSED will not come back by itself.
            if (health === 'paused' && !run.audioBusy && !run.blocked) void this.beginAudio(this.runToken);
            this.checkGiveUp(run, now, chart);
            return null;
        }

        const drift = position - shared;
        const correction = driftCorrection(drift, {
            deadbandMs: this.sync.driftDeadbandMs,
            rateGainPerMs: this.sync.driftRateGainPerMs,
            maxRateDelta: this.sync.driftMaxRateDelta,
            seekThresholdMs: this.sync.driftSeekThresholdMs,
        });
        if (correction.kind === 'seek') {
            if (now - run.lastSeekAt >= this.sync.driftSeekCooldownMs) {
                run.stallSince = now;
                void this.beginAudio(this.runToken);
                return null;
            }
            this.audioRate = 1;
        } else {
            this.audioRate = correction.rate;
        }
        this.music.setSyncedRate(this.audioRate);
        this.syncedStatus(drift);
        // Drift is steered on the raw element; notes and presses run on the
        // smoothed, heard clock (doc 72 §4).
        const smoothed = this.audioClock.sample(position, now, this.audioRate);
        this.logDrift(chart, smoothed, position);
        return this.heard(smoothed);
    }

    /**
     * A stall or refusal that will not clear. Mid-run it settles what was
     * earned, once, and leaves; before the join completed there is nothing to
     * pay, and the entry is refused once the song has nothing left to play.
     */
    private checkGiveUp(run: SyncedRun, now: number, chart: Beatmap): void {
        if (run.joinPending) {
            const shared = this.sharedPosition();
            if (!run.audioBusy && !hasPlayableNotes(chart, shared, RHYTHM.windows.miss)) {
                this.refuseEntry('story.rhythm.ui.syncTooLate', 'too-late');
            }
            return;
        }
        if (run.stallSince !== null && now - run.stallSince > this.sync.stallGiveUpMs) {
            void this.settle(true);
        }
    }

    /** True when a press may be judged right now (not stalled, not re-seeking). */
    private judgingLive(): boolean {
        const run = this.synced;
        if (!run) return true;
        if (!run.audioStarted) return this._songMs() < 0;
        return run.stallSince === null && !run.audioBusy && !run.blocked;
    }

    /** Where the shared song is on our clock; our own last value if the session has none. */
    private sharedPosition(): number {
        return this.session.songPositionMs() ?? this._songMs();
    }

    private syncedStatus(driftMs: number): void {
        const run = this.session.activeRun();
        const role = run?.role === 'coordinator' || run?.role === 'participant' ? run.role : 'alone';
        const current = this._syncStatus();
        const rounded = Math.round(driftMs);
        if (current.kind === 'synced' && current.role === role && current.driftMs === rounded) return;
        this._syncStatus.set({ kind: 'synced', role, driftMs: rounded });
    }

    /** Leave a run we could not enter, saying why. Nothing was played, nothing is paid. */
    private refuseEntry(messageKey: string, reason?: RhythmRefusal): void {
        this.stopLoop();
        // Refused before its first note, this song never was one.
        if (this.machine) this.visit?.roundCalledOff();
        this.music.releaseSynced();
        if (this.synced?.audioStarted) void this.music.stop(400);
        this.session.leaveRun();
        this.synced = null;
        this.machine = null;
        this._notes.set([]);
        this._phase.set('error');
        this._message.set(this.trans.instant(messageKey));
        this._syncStatus.set(reason ? { kind: 'refused', reason } : { kind: 'off' });
    }

    private rememberSettled(runId: string, result: RhythmResult): void {
        if (this.settledRuns.has(runId)) return;
        this.settledRuns.set(runId, result);
        while (this.settledRuns.size > this.sync.settledRunsKept) {
            const oldest = this.settledRuns.keys().next().value;
            if (oldest === undefined) break;
            this.settledRuns.delete(oldest);
        }
    }

    // ------------------------------------------------------------- results

    private judge(event: RhythmEvent): void {
        // A stray press is not worth a line in the live region — a screen
        // reader announcing "miss" for every rest would bury the real ones.
        if (event.kind === 'stray') return;
        // The hit relay: which note, and how. Cosmetic pips on the others'
        // boards; our own payout never reads it back.
        if (this.synced && this.machine && event.note !== undefined && event.judgement) {
            this.session.report(this.machine.snapshot(), [{ note: event.note, judgement: event.judgement }]);
        }
        const key =
            event.kind === 'miss'
                ? 'story.rhythm.ui.judge.miss'
                : `story.rhythm.ui.judge.${event.judgement}`;
        this._message.set(this.trans.instant(key, { combo: event.combo }));
    }

    /** We are in a song, for the player numbers. */
    private songStarted(): void {
        this.visit ??= this.visits.open('rhythm');
        this.visit.roundStarted(this.dancers());
    }

    /** Everybody on the shared run's board, this player included; 1 for a dance alone. */
    private dancers(): number {
        return this.synced ? this.session.participants().length : 1;
    }

    /** End the run, pay it out, and show the results. Idempotent. */
    private async settle(failed = false): Promise<void> {
        const machine = this.machine;
        if (!machine || this.settling) return;
        this.settling = true;
        this.stopLoop();

        const result = machine.result();
        const synced = this.synced;
        // One walked out of, or lost to a stall, stays a song under way: another may still be danced.
        if (!failed && machine.finished(this._songMs())) this.visit?.roundEnded('done', this.dancers());
        let pay = true;
        if (synced) {
            // The per-run guard: whatever path got here, a run id is paid once.
            pay = !this.settledRuns.has(synced.runId);
            this.rememberSettled(synced.runId, result);
            const snapshot = machine.snapshot();
            if (failed || machine.finished(this._songMs())) {
                this.session.finish(failed ? 'failed' : 'finished', snapshot);
            } else {
                // Walked out: the last score, then the leave.
                this.session.report(snapshot);
            }
            // Finished runs stay in the room (their row, the results guard);
            // anything else leaves now, so a coordinator hands over.
            if (failed || !machine.finished(this._songMs())) this.session.leaveRun();
            this.music.releaseSynced();
            if (failed) this._syncStatus.set({ kind: 'failed' });
        }

        this._result.set(result);
        this._resultRunId.set(synced?.runId ?? null);
        this._snapshot.set(machine.snapshot());
        this._notes.set([]);
        this._phase.set('results');
        this._message.set(
            this.trans.instant('story.rhythm.ui.payout', { money: result.money }),
        );
        // The song is over (or abandoned) — hand the room back to its own
        // ambience rather than leaving a non-looping track dead in the air.
        void this.music.stop(400);

        if (pay && result.money > 0) await this.save.earnMoney(result.money);
    }
}

/** The run identity a chart is shared under: id, rules, clipped duration, gameplay hash. */
async function chartIdentity(chart: Beatmap): Promise<RhythmChartIdentity> {
    return {
        chartId: chart.id,
        gameplayFingerprint: await canonicalHash(gameplayFingerprintInput(chart)),
        rulesVersion: RHYTHM_RULES_VERSION,
        durationMs: chart.durationMs,
    };
}
