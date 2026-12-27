import { BALANCE } from '../../../shared/config/balance.config';
import type { KitchenChefSeat, KitchenSetup, KitchenState } from '../lib/kitchen/kitchen-machine';
import { initKitchen, kitchenHash, stepKitchen } from '../lib/kitchen/kitchen-machine';
import type {
    CkFramePayload,
    CkSnapPayload,
    KitchenDir,
    KitchenHostInput,
    KitchenIntent,
    TickInput,
} from '../lib/kitchen/kitchen-protocol';
import { SUPERSEDED_INTENT_KINDS, isHostInput, kitchenRunId } from '../lib/kitchen/kitchen-protocol';
import { KitchenRunner } from '../lib/kitchen/kitchen-runner';
import type { AheadBook, SeenBook } from '../../multiplayer/lib/intent-seen';
import { record } from '../../multiplayer/lib/intent-seen';
import type { Outbox, OutboxTiming } from '../../multiplayer/lib/intent-outbox';
import {
    allocate,
    createOutbox,
    dueAt,
    giveUpAt,
    reanchorOutbox,
    retireThrough,
    supersede,
} from '../../multiplayer/lib/intent-outbox';
import { electHost } from '../../multiplayer/lib/host-election';
import { moveKey } from '../../../shared/lib/minigames/minigame-def';
import type { KitchenMessage, KitchenTransport } from './kitchen-transport';

/**
 * The café's multiplayer session (doc 45 §3.2–§3.6) — everything between the
 * pure machine and the wire, with the clock and the transport injected so a
 * spec can run three of them in one lossy fake room
 * (`src/testing/restaurant-sync.spec.ts`). `RestaurantSessionService` is the
 * Angular face: it owns one of these, the animation-frame loop and the tab's
 * visibility.
 *
 * **Every client holds the whole authoritative state.** The host turns wall
 * time into ticks (`KitchenRunner`), stamps the intents that arrived since
 * the last tick onto the tick it is closing, steps the machine and
 * broadcasts one `ckFrame` — every tick, even empty. Everyone else applies
 * frames strictly in `s` order through the same `stepKitchen`, so they sit
 * half an RTT behind the host with the same state. Customers therefore cost
 * nothing on the wire.
 *
 * **Reliability is doc 39's, on this channel only** (§3.4): each chef numbers
 * its intents; the host applies a chef's seq only when it is the next one
 * (`intent-seen.ts`), buffering a few ahead; the ack is `KitchenState.seen`,
 * which every client reads straight out of the state it reduced, so the ack
 * rides the reliable ordered channel and migrates with the state; the sender
 * resends on one 150 ms timer (`intent-outbox.ts`).
 *
 * **Gaps and doubts cost a request, never a guess**: a frame-seq gap asks the
 * host for history (`ckHistReq`), a journal too short or a hash mismatch asks
 * for a snapshot (`ckSnapReq`), and a keyframe every 10 s is defence in depth.
 *
 * **Hosts come and go** (§3.6): the lowest seated chef still here hosts; a
 * departed host is replaced by the next-lowest, who continues from its own
 * state and says so (`hostChanged`) in its first frame; a hidden host tab
 * hands off in a frame of its own. A client that had run AHEAD of the new
 * host (frames the old host sent it but not the new one) resyncs from the
 * new host's snapshot, and re-queues any own intent those lost frames acked.
 *
 * **Own chef is predicted** (§3.5): drawn from the authoritative position
 * replayed forward over the ticks this client's movement has not yet been
 * acked for. Everything else renders from the last two applied ticks.
 * Interactions are never predicted.
 */

const R = BALANCE.restaurant;

/** How long `KitchenSession` waits before repeating a history or snapshot request. */
const HIST_RETRY_MS = 250;
const SNAP_RETRY_MS = 600;
/** Nothing applied for this long mid-service → ask the host again. */
const STALL_MS = 1000;
/** Parse caps a frame at 64 inputs; the rest wait for the next tick. */
const MAX_FRAME_INPUTS = 60;
/** Own intents remembered for re-queueing after a snapshot rolled an ack back. */
const SENT_LOG = 64;
/** Local ticks of own movement remembered for prediction. */
const DIR_HISTORY = 64;
/** Prediction never replays more than this (1 s): past it, the link is the problem. */
const MAX_LEAD = 20;
/** Reconciliation (§3.5): under a cell, smooth over this long; beyond, snap. */
const SMOOTH_MS = 100;
/** Round trips remembered for the sync chip's median. */
const RTT_SAMPLES = 16;

/**
 * Does time still pass in this state — is the host framing it? Everything
 * but a finished service: a one-day `ended` and a run's `over` are final,
 * but a RUN's `ended` is only the day's results, and the host's `next`
 * (doc 45 §16.6) has to reach every chef through a frame like any input.
 * So frames keep flowing there (the machine holds the state still: no tick
 * passes and no chef input lands), which is also what keeps a guest's gap
 * and stall detection honest while everyone reads their results.
 */
export function framesFlow(state: KitchenState): boolean {
    if (state.phase === 'over') return false;
    return state.phase !== 'ended' || state.run !== undefined;
}

/**
 * Who sits when the doors next open (§3.6, §13.3): the seated chefs still
 * here, in their seats' order, then the peers watching the run for a seat —
 * lowest id first, the rule every election here uses — up to `max`. A chef
 * who left is not re-seated, so the next day is not scaled for a body that
 * will never move.
 */
export function nextRoster(
    chefs: readonly string[],
    present: readonly string[],
    gone: ReadonlySet<string>,
    max: number,
): string[] {
    const kept = chefs.filter(peer => !gone.has(peer));
    const waiting = present.filter(peer => !chefs.includes(peer) && !gone.has(peer)).sort();
    return [...kept, ...waiting].slice(0, max);
}

export interface KitchenSessionOptions {
    transport: KitchenTransport;
    /** `performance.now()` in the app; a counter in a spec. */
    clock: () => number;
    /**
     * The lobby's start (§3.8). Absent for a LATE JOINER, who knows only the
     * `runId` and waits for a snapshot (and spectates).
     */
    setup?: KitchenSetup;
    /** Required when `setup` is absent. */
    runId?: string;
    /** Who hosts at tick 0 — the table host. Defaults to the lowest seated chef. */
    hostId?: string;
    /** Diagnostic sink (`mplog` in the app). */
    log?: (tag: string, ...args: unknown[]) => void;
}

