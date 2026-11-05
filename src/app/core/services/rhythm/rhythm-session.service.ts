import { DestroyRef, Injectable, computed, inject, signal } from '@angular/core';

import {
    RhythmNudgeInbox,
    RhythmNudgeOutbox,
    type RhythmNudgeAct,
    type RhythmNudgeReceived,
} from '../../../shared/lib/minigames/rhythm/rhythm-nudge';
import { BALANCE } from '../../../shared/config/balance.config';
import { electHost } from '../../../shared/lib/multiplayer/host-election';
import {
    RHYTHM_LIMITS,
    RHYTHM_VERSION,
    type RhythmAuthority,
    type RhythmEndReason,
    type RhythmMessage,
    type RhythmRejection,
    type RhythmRunIdentity,
    type RhythmTimeBase,
} from '../../../shared/lib/multiplayer/rhythm-protocol';
import {
    anchorAt,
    appendHits,
    authorityVerdict,
    clockSample,
    countInTimeline,
    decodeHits,
    encodeHits,
    endIsBinding,
    estimateClock,
    hasSeat,
    isNextSequence,
    lobbyAllReady,
    mayStartLobby,
    mustAskForSeat,
    resolveProposals,
    runIncompatibility,
    songPositionAt,
    timelineFromAnchor,
    type ClockSample,
    type RhythmAnchor,
    type RhythmChartIdentity,
    type RhythmHit,
    type RhythmTimeline,
} from '../../../shared/lib/minigames/rhythm/rhythm-sync';
import { RHYTHM_SERVER_TIME } from './rhythm-server-time';
import { RHYTHM_CLOCK, RHYTHM_TRANSPORT, type RhythmTransport } from './rhythm-transport';

/**
 * This client's place in the run: coordinating it, following it, `alone` once
 * the room is gone or the run has ended (ours finishes on its own clock), or
 * `left` (we walked out; the run may still be going for the others).
 */
export type RhythmRole = 'coordinator' | 'participant' | 'alone' | 'left';

/** Readonly metadata of the run this client is in (or just left), for the overlay. */
export interface RhythmActiveRun {
    runId: string;
    chartId: string;
    durationMs: number;
    coordinatorId: string;
    generation: number;
    role: RhythmRole;
    /** Song position we joined at; null until the join completes locally. */
    joinPositionMs: number | null;
    /** The run is over for everyone (an `end`, or every peer gone). */
    ended: boolean;
}

export type RhythmRowStatus = 'ready' | 'playing' | 'finished' | 'failed' | 'left';

/**
 * One scoreboard row. COSMETIC: bound to the transport sender and the party's
 * own name for it, and read by nothing that pays. Our own row is built from
 * our own machine, never from the wire.
 */
export interface RhythmParticipantRow {
    peerId: string;
    self: boolean;
    name: string | null;
    status: RhythmRowStatus;
    score: number;
    combo: number;
    maxCombo: number;
    judged: number;
    accountable: number;
    joinPositionMs: number;
}

/** What the session is doing on the wire right now. `lobby`: in a run that has not started. */
export type RhythmSessionStatus =
    | 'closed'
    | 'idle'
    | 'discovering'
    | 'proposing'
    | 'clock'
    | 'lobby'
    | 'coordinating'
    | 'participating'
    | 'alone';

export type RhythmEnterResult =
    | { kind: 'solo' }
    | { kind: 'cancelled' }
    | { kind: 'settled'; runId: string }
    | { kind: 'refused'; reason: RhythmRejection | 'clock' }
    | { kind: 'joined'; run: RhythmRunIdentity; role: 'coordinator' | 'participant' };

/** One member of a lobby. Bound to the transport sender; `name` is the party's, never the payload's. */
export interface RhythmLobbyMember {
    peerId: string;
    name: string | null;
    ready: boolean;
    self: boolean;
    /** The lobby's coordinator — the one who may start it. */
    host: boolean;
}

/**
 * The lobby this client opened or joined, for the club's lobby panel.
 *
 * - `open`: members are readying up.
 * - `started`: the song is under way. `playing` says whether WE are in it
 *   (we were ready at the start); a member who was still waiting is not
 *   pulled in, and joins late, if they want to, through `enter()`.
 * - `cancelled`: the lobby ended before anybody started it (idle, or the
 *   room went away).
 */
export interface RhythmLobby {
    runId: string;
    chartId: string;
    state: 'open' | 'started' | 'cancelled';
    members: readonly RhythmLobbyMember[];
    capacity: number;
    /** When the song reaches 0, on this session's clock (the one `songPositionMs` reads); null until we are in it. */
    startAtMs: number | null;
    playing: boolean;
}

/**
 * The run the room is advertising, as the club floor sees it — for the
 * star's choices and the floor's lobby notice. Nothing joins through this:
 * `openLobby()` and `enter()` find the run themselves.
 *
 * - `phase`: `lobby` is open for members; `playing` is under way (its
 *   count-in included), which only a late join (`enter()`) can reach.
 * - `hostName` is the party's name for the coordinator (never a payload's),
 *   or null when presence has not named it yet.
 * - `members` is a lobby's size as THIS client has heard it — the host plus
 *   every member whose participant update reached us. Cosmetic: it is a
 *   count on a nameplate, and 0 for a song.
 */
export interface RhythmRoomRun {
    runId: string;
    chartId: string;
    phase: 'lobby' | 'playing';
    hostId: string;
    hostName: string | null;
    members: number;
    capacity: number;
}

export type RhythmLobbyResult =
    | { kind: 'solo' }
    | { kind: 'cancelled' }
    | { kind: 'refused'; reason: RhythmRejection }
    /** The room's run is already playing: there is no lobby to join, only a late join through `enter()`. */
    | { kind: 'started'; runId: string }
    | { kind: 'lobby'; runId: string; role: 'coordinator' | 'participant' };

/** The score fields a participant update carries — a `RhythmSnapshot`'s scalars. */
export interface RhythmProgress {
    score: number;
    combo: number;
    maxCombo: number;
    judged: number;
    accountable: number;
}

interface KnownRun {
    run: RhythmRunIdentity;
    authority: RhythmAuthority;
    phase: 'lobby' | 'count-in' | 'playing';
    /** Meaningless while `phase` is `lobby` (the wire sends zeros). */
    anchor: RhythmAnchor;
    timeBase: RhythmTimeBase;
    capacity: number;
    heardAtMs: number;
}

interface Participation {
    run: RhythmRunIdentity;
    authority: RhythmAuthority;
    /** Null until the first clock estimate (a participant mid-join). */
    timeline: RhythmTimeline | null;
    coordinator: boolean;
    /** The coordinator's latest anchor, in ITS run clock (unused while we coordinate). */
    anchor: RhythmAnchor | null;
    /** Which clock `anchor` is in. */
    anchorBase: RhythmTimeBase;
    /**
     * `ServerClock` minus our monotonic clock, FROZEN when we created or
     * joined the run, so a re-sync mid-song cannot step the timeline. Null
     * when the server's time was not trusted then: the run is on our own
     * clock (as coordinator) or on clock samples (as participant).
     */
    serverMinusMonoMs: number | null;
    heardAtMs: number;
    samples: ClockSample[];
    offsetMs: number | null;
    pendingClock: Map<string, number>;
    seq: number;
    /** `waiting` exists only in a lobby; `ready` there is the member's Ready. */
    status: 'waiting' | 'ready' | 'playing' | 'finished' | 'failed';
    joinPositionMs: number | null;
    progress: RhythmProgress;
    /** Judged notes since our last broadcast update, at most `peerHitsKept`. */
    hits: RhythmHit[];
    lastSentAtMs: number;
    dirty: boolean;
    left: boolean;
    ended: boolean;
    /** The run has not started: no timeline yet, and the members ready up. */
    lobby: boolean;
    /** Seats in the run, as its coordinator advertises them. */
    capacity: number;
    /** We hold a seat — the coordinator said so, or the room was too small to need asking. */
    admitted: boolean;
    /** The coordinator answered our seat request with `full`. */
    refused: boolean;
}

interface Row extends RhythmParticipantRow {
    seq: number;
    gone: boolean;
    /** A lobby member who has not pressed Ready (shown as `ready` on the board, which has no such status). */
    waiting: boolean;
}

/** The lobby view's own record: it outlives our participation (a waiting member is not in the song). */
interface LobbyRecord {
    run: RhythmRunIdentity;
    capacity: number;
    state: RhythmLobby['state'];
    playing: boolean;
}

type Discovery =
    | { kind: 'found'; known: KnownRun }
    | { kind: 'own'; run: RhythmRunIdentity }
    | { kind: 'cancelled' }
    | { kind: 'solo' };

interface Waiter {
    test(): boolean;
    resolve(ok: boolean): void;
    timer: unknown;
}

const EMPTY_PROGRESS: RhythmProgress = { score: 0, combo: 0, maxCombo: 0, judged: 0, accountable: 0 };
/** Ended run ids remembered, so a delayed state cannot revive one. */
const ENDED_KEPT = 32;

/**
 * The Stadium's live session over the party room (doc 26 §10.6): discovery,
 * the coordinator election, the shared timeline, clock sampling and the
 * cosmetic scoreboard.
 *
 * ## What it is NOT
 *
 * It does not load charts, play audio or pay anybody. `RhythmService` asks it
 * where the shared song is (`songPositionMs`) and tells it how the local run
 * is going (`report`, `finish`); this file never imports `SaveService` or
 * `MusicService`, so a peer has no path from the wire to a Poké.
 *
 * ## The rules, briefly
 *
 * - The club opens discovery (`openDiscovery`); leaving the room closes it.
 * - `enter()` joins an advertised compatible run, or proposes one after a
 *   bounded wait. Simultaneous proposals resolve by `electHost` over the
 *   proposers — the peers explicitly taking part — before any count-in is
 *   committed. An ESTABLISHED run answers a proposal with its state, so a
 *   newcomer joins it instead of restarting it, whatever their id.
 * - The coordinator publishes `(its run time, song position)` anchors. Its
 *   run time is `ServerClock` (frozen for the run) when that was trusted as
 *   the run began, and says so (`timeBase: 'server'`); a participant whose
 *   own server time is trusted maps such an anchor straight onto its clock,
 *   with no clock samples. Otherwise (either side offline, or a `local`
 *   anchor) the participant samples the coordinator's run clock and
 *   projects through an NTP-style offset, as before the server base.
 * - A departed coordinator is replaced by `electHost` over the remaining
 *   active participants, with the same run id, the same timeline and a new
 *   generation. Nobody's machine restarts.
 * - Every inbound message is held to its sender (`fromPeerId`), its run and
 *   its sequence; anything stale, duplicated, reordered or forged is dropped.
 */
@Injectable({ providedIn: 'root' })
export class RhythmSessionService {
    private readonly transport: RhythmTransport = inject(RHYTHM_TRANSPORT);
    private readonly clock = inject(RHYTHM_CLOCK);
    private readonly serverTime = inject(RHYTHM_SERVER_TIME);
    private readonly cfg = BALANCE.stadiumSync;

    private detach: (() => void) | null = null;
    private p: Participation | null = null;
    /** The run we last took part in, kept after leaving so start() can show its results. */
    private lastRun: RhythmRunIdentity | null = null;
    private readonly runs = new Map<string, KnownRun>();
    private readonly ended: string[] = [];
    private readonly proposals = new Map<string, { run: RhythmRunIdentity; heardAtMs: number }>();
    /** Peers that have said hello since we opened — the ones we owe nothing more. */
    private readonly greeted = new Set<string>();
    private readonly rows = new Map<string, Row>();
    private rowsRunId: string | null = null;
    /** Per peer, its last `peerHitsKept` judged notes in the current run. */
    private readonly hits = new Map<string, RhythmHit[]>();
    private lobbyRun: LobbyRecord | null = null;
    /**
     * Lobby members heard of per advertised run, the run we are in or not:
     * `roomRun`'s count. A member's participant update adds it (while it is
     * `waiting` or `ready`), its leave or its departure from the room drops it.
     */
    private readonly heard = new Map<string, Set<string>>();
    /** The last membership change in our lobby, for `lobbyIdleMs`. */
    private lobbyChangedAtMs = 0;
    private lobbyStartTimer: unknown = null;
    /**
     * Our last participant seq in the run we last stepped out of. Receivers
     * gate on a strictly increasing seq per sender, so coming back to the same
     * run (a waiting member joining the song late) continues it.
     */
    private lastSeq: { runId: string; seq: number } | null = null;
    private readonly waiters = new Set<Waiter>();
    private enterToken = 0;
    private ownProposal: RhythmRunIdentity | null = null;
    private heartbeat: unknown = null;
    private watchdog: unknown = null;
    private resample: unknown = null;
    private progressTimer: unknown = null;
    private readonly clockTimers = new Set<unknown>();

    private readonly _status = signal<RhythmSessionStatus>('closed');
    private readonly _activeRun = signal<RhythmActiveRun | null>(null);
    private readonly _rows = signal<readonly RhythmParticipantRow[]>([]);
    private readonly _lobby = signal<RhythmLobby | null>(null);
    private readonly _peerHits = signal<ReadonlyMap<string, readonly RhythmHit[]>>(new Map());
    private readonly _roomRun = signal<RhythmRoomRun | null>(null, { equal: sameRoomRun });
    /** Doc 72 §6: our send cooldowns, and every sender's arrival window. */
    private readonly nudgeOutbox = new RhythmNudgeOutbox();
    private readonly nudgeInbox = new RhythmNudgeInbox();
    private nudgeId = 0;
    private readonly _nudge = signal<RhythmNudgeReceived | null>(null);

    /** What the session is doing on the wire. */
    readonly status = this._status.asReadonly();
    /** The run we are in, or just left; null when there is none. */
    readonly activeRun = this._activeRun.asReadonly();
    /** Scoreboard rows for the current run — kept until the next run or room teardown. */
    readonly participants = this._rows.asReadonly();
    /** The lobby we opened or joined; null when there is none. */
    readonly lobby = this._lobby.asReadonly();
    /**
     * Per peer in the current run, its last `peerHitsKept` judged notes, as
     * the peer reported them. Cosmetic pips: an update lost on the wire loses
     * its hits, and nothing here is read by scoring.
     */
    readonly peerHits = this._peerHits.asReadonly();
    /** The run the room advertises right now, or null — see `RhythmRoomRun`. */
    readonly roomRun = this._roomRun.asReadonly();
    /** The last nudge (shake or cheer) a dancer in our run sent us that passed the gate. */
    readonly nudge = this._nudge.asReadonly();
    readonly inRun = computed(() => {
        const run = this._activeRun();
        return run !== null && run.role !== 'left';
    });

    /**
     * Is this dancer in our party room right now? Every row arrives over the
     * party room, so this is false only for one who has left it since. Reads
     * the transport's peers, which the party's own transport keeps in a
     * signal, so a `computed` over it follows departures.
     */
    isPartyMate(peerId: string): boolean {
        return this.transport.peers().includes(peerId);
    }

    constructor() {
        inject(DestroyRef).onDestroy(() => this.closeDiscovery());
    }

    // ───────────────────────────────────────────── lifecycle

    /** The club is on screen: listen for runs. Idempotent. */
    openDiscovery(): void {
        if (this.detach) return;
        this.detach = this.transport.attach({
            message: (message, from) => this.onMessage(message, from),
            peerJoin: peerId => this.onPeerJoin(peerId),
            peerLeave: peerId => this.onPeerLeave(peerId),
            sessionLeave: () => this.onSessionLeave(),
        });
        this._status.set('idle');
        this.scheduleWatchdog();
        // Before anybody presses play, so a run can start on the server's clock.
        void this.serverTime.ensureSynced();
        if (this.transport.active()) this.transport.send({ version: RHYTHM_VERSION, kind: 'hello' });
    }

    /** The club is gone: leave any run, forget every run, clear the board. */
    closeDiscovery(): void {
        this.leaveRun();
        this.cancelEnter();
        this.detach?.();
        this.detach = null;
        this.clearTimer(this.watchdog);
        this.watchdog = null;
        this.runs.clear();
        this.heard.clear();
        this.proposals.clear();
        this.greeted.clear();
        this.p = null;
        this.lastRun = null;
        this.lobbyRun = null;
        this.clearRows(null);
        this._status.set('closed');
        this.publish();
    }

    /** True when a run started now would be shared (discovery open, party up). */
    available(): boolean {
        return this.detach !== null && this.transport.active();
    }

    /** Abandon an `enter()` still in flight; it resolves `cancelled`. */
    cancelEnter(): void {
        this.enterToken++;
        this.ownProposal = null;
        for (const waiter of [...this.waiters]) this.finishWaiter(waiter, false);
        if (!this.p && this.detach) this._status.set('idle');
    }

    // ───────────────────────────────────────────── entering a run

    /**
     * Join an advertised compatible run, or propose one. Bounded throughout:
     * discovery, the proposal window, the wait for a winner's state and the
     * clock samples each have their own `BALANCE.stadiumSync` limit.
     *
     * `settledRunIds` are runs this client has already been paid for: finding
     * one of those still going returns `settled` instead of a second entry.
     */
    async enter(
        local: RhythmChartIdentity,
        opts: { settledRunIds?: ReadonlySet<string> } = {},
    ): Promise<RhythmEnterResult> {
        if (!this.available()) return { kind: 'solo' };
        const started = this.startedFromLobby(local);
        if (started) return this.adoptStarted(started);
        this.cancelEnter();
        this.leaveRun();
        this.lobbyRun = null;
        const token = this.enterToken;
        const settled = opts.settledRunIds ?? new Set<string>();

        const found = await this.discover(local, token);
        switch (found.kind) {
            case 'found':
                return this.joinKnown(found.known, local, settled, token);
            case 'own':
                return { kind: 'joined', run: this.coordinate(found.run, false).run, role: 'coordinator' };
            default:
                return found;
        }
    }