export interface KitchenSessionStats {
    run: string;
    phase: KitchenState['phase'] | null;
    tick: number;
    frameSeq: number;
    hash: number | null;
    desyncs: number;
    isHost: boolean;
    hostId: string;
    /** This client's chef index, or -1 while spectating. */
    me: number;
    /** Own intents not yet acked. */
    pending: number;
    /** An intent was given up on, or a resync is in flight — the sync chip (doc 39 §2.12). */
    syncTrouble: boolean;
    /** Estimated ticks between pressing and seeing it applied. */
    lead: number;
    /** Solo only: the runner is paused. */
    paused: boolean;
    /** A room of one (§12): the loopback, or a party nobody else is cooking in. */
    solo: boolean;
    /**
     * Median wall-clock ms from submitting one of our intents to the frame
     * that acked it (the sync chip's number), over the last few — null
     * until one has come back.
     */
    rttMs: number | null;
}

export interface KitchenInterpolation {
    prev: KitchenState;
    cur: KitchenState;
    /** 0…1 through the tick after `cur`: draw `prev → cur` at this fraction. */
    alpha: number;
}

interface SentRecord {
    seq: number;
    intent: KitchenIntent;
    kind?: string;
}

export class KitchenSession {
    readonly run: string;
    private readonly transport: KitchenTransport;
    private readonly clock: () => number;
    private readonly log: (tag: string, ...args: unknown[]) => void;
    private readonly unsubs: (() => void)[] = [];
    private readonly timing: OutboxTiming = {
        intervalMs: R.outboxIntervalMs,
        maxTries: R.outboxMaxTries,
    };

    // ─── replicated ───
    private state: KitchenState | null = null;
    private prev: KitchenState | null = null;
    private appliedAt = 0;
    private frameSeq = 0;
    private journal: CkFramePayload[] = [];
    private readonly buffered = new Map<number, CkFramePayload>();
    private hostId = '';
    private readonly departed = new Set<string>();
    /** Peers who handed the host off; they host again only if nobody else can. */
    private readonly yielded = new Set<string>();
    /** Peers who said hello — spectators included, for the last-resort election. */
    private readonly present = new Set<string>();
    /** Peers whose hello said their machine reads `mv.r` (`CkHelloPayload.sp`): a sprint. */
    private readonly sprinters = new Set<string>();
    private awaitingSnap = false;
    private lastSnapReqAt = -Infinity;
    private lastHistReqAt = -Infinity;
    private lastProgressAt = 0;
    private desyncs = 0;
    private syncTrouble = false;
    private started = false;
    private disposed = false;

    // ─── host only ───
    private runner: KitchenRunner | null = null;
    private seenBook: SeenBook = {};
    private aheadBook: AheadBook = {};
    private readonly aheadIntents = new Map<string, KitchenIntent>();
    private inbox: TickInput[] = [];
    private hostInputs: KitchenHostInput[] = [];
    private announceHost = false;
    /** Chef index → when their peer went (the 15 s grace, §3.6). */
    private readonly absentSince = new Map<number, number>();
    private readonly released = new Set<number>();
    private hidden = false;
    private soloPaused = false;

    // ─── own chef ───
    private outbox: Outbox<KitchenIntent> = createOutbox();
    private sentLog: SentRecord[] = [];
    private myDir: KitchenDir = 0;
    /** The held walk is a sprint (`mv.r`), as far as this room allows one (`sprintRoom`). */
    private myRun = false;
    private lastSentDir: KitchenDir = 0;
    private lastSentRun = false;
    /** The facing that last went out beside `lastSentDir` (`mv.f`), when it was not the direction itself. */
    private lastSentFace: KitchenDir | undefined;
    private readonly localRunner: KitchenRunner;
    private localTick = 0;
    private readonly dirHistory: KitchenDir[] = new Array(DIR_HISTORY).fill(0);
    /** Beside `dirHistory`: whether that tick's walk was a sprint. */
    private readonly runHistory: boolean[] = new Array(DIR_HISTORY).fill(false);
    private readonly sentAtTick = new Map<number, number>();
    private leadSamples: number[] = [];
    /** Own seq → wall clock it was submitted at, for `rttMs`. */
    private readonly sentAtMs = new Map<number, number>();
    private rttSamples: number[] = [];
    private predicted: { key: string; x: number; y: number } | null = null;
    private correction = { dx: 0, dy: 0, at: -Infinity };

    /** A frame, snapshot or migration changed the state (the view redraws from `interpolation`). */
    onApplied?: (state: KitchenState) => void;
    onHostChanged?: (hostId: string) => void;
    onDesync?: (tick: number) => void;

    constructor(options: KitchenSessionOptions) {
        this.transport = options.transport;
        this.clock = options.clock;
        this.log = options.log ?? (() => undefined);
        if (options.setup) {
            this.state = initKitchen(options.setup);
            this.prev = this.state;
            this.run = kitchenRunId(options.setup.seed);
            this.hostId = options.hostId ?? electHost(options.setup.chefs.map(chef => chef.peer));
        } else {
            if (!options.runId) throw new Error('KitchenSession: a late joiner needs a runId');
            this.run = options.runId;
            this.hostId = options.hostId ?? '';
        }
        this.localRunner = new KitchenRunner(this.clock, { speed: this.speed() });
    }

    get selfId(): string {
        return this.transport.selfId;
    }

    get isHost(): boolean {
        return this.hostId === this.selfId && this.state !== null;
    }

    /** The seq of the last frame applied — one per frame, the same on every client. */
    get appliedSeq(): number {
        return this.frameSeq;
    }

    /** The host's peer id as this client knows it ('' while a late joiner waits). */
    get hostPeer(): string {
        return this.hostId;
    }

    /** This client's chef index, -1 while spectating. */
    get me(): number {
        return this.state ? this.state.chefs.findIndex(chef => chef.peer === this.selfId) : -1;
    }