    /**
     * Open a lobby for this chart: join the one the room advertises, or
     * propose one (simultaneous openers resolve exactly as `enter()`'s
     * proposals do). Nothing starts until its coordinator presses Start
     * (`startLobby`) or every member, two or more, is ready.
     */
    async openLobby(local: RhythmChartIdentity): Promise<RhythmLobbyResult> {
        if (!this.available()) return { kind: 'solo' };
        this.cancelEnter();
        this.leaveRun();
        this.lobbyRun = null;
        const token = this.enterToken;

        const found = await this.discover(local, token);
        switch (found.kind) {
            case 'found':
                return this.joinLobby(found.known, local, token);
            case 'own':
                return { kind: 'lobby', runId: this.coordinate(found.run, true).run.runId, role: 'coordinator' };
            default:
                return found;
        }
    }

    /** Ready (or not) in our lobby. Ignored outside one. */
    setReady(ready: boolean): void {
        const p = this.p;
        if (!p || !p.lobby || p.left || p.ended) return;
        const status = ready ? 'ready' : 'waiting';
        if (p.status === status) return;
        p.status = status;
        this.sendProgress(true);
        this.evaluateLobby();
        this.publish();
    }

    /** The coordinator's Start: counts as our Ready, and starts now. False when it is not ours to start. */
    startLobby(): boolean {
        const p = this.p;
        if (!p || !p.lobby || p.left || p.ended || !p.coordinator) return false;
        if (!mayStartLobby(this.transport.selfId, p.authority)) return false;
        this.startRun(p);
        return true;
    }

    /**
     * Leave our lobby (a coordinator with company hands it over; the last
     * one out ends it). Once the song has started this only forgets the
     * lobby view — leaving the SONG is `leaveRun`.
     */
    leaveLobby(): void {
        if (this.p?.lobby) {
            this.leaveRun();
            return;
        }
        this.lobbyRun = null;
        this.publish();
    }

    /**
     * Discovery and the proposal round shared by `enter()` and `openLobby()`:
     * an advertised run, or our own proposal having won (or nobody to ask).
     */
    private async discover(local: RhythmChartIdentity, token: number): Promise<Discovery> {
        let found = this.selectRun();
        if (!found && this.transport.peers().length > 0) {
            this._status.set('discovering');
            this.transport.send({ version: RHYTHM_VERSION, kind: 'hello' });
            await this.waitFor(() => this.selectRun() !== null, this.cfg.discoveryMs);
            if (token !== this.enterToken) return { kind: 'cancelled' };
            found = this.selectRun();
        }
        if (found) return { kind: 'found', known: found };
        if (!this.available()) return { kind: 'solo' };

        // Nobody is playing: propose, and let simultaneous proposals settle.
        this._status.set('proposing');
        const run: RhythmRunIdentity = { runId: this.clock.id(), ...local };
        // Nobody to hear a proposal: the run is ours, and advertised for late joiners.
        if (this.transport.peers().length === 0) return { kind: 'own', run };
        const openedAt = this.clock.now();
        this.ownProposal = run;
        this.transport.send({ version: RHYTHM_VERSION, kind: 'proposal', run });
        const resend = this.clock.setTimeout(() => {
            if (this.ownProposal === run) this.transport.send({ version: RHYTHM_VERSION, kind: 'proposal', run });
        }, this.cfg.proposalResendMs);
        await this.waitFor(() => this.selectRun() !== null, this.cfg.proposalSettleMs);
        this.clock.clearTimeout(resend);
        if (token !== this.enterToken) return { kind: 'cancelled' };
        this.ownProposal = null;
        found = this.selectRun();
        if (found) return { kind: 'found', known: found };
        if (!this.available()) return { kind: 'solo' };

        const rivals = [...this.proposals.entries()]
            .filter(([, entry]) => entry.heardAtMs >= openedAt - this.cfg.proposalSettleMs)
            .filter(([, entry]) => runIncompatibility(local, entry.run) === null)
            .map(([peerId, entry]) => ({ peerId, run: entry.run }));
        const winner = resolveProposals([{ peerId: this.transport.selfId, run }, ...rivals]);
        if (!winner || winner.peerId === this.transport.selfId) return { kind: 'own', run };

        // Someone else's proposal won: wait (bounded) for its first state.
        this._status.set('discovering');
        const won = winner.run.runId;
        await this.waitFor(() => this.runs.has(won) || this.selectRun() !== null, this.cfg.stateTimeoutMs);
        if (token !== this.enterToken) return { kind: 'cancelled' };
        found = this.runs.get(won) ?? this.selectRun();
        if (found) return { kind: 'found', known: found };
        // The winner never spoke. Our own proposal is still a valid run.
        return this.available() ? { kind: 'own', run } : { kind: 'solo' };
    }

    /**
     * The song our lobby started, with us in it: `enter()` for this chart
     * picks it up instead of leaving it to look for another.
     */
    private startedFromLobby(local: RhythmChartIdentity): Participation | null {
        const p = this.p;
        const lobby = this.lobbyRun;
        if (!p || p.lobby || p.left || p.ended || !lobby?.playing || lobby.run.runId !== p.run.runId) return null;
        return runIncompatibility(local, p.run) === null ? p : null;
    }

    private async adoptStarted(p: Participation): Promise<RhythmEnterResult> {
        this.cancelEnter();
        const token = this.enterToken;
        if (!p.timeline) {
            await this.waitFor(() => this.p !== p || p.timeline !== null, this.cfg.clockTimeoutMs);
            if (token !== this.enterToken || this.p !== p) return { kind: 'cancelled' };
            if (!p.timeline) {
                this.leaveRun();
                return { kind: 'refused', reason: 'clock' };
            }
        }
        return { kind: 'joined', run: p.run, role: p.coordinator ? 'coordinator' : 'participant' };
    }

    /** The advertised run to join: fresh, not ended, coordinator by `electHost` when several. */
    private selectRun(): KnownRun | null {
        const now = this.clock.now();
        const live = [...this.runs.values()].filter(
            known => now - known.heardAtMs <= this.cfg.runStaleMs && !this.ended.includes(known.run.runId),
        );
        const coordinator = electHost(live.map(known => known.authority.coordinatorId));
        return live.find(known => known.authority.coordinatorId === coordinator) ?? null;
    }

    private async joinKnown(
        known: KnownRun,
        local: RhythmChartIdentity,
        settled: ReadonlySet<string>,
        token: number,
    ): Promise<RhythmEnterResult> {
        if (settled.has(known.run.runId)) {
            this._status.set('idle');
            return { kind: 'settled', runId: known.run.runId };
        }
        // A lobby is not a song to dance to now; `openLobby` is how it is joined.
        if (known.phase === 'lobby') {
            this._status.set('idle');
            return { kind: 'solo' };
        }
        const reason = this.refuseIncompatible(known, local);
        if (reason) return { kind: 'refused', reason };

        const p = this.participate(known.run, known.authority, null, false);
        p.anchor = known.anchor;
        p.anchorBase = known.timeBase;
        p.heardAtMs = known.heardAtMs;
        p.capacity = known.capacity;
        const seat = await this.takeSeat(p, token);
        if (seat === 'full') return { kind: 'refused', reason: 'full' };
        if (seat !== 'ok') return { kind: 'cancelled' };
        // Both on the server's clock: the anchor maps straight on, no samples.
        if (!this.direct(p)) {
            this._status.set('clock');
            this.sampleClock(this.cfg.clockSamples);
            await this.waitFor(
                () => this.p !== p || this.usableSamples(p) >= this.cfg.clockMinSamples,
                this.cfg.clockTimeoutMs,
            );
            if (token !== this.enterToken || this.p !== p) {
                if (this.p === p) this.leaveRun();
                return { kind: 'cancelled' };
            }
        }
        this.refreshTimeline(p);
        if (!p.timeline) {
            this.leaveRun();
            return { kind: 'refused', reason: 'clock' };
        }
        this._status.set('participating');
        if (!this.direct(p)) this.scheduleResample();
        this.sendProgress(true);
        this.publish();
        return { kind: 'joined', run: known.run, role: 'participant' };
    }

    /** Join an advertised lobby as a waiting member. */
    private async joinLobby(known: KnownRun, local: RhythmChartIdentity, token: number): Promise<RhythmLobbyResult> {
        if (known.phase !== 'lobby') {
            this._status.set('idle');
            return { kind: 'started', runId: known.run.runId };
        }
        const reason = this.refuseIncompatible(known, local);
        if (reason) return { kind: 'refused', reason };

        const p = this.participate(known.run, known.authority, null, false, true);
        p.anchorBase = known.timeBase;
        p.heardAtMs = known.heardAtMs;
        p.capacity = known.capacity;
        this.openLobbyRecord(p);
        const seat = await this.takeSeat(p, token);
        if (seat === 'full') return { kind: 'refused', reason: 'full' };
        if (seat === 'gone') {
            // The song started while we asked, and we were not ready for it.
            return this.lobbyRun?.run.runId === known.run.runId && this.lobbyRun.state === 'started'
                ? { kind: 'started', runId: known.run.runId }
                : { kind: 'cancelled' };
        }
        if (seat !== 'ok') return { kind: 'cancelled' };
        // Off the server's clock: measure the coordinator's now, so the start lands at once.
        if (!this.direct(p)) {
            this.sampleClock(this.cfg.clockSamples);
            this.scheduleResample();
        }
        this.publish();
        return { kind: 'lobby', runId: known.run.runId, role: 'participant' };
    }

    /** A run we cannot play: tell its coordinator, and say why. */
    private refuseIncompatible(known: KnownRun, local: RhythmChartIdentity): RhythmRejection | null {
        const reason = runIncompatibility(local, known.run);
        if (!reason) return null;
        this.transport.send(
            { version: RHYTHM_VERSION, kind: 'reject', runId: known.run.runId, reason },
            known.authority.coordinatorId,
        );
        this._status.set('idle');
        return reason;
    }

    /**
     * Hold a seat in `p`'s run before telling the room we are in it. A room
     * with fewer peers than seats cannot be full (`mustAskForSeat`), so we
     * simply announce ourselves. Otherwise our first update goes to the
     * coordinator ALONE, and its reply is the seat (or `full`); nobody else
     * ever draws a row for a joiner who was turned away. A coordinator that
     * does not answer in `stateTimeoutMs` is taken as a yes; a `full` after
     * that still takes us out.
     */
    private async takeSeat(p: Participation, token: number): Promise<'ok' | 'full' | 'gone' | 'cancelled'> {
        if (!mustAskForSeat(this.transport.peers().length, p.capacity)) {
            p.admitted = true;
            if (p.lobby) this.sendProgress(true);
            return 'ok';
        }
        this.sendProgress(true, p.authority.coordinatorId);
        await this.waitFor(() => this.p !== p || p.admitted || p.refused, this.cfg.stateTimeoutMs);
        if (token !== this.enterToken) {
            if (this.p === p) this.leaveRun();
            return 'cancelled';
        }
        if (this.p !== p) return 'gone';
        if (p.refused) {
            // Nobody but the coordinator heard of us: no leave to send.
            this.stepOut(p);
            this.lobbyRun = null;
            this.clearRows(null);
            this._status.set('idle');
            this.publish();
            return 'full';
        }
        p.admitted = true;
        if (p.lobby) this.sendProgress(true);
        return 'ok';
    }

    /**
     * Become the coordinator of `run`: a count-in anchored in the future, or
     * (`lobby`) a lobby nobody has readied in yet.
     */
    private coordinate(run: RhythmRunIdentity, lobby: boolean): Participation {
        const authority: RhythmAuthority = { coordinatorId: this.transport.selfId, generation: 0, stateSeq: 0 };
        const timeline = lobby ? null : countInTimeline(this.clock.now(), this.cfg.countInMs);
        const p = this.participate(run, authority, timeline, true, lobby);
        p.admitted = true;
        if (lobby) this.openLobbyRecord(p);
        this._status.set(lobby ? 'lobby' : 'coordinating');
        this.broadcastState();
        this.scheduleHeartbeat();
        this.sendProgress(true);
        this.publish();
        return p;
    }

    private openLobbyRecord(p: Participation): void {
        this.lobbyRun = { run: p.run, capacity: p.capacity, state: 'open', playing: false };
        this.lobbyChangedAtMs = this.clock.now();
        this._status.set('lobby');
    }

    /**
     * The coordinator starts the lobby's song: a count-in from now, published
     * at once. Only `ready` members go in (each decides on its own state when
     * the count-in arrives); `waiting` rows are not part of the song.
     */
    private startRun(p: Participation): void {
        this.clearTimer(this.lobbyStartTimer);
        this.lobbyStartTimer = null;
        const wasReady = p.status === 'ready';
        p.status = 'ready';
        p.lobby = false;
        // A server sync that landed during the lobby still makes this run's base.
        if (p.serverMinusMonoMs === null && this.serverTime.trusted()) {
            p.serverMinusMonoMs = this.serverTime.nowMs() - this.clock.now();
        }
        p.timeline = countInTimeline(this.clock.now(), this.cfg.countInMs);
        this.enterSong(p);
        this._status.set('coordinating');
        this.broadcastState();
        this.scheduleHeartbeat();
        if (!wasReady) this.sendProgress(true);
        this.publish();
    }

    /** Our lobby became a song with us in it: the board drops whoever was still waiting. */
    private enterSong(p: Participation): void {
        this.lastRun = p.run;
        if (this.lobbyRun?.run.runId === p.run.runId) {
            this.lobbyRun = { ...this.lobbyRun, state: 'started', playing: true };
        }
        this.dropWaitingRows();
    }

    /**
     * The song started while we were still waiting: we are not in it, and
     * nothing is sent — we did not leave, we just did not go. `enter()` can
     * still join it late.
     */
    private sitOut(p: Participation): void {
        this.stepOut(p);
        if (this.lobbyRun?.run.runId === p.run.runId) {
            this.lobbyRun = { ...this.lobbyRun, state: 'started', playing: false };
        }
        this.dropWaitingRows();
        this._status.set('idle');
    }

    /** The lobby is over before it started (idle, the room gone, or its coordinator ended it). */
    private closeLobby(p: Participation): void {
        this.markEnded(p.run.runId);
        this.stepOut(p);
        if (this.lobbyRun?.run.runId === p.run.runId) this.lobbyRun = { ...this.lobbyRun, state: 'cancelled' };
        this.clearRows(null);
        if (this.detach) this._status.set('idle');
    }

    /** Drop our participation without a word on the wire. */
    private stepOut(p: Participation): void {
        p.left = true;
        this.stopRunTimers();
        this.lastSeq = { runId: p.run.runId, seq: p.seq };
        if (this.p === p) this.p = null;
    }

    private participate(
        run: RhythmRunIdentity,
        authority: RhythmAuthority,
        timeline: RhythmTimeline | null,
        coordinator: boolean,
        lobby = false,
    ): Participation {
        // A new run: the last one's scoreboard goes now, not before.
        if (this.rowsRunId !== run.runId) this.clearRows(run.runId);
        this.p = {
            run,
            authority,
            timeline,
            coordinator,
            anchor: null,
            anchorBase: 'local',
            serverMinusMonoMs: this.serverTime.trusted() ? this.serverTime.nowMs() - this.clock.now() : null,
            heardAtMs: this.clock.now(),
            samples: [],
            offsetMs: coordinator ? 0 : null,
            pendingClock: new Map(),
            seq: this.lastSeq?.runId === run.runId ? this.lastSeq.seq : 0,
            status: lobby ? 'waiting' : 'ready',
            joinPositionMs: null,
            progress: EMPTY_PROGRESS,
            hits: [],
            lastSentAtMs: Number.NEGATIVE_INFINITY,
            dirty: false,
            left: false,
            ended: false,
            lobby,
            capacity: this.cfg.maxDancers,
            admitted: false,
            refused: false,
        };
        // A lobby is not yet a run we took part in; `enterSong` records it when it starts.
        if (!lobby) this.lastRun = run;
        return this.p;
    }

    // ───────────────────────────────────────────── the local run reports in

    /** The shared song position on OUR clock, or null when we are not in a run (or not yet synced). */
    songPositionMs(): number | null {
        const p = this.p;
        return p?.timeline ? songPositionAt(p.timeline, this.clock.now()) : null;
    }

    /** The local machine exists: announce where we joined. */
    joined(joinPositionMs: number, playing: boolean): void {
        const p = this.p;
        if (!p || p.left || p.lobby) return;
        p.joinPositionMs = joinPositionMs;
        p.status = playing ? 'playing' : 'ready';
        this.sendProgress(true);
        this.publish();
    }

    /**
     * Our machine's latest scalars, and the notes judged since the last call.
     * Broadcast at most every `scoreIntervalMs`; the hits ride the next update.
     */
    report(progress: RhythmProgress, hits: readonly RhythmHit[] = []): void {
        const p = this.p;
        if (!p || p.left || p.lobby || p.status === 'finished' || p.status === 'failed') return;
        if (hits.length > 0) p.hits = appendHits(p.hits, hits, this.cfg.peerHitsKept);
        else if (sameProgress(p.progress, progress)) return;
        p.progress = { ...progress };
        p.dirty = true;
        this.publish();
        this.flushProgressSoon();
    }

    /** Our run is over: one final, terminal update. */
    finish(status: 'finished' | 'failed', progress: RhythmProgress): void {
        const p = this.p;
        if (!p || p.left || p.lobby || p.status === 'finished' || p.status === 'failed') return;
        p.progress = { ...progress };
        p.status = status;
        this.sendProgress(true);
        this.publish();
    }