    /**
     * *Open the doors*' roster (§3.6, §13.3): the chefs still here, then
     * whoever is watching this run and waiting for a seat — so a spectator
     * walks into the next day's kitchen, and a chef who left does not stand
     * in it. `seatOf` names a watcher's leader.
     */
    openRoster(seatOf: (peer: string) => KitchenChefSeat): KitchenChefSeat[] {
        const chefs = this.state?.chefs ?? [];
        return nextRoster(
            chefs.map(chef => chef.peer),
            [...this.present],
            this.departed,
            R.maxChefs,
        ).map(peer => {
            const chef = chefs.find(seated => seated.peer === peer);
            return chef ? { peer, species: chef.species } : seatOf(peer);
        });
    }

    /** Own intents not yet acked (cheap; `stats()` hashes the state). */
    get pending(): number {
        return this.outbox.entries.length;
    }

    /** Own PRESSES not yet acked — everything but movement, which is superseded. */
    get pendingPresses(): number {
        return this.outbox.entries.filter(entry => entry.payload.kind !== 'mv').length;
    }

    /**
     * The heading our newest unacked `mv` carries — what the host has yet to
     * apply — or null when every `mv` is acked. Superseding rewrites every
     * older unacked `mv` to the newest, so the newest speaks for them all.
     */
    get pendingMove(): KitchenDir | null {
        for (let i = this.outbox.entries.length - 1; i >= 0; i--) {
            const payload = this.outbox.entries[i].payload;
            if (payload.kind === 'mv') return payload.d;
        }
        return null;
    }

    /** The last applied authoritative state (null until a late joiner's snapshot lands). */
    current(): KitchenState | null {
        return this.state;
    }

    // ─── lifecycle ───

    start(): void {
        if (this.started) return;
        this.started = true;
        const now = this.clock();
        this.lastProgressAt = now;
        this.present.add(this.selfId);
        this.unsubs.push(this.transport.onMessage((message, from) => this.receive(message, from)));
        this.unsubs.push(this.transport.onPeerLeave(peer => this.depart(peer)));
        this.unsubs.push(
            this.transport.onPeerJoin(peer =>
                this.transport.send({ a: 'ckHello', p: { run: this.run, s: this.frameSeq, q: this.outbox.seq, sp: 1 } }, peer),
            ),
        );
        this.localRunner.start();
        this.transport.send({ a: 'ckHello', p: { run: this.run, s: this.frameSeq, q: this.outbox.seq, sp: 1 } });
        if (!this.state) this.requestSnapshot(true);
        else if (this.hostId === this.selfId) this.becomeHost(false);
    }

    /** Leaving the room: say so (the host parks us at once), and stop. */
    dispose(): void {
        if (this.disposed) return;
        this.disposed = true;
        if (this.started) this.transport.send({ a: 'ckBye', p: { run: this.run } });
        for (const off of this.unsubs.splice(0)) off();
        this.runner = null;
    }

    /**
     * One animation frame. The host steps as many ticks as the runner says
     * are due and frames each; every client resends what is due, notices
     * stalls, and advances its local tick count for prediction.
     */
    tick(): void {
        if (!this.started || this.disposed) return;
        const now = this.clock();
        const local = this.localRunner.due();
        for (let i = 0; i < local; i++) {
            this.localTick += 1;
            this.dirHistory[this.localTick % DIR_HISTORY] = this.myDir;
            this.runHistory[this.localTick % DIR_HISTORY] = this.myRun;
        }

        if (this.isHost && this.runner) {
            this.sweepAbsent(now);
            const due = this.runner.due();
            for (let i = 0; i < due && this.isHost && this.state && framesFlow(this.state); i++) {
                this.closeTick();
            }
        } else if (this.state && framesFlow(this.state)) {
            if (this.awaitingSnap && now - this.lastSnapReqAt >= SNAP_RETRY_MS) {
                this.requestSnapshot(true);
            } else if (!this.awaitingSnap && now - this.lastProgressAt >= STALL_MS) {
                if (this.buffered.size > 0) this.requestHistory(true);
                this.requestSnapshot(false);
            }
        } else if (!this.state && now - this.lastSnapReqAt >= SNAP_RETRY_MS) {
            this.requestSnapshot(true);
        }

        this.flushOutbox(now);
    }

    /**
     * The tab went hidden (§3.2). A party host hands off to the next-lowest
     * chef in a frame of its own and stops; solo pauses instead. A chef who
     * is not the host hides freely and catches up from the journal.
     */
    setHidden(hidden: boolean): void {
        this.hidden = hidden;
        if (!this.isHost || !this.runner) return;
        if (!hidden) {
            if (!this.soloPaused) this.runner.resume();
            return;
        }
        const to = this.handoffTarget();
        if (!to) {
            this.runner.pause();
            return;
        }
        this.log('ck:handoff', to);
        this.hostInputs.push({ kind: 'handoff', to });
        this.closeTick();
    }

    /** Solo pause (§12): a runner flag, never a machine field. A party cannot pause. */
    setPaused(paused: boolean): void {
        if (!this.isHost || !this.runner) return;
        // Pausing needs a room of one; ending a pause never does, or a chef
        // who joined during it would wait on a kitchen that cannot restart.
        if (paused ? !this.isSolo() : !this.soloPaused) return;
        this.soloPaused = paused;
        if (paused) this.runner.pause();
        else if (!this.hidden) this.runner.resume();
    }

    // ─── own input ───

    /**
     * The held direction, every frame, and the way the chef faces while
     * walking it (`face`, the move filter's `steerFacing`; it rides as `mv.f`
     * only when it is not `d`). Only a CHANGE goes on the wire (`mv` is
     * superseded), but every local tick remembers the direction for
     * prediction.
     */
    move(d: KitchenDir, face: KitchenDir = d, sprint = false): void {
        this.myDir = d;
        // A stop is never a sprint, and nor is a walk in a room with an older build in it.
        const run = sprint && d !== 0 && this.sprintRoom();
        this.myRun = run;
        // A stop carries the facing too: it supersedes a turn sent in the same tick.
        const f = face !== 0 && face !== d ? face : undefined;
        if (d === this.lastSentDir && f === this.lastSentFace && run === this.lastSentRun) return;
        const pos = this.ownChef();
        const x = Math.max(0, Math.round(pos?.x ?? 0));
        const y = Math.max(0, Math.round(pos?.y ?? 0));
        const intent: KitchenIntent & { kind: 'mv' } = { kind: 'mv', d, x, y };
        if (f !== undefined) intent.f = f;
        if (run) intent.r = 1;
        this.submit(intent);
    }

    /**
     * May a walk in this room be a sprint? Only when every client here said
     * its machine reads `mv.r` (`CkHelloPayload.sp`): an older build drops
     * the field and would walk the chef every other client sprints. Solo is
     * a room of one, and always may. The host holds frames to the same rule
     * (`closeTick`), so a press sent before an older hello arrived is a walk.
     */
    sprintRoom(): boolean {
        for (const peer of this.present) if (peer !== this.selfId && !this.sprinters.has(peer)) return false;
        return true;
    }

    interact(c: number): void {
        this.submit({ kind: 'ia', c });
    }

    work(on: 0 | 1, c: number): void {
        this.submit({ kind: 'wk', on, c });
    }

    /**
     * One HOST input (doc 45 §16.6) — the planning panel's `buy`, `layout`,
     * `menu`, `radio`, `open`, `retire`. Only the host frames, so anywhere else
     * it is refused (false); on the host it rides the next tick it closes, and
     * every client applies it on that same tick.
     */
    host(input: KitchenHostInput): boolean {
        if (!this.isHost || this.disposed) return false;
        // A Zosma café guest the next frame already carries is not queued twice
        // (doc 75 §3.5): the café's driver offers what it sees on every step.
        if (input.kind === 'guest' || input.kind === 'guestGone') {
            const same = input.kind;
            const o = input.o;
            if (this.hostInputs.some(queued => queued.kind === same && queued.o === o)) return true;
        }
        this.hostInputs.push(input);
        return true;
    }

    /** Any intent, as if pressed (`__pmdTestApi.restaurantIntent`, the bots). */
    submit(intent: KitchenIntent): void {
        if (!this.state || this.disposed) return;
        const me = this.me;
        if (me < 0) return;
        const now = this.clock();
        // Only `mv` and `wk` are superseded; an `ia` or an `st` stroke is
        // counted, so every one is delivered (kitchen-protocol.ts).
        const kind = SUPERSEDED_INTENT_KINDS.includes(intent.kind) ? intent.kind : undefined;
        if (kind) this.outbox = supersede(this.outbox, kind, intent);
        const { box, entry } = allocate(this.outbox, intent, now, kind);
        this.outbox = box;
        this.sentLog.push({ seq: entry.seq, intent, kind });
        if (this.sentLog.length > SENT_LOG) this.sentLog.splice(0, this.sentLog.length - SENT_LOG);
        if (intent.kind === 'mv') {
            this.sentAtTick.set(entry.seq, this.localTick);
            this.lastSentDir = intent.d;
            this.lastSentFace = intent.f;
            this.lastSentRun = intent.r === 1;
            // A press that is not the scene's own (a bot, the test API) is
            // still where our chef is heading: predict from it.
            this.myDir = intent.d;
            this.myRun = intent.r === 1 && this.sprintRoom();
        }
        this.sentAtMs.set(entry.seq, now);
        if (this.sentAtMs.size > SENT_LOG) this.sentAtMs.delete(this.sentAtMs.keys().next().value!);
        if (this.isHost) this.receiveIntent(me, entry.seq, intent);
        else if (this.hostId) {
            this.transport.send({ a: 'ckIntent', p: { run: this.run, from: me, seq: entry.seq, i: intent } }, this.hostId);
        }
    }

    // ─── the view ───

    /** The last two applied ticks and how far through the next one we are (§3.5). */
    interpolation(): KitchenInterpolation | null {
        if (!this.state || !this.prev) return null;
        const tickMs = this.localRunner.tickMs;
        const alpha = Math.max(0, Math.min(1, (this.clock() - this.appliedAt) / tickMs));
        return { prev: this.prev, cur: this.state, alpha };
    }

    /**
     * Own chef's position to DRAW (§3.5): authoritative position at the last
     * applied tick, replayed over the ticks our movement is not yet acked
     * for, plus a correction that decays over 100 ms when a frame moved the
     * answer by less than a cell (beyond a cell it snaps).
     */
    ownChef(): { x: number; y: number } | null {
        const predicted = this.predictedOwnChef();
        return predicted ? this.withCorrection(predicted, this.clock()) : null;
    }

    /**
     * Where our chef WILL stand once every move we sent has landed: the
     * authoritative position replayed over the unacked ticks (§3.5), with
     * none of the draw's smoothing. A click walk steers off this
     * (`kitchen-click.ts`): `ownChef`'s correction re-bases on every frame,
     * and in steady motion it held the position back and stalled it, so a
     * walk along open floor read as stuck (e2e, 2026-11-26).
     */
    predictedOwnChef(): { x: number; y: number } | null {
        const me = this.me;
        if (!this.state || me < 0) return null;
        const lead = this.lead();
        const key = `${this.frameSeq}:${this.localTick}:${lead}`;
        if (this.predicted?.key !== key) {
            const next = this.predict(me, lead);
            const now = this.clock();
            if (this.predicted) {
                const shown = this.withCorrection(this.predicted, now);
                const dx = shown.x - next.x;
                const dy = shown.y - next.y;
                // A difference the local motion explains is not an error:
                // only a frame (a new authoritative answer) reconciles.
                const frameMoved = !this.predicted.key.startsWith(`${this.frameSeq}:`);
                if (frameMoved && Math.max(Math.abs(dx), Math.abs(dy)) < R.cellUnits) {
                    this.correction = { dx, dy, at: now };
                } else if (frameMoved) {
                    this.correction = { dx: 0, dy: 0, at: -Infinity };
                }
            }
            this.predicted = { key, ...next };
        }
        return { x: this.predicted.x, y: this.predicted.y };
    }