    /**
     * Leave the run we are in. A coordinator with company hands over (the
     * survivors elect); a coordinator alone ends the run, which is what
     * takes it out of everybody's discovery. Idempotent.
     */
    /**
     * Shake one dancer's screen, or cheer the whole floor (doc 72 §6). Only
     * mid-song, only at a dancer with a live row, and only off cooldown;
     * false when nothing was sent.
     */
    sendNudge(act: RhythmNudgeAct, peerId?: string): boolean {
        const p = this.p;
        if (!p || p.left || p.ended || p.lobby || !dancing(p.status)) return false;
        if (act === 'shake') {
            const row = peerId ? this.rows.get(peerId) : undefined;
            if (!row || row.gone || row.waiting || !this.transport.peers().includes(row.peerId)) return false;
        } else if (this.activePeers(null).length === 0) {
            return false;
        }
        if (!this.nudgeOutbox.take(act, this.clock.now(), peerId)) return false;
        const message: RhythmMessage = { version: RHYTHM_VERSION, kind: 'nudge', runId: p.run.runId, act };
        if (act === 'shake') this.transport.send(message, peerId);
        else this.transport.send(message);
        return true;
    }

    /** When `act` (at `peerId`) can next be sent, on the session clock; `<= nudgeNow()` is now. */
    nudgeReadyAt(act: RhythmNudgeAct, peerId?: string): number {
        return this.nudgeOutbox.readyAt(act, peerId);
    }

    /** The session clock the nudge cooldowns are kept on. */
    nudgeNow(): number {
        return this.clock.now();
    }

    leaveRun(): void {
        const p = this.p;
        if (!p || p.left) return;
        // An update still waiting on the throttle goes out before the leave.
        if (p.dirty) this.sendProgress(false);
        if (!p.ended && this.transport.active()) {
            p.seq++;
            this.transport.send({ version: RHYTHM_VERSION, kind: 'leave', runId: p.run.runId, seq: p.seq });
            if (p.coordinator && this.activePeers(null).length === 0) this.sendEnd(p, 'cancelled');
        }
        this.stepOut(p);
        if (p.coordinator) this.runs.delete(p.run.runId);
        if (this.lobbyRun?.run.runId === p.run.runId) this.lobbyRun = null;
        // A lobby has no results to show.
        if (p.lobby) this.clearRows(null);
        if (this.detach) this._status.set('idle');
        this.publish();
    }

    // ───────────────────────────────────────────── inbound

    private onMessage(message: RhythmMessage, from: string): void {
        if (from === this.transport.selfId) return;
        switch (message.kind) {
            case 'hello':
                this.onHello(from, message.runId);
                break;
            case 'proposal':
                this.onProposal(message.run, from);
                break;
            case 'state':
                this.onState(message, from);
                break;
            case 'reject':
                this.onReject(message.runId, message.reason, from);
                break;
            case 'clock-request':
                this.onClockRequest(message.runId, message.requestId, from);
                break;
            case 'clock-reply':
                this.onClockReply(message, from);
                break;
            case 'participant':
                this.onParticipant(message, from);
                break;
            case 'leave':
                this.onLeave(message.runId, message.seq, from);
                break;
            case 'end':
                this.onEnd(message.runId, message.authority, from);
                break;
            case 'nudge':
                this.onNudge(message.runId, message.act, from);
                return;
        }
        this.checkWaiters();
        this.publishRoom();
    }

    /**
     * A shake or a cheer (doc 72 §6). Played only from a dancer with a live
     * row in the run we are dancing in (never a lobby), and at most `inboundPerSender` per
     * window per sender, whatever the sender's own cooldown says.
     */
    private onNudge(runId: string, act: RhythmNudgeAct, from: string): void {
        const p = this.p;
        if (!p || p.left || p.ended || p.lobby || p.run.runId !== runId || !dancing(p.status)) return;
        const row = this.rows.get(from);
        if (!row || row.gone || row.waiting) return;
        const now = this.clock.now();
        if (!this.nudgeInbox.admit(from, now)) return;
        this._nudge.set({ id: ++this.nudgeId, from, act, atMs: now });
    }

    private onHello(from: string, runId: string | undefined): void {
        const first = !this.greeted.has(from);
        this.greeted.add(from);
        const p = this.p;
        if (p?.coordinator && !p.ended && !p.left) {
            this.broadcastState(from);
            return;
        }
        // A lobby member tells a newcomer it is in the lobby, so the
        // newcomer's count of it (`roomRun`) has us in it.
        if (first && runId === undefined && p?.lobby && !p.left && p.admitted) this.sendProgress(true, from);
        // Answer a newcomer once, so it knows we are here; never answer an answer.
        if (first && runId === undefined) {
            this.transport.send(
                p && !p.left ? { version: RHYTHM_VERSION, kind: 'hello', runId: p.run.runId } : { version: RHYTHM_VERSION, kind: 'hello' },
                from,
            );
        }
    }

    private onProposal(run: RhythmRunIdentity, from: string): void {
        this.proposals.set(from, { run, heardAtMs: this.clock.now() });
        const p = this.p;
        // An established run answers with itself: the proposer joins it
        // rather than restarting the song, whatever its id.
        if (p?.coordinator && !p.ended && !p.left) this.broadcastState(from);
    }

    private onState(message: Extract<RhythmMessage, { kind: 'state' }>, from: string): void {
        const { run, authority } = message;
        if (this.ended.includes(run.runId)) return;
        const known = this.runs.get(run.runId);
        if (known && !sameRun(known.run, run)) return;
        const p = this.p && this.p.run.runId === run.runId && !this.p.left ? this.p : null;
        if (p && !sameRun(p.run, run)) return;
        // Once a run has started it does not go back to being a lobby.
        if (message.phase === 'lobby' && ((p && !p.lobby) || (known && known.phase !== 'lobby'))) return;
        const current = p?.authority ?? known?.authority ?? null;
        if (authorityVerdict(current, authority, from) !== 'newer') return;

        const anchor: RhythmAnchor = {
            coordinatorTimeMs: message.coordinatorTimeMs,
            songPositionMs: message.songPositionMs,
        };
        const timeBase = message.timeBase ?? 'local';
        const capacity = message.capacity ?? this.cfg.maxDancers;
        const now = this.clock.now();
        this.runs.set(run.runId, { run, authority, phase: message.phase, anchor, timeBase, capacity, heardAtMs: now });
        if (!p) return;

        const lobby = message.phase === 'lobby';
        if (p.lobby && !lobby) {
            // The lobby's song has started. Ready members go in; a waiting one sits it out.
            if (p.status !== 'ready') {
                this.sitOut(p);
                this.publish();
                return;
            }
            p.lobby = false;
            if (p.serverMinusMonoMs === null && this.serverTime.trusted()) {
                p.serverMinusMonoMs = this.serverTime.nowMs() - this.clock.now();
            }
            this.clearTimer(this.lobbyStartTimer);
            this.lobbyStartTimer = null;
            this.enterSong(p);
            this._status.set('participating');
        }
        const coordinatorChanged = p.authority.coordinatorId !== authority.coordinatorId;
        const baseChanged = p.anchorBase !== timeBase;
        p.authority = authority;
        p.anchor = lobby ? null : anchor;
        p.anchorBase = timeBase;
        p.capacity = capacity;
        p.heardAtMs = now;
        if (p.coordinator) {
            // Out-elected (a split generation, or a newer one): step down.
            // The timeline we were publishing stays ours until the new
            // coordinator's clock is sampled — nobody's song jumps.
            p.coordinator = false;
            this.clearTimer(this.heartbeat);
            this.heartbeat = null;
            this.clearTimer(this.lobbyStartTimer);
            this.lobbyStartTimer = null;
            this._status.set(lobby ? 'lobby' : 'participating');
        }
        if (coordinatorChanged || baseChanged) {
            p.samples = [];
            p.offsetMs = null;
            p.pendingClock.clear();
            if (this.direct(p)) {
                // A new coordinator on the server's clock: nothing to sample.
                this.clearTimer(this.resample);
                this.resample = null;
                this.refreshTimeline(p);
            } else {
                this.sampleClock(this.cfg.clockSamples);
                this.scheduleResample();
            }
        } else {
            this.refreshTimeline(p);
        }
        this.publish();
    }

    private onClockRequest(runId: string, requestId: string, from: string): void {
        const p = this.p;
        if (!p || !p.coordinator || p.left || p.ended || p.run.runId !== runId) return;
        // In the run's time base, the one our anchors are in.
        const received = this.runNow(p);
        this.transport.send(
            {
                version: RHYTHM_VERSION,
                kind: 'clock-reply',
                runId,
                requestId,
                coordinatorReceiveMs: received,
                coordinatorSendMs: this.runNow(p),
            },
            from,
        );
    }

    private onClockReply(message: Extract<RhythmMessage, { kind: 'clock-reply' }>, from: string): void {
        const p = this.p;
        if (!p || p.run.runId !== message.runId || from !== p.authority.coordinatorId) return;
        const sentAt = p.pendingClock.get(message.requestId);
        // Unknown id: a duplicate, a reply to a previous coordinator, or forged.
        if (sentAt === undefined) return;
        p.pendingClock.delete(message.requestId);
        const now = this.clock.now();
        const sample = clockSample(sentAt, message.coordinatorReceiveMs, message.coordinatorSendMs, now);
        if (!sample || sample.rttMs > this.cfg.clockMaxRttMs) return;
        p.samples.push(sample);
        if (p.samples.length > this.cfg.clockKeepSamples) p.samples.shift();
        // Mid-join the timeline is set once the join has enough samples.
        if (p.timeline || this.usableSamples(p) >= this.cfg.clockMinSamples) this.refreshTimeline(p);
    }

    private onParticipant(message: Extract<RhythmMessage, { kind: 'participant' }>, from: string): void {
        this.hearMember(message.runId, from, message.status === 'waiting' || message.status === 'ready');
        if (message.runId !== this.rowsRunId) return;
        const row = this.rows.get(from);
        if (row && !isNextSequence(row.seq, message.seq)) return;
        // Finished and failed are final score states.
        if (row && (row.status === 'finished' || row.status === 'failed')) return;
        const p = this.p && !this.p.left && this.p.run.runId === message.runId ? this.p : null;
        const inLobby = p?.lobby ?? false;
        // `waiting` is a lobby state: in a song it means "not in it".
        if (message.status === 'waiting' && !inLobby) {
            if (row && this.rows.delete(from)) this.publishRows();
            return;
        }
        const arriving = !row || row.gone;
        if (p && arriving) {
            // The seat is the coordinator's to give: past capacity, a targeted no.
            if (p.coordinator && !hasSeat(this.seated(), p.capacity)) {
                this.transport.send({ version: RHYTHM_VERSION, kind: 'reject', runId: p.run.runId, reason: 'full' }, from);
                return;
            }
            // Somebody we had no row for: they may have no row for us either
            // (they joined after our last update), and a handoff elects from
            // rows. To a joiner asking for a seat, this reply IS the seat.
            // Until we hold a seat ourselves, we answer nobody.
            if (p.admitted) this.sendProgress(true, from);
        }
        if (p && !p.admitted && from === p.authority.coordinatorId) p.admitted = true;
        this.rows.set(from, {
            peerId: from,
            self: false,
            name: this.transport.displayName(from),
            status: message.status === 'waiting' ? 'ready' : message.status,
            score: message.score,
            combo: message.combo,
            maxCombo: message.maxCombo,
            judged: message.judged,
            accountable: message.accountable,
            joinPositionMs: message.joinPositionMs,
            seq: message.seq,
            gone: false,
            waiting: message.status === 'waiting',
        });
        const hits = decodeHits(message.hits);
        if (hits.length > 0) {
            this.hits.set(from, appendHits(this.hits.get(from) ?? [], hits, this.cfg.peerHitsKept));
            this._peerHits.set(new Map(this.hits));
        }
        if (inLobby) {
            if (arriving) this.lobbyChangedAtMs = this.clock.now();
            this.evaluateLobby();
        }
        this.publishRows();
    }

    /** Only `full`, only from our run's coordinator, means anything to us: we have no seat. */
    private onReject(runId: string, reason: RhythmRejection, from: string): void {
        // Any other reason: a peer that cannot play our run simply is not in it.
        const p = this.p;
        if (reason !== 'full' || !p || p.left || p.coordinator || p.run.runId !== runId) return;
        if (from !== p.authority.coordinatorId) return;
        if (!p.admitted) {
            // `takeSeat` is waiting for exactly this.
            p.refused = true;
            return;
        }
        // Taken as seated when the coordinator was slow; it was not.
        this.leaveRun();
    }

    private onLeave(runId: string, seq: number, from: string): void {
        this.hearMember(runId, from, false);
        if (runId === this.rowsRunId) {
            const row = this.rows.get(from);
            if (row && !isNextSequence(row.seq, seq)) return;
            if (row) {
                row.seq = seq;
                row.gone = true;
                if (row.status === 'ready' || row.status === 'playing') row.status = 'left';
                this.lobbyMembershipChanged();
                this.publishRows();
            }
        }
        const p = this.p;
        if (p && p.run.runId === runId && !p.left && p.authority.coordinatorId === from) this.handOff(from);
        else if (!p || p.run.runId !== runId) {
            const known = this.runs.get(runId);
            if (known?.authority.coordinatorId === from) this.runs.delete(runId);
        }
    }

    private onEnd(runId: string, authority: RhythmAuthority, from: string): void {
        if (this.ended.includes(runId)) return;
        const p = this.p && this.p.run.runId === runId ? this.p : null;
        const current = p?.authority ?? this.runs.get(runId)?.authority ?? null;
        if (!current) return;
        if (!endIsBinding(current, authority, from)) return;
        if (p?.lobby) {
            this.closeLobby(p);
            this.publish();
            return;
        }
        this.markEnded(runId);
        if (p) {
            // The run is over for the room; ours finishes on its own clock.
            p.ended = true;
            this.stopRunTimers();
            this._status.set('alone');
        }
        this.publish();
    }

    private onPeerJoin(peerId: string): void {
        const p = this.p;
        if (p?.coordinator && !p.left && !p.ended) this.broadcastState(peerId);
        else this.transport.send({ version: RHYTHM_VERSION, kind: 'hello' }, peerId);
    }

    private onPeerLeave(peerId: string): void {
        for (const members of this.heard.values()) members.delete(peerId);
        this.greeted.delete(peerId);
        this.proposals.delete(peerId);
        const row = this.rows.get(peerId);
        if (row && !row.gone) {
            row.gone = true;
            if (row.status === 'ready' || row.status === 'playing') row.status = 'left';
            this.lobbyMembershipChanged();
            this.publishRows();
        }
        const p = this.p;
        if (p && !p.left && !p.ended && p.authority.coordinatorId === peerId) this.handOff(peerId);
        for (const [runId, known] of this.runs) {
            if (known.authority.coordinatorId === peerId && runId !== p?.run.runId) this.runs.delete(runId);
        }
        this.checkWaiters();
        this.publishRoom();
    }

    /** The party room is gone: whatever we are playing finishes alone, on its own clock. */
    private onSessionLeave(): void {
        this.cancelEnter();
        if (this.p?.lobby) this.closeLobby(this.p);
        const p = this.p;
        if (p && !p.left) {
            p.ended = true;
            this.stopRunTimers();
            this._status.set('alone');
        }
        this.runs.clear();
        this.heard.clear();
        this.proposals.clear();
        this.greeted.clear();
        this.clearRows(p && !p.left ? p.run.runId : null);
        this.publish();
    }

    // ───────────────────────────────────────────── coordinator duties

    private broadcastState(target?: string): void {
        const p = this.p;
        if (!p || !p.coordinator || p.ended || !this.transport.active()) return;
        const timeBase: RhythmTimeBase = p.serverMinusMonoMs === null ? 'local' : 'server';
        if (p.lobby) {
            p.authority = { ...p.authority, stateSeq: p.authority.stateSeq + 1 };
            this.transport.send(
                {
                    version: RHYTHM_VERSION,
                    kind: 'state',
                    run: p.run,
                    authority: p.authority,
                    phase: 'lobby',
                    coordinatorTimeMs: 0,
                    songPositionMs: 0,
                    timeBase,
                    capacity: p.capacity,
                },
                target,
            );
            return;
        }
        if (!p.timeline) return;
        const anchor = anchorAt(p.timeline, this.clock.now());
        // Past the song's end there is nothing to join; the heartbeat ends it.
        if (anchor.songPositionMs > p.run.durationMs) return;
        p.authority = { ...p.authority, stateSeq: p.authority.stateSeq + 1 };
        this.transport.send(
            {
                version: RHYTHM_VERSION,
                kind: 'state',
                run: p.run,
                authority: p.authority,
                phase: anchor.songPositionMs < 0 ? 'count-in' : 'playing',
                coordinatorTimeMs: anchor.coordinatorTimeMs + (p.serverMinusMonoMs ?? 0),
                songPositionMs: anchor.songPositionMs,
                timeBase,
                capacity: p.capacity,
            },
            target,
        );
    }