    stats(): KitchenSessionStats {
        return {
            run: this.run,
            phase: this.state?.phase ?? null,
            tick: this.state?.tick ?? 0,
            frameSeq: this.frameSeq,
            hash: this.state ? kitchenHash(this.state) : null,
            desyncs: this.desyncs,
            isHost: this.isHost,
            hostId: this.hostId,
            me: this.me,
            pending: this.outbox.entries.length,
            syncTrouble: this.syncTrouble || this.awaitingSnap,
            lead: this.lead(),
            paused: this.soloPaused,
            solo: this.isSolo(),
            rttMs: this.rttMs(),
        };
    }

    // ─── receiving ───

    private receive(message: KitchenMessage, from: string): void {
        if (this.disposed || from === this.selfId) return;
        switch (message.a) {
            case 'ckIntent':
                if (message.p.run !== this.run || !this.isHost || !this.state) return;
                if (this.state.chefs[message.p.from]?.peer !== from) return;
                this.receiveIntent(message.p.from, message.p.seq, message.p.i);
                return;
            case 'ckFrame':
                this.onFrame(message.p, from);
                return;
            case 'ckHello':
                if (message.p.sp === 1) this.sprinters.add(from);
                else this.sprinters.delete(from);
                this.onHello(from, message.p.run);
                return;
            case 'ckBye':
                if (message.p.run === undefined || message.p.run === this.run) this.depart(from);
                return;
            case 'ckSnapReq':
                if (message.p.run !== this.run) return;
                // Asking for this run's state is being in it — a spectator's
                // hello may have been lost, and its seat next day rides on
                // the host knowing it is here (`openRoster`).
                if (!this.departed.has(from)) this.present.add(from);
                if (this.isHost) this.sendSnapshot(from);
                return;
            case 'ckSnap':
                this.onSnapshot(message.p, from);
                return;
            case 'ckHistReq':
                if (message.p.run === this.run && this.isHost) this.serveHistory(message.p.from, from);
                return;
            case 'ckHist':
                if (message.p.run !== this.run || from !== this.hostId) return;
                for (const frame of message.p.frames) this.onFrame(frame, from);
                return;
        }
    }

    private onHello(from: string, run: string | undefined): void {
        if (run === undefined) {
            // "Is anybody cooking?" — a chef walking into the café mid-service
            // (§1.2). Answer with the run so they can spectate it; asking is
            // not being here, so it does not count them present.
            if (this.state && framesFlow(this.state)) {
                this.transport.send({ a: 'ckHello', p: { run: this.run, s: this.frameSeq, sp: 1 } }, from);
            }
            return;
        }
        if (run !== this.run) return;
        this.present.add(from);
        if (!this.departed.delete(from)) return;
        // Back inside the grace: unpark. Past it, the chef stays parked for
        // the rest of the service (§3.6); the team has already played on.
        if (!this.isHost || !this.state) return;
        const c = this.state.chefs.findIndex(chef => chef.peer === from);
        if (c >= 0 && this.absentSince.has(c) && !this.released.has(c)) {
            this.hostInputs.push({ kind: 'resume', c });
            this.absentSince.delete(c);
        }
    }

    private depart(peer: string): void {
        if (peer === this.selfId || this.departed.has(peer)) return;
        this.departed.add(peer);
        this.present.delete(peer);
        this.log('ck:depart', peer);
        if (this.isHost && this.state) this.parkIfChef(peer, this.clock());
        if (peer === this.hostId) this.reelectHost();
    }

    private onFrame(frame: CkFramePayload, from: string): void {
        if (frame.run !== this.run) return;
        const claimsHost = frame.in.some(
            input => isHostInput(input) && input.h.kind === 'hostChanged' && input.h.to === from,
        );
        if (from !== this.hostId) {
            if (!claimsHost || !this.isCandidate(from)) return;
            // Two hosts at once (a race of departures): the lower id wins, the
            // other steps down and resyncs from it.
            const wasHost = this.hostId === this.selfId;
            if (wasHost && from > this.selfId) return;
            this.setHost(from, false);
            this.buffered.clear();
            if (wasHost) {
                this.buffered.set(frame.s, frame);
                this.requestSnapshot(true);
                return;
            }
        }
        if (!this.state || this.awaitingSnap) {
            this.buffered.set(frame.s, frame);
            return;
        }
        if (frame.s <= this.frameSeq) {
            // Already applied — unless it is not the frame we applied at that
            // seq, which means the new host is BEHIND us: we ran on frames it
            // never had, and its state is the one that continues.
            const mine = this.journal.find(f => f.s === frame.s);
            if ((mine && moveKey(mine) !== moveKey(frame)) || (!mine && claimsHost)) {
                this.log('ck:ahead-of-host', this.frameSeq, frame.s);
                this.buffered.set(frame.s, frame);
                this.requestSnapshot(true);
            }
            return;
        }
        if (frame.s > this.frameSeq + 1) {
            this.buffered.set(frame.s, frame);
            // Further behind than a history page reaches: a snapshot is cheaper.
            if (this.buffered.size > R.journalFrames) this.requestSnapshot(true);
            else this.requestHistory(false);
            return;
        }
        this.applyFrame(frame);
        this.drain();
    }

    private drain(): void {
        while (this.state && !this.awaitingSnap) {
            const next = this.buffered.get(this.frameSeq + 1);
            for (const s of [...this.buffered.keys()]) if (s <= this.frameSeq) this.buffered.delete(s);
            if (!next) return;
            this.buffered.delete(next.s);
            this.applyFrame(next);
        }
    }

    private applyFrame(frame: CkFramePayload): void {
        const state = this.state!;
        const next = stepKitchen(state, frame.in);
        this.adopt(next, frame);
        if (next.tick !== frame.t || (frame.h !== undefined && kitchenHash(next) !== frame.h)) {
            this.desyncs += 1;
            this.log('ck:desync', frame.s, frame.t, next.tick);
            this.onDesync?.(next.tick);
            this.requestSnapshot(true);
        }
        this.afterInputs(frame.in);
    }

    private onSnapshot(snap: CkSnapPayload, from: string): void {
        if (snap.run !== this.run) return;
        if (from !== this.hostId) {
            // A late joiner does not know the host yet; a stalled client will
            // take the answer from whoever is framing now.
            const lost =
                !this.state ||
                this.awaitingSnap ||
                !this.hostId ||
                this.departed.has(this.hostId) ||
                this.clock() - this.lastProgressAt >= STALL_MS;
            if (!lost || !this.isCandidate(from, snap.state)) return;
            this.setHost(from, false);
        }
        if (this.isHost) return;
        if (this.state && !this.awaitingSnap && snap.frameSeq <= this.frameSeq) {
            // A keyframe at a seq we have: the defence-in-depth comparison.
            if (snap.frameSeq === this.frameSeq && kitchenHash(snap.state) !== kitchenHash(this.state)) {
                this.desyncs += 1;
                this.log('ck:keyframe-mismatch', snap.frameSeq);
                this.onDesync?.(this.state.tick);
                this.adoptSnapshot(snap);
            }
            return;
        }
        this.adoptSnapshot(snap);
    }

    private adoptSnapshot(snap: CkSnapPayload): void {
        this.log('ck:snapshot', snap.frameSeq, snap.state.tick);
        this.state = snap.state;
        this.prev = snap.state;
        this.appliedAt = this.clock();
        this.lastProgressAt = this.appliedAt;
        this.frameSeq = snap.frameSeq;
        this.journal = [];
        this.awaitingSnap = false;
        this.syncTrouble = false;
        this.reanchor();
        this.onApplied?.(snap.state);
        this.drain();
    }

    // ─── applying ───

    private adopt(next: KitchenState, frame: CkFramePayload): void {
        this.prev = this.state;
        this.state = next;
        this.appliedAt = this.clock();
        this.lastProgressAt = this.appliedAt;
        this.frameSeq = frame.s;
        this.journal.push(frame);
        if (this.journal.length > R.journalFrames) this.journal.splice(0, this.journal.length - R.journalFrames);
        this.retireOwn();
        this.onApplied?.(next);
    }

    /** The ack is state: retire our outbox through `seen[me]`, and sample the lead. */
    private retireOwn(): void {
        const me = this.me;
        if (me < 0 || !this.state) return;
        const seen = this.state.seen[me] ?? 0;
        const before = this.outbox.entries.length;
        this.outbox = retireThrough(this.outbox, seen);
        if (this.outbox.entries.length < before) this.syncTrouble = false;
        for (const [q, at] of this.sentAtTick) {
            if (q > seen) continue;
            this.leadSamples.push(Math.max(0, this.localTick - at));
            if (this.leadSamples.length > 8) this.leadSamples.shift();
            this.sentAtTick.delete(q);
        }
        if (this.sentAtMs.size === 0) return;
        const now = this.clock();
        for (const [q, at] of this.sentAtMs) {
            if (q > seen) continue;
            this.rttSamples.push(Math.max(0, now - at));
            if (this.rttSamples.length > RTT_SAMPLES) this.rttSamples.shift();
            this.sentAtMs.delete(q);
        }
    }

    private rttMs(): number | null {
        if (this.rttSamples.length === 0) return null;
        const sorted = [...this.rttSamples].sort((a, b) => a - b);
        return Math.round(sorted[Math.floor(sorted.length / 2)]);
    }

    /**
     * After a snapshot: never number below what the host has seen of us, and
     * re-queue any own intent whose ack the snapshot rolled back (frames a
     * departed host sent us but not our new host) — or its seq would never
     * arrive and every later one would wait on it forever.
     */
    private reanchor(): void {
        const me = this.me;
        if (me < 0 || !this.state) return;
        const seen = this.state.seen[me] ?? 0;
        this.outbox = reanchorOutbox(this.outbox, seen);
        const held = new Set(this.outbox.entries.map(entry => entry.seq));
        const lost = this.sentLog.filter(sent => sent.seq > seen && !held.has(sent.seq));
        if (lost.length === 0) return;
        const now = this.clock();
        const entries = [
            ...this.outbox.entries,
            ...lost.map(sent => ({
                seq: sent.seq,
                payload: sent.intent,
                kind: sent.kind,
                firstSentAt: now,
                lastSentAt: -Infinity,
                tries: 0,
            })),
        ].sort((a, b) => a.seq - b.seq);
        this.outbox = { seq: this.outbox.seq, entries };
    }

    /** Host inputs in a frame that move the session itself. */
    private afterInputs(inputs: readonly TickInput[]): void {
        for (const input of inputs) {
            if (!isHostInput(input)) continue;
            const h = input.h;
            if (h.kind === 'handoff') {
                // Whoever hosted until this frame yielded (unless a later
                // frame already told us the new host, via a history page).
                if (this.hostId !== h.to) this.yielded.add(this.hostId);
                this.setHost(h.to, true);
            } else if (h.kind === 'hostChanged') {
                this.setHost(h.to, false);
            }
        }
    }

    // ─── hosting ───

    private setHost(id: string, announce: boolean): void {
        if (id === this.hostId) return;
        const was = this.hostId === this.selfId;
        this.hostId = id;
        this.log('ck:host', id);
        if (was && id !== this.selfId) {
            this.runner = null;
            this.inbox = [];
            this.hostInputs = [];
        }
        if (id === this.selfId && this.state) this.becomeHost(announce);
        this.onHostChanged?.(id);
    }

    /**
     * Continue from OUR state at the last applied tick (§3.6). The watermark
     * books start from the state's `seen`, so intents the old host received
     * but never framed read as "not seen" and their senders' outboxes
     * resend them here — doc 39 §2.6.
     */
    private becomeHost(announce: boolean): void {
        const state = this.state!;
        const now = this.clock();
        this.runner = new KitchenRunner(this.clock, { speed: this.speed() });
        this.runner.start();
        if (this.soloPaused || (this.hidden && !this.handoffTarget())) this.runner.pause();
        this.seenBook = Object.fromEntries(Object.entries(state.seen).map(([c, q]) => [c, q]));
        this.aheadBook = {};
        this.aheadIntents.clear();
        this.inbox = [];
        this.hostInputs = [];
        this.buffered.clear();
        this.awaitingSnap = false;
        this.announceHost = announce;
        state.chefs.forEach((chef, c) => {
            if (!this.departed.has(chef.peer)) return;
            if (!chef.parked) this.hostInputs.push({ kind: 'park', c });
            if (!this.absentSince.has(c)) this.absentSince.set(c, now);
        });
        // Our own unacked intents never went through the wire to ourselves.
        const me = this.me;
        if (me >= 0) for (const entry of this.outbox.entries) this.receiveIntent(me, entry.seq, entry.payload);
        this.log('ck:become-host', this.frameSeq, state.tick);
    }