    private scheduleHeartbeat(): void {
        this.clearTimer(this.heartbeat);
        const lobby = this.p?.lobby ?? false;
        this.heartbeat = this.clock.setTimeout(() => {
            this.heartbeat = null;
            const p = this.p;
            if (!p || !p.coordinator || p.left || p.ended) return;
            if (p.lobby) {
                if (this.clock.now() - this.lobbyChangedAtMs >= this.cfg.lobbyIdleMs) {
                    // Nobody came, nobody went, nobody started: the lobby is over.
                    this.sendEnd(p, 'cancelled');
                    this.closeLobby(p);
                    this.publish();
                    return;
                }
                this.broadcastState();
                this.scheduleHeartbeat();
                return;
            }
            if (!p.timeline) return;
            const position = songPositionAt(p.timeline, this.clock.now());
            if (position >= p.run.durationMs + this.cfg.runEndGraceMs) {
                this.sendEnd(p, 'completed');
                p.ended = true;
                this.stopRunTimers();
                this.publish();
                return;
            }
            this.broadcastState();
            this.scheduleHeartbeat();
        }, lobby ? this.cfg.lobbyHeartbeatMs : this.cfg.stateIntervalMs);
    }

    private sendEnd(p: Participation, reason: RhythmEndReason): void {
        if (this.transport.active()) {
            this.transport.send({ version: RHYTHM_VERSION, kind: 'end', runId: p.run.runId, authority: p.authority, reason });
        }
        this.markEnded(p.run.runId);
    }

    /**
     * The coordinator is gone. The survivors elect among the participants
     * still here; the winner keeps the run id and the timeline and publishes
     * the next generation. Everybody else keeps playing on the timeline they
     * already hold until the new coordinator's anchor arrives.
     */
    private handOff(departed: string): void {
        const p = this.p;
        if (!p || p.left || p.ended) return;
        // Nobody else knows of a joiner still asking for its seat: it cannot be elected.
        const candidates = p.admitted ? [this.transport.selfId] : [];
        const next = electHost([...candidates, ...this.activePeers(departed)]);
        p.heardAtMs = this.clock.now();
        if (next !== this.transport.selfId) return;
        // A lobby has no timeline to carry on: it carries on as a lobby.
        if (!p.timeline && !p.lobby) {
            // Mid-join with no clock yet: there is no timeline to carry on.
            this.leaveRun();
            return;
        }
        p.coordinator = true;
        p.authority = { coordinatorId: this.transport.selfId, generation: p.authority.generation + 1, stateSeq: 0 };
        p.anchor = null;
        p.pendingClock.clear();
        this.clearTimer(this.resample);
        this.resample = null;
        this._status.set(p.lobby ? 'lobby' : 'coordinating');
        this.broadcastState();
        this.scheduleHeartbeat();
        this.evaluateLobby();
        this.publish();
    }

    /** Dancers holding a seat in our run: us, and every live row still connected. */
    private seated(): number {
        return 1 + this.activePeers(null).length;
    }

    /** A lobby member came or went: the idle clock restarts, and the all-ready start is re-judged. */
    private lobbyMembershipChanged(): void {
        if (!this.p?.lobby) return;
        this.lobbyChangedAtMs = this.clock.now();
        this.evaluateLobby();
    }

    /**
     * The coordinator's all-ready start: every member ready (two or more)
     * schedules it `lobbyAllReadyDelayMs` out; anybody un-readying, or a
     * waiting member arriving, cancels it.
     */
    private evaluateLobby(): void {
        const p = this.p;
        const ready =
            p !== null &&
            p.lobby &&
            p.coordinator &&
            !p.left &&
            !p.ended &&
            lobbyAllReady([{ ready: p.status === 'ready' }, ...this.liveRows().map(row => ({ ready: !row.waiting }))]);
        if (!ready) {
            this.clearTimer(this.lobbyStartTimer);
            this.lobbyStartTimer = null;
            return;
        }
        if (this.lobbyStartTimer !== null) return;
        this.lobbyStartTimer = this.clock.setTimeout(() => {
            this.lobbyStartTimer = null;
            const now = this.p;
            if (now === p && now.lobby && now.coordinator && !now.left && !now.ended) this.startRun(now);
        }, this.cfg.lobbyAllReadyDelayMs);
    }

    /** Rows of peers still with us (not gone, still connected). */
    private liveRows(): Row[] {
        const connected = new Set(this.transport.peers());
        return [...this.rows.values()].filter(row => !row.gone && connected.has(row.peerId));
    }

    private dropWaitingRows(): void {
        for (const [peerId, row] of this.rows) if (row.waiting) this.rows.delete(peerId);
    }

    /** Peers with a live row in our run, still connected, other than `except`. */
    private activePeers(except: string | null): string[] {
        return this.liveRows()
            .filter(row => row.peerId !== except)
            .map(row => row.peerId);
    }

    // ───────────────────────────────────────────── clock sampling

    private sampleClock(count: number): void {
        for (let i = 0; i < count; i++) {
            const timer = this.clock.setTimeout(() => {
                this.clockTimers.delete(timer);
                const p = this.p;
                if (!p || p.coordinator || p.left || p.ended || this.direct(p)) return;
                const requestId = this.clock.id();
                p.pendingClock.set(requestId, this.clock.now());
                this.transport.send(
                    { version: RHYTHM_VERSION, kind: 'clock-request', runId: p.run.runId, requestId },
                    p.authority.coordinatorId,
                );
            }, i * this.cfg.clockSampleSpacingMs);
            this.clockTimers.add(timer);
        }
    }

    private scheduleResample(): void {
        this.clearTimer(this.resample);
        this.resample = this.clock.setTimeout(() => {
            this.resample = null;
            const p = this.p;
            if (!p || p.coordinator || p.left || p.ended || this.direct(p)) return;
            // Requests nobody answered are not coming back.
            p.pendingClock.clear();
            this.sampleClock(1);
            this.scheduleResample();
        }, this.resampleMs());
    }

    /**
     * How long until our next re-sample: `clockResampleMs`, stretched so the
     * whole run's followers ask the coordinator for at most
     * `coordinatorClockRepliesPerSec` replies between them.
     */
    private resampleMs(): number {
        const followers = this.activePeers(null).length;
        return Math.max(this.cfg.clockResampleMs, (followers * 1_000) / this.cfg.coordinatorClockRepliesPerSec);
    }

    private usableSamples(p: Participation): number {
        return (
            estimateClock(p.samples, {
                nowMs: this.clock.now(),
                maxRttMs: this.cfg.clockMaxRttMs,
                maxAgeMs: this.cfg.clockSampleMaxAgeMs,
                bestFraction: 1,
            })?.samples ?? 0
        );
    }

    /**
     * The coordinator's anchor is in server time and so is our frozen offset:
     * it maps straight onto our clock, and clock samples are not needed.
     */
    private direct(p: Participation): boolean {
        return p.anchorBase === 'server' && p.serverMinusMonoMs !== null;
    }

    /** Our run clock: the frozen server time when we have it, our monotonic clock otherwise. */
    private runNow(p: Participation): number {
        return this.clock.now() + (p.serverMinusMonoMs ?? 0);
    }

    /** Re-project the coordinator's anchor through the frozen server offset, or the current estimate. */
    private refreshTimeline(p: Participation): void {
        if (p.coordinator || !p.anchor) return;
        if (p.serverMinusMonoMs !== null && p.anchorBase === 'server') {
            p.offsetMs = p.serverMinusMonoMs;
            p.timeline = timelineFromAnchor(p.anchor, p.serverMinusMonoMs);
            return;
        }
        const estimate = estimateClock(p.samples, {
            nowMs: this.clock.now(),
            maxRttMs: this.cfg.clockMaxRttMs,
            maxAgeMs: this.cfg.clockSampleMaxAgeMs,
            bestFraction: this.cfg.clockBestFraction,
        });
        if (!estimate) return;
        p.offsetMs = estimate.offsetMs;
        p.timeline = timelineFromAnchor(p.anchor, estimate.offsetMs);
    }

    // ───────────────────────────────────────────── scoreboard out

    private flushProgressSoon(): void {
        if (this.progressTimer !== null) return;
        const p = this.p;
        if (!p) return;
        const wait = Math.max(0, p.lastSentAtMs + this.cfg.scoreIntervalMs - this.clock.now());
        this.progressTimer = this.clock.setTimeout(() => {
            this.progressTimer = null;
            if (this.p?.dirty) this.sendProgress(false);
        }, wait);
    }

    private sendProgress(force: boolean, target?: string): void {
        const p = this.p;
        if (!p || p.left) return;
        if (!force && !p.dirty) return;
        if (target === undefined) {
            p.dirty = false;
            p.lastSentAtMs = this.clock.now();
        }
        if (!this.transport.active() || p.ended) return;
        p.seq++;
        // The hits go to everybody once; a reply to one peer carries none.
        let hits: string | undefined;
        if (target === undefined) {
            hits = encodeHits(p.hits, RHYTHM_LIMITS.hitsChars);
            p.hits = [];
        }
        this.transport.send({
            version: RHYTHM_VERSION,
            kind: 'participant',
            runId: p.run.runId,
            seq: p.seq,
            joinPositionMs: clampJoin(p.joinPositionMs ?? this.songPositionMs() ?? 0, p.run.durationMs),
            status: p.status,
            ...p.progress,
            ...(hits !== undefined && { hits }),
        }, target);
    }