    private receiveIntent(c: number, q: number, intent: KitchenIntent): void {
        const result = record(this.seenBook, this.aheadBook, c, q, R.seenAheadMax);
        this.seenBook = result.seen;
        this.aheadBook = result.ahead;
        if (result.verdict === 'ahead') {
            this.aheadIntents.set(`${c}:${q}`, intent);
            return;
        }
        if (result.verdict !== 'next') return;
        for (const ready of result.ready) {
            const key = `${c}:${ready}`;
            const i = ready === q ? intent : this.aheadIntents.get(key);
            this.aheadIntents.delete(key);
            if (i) this.inbox.push({ c, q: ready, i });
        }
    }

    /** Close the tick the runner says is due: stamp, step, broadcast. */
    private closeTick(): void {
        const state = this.state!;
        const inputs: TickInput[] = [];
        if (this.announceHost) {
            inputs.push({ h: { kind: 'hostChanged', to: this.selfId } });
            this.announceHost = false;
        }
        for (const h of this.hostInputs.splice(0)) inputs.push({ h });
        const room = Math.max(0, MAX_FRAME_INPUTS - inputs.length);
        const sprint = this.sprintRoom();
        for (const input of this.inbox.splice(0, room)) inputs.push(sprint ? input : walkOnly(input));

        const next = stepKitchen(state, inputs);
        this.followRoster(state, next);
        const frame: CkFramePayload = { run: this.run, s: this.frameSeq + 1, t: next.tick, in: inputs };
        const w: Record<number, number> = {};
        let moved = false;
        for (const [c, q] of Object.entries(next.seen)) {
            if (state.seen[Number(c)] !== q) {
                w[Number(c)] = q;
                moved = true;
            }
        }
        if (moved) frame.w = w;
        // Only a tick that PASSED is hashed or keyframed: a run's `ended`
        // frames the same tick over and over while the results are read.
        const advanced = next.tick !== state.tick;
        if (advanced && next.tick % R.hashEveryTicks === 0) frame.h = kitchenHash(next);
        this.adopt(next, frame);
        this.transport.send({ a: 'ckFrame', p: frame });
        if (advanced && next.tick % R.keyframeEveryTicks === 0) {
            this.transport.send({ a: 'ckSnap', p: { run: this.run, frameSeq: this.frameSeq, state: next } });
        }
        this.afterInputs(inputs);
    }

    /**
     * *Open the doors* may seat a different roster (§13.3) — a spectator in
     * the place of a chef who left, the chefs still here moved up a seat. The
     * machine re-keys `seen` by peer itself; the host's own books are by chef
     * index too, so they follow the peer the same way. Left alone, a new
     * chef inherited the watermark of the seat's last owner and every one of
     * their presses was "already seen" — never applied, never acked, resent
     * forever (the probe's reloaded guest, 2026-09-24).
     */
    private followRoster(before: KitchenState, after: KitchenState): void {
        if (before.chefs.length === after.chefs.length && before.chefs.every((chef, c) => chef.peer === after.chefs[c].peer)) {
            return;
        }
        const seatOf = (c: number) => after.chefs.findIndex(chef => chef.peer === before.chefs[c]?.peer);
        const seen: Record<string, number> = {};
        after.chefs.forEach((chef, c) => {
            const was = before.chefs.findIndex(old => old.peer === chef.peer);
            // A returning chef keeps what the host has taken from them (applied or
            // still in the inbox); a new one starts where the machine says: nothing.
            seen[c] = was >= 0 ? (this.seenBook[was] ?? after.seen[c] ?? 0) : (after.seen[c] ?? 0);
        });
        this.seenBook = seen;
        // Presses buffered ahead are resent by their senders, re-keyed on arrival.
        this.aheadBook = {};
        this.aheadIntents.clear();
        this.inbox = this.inbox.flatMap((input): TickInput[] => {
            if (!('i' in input)) return [input];
            const c = seatOf(input.c);
            return c >= 0 ? [{ ...input, c }] : [];
        });
        // The day starts everyone unparked with a new grace: only a chef
        // seated while away (a roster that named one) is parked again.
        this.absentSince.clear();
        this.released.clear();
        const now = this.clock();
        after.chefs.forEach((chef, c) => {
            if (!this.departed.has(chef.peer)) return;
            this.absentSince.set(c, now);
            this.hostInputs.push({ kind: 'park', c });
        });
    }

    private sendSnapshot(to: string): void {
        if (!this.state) return;
        this.transport.send({ a: 'ckSnap', p: { run: this.run, frameSeq: this.frameSeq, state: this.state } }, to);
    }

    /** A history page from `from` on; a snapshot when the journal no longer reaches back. */
    private serveHistory(from: number, to: string): void {
        const first = this.journal[0];
        if (!first || first.s > from) {
            this.sendSnapshot(to);
            return;
        }
        const frames = this.journal.filter(frame => frame.s >= from).slice(0, R.journalFrames);
        if (frames.length > 0) this.transport.send({ a: 'ckHist', p: { run: this.run, frames } }, to);
    }

    private parkIfChef(peer: string, now: number): void {
        const c = this.state!.chefs.findIndex(chef => chef.peer === peer);
        if (c < 0 || this.released.has(c)) return;
        if (!this.state!.chefs[c].parked) this.hostInputs.push({ kind: 'park', c });
        if (!this.absentSince.has(c)) this.absentSince.set(c, now);
    }

    /** Past the grace, what a dropped chef held goes on a counter (§3.6). */
    private sweepAbsent(now: number): void {
        for (const [c, since] of this.absentSince) {
            if (this.released.has(c) || now - since < R.leaveGraceMs) continue;
            this.released.add(c);
            this.hostInputs.push({ kind: 'release', c });
        }
    }

    private reelectHost(): void {
        if (!this.state) return;
        const chefs = this.state.chefs.map(chef => chef.peer).filter(peer => !this.departed.has(peer));
        const fresh = chefs.filter(peer => !this.yielded.has(peer));
        // Spectators host only when no chef is left (§3.6).
        const pool = fresh.length > 0 ? fresh : chefs.length > 0 ? chefs : [...this.present];
        const next = electHost(pool);
        if (next) this.setHost(next, true);
    }

    private handoffTarget(): string | null {
        if (!this.state) return null;
        const pool = this.state.chefs
            .map(chef => chef.peer)
            .filter(peer => peer !== this.selfId && !this.departed.has(peer) && !this.yielded.has(peer));
        return pool.length > 0 ? electHost(pool) : null;
    }

    /** Who may claim to host: a seated chef still here, or anyone once none is. */
    private isCandidate(peer: string, state: KitchenState | null = this.state): boolean {
        if (!state) return true;
        const chefs = state.chefs.map(chef => chef.peer);
        if (chefs.includes(peer)) return true;
        return chefs.every(chef => chef === this.selfId ? false : this.departed.has(chef));
    }

    /** One chef, and nobody else in the room with it. */
    isSolo(): boolean {
        return (this.state?.chefs.length ?? 0) <= 1 && this.present.size <= 1;
    }

    // ─── requests ───

    private requestHistory(force: boolean): void {
        const now = this.clock();
        if (!force && now - this.lastHistReqAt < HIST_RETRY_MS) return;
        if (!this.hostId || this.isHost) return;
        this.lastHistReqAt = now;
        this.transport.send({ a: 'ckHistReq', p: { run: this.run, from: this.frameSeq + 1 } }, this.hostId);
    }

    /**
     * `wait` holds frames until the snapshot lands (we know our state is
     * wrong); without it this is the stall probe, and frames keep applying.
     * The probe BROADCASTS: a stalled client may be stalled precisely
     * because it missed the frame that named a new host, and only the peer
     * actually hosting answers a `ckSnapReq`.
     */
    private requestSnapshot(wait: boolean): void {
        if (this.isHost) return;
        const now = this.clock();
        if (wait) this.awaitingSnap = true;
        if (now - this.lastSnapReqAt < HIST_RETRY_MS) return;
        this.lastSnapReqAt = now;
        const stalled = now - this.lastProgressAt >= STALL_MS;
        const known = this.hostId && !this.departed.has(this.hostId) && !stalled ? this.hostId : undefined;
        this.transport.send({ a: 'ckSnapReq', p: { run: this.run } }, known);
    }

    // ─── the outbox ───

    private flushOutbox(now: number): void {
        const me = this.me;
        if (me < 0 || this.outbox.entries.length === 0 || this.isHost || !this.hostId) return;
        const given = giveUpAt(this.outbox, now, this.timing);
        if (given.given.length > 0) {
            // Doc 39 §2.12: show the chip and ask for a snapshot — but never
            // drop the SEQ, or every later intent waits on it forever at the
            // host. A given-up press is stale; it is rewritten to our current
            // movement, which is idempotent, and delivery goes on.
            this.syncTrouble = true;
            this.log('ck:give-up', given.given.map(entry => entry.seq));
            this.requestSnapshot(false);
            const chef = this.state?.chefs[me];
            const stale: KitchenIntent = { kind: 'mv', d: this.myDir, x: chef?.x ?? 0, y: chef?.y ?? 0 };
            const revived = given.given.map(entry => ({
                ...entry,
                payload: stale,
                kind: 'mv',
                lastSentAt: -Infinity,
                tries: 0,
            }));
            this.outbox = {
                seq: given.box.seq,
                entries: [...given.box.entries, ...revived].sort((a, b) => a.seq - b.seq),
            };
        }
        const { box, due } = dueAt(this.outbox, now, this.timing);
        this.outbox = box;
        for (const entry of due) {
            this.transport.send(
                { a: 'ckIntent', p: { run: this.run, from: me, seq: entry.seq, i: entry.payload } },
                this.hostId,
            );
        }
    }

    // ─── prediction ───

    /** Ticks between pressing and seeing it applied, from recent acks. */
    private lead(): number {
        if (this.leadSamples.length === 0) return this.isHost ? 1 : 2;
        const mean = this.leadSamples.reduce((a, b) => a + b, 0) / this.leadSamples.length;
        return Math.max(0, Math.min(MAX_LEAD, Math.round(mean)));
    }

    /**
     * Replay our own held direction over the last `lead` local ticks from
     * the authoritative state. Chefs collide only with walls, so this is
     * exact unless the host applied an input late (§3.1, §3.5). Customers
     * and orders are stripped first: they cannot move a chef, and this runs
     * every local tick.
     */
    private predict(me: number, lead: number): { x: number; y: number } {
        let s: KitchenState = { ...this.state!, customers: [], schedule: [], orders: [] };
        for (let k = lead - 1; k >= 0; k--) {
            const at = (((this.localTick - k) % DIR_HISTORY) + DIR_HISTORY) % DIR_HISTORY;
            const d = this.dirHistory[at];
            const i: KitchenIntent = d !== 0 && this.runHistory[at] ? { kind: 'mv', d, x: 0, y: 0, r: 1 } : { kind: 'mv', d, x: 0, y: 0 };
            s = stepKitchen(s, [{ c: me, q: 0, i }]);
        }
        const chef = s.chefs[me];
        return { x: chef.x, y: chef.y };
    }

    private withCorrection(at: { x: number; y: number }, now: number): { x: number; y: number } {
        const left = 1 - (now - this.correction.at) / SMOOTH_MS;
        if (left <= 0) return { x: at.x, y: at.y };
        return { x: at.x + this.correction.dx * left, y: at.y + this.correction.dy * left };
    }

    private speed(): number {
        const index = this.state?.assists.speed ?? 0;
        return R.assist.speed[index] ?? 1;
    }
}

/** A chef's input with any sprint taken off its `mv` (a room with an older build in it, `sprintRoom`). */
function walkOnly(input: TickInput): TickInput {
    if (isHostInput(input) || input.i.kind !== 'mv' || input.i.r === undefined) return input;
    const { r: _sprint, ...walk } = input.i;
    return { ...input, i: walk };
}