    // ───────────────────────────────────────────── bookkeeping

    private scheduleWatchdog(): void {
        this.clearTimer(this.watchdog);
        this.watchdog = this.clock.setTimeout(() => {
            this.watchdog = null;
            if (!this.detach) return;
            const now = this.clock.now();
            for (const [runId, known] of this.runs) {
                if (now - known.heardAtMs > this.cfg.runStaleMs && runId !== this.p?.run.runId) this.runs.delete(runId);
            }
            for (const [peerId, entry] of this.proposals) {
                if (now - entry.heardAtMs > this.cfg.runStaleMs) this.proposals.delete(peerId);
            }
            // Members of a run nobody advertises any more count for nothing.
            for (const runId of this.heard.keys()) {
                if (!this.runs.has(runId) && runId !== this.p?.run.runId) this.heard.delete(runId);
            }
            const p = this.p;
            // A coordinator that went silent without leaving (a frozen tab)
            // is treated as gone; if it wakes it will find a newer generation.
            if (p && !p.coordinator && !p.left && !p.ended && now - p.heardAtMs > this.cfg.runStaleMs) {
                this.handOff(p.authority.coordinatorId);
            }
            this.publishRoom();
            this.scheduleWatchdog();
        }, this.cfg.stateIntervalMs);
    }

    private stopRunTimers(): void {
        this.clearTimer(this.heartbeat);
        this.heartbeat = null;
        this.clearTimer(this.lobbyStartTimer);
        this.lobbyStartTimer = null;
        this.clearTimer(this.resample);
        this.resample = null;
        this.clearTimer(this.progressTimer);
        this.progressTimer = null;
        for (const timer of this.clockTimers) this.clock.clearTimeout(timer);
        this.clockTimers.clear();
    }

    private clearTimer(handle: unknown): void {
        if (handle !== null) this.clock.clearTimeout(handle);
    }

    private markEnded(runId: string): void {
        if (!this.ended.includes(runId)) this.ended.push(runId);
        if (this.ended.length > ENDED_KEPT) this.ended.shift();
        this.runs.delete(runId);
        this.heard.delete(runId);
    }

    private waitFor(test: () => boolean, ms: number): Promise<boolean> {
        if (test()) return Promise.resolve(true);
        return new Promise<boolean>(resolve => {
            const waiter: Waiter = { test, resolve, timer: null };
            waiter.timer = this.clock.setTimeout(() => this.finishWaiter(waiter, test()), ms);
            this.waiters.add(waiter);
        });
    }

    private checkWaiters(): void {
        for (const waiter of [...this.waiters]) if (waiter.test()) this.finishWaiter(waiter, true);
    }

    private finishWaiter(waiter: Waiter, ok: boolean): void {
        if (!this.waiters.delete(waiter)) return;
        this.clock.clearTimeout(waiter.timer);
        waiter.resolve(ok);
    }

    private clearRows(runId: string | null): void {
        this.rows.clear();
        this.rowsRunId = runId;
        if (this.hits.size > 0) {
            this.hits.clear();
            this._peerHits.set(new Map());
        }
        this.publishRows();
    }

    private publish(): void {
        // A lobby is not a run yet: it has its own signal.
        const p = this.p?.lobby ? null : this.p;
        const run = p?.run ?? this.lastRun;
        if (!run || (!p && run.runId !== this.rowsRunId)) {
            this._activeRun.set(null);
        } else {
            const known = this.runs.get(run.runId);
            const authority = p?.authority ?? known?.authority ?? null;
            this._activeRun.set({
                runId: run.runId,
                chartId: run.chartId,
                durationMs: run.durationMs,
                coordinatorId: authority?.coordinatorId ?? '',
                generation: authority?.generation ?? 0,
                role: !p ? 'left' : p.ended ? 'alone' : p.coordinator ? 'coordinator' : 'participant',
                joinPositionMs: p?.joinPositionMs ?? null,
                ended: p ? p.ended : this.ended.includes(run.runId),
            });
        }
        this.publishRows();
        this.publishRoom();
    }

    private publishRows(): void {
        this.publishLobby();
        const out: RhythmParticipantRow[] = [];
        const p = this.p;
        // A lobby's members are `lobby`'s, not a scoreboard.
        if (p?.lobby) {
            if (this._rows().length > 0) this._rows.set(out);
            return;
        }
        if (p && p.run.runId === this.rowsRunId) {
            out.push({
                peerId: this.transport.selfId,
                self: true,
                name: null,
                status: p.status === 'waiting' ? 'ready' : p.status,
                ...p.progress,
                joinPositionMs: p.joinPositionMs ?? 0,
            });
        }
        for (const row of this.rows.values()) {
            const { seq: _seq, gone: _gone, waiting: _waiting, ...visible } = row;
            out.push(visible);
        }
        this._rows.set(out);
    }

    private publishLobby(): void {
        const lobby = this.lobbyRun;
        if (!lobby) {
            if (this._lobby() !== null) this._lobby.set(null);
            return;
        }
        const p = this.p && this.p.run.runId === lobby.run.runId && !this.p.left ? this.p : null;
        const host = p?.authority.coordinatorId ?? this.runs.get(lobby.run.runId)?.authority.coordinatorId ?? null;
        const members: RhythmLobbyMember[] = [];
        if (lobby.state !== 'cancelled') {
            if (p) {
                const selfId = this.transport.selfId;
                members.push({ peerId: selfId, name: null, ready: p.status !== 'waiting', self: true, host: host === selfId });
            }
            if (this.rowsRunId === lobby.run.runId) {
                for (const row of this.rows.values()) {
                    if (row.gone) continue;
                    members.push({
                        peerId: row.peerId,
                        name: row.name,
                        ready: !row.waiting,
                        self: false,
                        host: host === row.peerId,
                    });
                }
            }
        }
        this._lobby.set({
            runId: lobby.run.runId,
            chartId: lobby.run.chartId,
            state: lobby.state,
            members,
            capacity: p?.capacity ?? lobby.capacity,
            startAtMs: p && !p.lobby && p.timeline ? p.timeline.localZeroMs : null,
            playing: lobby.playing && p !== null,
        });
    }

    /** `from` is (or is no longer) a lobby member of `runId`, for `roomRun`'s count. */
    private hearMember(runId: string, from: string, member: boolean): void {
        let members = this.heard.get(runId);
        if (!member) {
            members?.delete(from);
            return;
        }
        if (!members) this.heard.set(runId, (members = new Set()));
        members.add(from);
    }

    /** The run the room advertises: `selectRun`'s, as the floor shows it. */
    private publishRoom(): void {
        const known = this.detach ? this.selectRun() : null;
        if (!known) {
            this._roomRun.set(null);
            return;
        }
        const hostId = known.authority.coordinatorId;
        const lobby = known.phase === 'lobby';
        let members = 0;
        if (lobby) {
            members = 1;
            for (const peerId of this.heard.get(known.run.runId) ?? []) if (peerId !== hostId) members++;
            // Our own seat, when we hold one, is heard by nobody but the others.
            const p = this.p;
            if (p && !p.left && p.run.runId === known.run.runId && hostId !== this.transport.selfId) members++;
        }
        this._roomRun.set({
            runId: known.run.runId,
            chartId: known.run.chartId,
            phase: lobby ? 'lobby' : 'playing',
            hostId,
            hostName: this.transport.displayName(hostId),
            members: Math.min(members, known.capacity),
            capacity: known.capacity,
        });
    }
}

function sameRoomRun(a: RhythmRoomRun | null, b: RhythmRoomRun | null): boolean {
    if (a === null || b === null) return a === b;
    return (
        a.runId === b.runId &&
        a.chartId === b.chartId &&
        a.phase === b.phase &&
        a.hostId === b.hostId &&
        a.hostName === b.hostName &&
        a.members === b.members &&
        a.capacity === b.capacity
    );
}

function sameRun(a: RhythmRunIdentity, b: RhythmRunIdentity): boolean {
    return (
        a.runId === b.runId &&
        a.chartId === b.chartId &&
        a.gameplayFingerprint === b.gameplayFingerprint &&
        a.rulesVersion === b.rulesVersion &&
        a.durationMs === b.durationMs
    );
}

function sameProgress(a: RhythmProgress, b: RhythmProgress): boolean {
    return (
        a.score === b.score &&
        a.combo === b.combo &&
        a.maxCombo === b.maxCombo &&
        a.judged === b.judged &&
        a.accountable === b.accountable
    );
}

/** The wire bounds a join position to [-count-in, duration]; ours always fits. */
function clampJoin(positionMs: number, durationMs: number): number {
    return Math.max(-BALANCE.stadiumSync.countInMs, Math.min(durationMs, Math.round(positionMs)));
}

/** In the song (counting in or playing), as opposed to a lobby seat or a finished run. */
function dancing(status: Participation['status']): boolean {
    return status === 'ready' || status === 'playing';
}
