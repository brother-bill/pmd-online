import type { ItemResolution } from '../lib/item-resolution';
import { DestroyRef, Injectable, inject, signal } from '@angular/core';
import type { Signal } from '@angular/core';
import { PartySessionService, type PeerPresence } from './party-session.service';
import { MpEventLogService } from './mp-event-log.service';
import { BALANCE } from '../../../shared/config/balance.config';
import { FloorEventJournal } from '../lib/floor-event-journal';
import { FloorHost } from '../lib/floor-host';
import { AwakeTimeout } from '../lib/awake-timeout';
import type { DesyncCause, ResyncOutcome } from '../lib/floor-desync';
import { localItemKey, wireIntent } from '../lib/floor-item-wire';
import { isPlayerGoods, liesOnFloor } from '../lib/party-goods';
import { electHost } from '../lib/host-election';
import { OwnUpkeep } from '../lib/own-upkeep';
import {
    applyEvent,
    brokenWallLedger,
    clampAllowance,
    decidingPeers,
    engagedPeers,
    floorItemAt,
    floorItemLedger,
    floorStateHash,
    floorTrapAt,
    floorTrapLedger,
    trapReportWatermark,
    stairsTransitionWatermark,
    initialFloorState,
    isAtStairs,
    isDeciding,
    isRestocking,
    isDowned,
    isItemClaimed,
    isSparring,
    isWallBroken,
    participantsFor,
    peersInDanger,
    regularOnlyKill,
    roundLaggards,
    roundShouldAdvance,
    turnClockPeers,
    seedEnemies,
    seedEscorts,
    seedMissionFloorItems,
    seedShopItems,
    shopTransactionWatermark,
    startSparringMatch,
    stepSpendsAction,
    tileKey,
    teamOf,
    enemyAt,
    escortAt,
    tilesOfOthers,
    upsertPeer,
    presenceSweepVerdict,
    CO_OP_TEAM,
} from '../lib/floor-state';
import type {
    EnemyLiveState,
    EnemyReinforcement,
    FloorItemInstance,
    EscortLiveState,
    MissionItemClaim,
    MissionFloorItem,
    FloorSimState,
    ShopDebtEntry,
    FloorTrapState,
    SeededEnemy,
} from '../lib/floor-state';
import type { SharedEnemyRoster } from '../lib/enemy-roster';
import { advanceScene, type FloorSceneState, type ScenePhase } from '../lib/scene-sync';
import type {
    HostStrikeOutcome,
    HostThrowOutcome,
    PeerVitals,
    StrikeResolver,
} from '../lib/floor-host';
import type { DojoMatchResult, DojoMatchState } from '../lib/dojo-match';
import { seriesComplete, seriesWinner } from '../lib/dojo-match';
import type { DojoRuleset } from '../lib/dojo-ruleset';
import type {
    DecoyState,
    FloorEvent,
    FloorHistoryPage,
    IntentEnvelope,
    FloorEventBody,
    FloorIntent,
    GridPos,
    MoveWaitNote,
    PartyExit,
    PartyLeave,
    PeerHit,
    PeerItemFlight,
    ReplicatedHit,
    PeerStrikeTiming,
    PeerShotEnd,
    PeerVfxHit,
    SharedFloorWeather,
    StrikeRefusal,
    TrapOutcome,
} from '../lib/protocol';
import {
    DECOY_CARRIER_KINDS,
    FLOOR_SWEEP_INTERVAL_MS,
    INTENT_RESEND_INTERVAL_MS,
    INTENT_RESEND_MAX_TRIES,
    isExitWord,
    peerHitOf,
    SPAR_SWEEP_STRIKES_FORFEIT,
    SWEEP_STRIKES_GONE,
    SWEEP_STRIKES_HUB,
    SWEEP_STRIKES_OTHER_FLOOR,
} from '../lib/protocol';
import { mplog, sid } from '../lib/mp-debug';
import type { FloorRoundDiagnostics } from '../lib/connection-diagnostics';
import type { EngineRoundDiagnostics } from '../../../shared/types/engine-round-diagnostics';
import type { Outbox } from '../lib/intent-outbox';
import type { LogLine } from '../../../shared/lib/log-line/log-line';
import type { ReceivedGoods } from '../../../shared/lib/records/received-goods';
import {
    allocate,
    createOutbox,
    dueAt,
    giveUpAt,
    reanchorOutbox,
    rebaseOutbox,
    retireThrough,
} from '../lib/intent-outbox';
import type { AheadBook, SeenBook } from '../lib/intent-seen';
import { cover, prune, record, seenOf } from '../lib/intent-seen';
import { collapseFreeStep } from '../lib/move-path';

const DECOY_CARRIERS: ReadonlySet<string> = new Set(DECOY_CARRIER_KINDS);

/** An event body that may carry the host's decoy list (`DecoyState`). */
function isDecoyCarrier(
    body: FloorEventBody,
): body is Extract<FloorEventBody, { kind: (typeof DECOY_CARRIER_KINDS)[number] }> {
    return DECOY_CARRIERS.has(body.kind);
}

/** Per-peer round status for the HUD (doc 10 §3). */
export interface RoundPeerStatus {
    peerId: string;
    spent: number;
    allowance: number;
    /** Last committed action this round, human-readable ('moved', 'Ember', 'waited'). */
    lastAction: string | null;
    /**
     * An enemy is within combat range of this player — computed from the
     * SHARED reducer state, so every client shows the same chips and the
     * indicator doubles as a visual desync check.
     */
    inDanger: boolean;
    /** The round is gated on this player (in danger, or they acted). */
    engaged: boolean;
    /**
     * This player is DOWN — host-ordered (doc 10 §5), like every other field
     * here. Carried on the round status rather than asked per row so the
     * party rail's chip is driven by a SIGNAL: `isDownedShared` reads a plain
     * field that no change detection can see move.
     */
    downed: boolean;
    /**
     * This player is parked on the STAIRS, waiting out the advance vote —
     * host-ordered like `downed`, and read the same way: they are out of the
     * round, so nothing waits on them and their chip never says "…".
     */
    atStairs: boolean;
    /** Sparring team id (doc 25 §4); absent in co-op and for spectators. */
    team?: string;
}

/**
 * One trap resolution, in the shape both ends of the wire use (doc 30 §1.2).
 *
 * The REPORTER hands this to `reportTrap` after its own sim has run the trap;
 * every other client receives the same object through `onTrapResolved` and
 * makes its floor agree. Same object both ways on purpose: a trap that meant
 * two different things depending on which side of the wire you read it from
 * is the bug this ticket exists to fix.
 */
export interface ReplicatedTrap {
    /** Who resolved it. Absent on the way out — the wire stamps it. */
    byPeerId?: string;
    at: GridPos;
    trapType: string;
    outcome: TrapOutcome;
    /** The player it fired on, when the stepper was somebody's leader. */
    targetPeerId?: string;
    /** The replicated enemy it fired on (host-resolved enemy steps). */
    targetEnemyId?: string;
    /** Statuses the resolver actually applied to a SHARED target. */
    status?: string[];
    /** Stat-stage / travel-speed deltas it actually applied to one. */
    boosts?: Record<string, number>;
    /**
     * What the floor agreed about this tile once the resolution was applied
     * (receive side only; never sent). It carries the two facts the event
     * alone cannot: how many of a Summon Trap's uses are gone, and whether
     * this spring was its last (`FloorTrapState.uses` / `gone`).
     */
    ledger?: FloorTrapState;
}

/**
 * Why a client took the host's whole floor instead of its event stream (see
 * `FloorSyncService.adoptSnapshot`).
 */
export type FloorAdoption = 'cold-join' | 'handover' | 'resync';

/**
 * An item that left our bag on an intent the host never received (doc 39
 * §3.1 step 11): `FloorSyncService.takeUnsentItems`. `at` is the tile a
 * dropped item was meant for; a thrown or handed-on item has none.
 */
export interface OwedItem {
    itemKey: string;
    count: number;
    at?: GridPos;
}

/**
 * Runtime orchestration of the floor-host protocol (design doc 10 §2–§4):
 * hosts validate intents through the pure FloorHost, everyone applies the
 * ordered events through the pure reducer, and this service owns the
 * impure edges — transport, clocks (round timer, hash cadence), host
 * migration, and snapshot resync.
 *
 * Turn model: round lockstep (see protocol.ts) — every player spends their
 * allowance each round in any order; `roundAdvanced` triggers exactly one
 * world tick per client (the scene wires onRoundAdvanced to the engine).
 */
/** Why a floor desynced, in the player's words (`failDesync`). */
const DESYNC_CAUSE_KEYS: Readonly<Record<DesyncCause, string>> = {
    'scene-replay': 'dungeon.log.mp.desync-reason.scene-replay',
    'own-gap': 'dungeon.log.mp.desync-reason.own-gap',
    'history-timeout': 'dungeon.log.mp.desync-reason.history-timeout',
    'history-gone': 'dungeon.log.mp.desync-reason.history-gone',
    'history-incomplete': 'dungeon.log.mp.desync-reason.history-incomplete',
    'history-invalid': 'dungeon.log.mp.desync-reason.history-invalid',
    'history-short': 'dungeon.log.mp.desync-reason.history-short',
    'resync-timeout': 'dungeon.log.mp.desync-reason.resync-timeout',
    'snapshot-gap': 'dungeon.log.mp.desync-reason.snapshot-gap',
    'intent-lost': 'dungeon.log.mp.desync-reason.intent-lost',
    'intent-unreconciled': 'dungeon.log.mp.desync-reason.intent-unreconciled',
    'round-gap': 'dungeon.log.mp.desync-reason.round-gap',
    handover: 'dungeon.log.mp.desync-reason.handover',
};

@Injectable({ providedIn: 'root' })
export class FloorSyncService {
    private readonly session = inject(PartySessionService);
    private readonly eventLog = inject(MpEventLogService);

    constructor() {
        // Scene shutdown normally stops the floor. Injector teardown must
        // also cancel its timers and invalidate outstanding replay effects.
        inject(DestroyRef).onDestroy(() => this.stopFloor());
    }

    private bettingPoolId?: string;
    /**
     * Lobby peers whose arena presence has not shown up yet. They stay
     * eligible for host election while they load, and the sweep never
     * forfeits one of them: a seat that never ARRIVED is pending, not gone
     * (doc 39 §2.11). Leaving this set takes one sighting on the floor.
     */
    private sparArrivals = new Set<string>();
    private state: FloorSimState | null = null;
    private host: FloorHost | null = null;
    /** We arrived on a floor the party was already playing — see `canAdoptSnapshot`. */
    private coldJoin = false;
    /** The dungeon this floor is in, as presence names it; '' when nobody said. */
    private dungeonId = '';
    /**
     * Peers benched from this floor's host election, ourselves included: they
     * asked for the floor's snapshot before the host had ordered a single
     * intent of theirs, so they may be about to replace what they hold with
     * it. Value = when the bench lapses, and how far the host had ordered
     * their intents when it began. See `isBenched`.
     */
    private readonly snapshotRequesters = new Map<string, { until: number; seen: number }>();
    /**
     * Teammates whose link we lost on this floor, or who reached it after it
     * was under way and would host it. Each side may have gone on alone, so
     * there can be two copies of the floor when they are here, and the one
     * that went further stays (`newerFloors`). `seq` is how far theirs has
     * got, by their own events; null until we hear one. `back` is when we
     * first saw them on the floor again, or last had nobody to give way to,
     * and `seen` how many of their intents our floor had ordered by then.
     */
    private readonly parted = new Map<string, { seq: number | null; back: number | null; seen: number }>();
    /** Who was on this floor when we last looked: anybody else has only now reached it. */
    private onFloorBefore: ReadonlySet<string> = new Set();
    /** While we follow a host: how far each OTHER teammate who orders a floor here has got. */
    private readonly otherHosts = new Map<string, number>();
    /** The host we follow has asked for somebody else's floor: what it orders next is not the floor we hold. */
    private hostAside: string | null = null;
    /** Living escort carry survives the reducer reset at a floor rebuild. */
    private carriedEscorts: Record<string, EscortLiveState> = {};
    /** Ordered work waits for scene simulation, not just reducer application. */
    private pendingWork: (() => void)[] = [];
    /** The entries of `pendingWork` that replay a `roundAdvanced` (`isFarBehind`). */
    private readonly roundWork = new WeakSet<() => void>();
    /** The entries of `pendingWork` that replay an ordered event, by event (`withQueued`). */
    private readonly eventWork = new WeakMap<() => void, FloorEvent>();
    private pendingEffects = 0;
    private draining = false;
    private floorGeneration = 0;
    /** One reliable peer→host queue for every floor intent (doc 39). */
    private outbox: Outbox<FloorIntent> = createOutbox();
    private get intentOutbox(): Outbox<FloorIntent> {
        return this.outbox;
    }
    /** Every write goes through here, so `outboxPending` cannot drift from the queue. */
    private set intentOutbox(box: Outbox<FloorIntent>) {
        this.outbox = box;
        this._outboxPending.set(box.entries.length > 0);
        this.settleRetiredRevives();
        this.settleDeliveredItems();
    }
    private readonly _outboxPending = signal(false);
    /**
     * At least one of our intents is unacknowledged (doc 39 §2.12, Q1). The
     * party sidebar's sync chip holds it for a resend interval before it
     * shows anything, so an ordinary round trip never flickers it. It
     * reports; it never gates `myTurn()` or a control.
     */
    readonly outboxPending = this._outboxPending.asReadonly();
    private readonly _intentRecovering = signal(false);
    /**
     * Delivery gave up on an intent and we are waiting for the host's
     * snapshot to reconcile it (doc 39 §2.12, Q2): true from the give-up in
     * `sweepIntentOutbox` until `finishIntentRecovery`, a desync or leaving
     * the floor. The sidebar's chip reads "Reconnecting…" meanwhile.
     */
    readonly intentRecovering = this._intentRecovering.asReadonly();
    /** Fired once per give-up, for the scene's scrollback line. */
    onIntentGiveUp?: () => void;
    /** Host-side contiguous receive books and payloads waiting behind a gap. */
    private intentSeen: SeenBook = {};
    private intentAhead: AheadBook = {};
    private readonly bufferedIntents = new Map<string, Map<number, IntentEnvelope>>();
    private intentResends = 0;
    private intentGiveUps = 0;
    /** Expected co-op arrivals participate in election while their scene loads. */
    private readonly floorArrivals = new Map<string, number>();
    /**
     * Delivery gave up and the host's snapshot is to say what it has of ours:
     * the wait for it, or `answered` once it is here (or the history that
     * covers it is being replayed) and only waits its turn in our queue.
     */
    private intentRecovery: AwakeTimeout | 'answered' | null = null;
    private readonly journal = new FloorEventJournal();
    private historyRequestId = 0;
    private latestSeenSeq = 0;
    private recovery: { hostId: string; requestId: number; afterSeq: number; waiting: boolean; askedAt: number } | null = null;
    private recoveryTimer: AwakeTimeout | null = null;
    /**
     * The host we followed, or were, lost this floor to a teammate who built
     * it late, and we are waiting for that teammate's snapshot (doc 51 §3 B).
     * See `beginHandover`.
     */
    private handover: { hostId: string; timer: AwakeTimeout } | null = null;
    /**
     * Whose ordered stream our `state.seq` counts: the sender of the last
     * event (or snapshot) we applied, ourselves while hosting, null before
     * anything was applied. `state.hostId` cannot answer this — it names
     * who we WILL follow, which a late arrival changes before a single one
     * of its events has reached us.
     */
    private streamAuthor: string | null = null;
    /**
     * Who holds this floor's authority, or null off a floor. A signal so the
     * party UI and the event log can follow it (doc 51 tickets 8 and 9);
     * `currentHostId()` still answers from the applied state.
     */
    /**
     * Tell the multiplayer log where floor sync stands, after any write to
     * the host, the desync reason or the recovering flag: the log puts host
     * changes, desyncs and recoveries in order with the rooms' own traffic
     * (`MpEventLogService.noteFloor`, which records only a change).
     */
    private reportFloor(): void {
        this.eventLog.noteFloor(this._hostId(), this._desync(), this._recovering());
    }

    private readonly _hostId = signal<string | null>(null);
    readonly hostId: Signal<string | null> = this._hostId.asReadonly();
    /** Transient pause: scene ticks still run, but player input stays closed. */
    private readonly _recovering = signal(false);
    readonly recovering = this._recovering.asReadonly();
    onRecoveryChanged?: (recovering: boolean) => void;
    private worldTickPending = false;
    /** Local outcomes of the active host tick precede next-round peer intents. */
    private pendingWorldReports: (() => void)[] = [];
    private readonly _desync = signal<string | null>(null);
    readonly desync = this._desync.asReadonly();
    /** `reason` is the technical English; `line` the player's words for it. */
    onDesync?: (reason: string, line: LogLine) => void;
    /**
     * A resync in flight (see `resync`): we left a desync and wait for the
     * host's whole floor. Null otherwise.
     */
    private resyncing: {
        timer: AwakeTimeout;
        settle: (healed: boolean) => void;
        done: Promise<boolean>;
        /** The floor never stopped: this took over from a history recovery (`takeWholeFloor`). */
        inPlace: boolean;
    } | null = null;
    /** When the desync no resync has answered yet happened, for the report's resync time; null in step. */
    private outOfStepSince: number | null = null;
    /** Why the last desync happened, kept after a resync clears `desync` (the co-op report). */
    private lastDesyncReason: string | null = null;
    /** What the last Unstuck on this floor found and did (the co-op report). */
    private lastUnstuck: string | null = null;
    /**
     * The scene's turn engine, as the co-op report reads it. Set by the
     * scene that owns the engine, cleared with the floor.
     */
    engineDiagnostics?: () => EngineRoundDiagnostics;
    /** Close an already-open input prompt while ordered replay is pending. */
    onReplayPending?: () => void;
    /**
     * We took the host's whole floor (see `adoptSnapshot`): a cold join, or
     * a handover to a host that built the floor after us. The scene
     * reconciles what the reducer does not own — looted tiles, already
     * defeated enemies — and re-announces our position.
     */
    onFloorAdopted?: (state: FloorSimState, reason: FloorAdoption) => void;
    /** An objective reached the authoritative completion ledger. */
    onMissionCompleted?: (missionId: string, byPeerId: string) => void;
    /**
     * A teammate left the dungeon after a finished request (`leaveRun`),
     * as the host ordered it; never ourselves.
     */
    onPeerLeftRun?: (peerId: string) => void;
    /**
     * The host's presence sweep took a teammate off the floor; never
     * ourselves. The order does not say why: their page closed, or they are
     * in town or on another floor. `PartySessionService` knows which.
     */
    onPeerSwept?: (peerId: string) => void;
    /** Host-ordered escort movement, vitals and defeat fan out to the scene. */
    onEscortMoved?: (escortId: string, to: GridPos, direction: string) => void;
    onEscortHpSet?: (escortId: string, hp: number) => void;
    onEscortDefeated?: (escortId: string) => void;
    /** A Reviver Seed stood a defeated escort back up on the host (puppets only). */
    onEscortRevived?: (escortId: string, hp: number) => void;
    /** Host only: apply a peer's reported damage to its local escort entity. */
    onEscortDamageIntent?: (escortId: string, damage: number, fromPeerId: string) => void;

    /**
     * Would an action of ours be dropped instead of sent right now (doc 55
     * §4.6)? True while a desync waits for its resync (which drops every
     * intent), while the resync runs, while history is being recovered,
     * mid-handover, and before a cold join's snapshot (which drop every
     * spending one). The scene refuses moves, waits, item use and strikes
     * at INPUT for as long as this holds, so nothing is spent locally and
     * then lost on the way to the host. Narrower than `isCatchingUp` on
     * purpose: ordinary replay of a teammate's turn queues an intent behind
     * it rather than dropping it, and must not make a step feel sticky.
     */
    dropsActions(): boolean {
        if (!this.state) return false;
        return this._desync() !== null || this.resyncing !== null || this.recovery !== null ||
            this.handover !== null || this.coldJoinPending();
    }

    /** Presence/drift repair must not overwrite a historical round mid-replay. */
    isCatchingUp(): boolean {
        return this.pendingEffects > 0 || this.pendingWork.length > 0 || this.recovery !== null ||
            this.handover !== null || this._desync() !== null || this.resyncing !== null ||
            this.coldJoinPending();
    }

    /**
     * Off the floor host: are enough of its rounds queued behind the one
     * replaying now that the replay should stop waiting for animations
     * (`TurnEngine.replayFarBehind`, doc 51 §3.2)? Counted from the queue
     * itself, so it falls as the backlog drains and cannot stick.
     */
    isFarBehind(): boolean {
        if (this.host) return false;
        let rounds = 0;
        for (const work of this.pendingWork) {
            if (this.roundWork.has(work) && ++rounds >= BALANCE.coopReplayFarBehindRounds) return true;
        }
        return false;
    }

    /** The queued replay of one ordered event. */
    private replayOf(event: FloorEvent, fromPeerId?: string): () => void {
        const work = () => this.applyIncoming(event, fromPeerId);
        if (event.body.kind === 'roundAdvanced') this.roundWork.add(work);
        this.eventWork.set(work, event);
        return work;
    }

    private enqueue(work: () => void): void {
        if (this._desync() || !this.state) return;
        this.pendingWork.push(work);
        this.drainWork();
    }

    private drainWork(): void {
        if (this.draining) return;
        this.draining = true;
        try {
            while (!this.pendingEffects && this.pendingWork.length && !this._desync() && !this.recovery?.waiting) {
                this.pendingWork.shift()!();
            }
        } catch (error) {
            this.failDesync('scene-replay', `Scene replay failed: ${String(error)}`);
        } finally {
            this.draining = false;
            this.refreshRoundSignals();
        }
    }

    private waitForEffect(effect: void | Promise<void>): void {
        if (!effect) return;
        const generation = this.floorGeneration;
        this.pendingEffects++;
        this.refreshRoundSignals();
        this.onReplayPending?.();
        void effect.then(() => {
            if (generation !== this.floorGeneration) return;
            this.pendingEffects--;
            this.drainWork();
        }, error => {
            if (generation !== this.floorGeneration) return;
            this.failDesync('scene-replay', `Scene replay failed: ${String(error)}`);
        });
    }

    /**
     * Stop the floor on a desync. `cause` picks the player's words (a
     * `dungeon.log.mp.desync-reason.*` key, resolved where it is shown);
     * `reason` is the technical English, with its seqs and peer aliases,
     * for the console, the event log and the co-op report.
     */
    private failDesync(cause: DesyncCause, reason: string): void {
        if (this._desync()) return;
        console.error(`[FloorSync] Multiplayer desync: ${reason}`);
        // The resync this ends was the last desync's: its outcome goes first.
        this.endResync('no');
        this.noteDesync(cause, reason, true);
        this._desync.set(reason);
        this.reportFloor();
        this.clearRecovery();
        this.clearHandover();
        this.clearIntentRecovery();
        this.pendingWork = [];
        this.pendingWorldReports = [];
        this.setMyTurn(false);
        this.onDesync?.(reason, { key: DESYNC_CAUSE_KEYS[cause] });
    }

    /** Record a desync for the reports: the closed cause word, never `reason`, leaves the device by itself. */
    private noteDesync(cause: DesyncCause, reason: string, stopped: boolean): void {
        this.lastDesyncReason = reason;
        this.outOfStepSince = Date.now();
        this.eventLog.noteFloorDesync('desync', this.state?.round, undefined, {
            cause, floor: this.state?.floor ?? null, stopped,
        });
    }

    /** The desync `noteDesync` recorded is over, one way or another. */
    private noteResync(outcome: ResyncOutcome): void {
        if (this.outOfStepSince === null) return;
        this.eventLog.noteFloorResync(outcome, Math.max(0, Date.now() - this.outOfStepSince));
        this.outOfStepSince = null;
    }

    /**
     * The host answered, and its event history cannot bring us level. Its
     * whole floor can, so take that at once instead of stopping the floor
     * over it: no "out of sync" line, and the floor's one automatic resync
     * (`DungeonScene.recoverFromDesync`) is not spent. It is recorded like
     * any desync, and a floor that does not arrive in time still stops.
     */
    private takeWholeFloor(cause: DesyncCause, reason: string): void {
        console.warn(`[FloorSync] Taking the host's floor: ${reason}`);
        this.noteDesync(cause, reason, false);
        void this.beginResync(true);
    }

    /** A wait for an answer of the host's, which a sleeping page does not run down (`AwakeTimeout`). */
    private awaitHost(waitMs: number, giveUp: () => void): AwakeTimeout {
        return new AwakeTimeout(waitMs, BALANCE.floorWaitLateMs, giveUp);
    }

    private clearRecovery(): void {
        this.recoveryTimer?.cancel();
        this.recoveryTimer = null;
        this.recovery = null;
        this._recovering.set(false);
        this.reportFloor();
    }

    private recoverHistory(throughSeq: number, hostId?: string): void {
        if (!this.state || this._desync()) return;
        if (this.host) {
            this.failDesync('own-gap', 'Host cannot recover its own event gap');
            return;
        }
        this.latestSeenSeq = Math.max(this.latestSeenSeq, throughSeq);
        if (this.recovery) return;
        // Later live events are covered by latestSeenSeq and fetched in order.
        // Discard their queued work rather than running it ahead of history.
        this.pendingWork = [];
        this.recovery = { hostId: hostId ?? this.state.hostId, requestId: 0,
            afterSeq: this.state.seq, waiting: true, askedAt: 0 };
        this._recovering.set(true);
        this.reportFloor();
        this.refreshRoundSignals();
        this.onReplayPending?.();
        this.onRecoveryChanged?.(true);
        this.requestHistoryPage();
    }

    private requestHistoryPage(): void {
        if (!this.state || !this.recovery) return;
        const recovery = this.recovery;
        recovery.requestId = ++this.historyRequestId;
        recovery.afterSeq = this.state.seq;
        recovery.waiting = true;
        this.recoveryTimer = this.awaitHost(BALANCE.floorEventReplayTimeoutMs, () => {
            this.failDesync('history-timeout', 'Host event history did not arrive in time');
        });
        this.askForHistory();
    }

    /**
     * Send the page request `recovery` waits on. The sweep sends it again
     * until it is answered: it is one unacknowledged message, and a link that
     * blinked as it went out used to cost the whole wait and then the floor.
     * Same request id, so a second answer to it is ignored.
     */
    private askForHistory(): void {
        if (!this.state || !this.recovery) return;
        this.recovery.askedAt = Date.now();
        const { requestId, afterSeq, hostId } = this.recovery;
        this.session.requestFloorHistory({ floor: this.state.floor, requestId, afterSeq }, hostId);
    }

    private receiveHistoryPage(page: FloorHistoryPage, fromPeerId: string): void {
        const recovery = this.recovery;
        if (!this.state || !recovery || !recovery.waiting || this._desync() ||
            fromPeerId !== recovery.hostId || !this.isHostSender(fromPeerId) ||
            page.floor !== this.state.floor || page.requestId !== recovery.requestId ||
            page.afterSeq !== recovery.afterSeq) return;
        if (page.events === null) {
            // The journal is a BOUNDED suffix, so a client that joined a
            // floor already in progress asks for a history that was thrown
            // away rounds ago. That is not a desync — it is a cold join, and
            // the snapshot is the answer to it (see `adoptSnapshot`).
            if (this.canAdoptSnapshot()) {
                this.clearRecovery();
                this.onRecoveryChanged?.(false);
                this.requestSnapshot(this.state.floor);
                return;
            }
            this.takeWholeFloor('history-gone', 'Host event history is no longer available');
            return;
        }
        // Validate the whole page before firing any irreversible scene effect.
        // The transport checks event shapes; this checks our historical rounds.
        let scratch = this.state;
        if (page.throughSeq < scratch.seq || page.events.length !==
            Math.min(page.throughSeq - scratch.seq, BALANCE.floorEventReplayPageSize)) {
            this.takeWholeFloor('history-incomplete', 'Incomplete host event history');
            return;
        }
        for (const event of page.events) {
            if (event.floor !== scratch.floor || event.seq !== scratch.seq + 1 ||
                event.body.kind === 'stateHash' ||
                (event.body.kind === 'roundAdvanced' && event.body.round !== scratch.round + 1)) {
                this.takeWholeFloor('history-invalid', 'Invalid host event history');
                return;
            }
            scratch = applyEvent(scratch, event);
        }
        this.recoveryTimer?.cancel();
        this.recoveryTimer = null;
        recovery.waiting = false;
        this.latestSeenSeq = Math.max(this.latestSeenSeq, page.throughSeq);
        this.pendingWork.push(...page.events.map(event => this.replayOf(event, fromPeerId)), () => {
            if (!this.state || this.recovery !== recovery) return;
            if (this.state.seq < this.latestSeenSeq) {
                if (page.events?.length === 0) {
                    this.takeWholeFloor('history-short', 'Host event history does not reach the missing events');
                } else {
                    this.requestHistoryPage();
                }
                return;
            }
            this.clearRecovery();
            this.onRecoveryChanged?.(false);
            // Level with the host again, its word on our own actions included.
            this.finishIntentRecovery();
        });
        this.drainWork();
    }

    /**
     * May the host's snapshot REPLACE our floor outright, instead of being
     * caught up to event by event?
     *
     * Two things have to hold, and neither is inferable from the other:
     *
     * - we JOINED a run already in progress (`joiningInProgress` — the scene
     *   knows this, because following a whereabouts answer is a different
     *   act from following a live `runStart`), and
     * - we have applied nothing on this floor yet, so there is no local
     *   history for a replacement to destroy.
     *
     * Everywhere else the rule from `onSnapshot` still stands, and it is the
     * stronger default: a snapshot is a position, not a recording, so a
     * client that is merely BEHIND replays the journal (`recoverHistory`) or
     * it silently skips the effects those events carried — a world tick, an
     * item landing on a teammate. Being at seq 0 does NOT by itself mean
     * there is nothing to replay; a client that entered the floor with the
     * party sits at seq 0 until the first action, and the first thing it
     * misses is a tick it owes.
     *
     * Replaying is not an option for the cold joiner either way. A floor the
     * party has been on for a while is hundreds of ordered events, and
     * replaying them means running hundreds of world ticks before the player
     * can move — when the state those events produce is sitting right there
     * in the snapshot.
     *
     * Getting the floor from the run SEED alone would not do instead:
     * enemies have moved, items have been taken, and the two clients can
     * already disagree about enemy positions (#462). The snapshot is what the
     * party actually sees.
     */
    private canAdoptSnapshot(): boolean {
        return (
            this.coldJoin && this.state !== null && this.state.seq === 0 && !this.host &&
            !this._desync()
        );
    }

    /**
     * A cold joiner that has taken nothing from the party's stream yet — no
     * snapshot, no event. Until then it holds only the floor the seed built,
     * so it never names itself host while anybody else could be named
     * (`electFloorHost`), keeps input closed (`isCatchingUp`) and sends no
     * intent, and asks for the floor on every sweep (doc 52 §3.3 cause 3).
     *
     * Before this a joiner whose fresh id sorted lowest hosted its seed-fresh
     * floor, and the teammate holding the live one handed over TO it: the
     * whole party was moved to a fresh copy of the floor.
     *
     * Not `state`-based, because `startFloor` elects before the floor's state
     * exists.
     */
    private coldJoinPending(): boolean {
        return this.coldJoin && this.streamAuthor === null && this.host === null && !this._desync();
    }

    /**
     * Is `peerId` benched from host election on this floor? It asked for a
     * snapshot while the shared state held no intent of theirs, and neither
     * of the two things that end that has happened yet:
     *
     * - the host has ordered one of their intents since (`intentSeen`, applied
     *   at the same seq on every client — a cold joiner's first is the position
     *   it re-announces right after adopting), or
     * - `floorSnapshotRequestHoldMs` has passed since they last asked.
     *
     * The same rule runs on the asker's side (`requestSnapshot` benches
     * ourselves), so every client reaches the same election. The receiver
     * cannot tell a cold joiner's request from anybody else's without a wire
     * change, and a peer with no ordered intent that asks for the floor is
     * not one to hand it to either way.
     */
    private isBenched(peerId: string): boolean {
        const bench = this.snapshotRequesters.get(peerId);
        if (bench === undefined) return false;
        if (Date.now() < bench.until && (this.state?.intentSeen?.[peerId] ?? 0) <= bench.seen) return true;
        this.snapshotRequesters.delete(peerId);
        return false;
    }

    /**
     * Bench `peerId` if the shared state holds no ordered intent of theirs, or
     * none since they asked before. A teammate back with an older copy of the
     * floor (`parted`) is benched whatever we had ordered of theirs: what they
     * hold is the copy they are asking to replace.
     */
    private benchSnapshotRequester(peerId: string): void {
        if (!this.state) return;
        const seen = this.state.intentSeen?.[peerId] ?? 0;
        if (seen > 0 && !this.isBenched(peerId) && !this.parted.has(peerId)) return;
        this.parted.delete(peerId);
        this.bench(peerId, seen);
    }

    private bench(peerId: string, seen: number): void {
        this.snapshotRequesters.set(peerId, { until: Date.now() + BALANCE.floorSnapshotRequestHoldMs, seen });
    }

    /**
     * Keep `parted` up: who on this floor we have no link to, who of them is
     * back, and who has only now reached a floor already under way with an id
     * that would host it. That last one built the floor afresh (they answered
     * the Follow prompt late), so theirs is the older copy. Not in a bout,
     * where a lost link is a forfeit (doc 25 §6).
     */
    private noteParted(): void {
        if (!this.state || this.state.match !== undefined) return;
        const linked = new Set(this.session.peers().map(peer => peer.peerId));
        for (const peerId of Object.keys(this.state.peers)) {
            if (peerId !== this.session.selfId && !linked.has(peerId)) {
                this.parted.set(peerId, { seq: null, back: null, seen: 0 });
            }
        }
        const here = this.presentOnFloor(this.state.floor);
        const author = this.streamAuthor ?? (this.host ? this.session.selfId : null);
        for (const peerId of here) {
            if (author === null || peerId >= author || this.onFloorBefore.has(peerId)) continue;
            if (!this.parted.has(peerId) && !this.isBenched(peerId)) this.parted.set(peerId, { seq: null, back: null, seen: 0 });
        }
        this.onFloorBefore = here;
        for (const [peerId, copy] of this.parted) {
            const seen = this.state.intentSeen?.[peerId] ?? 0;
            if (!linked.has(peerId)) {
                copy.seq = null;
                copy.back = null;
            } else if (copy.back === null) {
                // Not while something holds our queue: we can neither say how
                // far our floor has got nor stand aside until it is over.
                if (!here.has(peerId) || this.isCatchingUp()) continue;
                copy.back = Date.now();
                copy.seen = seen;
                // They weigh their copy against ours as we do theirs: tell
                // them now how far ours has got, not at the next beat.
                this.broadcastOrCheckHash();
            } else if (seen > copy.seen) {
                // They act on our floor again: there is one copy.
                this.parted.delete(peerId);
            } else if (author !== this.session.selfId || copy.seq === null) {
                // Nobody to give way to yet. No word of a floor of theirs: they
                // are still building it. And a floor we only follow is not ours
                // to give up: its host may have no link to them, and we hear it
                // stand aside if it does (`followHostAside`).
                copy.back = Date.now();
                copy.seen = Math.min(copy.seen, seen);
            } else if (peerId < this.session.selfId && Date.now() - copy.back >= BALANCE.floorSnapshotRequestHoldMs) {
                // Theirs is the older copy, and they have not stood aside in
                // all that time: a build from before this. The lower id
                // decides, as it does there.
                this.parted.delete(peerId);
            } else {
                copy.seen = Math.min(copy.seen, seen);
            }
        }
    }

    /**
     * `peerId` orders a floor of its own, and it has got as far as `event`.
     * The link can drop for one of us alone: then only the other knows it. A
     * newer fingerprint from a teammate while we host says the same, since
     * nobody but a host sends one. So it does to somebody who reached a floor
     * that was under way and built it afresh. If ours is not the older one
     * they wait to hear so, and are told now, not at the next beat.
     */
    private hearPartedFloor(peerId: string, event: FloorEvent): void {
        if (!this.host && this.streamAuthor !== null && peerId !== this.streamAuthor) {
            this.otherHosts.set(peerId, Math.max(this.otherHosts.get(peerId) ?? 0, event.seq));
            this.followHostAside();
        }
        const copy = this.parted.get(peerId);
        if (copy) {
            copy.seq = Math.max(copy.seq ?? 0, event.seq);
            return;
        }
        if (!this.host || !this.state || this.state.match !== undefined || event.body.kind !== 'stateHash') return;
        if (event.seq <= this.withQueued(this.state).seq) {
            this.broadcastOrCheckHash();
            return;
        }
        this.parted.set(peerId, { seq: event.seq, back: Date.now(), seen: this.state.intentSeen?.[peerId] ?? 0 });
    }

    /**
     * The host we follow stands aside for another floor, and we have lost no
     * link to anybody, so nothing else tells us: its next events would read as
     * more of the floor we hold, and our own numbering as its. Go where it
     * goes, to the one who orders the floor that went further; if none did,
     * the lower id's.
     */
    private followHostAside(): void {
        const aside = this.hostAside;
        if (aside === null || this.host || !this.state || this.state.match !== undefined) return;
        const here = this.presentOnFloor(this.state.floor);
        const heard = [...this.otherHosts].filter(([peerId]) => peerId !== aside && here.has(peerId));
        if (heard.length === 0) return;
        const seenOf = (peerId: string): number => this.state?.intentSeen?.[peerId] ?? 0;
        const newest = Math.max(...heard.map(([, seq]) => seq));
        const ahead = newest > this.withQueued(this.state).seq;
        const next = electHost(heard.filter(([, seq]) => !ahead || seq === newest).map(([peerId]) => peerId));
        this.hostAside = null;
        this.snapshotRequesters.delete(next);
        this.bench(aside, seenOf(aside));
        if (ahead) this.parted.set(next, { seq: newest, back: Date.now(), seen: seenOf(next) });
        else this.parted.delete(next);
    }

    /**
     * Which of `peerIds` may host, going by whose copy of the floor is the
     * newer: the one with more events in it, by which a snapshot older than
     * our floor is refused as well. A teammate who was away is out of the
     * election while theirs is behind ours, or has not been heard yet; while
     * theirs is ahead, nobody else is in it. A tie is the lower id's.
     *
     * Only between two copies: whoever follows the returning player's own
     * stream has nothing of their own to weigh against it.
     */
    private newerFloors(peerIds: readonly string[]): readonly string[] {
        const author = this.streamAuthor ?? (this.host ? this.session.selfId : null);
        if (!this.state || author === null || this.parted.size === 0) return peerIds;
        const ours = this.withQueued(this.state).seq;
        const theirs = (peerId: string): number | null =>
            peerId === author ? null : this.parted.get(peerId)?.seq ?? null;
        const newest = Math.max(ours, ...peerIds.map(peerId => theirs(peerId) ?? 0));
        if (newest > ours) return peerIds.filter(peerId => theirs(peerId) === newest);
        return peerIds.filter(peerId => peerId === author || !this.parted.has(peerId) || theirs(peerId) === ours);
    }

    /** Ask the host for the floor — and bench ourselves, as every receiver will. */
    private requestSnapshot(floor: number): void {
        const { selfId } = this.session;
        // Two copies of the floor, and we ask for the other one: everybody
        // benches us for that (`benchSnapshotRequester`), so we do too.
        if (this.parted.has(this.electFloorHost(floor))) this.bench(selfId, this.state?.intentSeen?.[selfId] ?? 0);
        else this.benchSnapshotRequester(selfId);
        this.session.requestSnapshot(floor);
    }

    /**
     * Take the host's floor as our own. The scene is told so it can settle
     * the parts of the floor that live outside the reducer — looted tiles,
     * enemies the party has already killed — and re-announce where we are
     * standing, since the host has never heard from us.
     *
     * Two arrivals end here. A COLD JOIN has applied nothing (see
     * `canAdoptSnapshot`). A HANDOVER (see `beginHandover`) has applied a
     * whole stream, but one the rightful host never saw: its seq counts
     * somebody else's events, so it is not history to replay and not a
     * position to compare, and the snapshot replaces it at whatever seq the
     * host has reached, lower included.
     */
    private adoptSnapshot(snapshot: FloorSimState, fromPeerId: string, reason: FloorAdoption): void {
        if (!this.state) return;
        mplog('resync', `${reason} — adopted ${sid(fromPeerId)}'s floor at seq=${snapshot.seq}`);
        // One arrival, one adoption: from here on this client is an ordinary
        // member of the floor and catches up the way everybody else does.
        this.coldJoin = false;
        this.parted.delete(fromPeerId);
        this.otherHosts.clear();
        this.hostAside = null;
        this.clearHandover();
        this.clearRecovery();
        this.journal.clear();
        // A handover can move the seq DOWN, and a watermark left at the old
        // stream's height would read the host's next events as a gap.
        // A resync left a stream we lost step with, which may have run ahead.
        this.latestSeenSeq = reason === 'cold-join' ? Math.max(this.latestSeenSeq, snapshot.seq) : snapshot.seq;
        // Verbatim, deliberately: keeping our own locally seeded roster entry
        // would make our state hash disagree with the host's from the first
        // comparison, and the repair for THAT is another snapshot.
        const ownSeat = this.state.peers[this.session.selfId];
        this.state = snapshot;
        this.streamAuthor = fromPeerId;
        const seenOfSelf = snapshot.intentSeen?.[this.session.selfId] ?? 0;
        // Our bench ends where everybody else's for us does: at our first
        // intent in THIS stream, not past the count of the one we left.
        if (this.isBenched(this.session.selfId)) this.bench(this.session.selfId, seenOfSelf);
        // …and everybody else's at theirs.
        for (const [peerId, bench] of this.snapshotRequesters) {
            bench.seen = Math.min(bench.seen, snapshot.intentSeen?.[peerId] ?? 0);
        }
        if (reason === 'handover') {
            // Our counter ran on under the other stream (as its host, or
            // numbered for it), and this host has seen none of it. Nothing
            // was sent to it while the handover was pending (`submitIntent`),
            // so every entry above its watermark is one it never applied and
            // can be renumbered to follow it — the seq-table's merge rule.
            const now = Date.now();
            const rebased = rebaseOutbox(this.intentOutbox, seenOfSelf);
            this.intentOutbox = {
                ...rebased,
                entries: rebased.entries.map(entry => ({
                    ...entry, tries: 0, lastSentAt: now - INTENT_RESEND_INTERVAL_MS,
                })),
            };
            this.clearIntentRecovery();
        } else {
            this.intentOutbox = reanchorOutbox(this.intentOutbox, seenOfSelf);
            this.finishIntentRecovery();
        }
        this.stairsTransitionSeq = Math.max(
            this.stairsTransitionSeq,
            stairsTransitionWatermark(snapshot, this.session.selfId),
        );
        this.shopTransactionSeq = Math.max(
            this.shopTransactionSeq,
            shopTransactionWatermark(snapshot, this.session.selfId),
        );
        this.pendingSpends = [];
        this.ownUpkeep.reset();
        this.lastActions.clear();
        // The round counter jumped with the floor, and no world tick ran for
        // the rounds it skipped (or the rounds it went back over). The
        // engine checks every `roundAdvanced` for a gap, so it has to be told
        // BEFORE the host's next one, or that one halts it and locks input
        // for the rest of the floor (owner report 2026-09-30).
        this.onRoundRebased?.(snapshot.round);
        // The items half of the adoption, through the ONE ledger path (the
        // snatch ruling, 2026-09-21). A cold joiner built its floor from the
        // run seed, so what it needs is the difference: tiles already
        // claimed lose their item, tiles dropped onto gain one. This used to
        // be a `markLooted(state.claimedItems)` inside the scene, which knew
        // about claims but not about drops.
        this.syncFloorItems();
        // …and the trap half of the adoption, the same way and for the same
        // reason: a cold joiner generated this floor's traps from the run
        // seed, so what it needs is what the party has walked onto since.
        this.syncFloorTraps();
        // …and the walls the party has broken since (Absolute Mover), after
        // the items: a claimed tile has already lost its buried item there,
        // and an unclaimed one is dug out onto the ground here.
        this.syncFloorWalls();
        // …and the enemy half, BEFORE `onFloorAdopted`: the scene's
        // cold-join settling reads the bodies this makes agree.
        this.syncFloorEnemies();
        // …and the floor's sky: a cold joiner arrives under it (and is told,
        // as an arrival is); a resync or handover only puts it right.
        if (snapshot.weather) this.onWeatherSynced?.(snapshot.weather, reason === 'cold-join');
        // …and the story scene's phase (owner report 2026-11-28): a guest
        // that missed the host's `scenePhase` is moved on here.
        if (snapshot.scene) this.onScenePhase?.(snapshot.scene);
        // Whoever is deciding here now, and whether the party has gone; and
        // what this host has not heard from us.
        this.onPartyExit?.();
        this.restateExit();
        this.onFloorAdopted?.(snapshot, reason);
        if (reason === 'resync') this.endResync('yes');
        this.refreshRoundSignals();
        if (reason !== 'cold-join') this.reseatIfUnseated(ownSeat);
        // A handover renumbered what we held for the new host; a cold join
        // held everything it queued before this floor existed (`submitIntent`).
        this.sweepIntentOutbox();
    }

    /**
     * Leave a desync by taking the host's whole floor (owner playtest
     * 2026-10-06): the heal a cold join already uses, run on demand.
     *
     * A desync used to be the end of the floor. Everything stopped being
     * applied, the turn engine was halted, input stayed closed, and the
     * player saw one log line, if they read the log. A reload and a
     * reconnect fixed it every time, because a reload IS a cold join: the
     * snapshot replaces a stream that can no longer be trusted.
     *
     * - Off the host, everything the failed stream left in flight (queued
     *   work, a world tick still playing out) is dropped, live events are
     *   ignored, and the next snapshot from the host is adopted whatever its
     *   seq (`adoptSnapshot`, reason `resync`). The engine is re-anchored on
     *   its round through `onRoundRebased`. Input stays closed until then.
     * - ON the host there is nobody to adopt from: our state is the floor.
     *   The same in-flight work is dropped, our own engine is re-anchored on
     *   our round, and a state hash goes out so a teammate who disagrees
     *   pulls the snapshot.
     *
     * Resolves true once healed, false when it could not be: no floor, the
     * floor stopped, or the snapshot never came (`floorResyncTimeoutMs`,
     * which also desyncs again). The scene decides what a false means.
     */
    resync(): Promise<boolean> {
        if (!this.state) return Promise.resolve(false);
        if (this.resyncing) return this.resyncing.done;
        mplog('resync', `resync after desync: ${this._desync() ?? 'engine out of step'}`);
        return this.beginResync(false);
    }

    /** `resync`, and the resync a history recovery ends in (`takeWholeFloor`). */
    private beginResync(inPlace: boolean): Promise<boolean> {
        if (!this.state) return Promise.resolve(false);
        // In-flight effects of the old stream complete into a generation
        // that is gone, so they can neither release nor fail the new one.
        this.floorGeneration++;
        this.pendingEffects = 0;
        this.pendingWork = [];
        this.worldTickPending = false;
        this.pendingWorldReports = [];
        this.clearRecovery();
        this.clearHandover();
        this._desync.set(null);
        this.reportFloor();
        if (this.host) {
            this.onRoundRebased?.(this.state.round);
            this.refreshRoundSignals();
            this.broadcastOrCheckHash();
            this.noteResync('yes');
            return Promise.resolve(true);
        }
        let settle!: (healed: boolean) => void;
        const done = new Promise<boolean>(resolve => { settle = resolve; });
        const timer = this.awaitHost(
            BALANCE.floorResyncTimeoutMs,
            () => this.failDesync('resync-timeout', 'The host’s floor did not arrive in time to resync'),
        );
        this.resyncing = { timer, settle, done, inPlace };
        this.refreshRoundSignals();
        this.requestSnapshot(this.state.floor);
        return done;
    }

    /**
     * Unstuck, step two (co-op ticket 2026-10-06): re-read our turn gate
     * from the host's floor as it stands, at its current round.
     *
     * The gate counts our actions still on the wire (`pendingSpends`)
     * against the allowance. One the host has already ORDERED — at or below
     * its watermark for us, `intentSeen` — is in `spent` already (or was
     * refused), so a copy still held here can only close the gate on an
     * action that no longer exists. Those are retired; anything above the
     * watermark is genuinely in flight and stays. Nothing else changes: not
     * the round, not `spent`, not the allowance — so this can open the gate
     * only to an action the host's own state already grants.
     */
    reopenTurnGate(): void {
        if (!this.state) return;
        const seen = this.state.intentSeen?.[this.session.selfId] ?? 0;
        const before = this.pendingSpends.length;
        this.pendingSpends = this.pendingSpends.filter(seq => seq > seen);
        if (this.pendingSpends.length !== before) {
            mplog('turn', `unstuck retired ${before - this.pendingSpends.length} ordered spend(s) at or below #${seen}`);
        }
        this.refreshRoundSignals();
    }

    /**
     * Remember what an Unstuck found, for the co-op report's game half. The
     * event-log entry is the scene's (`MpEventLogService.system`), which
     * records solo uses too.
     */
    noteUnstuck(detail: string): void {
        this.lastUnstuck = detail;
    }

    /**
     * The floor we just took has no seat for us (launch day 2026-12-02): a
     * link drop long enough for the host's presence sweep let us go
     * (`peerLeftFloor`), we played on alone as our own floor's host, and the
     * rejoin's handover gave us the host's floor without us on it. Only a
     * `peerMoved` seats a player, and the scene reports a move only when its
     * tile CHANGES, so nothing ever put us back: the host's round never
     * counted our turns again, our own gate stayed open (no seat, no
     * allowance), and we played on at our own turn count while the host
     * waited.
     *
     * So report the tile we last stood on, in place (a free step, `peerMoved`
     * spends nothing when the tile is the same), and hold the turn gate shut
     * until the host's seat for us arrives (`reseating`). The outbox retries
     * the report like any intent. A cold join is seated by its own spawn
     * report, and has no seat of its own to bring.
     */
    private reseatIfUnseated(ownSeat: FloorSimState['peers'][string] | undefined): void {
        if (!this.state || this.host || !ownSeat || this.state.peers[this.session.selfId]) return;
        mplog('resync', `not seated on ${sid(this.state.hostId)}'s floor — re-seating at ${ownSeat.pos.x},${ownSeat.pos.y}`);
        this.reseating = true;
        this.refreshRoundSignals();
        this.reportMove({ ...ownSeat.pos }, ownSeat.roomIndex === 0xff ? undefined : ownSeat.roomIndex);
    }

    /**
     * The host's presence sweep took us off a floor we are still on: our link
     * was gone, or our tab asleep, for a few seconds. Its `peerLeftFloor`
     * dropped our seat and forgot how far it had read our actions, so
     * everything numbered from the old count waited behind a gap nothing
     * would fill, and we played on in a party that never heard us again.
     * Renumber what it has not ordered from 1, and take our seat back.
     */
    private rejoinAfterSweep(ownSeat: FloorSimState['peers'][string] | undefined): void {
        const now = Date.now();
        const rebased = rebaseOutbox(this.intentOutbox, 0);
        this.intentOutbox = {
            ...rebased,
            entries: rebased.entries.map(entry => ({ ...entry, tries: 0, lastSentAt: now - INTENT_RESEND_INTERVAL_MS })),
        };
        this.clearIntentRecovery();
        this.pendingSpends = [];
        this.reseatIfUnseated(ownSeat);
    }

    /** A re-seat is in flight (`reseatIfUnseated`): our turn gate stays shut until the host seats us. */
    private reseating = false;

    /** Settle a resync in flight, if there is one. */
    private endResync(outcome: ResyncOutcome): void {
        const resync = this.resyncing;
        if (!resync) return;
        resync.timer.cancel();
        this.resyncing = null;
        this.noteResync(outcome);
        // The recovery it took over from said "recovering"; say it is over.
        if (resync.inPlace && outcome === 'yes') this.onRecoveryChanged?.(false);
        resync.settle(outcome === 'yes');
    }

    /**
     * The game half of Report a bug's connection section (owner playtest
     * 2026-10-06, the co-op connection report then): the owner's report
     * carried only transport facts, while the fault was in game state. Null
     * off a floor.
     */
    roundDiagnostics(): FloorRoundDiagnostics | null {
        const state = this.state;
        if (!state) return null;
        const me = state.peers[this.session.selfId];
        return {
            floor: state.floor,
            hostId: this.currentHostId(),
            hosting: this.host !== null,
            seq: state.seq,
            round: state.round,
            engine: this.engineDiagnostics?.() ?? null,
            desync: this._desync(),
            lastDesync: this.lastDesyncReason,
            lastUnstuck: this.lastUnstuck,
            resyncing: this.resyncing !== null,
            recovering: this.recovery !== null,
            handover: this.handover !== null,
            turn: {
                open: this._myTurn(),
                engaged: engagedPeers(state).has(this.session.selfId),
                spent: me?.spent ?? 0,
                allowance: me?.allowance ?? 0,
                pendingSpends: this.pendingSpends.length,
                catchingUp: this.isCatchingUp(),
                pendingEffects: this.pendingEffects,
                pendingWork: this.pendingWork.length,
                waitingOn: roundLaggards(state),
            },
        };
    }

    /** Host only: the co-op turn timeout, on the earliest turn clock. */
    private roundTimer: ReturnType<typeof setTimeout> | null = null;
    /** Epoch ms `roundTimer` fires at (0 = not armed). */
    private turnTimerDue = 0;
    /** An overdue clock we could not act on is looked at again no sooner. */
    private turnTimerNotBefore = 0;
    /** When each laggard's current turn started, and at which (round, spent). */
    private turnClockSince = new Map<string, { round: number; spent: number; since: number }>();
    private hashTimer: ReturnType<typeof setInterval> | null = null;
    private sweepTimer: ReturnType<typeof setInterval> | null = null;
    /** Presence-sweep strikes per peer (host only) — see sweepDepartedPeers. */
    private readonly sweepStrikes = new Map<string, number>();
    /**
     * Optimistic in-flight action intent sequence numbers (non-host
     * only — the host validates its own intents synchronously). The turn
     * gate counts these so two fast steps can't both launch inside one
     * echo round-trip and land as a double turn. Entries clear on the echo
     * (own spend applied), on rejection, on roundAdvanced, or on the
     * ordered delivery watermark. They never expire merely because lagged.
     */
    private pendingSpends: number[] = [];
    /** What the last of them makes our allowance, once it is ordered (`clampAllowance`). */
    private pendingAllowance = 1;
    /** Which of our own turns the rounds age, and which age at the step. */
    private readonly ownUpkeep = new OwnUpkeep();
    /**
     * Optimistic pickups awaiting an `itemClaimed` confirmation, by "x,y".
     *
     * This is rollback state only. Delivery belongs to the single floor
     * outbox; a claim never owns a second resend timer.
     */
    private readonly pendingClaims = new Map<
        string,
        { at: GridPos; itemKey: string; count: number; missionId?: string; kept: boolean; holderId?: string }
    >();
    /**
     * The name each dropper showed when their item landed: they may have left
     * by the time somebody picks it up. This floor's only.
     */
    private readonly dropperNames = new Map<string, string>();
    /** Quest claims retained while the scene tears one floor down for the next. */
    private carriedMissionItemClaims: Record<string, MissionItemClaim> = {};
    /** Per-floor sender counter for ordered stairs on/off transitions. */
    private stairsTransitionSeq = 0;
    /** Per-floor checkout order; a delayed return cannot settle a later hold. */
    private shopTransactionSeq = 0;
    /**
     * Our own trap reports, by `reportId`, awaiting the host's ordered
     * `trapResolved` (doc 30 §1.2, reliability per doc 39 §1.2's taxonomy).
     *
     * This ledger closes local trap bookkeeping when the ordered result
     * lands. Delivery and its bound belong to the generic floor outbox.
     */
    private readonly pendingTrapReports = new Set<number>();
    /**
     * Per-FLOOR trap-report counter (1-based), the sender's half of the
     * dedupe pair. Reset with the floor and re-anchored past whatever the
     * shared state already remembers about us (doc 39 §2.7) — a peer that
     * re-enters the same floor would otherwise restart at 1 under a
     * watermark of 12 and be silently muted for the rest of it.
     */
    private trapReportSeq = 0;
    /**
     * Walls WE broke on this floor (Absolute Mover), by tile key, kept for
     * the floor rather than until their `wallBroken` lands. The `breakWall`
     * intent rides the single floor outbox, which re-sends it until the host
     * acknowledges it, and the host orders `wallBroken` before that
     * acknowledgement. What the outbox cannot cover is a snapshot that never
     * heard of an event it already retired (a handover to a host that never
     * saw the other stream): the wall stays open on our floor and closed on
     * the host's. So every adoption re-sends each of ours the ledger lacks
     * (`syncFloorWalls`), which is the same claim made again, and the host
     * answers a wall already open with silence.
     */
    private readonly ownWallBreaks = new Map<string, GridPos>();

    private readonly _round = signal(0);
    /**
     * Co-op turn clocks (owner report 2026-09-30): peer id → the epoch ms at
     * which that player's turn times out, for every player the round is
     * waiting on. Empty with fewer than two players standing on the floor —
     * alone there is no timer at all. Every client derives the same clocks
     * from the same ordered events (`updateTurnClocks`), so the countdown
     * over a sprite agrees on both screens to within a network hop; only
     * the HOST acts on one (`onTurnClockExpired`).
     */
    private readonly _turnClocks = signal<ReadonlyMap<string, number>>(new Map());
    private readonly _myTurn = signal(true);
    private readonly _roundPeers = signal<RoundPeerStatus[]>([]);
    private readonly _syncing = signal(false);
    /** Live sparring match (doc 25 §4), or null on a co-op floor. */
    private readonly _match = signal<DojoMatchState | null>(null);
    /** Last action label per peer, reset each round (HUD flavor). */
    private lastActions = new Map<string, string>();

    /** Current world round (doc 10 §3). */
    readonly round = this._round.asReadonly();
    /** Peer id → epoch ms their co-op turn times out (see `_turnClocks`). */
    readonly turnClocks = this._turnClocks.asReadonly();
    /** Do I still have actions left this round? Gates the local engine. */
    readonly myTurn = this._myTurn.asReadonly();
    /** Callers parked in `whenMyTurn`, released the moment the gate opens. */
    private myTurnWaiters: (() => void)[] = [];
    /**
     * Reports raised while one of our strikes resolves, held until that
     * strike is on the wire (doc 51 §1; `holdStrikeReports`). Null = none.
     */
    private strikeReports: (() => void)[] | null = null;
    /**
     * FLOOR HOST: our own strikes, resolved by our engine and waiting for
     * their `attack` intent to come round our own queue (doc 55 ticket 6),
     * by that intent's seq. The intent is what the outbox numbers, dedupes
     * and retries; this is what turns it into a `strikeResolved`.
     */
    private ownStrikes = new Map<number, HostStrikeOutcome>();
    /** Per-peer spent/allowance/last-action — the round HUD reads this. */
    readonly roundPeers = this._roundPeers.asReadonly();
    /** A floor is being synced. A real signal — `this.state` is a plain
     *  field, so a computed over it would never recompute. */
    readonly isSyncing = this._syncing.asReadonly();
    /** The live sparring match, or null in co-op (doc 25 §4). */
    readonly match = this._match.asReadonly();

    /** Item actions awaiting an ordered outcome or refusal. */
    private readonly ownItems = new Map<number, string>();
    /** Our host-resolved throws awaiting an outcome or refusal (doc 55 ticket 8). */
    private readonly ownThrows = new Set<number>();
    /**
     * FLOOR HOST: enemies our OWN host-resolved throws knocked out. Our engine
     * did not defeat them — the resolver only wrote their HP — so the ordered
     * `enemyDefeated` settles them here as it does a teammate's kill.
     */
    private readonly ownThrowKills = new Set<string>();
    /**
     * FLOOR HOST, host-combat floor: resolve a thrown item that carries its
     * thrower's sheet (doc 55 ticket 8) — ours included — and return the
     * outcome, or why it was refused. Called once `FloorHost` admitted it.
     */
    onThrowIntent?: (
        from: string,
        seq: number,
        intent: Extract<FloorIntent, { kind: 'throwItem' }>,
    ) => HostThrowOutcome | StrikeRefusal;
    /** The floor host refused one of OUR throws; its spend is released already. */
    onThrowRefused?: (seq: number, reason: StrikeRefusal) => void;
    onItemRefused?: (itemKey: string) => void;
    onItemIntent?: (from: string, seq: number, intent: Extract<FloorIntent, { kind: 'useItem' }>) => ItemResolution | StrikeRefusal;
    onItemUsed?: (item: Extract<FloorEventBody, { kind: 'itemUsed' }>, hosting: boolean) => void | Promise<void>;

    /**
     * Scene callback: another peer's optimistic claim beat ours — roll back.
     * `holderId`: the ally whose hand it went into (`claimItem`'s `holderId`).
     */
    onClaimRejected?: (at: GridPos, itemKey: string, count: number, holderId?: string) => void;
    /**
     * The host found us too far from an item we picked up, and nobody has it
     * (doc 100 §4.8): undo the pickup and leave the item on the floor.
     * `kept`: it went into our bag or a hand (`claimItem`'s `kept`), and
     * `holderId` says whose hand.
     */
    onClaimOutOfReach?: (at: GridPos, itemKey: string, count: number, kept: boolean, holderId?: string) => void;
    /** Scene callback: a tile's item is spent (somebody else claimed it) —
     *  take it off OUR floor so it can never be offered a second time. */
    onPeerClaimedItem?: (at: GridPos, itemKey: string) => void;
    /** A thrown supportive item landed on a peer (everyone hears; the
     *  target owner applies the effect, others just narrate). */
    onPeerItemApplied?: (targetPeerId: string, byPeerId: string, itemKey: string) => void | Promise<void>;
    /** A player's move landed on another player (`attackHitPeer`). Only the
     *  target's own client makes the reported hit real. */
    onPeerAttackApplied?: (
        targetPeerId: string,
        byPeerId: string,
        hit: PeerHit & {
            /** Attacker's move VFX — a spar's hits ARE the show (doc 25 §6). */
            vfx?: PeerVfxHit[];
        },
        moveName?: string,
    ) => void | Promise<void>;
    /**
     * Scene callback: OUR optimistic move lost host arbitration — warp the
     * local player back to the authoritative tile (doc 10 §4 anti-drift).
     */
    onMoveRejected?: (at: GridPos, reason: 'occupied' | 'allowance') => void;
    /**
     * The host moved US one step in a teammate swap (doc 10 §3.1): `mutual`
     * when we walked into each other and it spent our turn (since
     * 2026-11-06), otherwise a free trade: Volt Switch's, ordered behind
     * the strike that made it, whose log already says so (or an older
     * host's one-sided walk-through).
     */
    onSwapped?: (at: GridPos, mutual: boolean) => void;
    /** Unstuck's last step: the host set this player down on `to`, ourselves or a teammate. */
    onAshore?: (peerId: string, to: GridPos) => void;
    /** The host would not set us down after all: the floor had changed by the time it heard. Nothing was spent. */
    onAshoreRefused?: () => void;
    /** Whether we ourselves are cut off right now (`PeerPresence.cof`), live: presence has no entry for us. */
    selfCutOff?: () => boolean;
    /** Our `ashore` intent, until it is ordered or answered with nothing. */
    private ashoreAsk: number | null = null;
    /** Fallen-player callback: a teammate spent a Reviver Seed on us (§5). */
    onRevived?: (byPeerId: string) => void;
    /**
     * ANY player stood back up, us included (§5). The reviver closes its
     * pending-seed ledger off this, so it also fires for a body somebody
     * ELSE got to first — which is exactly the case a self-only callback
     * cannot see, and the one where our own seed is still owed a verdict.
     */
    onPeerRevived?: (peerId: string, byPeerId: string) => void;
    /**
     * OUR revive was refused (nobody down under that id — they already stood
     * up, or presence ran ahead of the host). The seed is already spent, so
     * this is the refund signal; the twin of `onClaimRejected`.
     */
    onReviveRejected?: (targetPeerId: string) => void;
    /**
     * OUR revive left the outbox with no answer we saw (doc 55 §4.6): a
     * snapshot covered its seq, so the host applied it, but the
     * `peerRevived` / `reviveRejected` that said how was inside the history
     * the snapshot replaced. `stillDown` is the snapshot's own verdict: the
     * body is still on the downed list, so our seed stood nobody up and is
     * owed back. Not down any more reads as the revive having happened.
     */
    onReviveUnanswered?: (targetPeerId: string, stillDown: boolean) => void;
    /**
     * Our `reviveTeammate` intents still owed a verdict, by PAYLOAD rather
     * than seq: a handover renumbers the outbox (`rebaseOutbox`) but keeps
     * each entry's payload object, so the payload is what survives every
     * rewrite. Value = the body the seed was spent on.
     */
    private readonly ownRevives = new Map<FloorIntent, string>();
    /**
     * Items that left our bag on an intent still in the outbox (doc 39 §3.1
     * step 11): an `owed` drop, a hit report, a host-resolved throw. Keyed
     * by PAYLOAD for the reason `ownRevives` is. An entry leaves silently
     * once its payload leaves the outbox (the host's watermark or a snapshot
     * covered it, so it arrived); what is left when the floor ends is
     * `takeUnsentItems`'s. The floor host never registers one: its own
     * intents are handled inline and cannot go astray.
     */
    private readonly owedItems = new Map<FloorIntent, OwedItem>();
    /**
     * FLOOR HOST: the decoys standing on our board (doc 55 §4.12), read when
     * an event that carries the list is broadcast. Set by the scene that owns
     * the engine, cleared with the floor.
     */
    hostDecoys?: () => DecoyState[];
    /** Not the host: the host's decoy list arrived; make our board match it. */
    onDecoysSynced?: (decoys: readonly DecoyState[]) => void;
    /** FLOOR HOST: the last decoy list we sent was not empty (so an empty one is owed). */
    private decoysOnWire = false;
    /**
     * Not the host: the floor's weather as the host set it (`weatherSet`),
     * from its event or from a snapshot we took. `announce` is the host's ask
     * to say it in the log (an arrival's sky, an ability's, a cold join's
     * first sight of it). The scene makes its store's sky this one.
     */
    onWeatherSynced?: (weather: SharedFloorWeather, announce: boolean) => void;
    /**
     * A teammate's KO was ordered first — remove the enemy from our sim,
     * and take our cut of the EXP if we were in that fight. `participants`
     * is the host's frozen roster (see `enemyDefeated`); we are in it when
     * we were ever inside combat range of that enemy while it lived.
     */
    onEnemyDefeated?: (enemyId: string, byPeerId: string, participants: readonly string[]) => void;
    /**
     * A teammate committed one STEP onto this tile (ordered, per-step — the
     * reliable stream, as opposed to sampled presence). Tile triggers that
     * must not be missed hang off this.
     */
    onPeerStepped?: (peerId: string, to: GridPos) => void;
    /**
     * A teammate's item hit the floor — put it on our tile state too.
     * `catchIt` is set when the item was thrown to US (doc 06 §3.6): once it
     * is on our floor, we pick it up. `byPeerId` dropped it: a thrown item
     * is reported at the thrower's landing, which may be before ours.
     */
    onPeerItemDropped?: (at: GridPos, itemKey: string, count: number, catchIt: boolean, byPeerId: string) => void;
    /**
     * Goods out of another player's bag are ours now: our claim on them won
     * (doc 100 §4.8). Once per pickup, and never for the floor's own loot,
     * our own drop or an item nobody's bag took (`claimItem`'s `kept`).
     */
    onGoodsTaken?: (goods: ReceivedGoods) => void;
    /**
     * Somebody ELSE snatched the item on this tile — take it off our floor.
     *
     * The other half of `onClaimRejected`, and the half that was missing:
     * rollback only ever reached a client that had ALREADY picked the item
     * up, so a bystander (very much including the host) kept rendering an
     * item that was gone and could walk over and take it again. Every
     * resolved claim now reaches every client, and this is where the item
     * stops existing on the ones that did not win it.
     */
    onItemSnatched?: (at: GridPos, byPeerId: string) => void;
    /**
     * A teammate picked an item up: the pickup sound (doc 10 §2's claims,
     * owner 2026-10-27). Once per pickup: only a verdict that newly settles
     * its tile, so the host re-asserting a standing verdict to a slow
     * winner stays quiet, and never for an item a Pokémon trap consumed.
     * Our own pickups sound locally, at the step, through `ITEM_PICKED_UP`.
     */
    onPeerPickedUp?: (itemKey: string, byPeerId: string) => void;
    /** An ordered find-item claim: transfer its sole copy and record owner evidence. */
    onMissionItemClaimed?: (
        missionId: string,
        claimantPeerId: string,
        recipientPeerId: string,
        itemKey: string,
        count: number,
        ownerPending: boolean,
        recipientUnavailable: boolean,
    ) => void;
    /**
     * The shared item ledger changed wholesale — a joiner's first snapshot,
     * or a heal after a desync. The scene reconciles its own floor against
     * it: claimed tiles lose their item, dropped ones gain it. This is what
     * makes a mid-floor joiner see exactly the items still unclaimed.
     */
    onFloorItemsSynced?: (ledger: { at: GridPos; item: FloorItemInstance }[]) => void;
    /**
     * A teammate's floor resolved a trap (doc 30 §1.2). Fires on every
     * client EXCEPT the reporter — whose own sim already ran it — so the
     * tile is revealed, drawn, and (when it was smashed) taken off the
     * floor everywhere at once, and a shared target gets the resolved
     * status/stage effect rather than a re-rolled one.
     */
    onTrapResolved?: (trap: ReplicatedTrap) => void;
    /**
     * The shared TRAP ledger changed wholesale — a joiner's first snapshot,
     * or a heal after a desync. The twin of `onFloorItemsSynced`: the floor
     * itself is seeded and identical everywhere, so only what the party has
     * walked onto since has to be reconciled.
     */
    onFloorTrapsSynced?: (ledger: { at: GridPos; trap: FloorTrapState }[]) => void;
    /**
     * A wall on this floor is open ground now (`wallBroken`). Fires once per
     * ordered event that actually opened the tile in the shared state, so a
     * repeat the reducer ignored never fires, and it fires for the breaker
     * too: its scene broke the wall at the step, and applying it again is a
     * no-op there.
     */
    onWallBroken?: (at: GridPos) => void;
    /**
     * The shared BROKEN-WALL ledger changed wholesale: a snapshot adopted on
     * a cold join, a rejoin, a handover or a desync heal. The twin of
     * `onFloorTrapsSynced`: the walls are seeded and identical everywhere,
     * so the list is every wall the party has broken since, and the scene
     * opens each one it still has standing.
     */
    onFloorWallsSynced?: (walls: GridPos[]) => void;
    /**
     * The shared ENEMY roster changed wholesale — a snapshot adopted on a
     * cold join, a handover or a desync heal (doc 51 §3). The third twin of
     * `onFloorItemsSynced`, and the one that was missing: without it the
     * reducer took the host's roster and the scene kept its own, so the next
     * hash agreed while the screens still differed. The scene makes its
     * bodies match (`planEnemyRosterRepair`).
     */
    onEnemiesAdopted?: (roster: SharedEnemyRoster) => void;
    /**
     * Somebody (maybe us) robbed this floor's Kecleon shop (doc 30 §1.3) —
     * every client turns its shopkeeper hostile off this ordered event, and
     * the host is the one that pours the wave in.
     */
    onShopTurnedHostile?: (byPeerId: string) => void;
    /** Payment/return ordered by the host; returns must reappear everywhere. */
    onShopDebtSettled?: (
        peerId: string,
        action: 'paid' | 'returned',
        items: ShopDebtEntry[],
    ) => void;
    /**
     * The host's floor clock ran out (doc 30 §1.3): the wind takes the whole
     * party, so every non-host settles the same collapse off this event
     * rather than off its own copy of the counter.
     */
    onWindEjected?: () => void;
    /**
     * The party's story scene moved (`scene-sync.ts`): a host-ordered
     * `scenePhase` applied, or a snapshot adopted with another scene in it.
     * Fired on every client, the host's own included.
     */
    onScenePhase?: (scene: FloorSceneState) => void;
    /** The host spawned a reinforcement — replicate it locally (non-hosts). */
    onEnemyReinforced?: (spawn: {
        enemyId: string;
        species: string;
        level: number;
        at: GridPos;
        shiny?: boolean;
        coatDraw?: number;
    }) => void | Promise<void>;
    /** Host-ordered enemy turn (doc 10 §2 upgrade) — non-hosts replay it. */
    onEnemyActed?: (act: {
        enemyId: string;
        action: 'move' | 'attack';
        direction: string;
        to?: GridPos;
        moveName?: string;
        at?: GridPos;
        hits?: ReplicatedHit[];
        end?: PeerShotEnd;
        swap?: boolean;
    }) => void | Promise<void>;
    /**
     * Authoritative enemy HP from the host — non-hosts clamp their copy.
     * `byPeerId`: whose strike did it, when one did (the damage number
     * waits for that strike's hit, doc 51 §2).
     */
    onEnemyHpSet?: (enemyId: string, hp: number, byPeerId?: string) => void;
    /**
     * A peer's move put status/stage effects on an enemy — apply to our
     * copy. `ended` is the host's: statuses its copy lost (`hostEndEnemyStatuses`).
     */
    onEnemyEffect?: (e: {
        enemyId: string;
        byPeerId: string;
        status?: string[];
        boosts?: Record<string, number>;
        ended?: string[];
    }) => void;
    /** Host only: a peer's hit landed — apply to the authoritative enemy copy. */
    onEnemyDamageIntent?: (enemyId: string, damage: number, fromPeerId: string) => void;
    /**
     * FLOOR HOST (doc 55 §4.3): resolve a teammate's `strike` on our engine
     * — fold its sheet onto their mirror, stand it on its ordered tile, run
     * `resolvePartyStrike` — and return the outcome, or why the sheet was
     * refused. Called only once `FloorHost` admitted the strike (allowance,
     * not downed, not on the stairs), exactly once per seq.
     */
    onStrikeIntent?: (
        fromPeerId: string,
        seq: number,
        intent: Extract<FloorIntent, { kind: 'strike' }>,
    ) => HostStrikeOutcome | StrikeRefusal;
    /**
     * A strike the floor host resolved, on every client except the
     * attacker's own: swing, particles, numbers, log. Off the host it also
     * applies the outcome to our copies (the host's engine already did).
     */
    onStrikeResolved?: (
        strike: Extract<FloorEventBody, { kind: 'strikeResolved' }>,
        hosting: boolean,
    ) => void | Promise<void>;
    /**
     * The floor host would not resolve one of OUR strikes (doc 55 §4.4). Its
     * spend is already released by the time this runs: the turn gate opens on
     * the refusal, not on the receipt behind it.
     */
    onStrikeRefused?: (seq: number, reason: StrikeRefusal) => void;
    /**
     * The floor host resolved one of OUR strikes (doc 55 §4.4): on a
     * non-host attacker's screen, the outcome its predicted swing was
     * waiting for. The host's own strikes never come back here — its engine
     * resolved them.
     */
    onOwnStrikeResolved?: (strike: Extract<FloorEventBody, { kind: 'strikeResolved' }>) => void;
    /** Cosmetic outcomes only; the owner already renders its real body. */
    onPeerHit?: (peerId: string, hit: ReplicatedHit, delayMs: number) => void;
    onPeerCue?: (cue: Extract<FloorEventBody, { kind: 'peerCue' }>) => void;
    /** A teammate threw an item that met nothing the host owns — replay it (visual). */
    onPeerThrew?: (t: Extract<FloorEventBody, { kind: 'peerThrew' }>) => void;
    /** A teammate attacked — replay the swing on their ghost (visual). */
    onPeerActed?: (act: {
        peerId: string;
        direction: string;
        moveName?: string;
        vfx?: PeerVfxHit[];
    } & PeerStrikeTiming) => void;
    /** A teammate lost its turn, and the two-turn move it was charging with it (`peerWaited.chargeLost`). */
    onPeerChargeLost?: (peerId: string) => void;
    /**
     * The round completed — every client runs exactly ONE world tick
     * (enemy + world phases). The host's tick also simulates enemy AI and
     * broadcasts the resulting enemyActed events. `ages`: this round took a
     * turn of ours, so its tick runs our own upkeep (`OwnUpkeep`).
     */
    onRoundAdvanced?: (round: number, ages: boolean) => void | Promise<void>;
    /**
     * The floor's round counter was REPLACED rather than advanced: we
     * adopted a whole floor (a cold join, or the handover to a host that
     * built the floor after us) at `round`. The next `onRoundAdvanced` is
     * `round + 1`. The scene re-anchors the engine's own round ledger here
     * (`TurnEngine.rebaseExternalRound`).
     */
    onRoundRebased?: (round: number) => void;
    /**
     * The host resolved this player's turn as a wait: they sat on it past
     * `BALANCE.coopTurnTimeoutMs` (owner report 2026-09-30). Ordered, so
     * every client hears it at the same seq; the scene logs it.
     */
    onTurnTimedOut?: (peerId: string) => void;
    /** Sparring: a seat went down (doc 25 §5) — the arena narrates it. */
    onPeerFainted?: (peerId: string, byPeerId?: string) => void;
    /** Sparring: a seat gave up, or the sweep proved them gone. */
    onPeerForfeited?: (peerId: string, reason: 'quit' | 'disconnect') => void;
    /**
     * Sparring: the game is decided. Fired on EVERY client with the same
     * arguments — the result screen and its live-region announcement hang
     * off this, not off local guesswork about who is still standing.
     */
    onMatchEnded?: (result: DojoMatchResult, game: number) => void;
    /** Sparring: the next game of a best-of series began. */
    onMatchRestarted?: (game: number) => void;
    /**
     * Our own live HP, for the host's faint cross-check and the turn-limit
     * tiebreak. Owner-authoritative HP reaches the host through presence for
     * everyone ELSE; presence never carries our OWN entry, and even if it
     * did it would be a 3-second echo of a number the local engine already
     * owns — so the scene supplies the live pair here.
     */
    selfVitals?: () => { hp: number; maxHp: number };

    isHosting(): boolean {
        return this.host !== null;
    }

    /**
     * Every party member's build speaks the ordered scene (presence `ssv`,
     * `scene-sync.ts`). While one does not, the host orders nothing (an
     * older build would drop `scenePhase`, read the gap as lost events and
     * desync), the scene stays out of the state hash, and a guest goes on
     * unordered, as every client did before the ordered scene existed.
     */
    partySpeaksScene(): boolean {
        return this.session.peers().every(peer => peer.ssv === 1);
    }

    /**
     * Every party member's build speaks a Hiding floor's `hiding` phase
     * (presence `hsv`, doc 71 §15 item 7) as well as the ordered scene. A
     * Hiding floor plays only then: an older build would drop the phase and
     * refuse the snapshots that carry it. Every client reads the same
     * presence, so the whole party makes the same call.
     */
    partySpeaksHiding(): boolean {
        return this.partySpeaksScene() && this.session.peers().every(peer => peer.hsv === 1);
    }

    /** The story scene as the floor host last ordered it, or null (`scene-sync.ts`). */
    scene(): FloorSceneState | null {
        return this.state?.scene ?? null;
    }

    /**
     * FLOOR HOST: move the party's story scene (`scene-sync.ts`). Ordered on
     * the stream like any host event, so every guest applies it in order and
     * a guest that missed it heals through the hash. A non-host, or a move
     * the scene record would not take (a repeat, a step back), sends nothing.
     * True when it went out.
     */
    hostAnnounceScenePhase(sceneId: string, phase: ScenePhase, step = 0): boolean {
        if (!this.host || !this.state || !this.partySpeaksScene()) return false;
        const current = this.state.scene;
        if (advanceScene(current, { sceneId, phase, step }) === current) return false;
        this.broadcastAndApply([this.host.scenePhase(sceneId, phase, step)]);
        return true;
    }

    /**
     * We hold a co-op floor, whose host resolves every strike (doc 55 §4.3):
     * our own strikes go out as `strikeResolved` (`submitHostStrike`). False
     * on a spar, whose hits stay owner-authoritative (doc 25).
     */
    hostResolvesCombat(): boolean {
        return this.host !== null && this.state !== null && !isSparring(this.state);
    }

    /**
     * We are NOT this co-op floor's host (doc 55 §4.4): our attacks go to it
     * as a `strike` at decision time and nothing about them is rolled here.
     * False on the host itself and on a spar. Since #6466 there is no
     * legacy floor to fall back to: the `combat` stamp is not read.
     */
    strikesViaHost(): boolean {
        return this.host === null && this.state !== null && !isSparring(this.state);
    }

    /** Authority named by the applied floor state. */
    currentHostId(): string | null {
        return this.state?.hostId ?? null;
    }

    /**
     * How far into the host's ordered event stream this client has actually
     * APPLIED (doc 10 §2) — `-1` off a floor.
     *
     * Diagnostics only, and the one number that makes two clients comparable:
     * every replicated thing on this floor is a function of the events up to
     * this seq, so two clients at the same seq must agree about the board and
     * two clients at different seqs have no reason to. `scripts/
     * mp-two-clients.mjs` gates its desync diff on it — without that it was
     * reporting the network's own delivery window (the host applies its enemy
     * batch the instant it broadcasts; the peer applies it ~80ms later) as a
     * bug, which is noise that hides the real one.
     */
    appliedSeq(): number {
        return this.state?.seq ?? -1;
    }

    /** True while an ordered event is still waiting on scene simulation. */
    isReplayPending(): boolean {
        return this.pendingEffects > 0 || this.pendingWork.length > 0;
    }

    // ─── sparring queries (doc 25 §4) ───

    /** Is this floor an arena rather than a co-op run? */
    isSparringFloor(): boolean {
        return this.state !== null && isSparring(this.state);
    }

    /** Team a peer fights for; co-op and spectators read as the ally team. */
    teamFor(peerId: string): string {
        return this.state ? teamOf(this.state, peerId) : CO_OP_TEAM;
    }

    /** Our own team id. */
    myTeam(): string {
        return this.teamFor(this.session.selfId);
    }

    /** Do we fight alongside this peer? Drives mirrors, HUD and targeting. */
    isTeammate(peerId: string): boolean {
        return this.teamFor(peerId) === this.myTeam();
    }

    /** Seated fighters in seat order ([] in co-op). */
    seats(): string[] {
        return this.state?.match?.seats ?? [];
    }

    /** Are we watching rather than fighting? (unseated peer in an arena) */
    isSpectator(): boolean {
        if (!this.state?.match) return false;
        return !this.state.match.seats.includes(this.session.selfId);
    }

    /** Is this seat out of the current game (KO'd or forfeited)? */
    isEliminated(peerId: string): boolean {
        const match = this.state?.match;
        if (!match) return false;
        return match.fainted.includes(peerId) || match.forfeited.includes(peerId);
    }

    /**
     * Has the HOST ordered this player down (owner report 2026-09-21)? The
     * shared answer, not presence: the scene drops a downed teammate's grid
     * mirror off this, so every client frees the tile on the same event
     * rather than whenever its own 100ms presence sample happens to land.
     */
    isDownedShared(peerId: string): boolean {
        return this.state !== null && isDowned(this.state, peerId);
    }

    /**
     * Has the HOST ordered this player onto the stairs (owner report
     * 2026-09-22)? The shared answer, like `isDownedShared` and for the same
     * reason: a waiter is out of the round and off the grid on EVERY client
     * at the same ordered event, not whenever each client's own 100ms
     * presence sample happens to carry `atStairs`.
     *
     * Also the authoritative echo our own wait is waiting for.
     */
    isAtStairsShared(peerId: string): boolean {
        return this.state !== null && isAtStairs(this.state, peerId);
    }

    /** Are WE the one who is down? */
    isSelfDowned(): boolean {
        return this.isDownedShared(this.session.selfId);
    }

    /** Reducer view of live enemy state — the puppet drift back-stop reads it. */
    enemyStates(): Record<string, EnemyLiveState> {
        return this.state?.enemies ?? {};
    }

    /**
     * The shared roster the scene's repair plans against, or null with no
     * floor running — "no floor" must never read as "no enemies", which
     * would plan every local body away.
     */
    sharedEnemyRoster(): SharedEnemyRoster | null {
        if (!this.state) return null;
        return {
            hosting: this.host !== null,
            enemies: this.state.enemies ?? {},
            defeated: this.state.defeatedEnemies,
        };
    }

    /** The host's announcement of a reinforcement, kept for the whole floor: alive, dead or never placed here. */
    announcedReinforcement(enemyId: string): EnemyReinforcement | undefined {
        return this.state?.reinforcements.find(spawn => spawn.enemyId === enemyId);
    }

    /** Reducer view of current escort identity, position and HP. */
    escortStates(): Record<string, EscortLiveState> {
        return this.state?.escorts ?? {};
    }

    /** HP carried from the preceding floor, or null when the escort did not survive it. */
    carriedEscort(escortId: string): EscortLiveState | null {
        const escort = this.carriedEscorts[escortId];
        return escort ? { ...escort, pos: { ...escort.pos } } : null;
    }

    /**
     * Our player is about to report a committed step: does its upkeep run
     * now? Not when the floor will charge the step to a round, whose tick
     * runs it (`OwnUpkeep`). Asked before the report, which can close that
     * round on the spot.
     */
    ownStepAges(to: GridPos, spd?: number): boolean {
        if (!this.state) return false;
        const self = this.session.selfId;
        return this.ownUpkeep.step(
            to,
            stepSpendsAction(this.state, self),
            clampAllowance(spd, this.state.peers[self]?.allowance ?? 1),
        );
    }

    /** Has the shared (host-ordered) state recorded this enemy as dead? */
    isEnemyDefeatedShared(enemyId: string): boolean {
        return this.state?.defeatedEnemies.includes(enemyId) ?? false;
    }

    /**
     * Who this enemy's EXP is owed to. Once the host has ordered the kill
     * this is its frozen roster; while the enemy lives it is our own
     * running ledger of who we have seen in range of it — which is what
     * the killer's client divides by under BALANCE.multiplayerXpShare
     * 'split' (it swings before the host answers).
     */
    defeatParticipants(enemyId: string): string[] {
        return this.state ? participantsFor(this.state, enemyId) : [];
    }

    /**
     * Was this enemy felled by regular attacks alone (owner 2026-12-07)?
     * Once the host has ordered the kill, its frozen verdict
     * (`enemyDefeated.regularOnly`); before, the shared ledger as it stands.
     * False with no floor, and for a kill an older host ordered.
     */
    regularOnlyKill(enemyId: string): boolean {
        return regularOnlyKill(this.state?.enemyRegularOnly, enemyId);
    }

    /** Our own position in the SHARED state — the self-drift check reads it. */
    selfSharedPos(): GridPos | null {
        const pos = this.state?.peers[this.session.selfId]?.pos;
        return pos ? { ...pos } : null;
    }

    /** Does the shared floor have a wild or an escort on our own tile? (Seated on arrival, `handleIntent`.) */
    sharesOwnTile(): boolean {
        const at = this.selfSharedPos();
        return !!at && !!this.state && (!!enemyAt(this.state, at) || !!escortAt(this.state, at));
    }

    /** Every tile the shared floor has somebody else on (`tilesOfOthers`). */
    tilesOfOthers(): GridPos[] {
        return this.state ? tilesOfOthers(this.state, this.session.selfId) : [];
    }

    /** Where the shared floor has every member of the party, us included. */
    memberTiles(): GridPos[] {
        return Object.values(this.state?.peers ?? {}).map(peer => ({ ...peer.pos }));
    }

    /** A teammate's host-ordered tile — collision mirrors read this, not presence. */
    peerSharedPos(peerId: string): GridPos | null {
        const pos = this.state?.peers[peerId]?.pos;
        return pos ? { ...pos } : null;
    }

    /**
     * Begin syncing a floor (call on every floor build in a party run).
     *
     * `sparring` turns the floor into an arena (doc 25 §6). It is applied
     * locally rather than announced, because every seat already received
     * the identical `dojoStart` payload before the floor was built — the
     * same trick the shared run seed uses. A spectator who arrives late
     * gets the match from the host snapshot instead.
     */
    startFloor(
        floor: number,
        sparring?: { ruleset: DojoRuleset; seats: string[]; bettingPoolId?: string },
        options?: {
            joiningInProgress?: boolean;
            /**
             * We have been out on this floor alone and open it now. Whoever
             * else stands on it holds only the floor its seed built, so none
             * of them is elected over us until it has taken ours: benched as
             * one that asked for the floor is (`isBenched`), since they asked
             * before anybody here could answer.
             */
            alreadyPlayed?: boolean;
            missionIds?: readonly string[];
            missionItems?: readonly MissionFloorItem[];
            escorts?: readonly EscortLiveState[];
            /** The detour room this is, as `PartyExit.from` names it; absent is the floor itself. */
            place?: number;
            /** The run's dungeon as presence names it (`inAnotherDungeon`); absent or '' tells nobody apart. */
            dungeonId?: string;
        },
    ): void {
        const carriedClaims = Object.keys(this.state?.missionItemClaims ?? {}).length > 0
            ? this.cloneMissionItemClaims(this.state!.missionItemClaims!)
            : this.cloneMissionItemClaims(this.carriedMissionItemClaims);
        this.stopFloor(true);
        this.place = options?.place ?? 0;
        // In a bout the seats say who is here, not the dungeon.
        this.dungeonId = sparring ? '' : (options?.dungeonId ?? '');
        this.coldJoin = options?.joiningInProgress === true;
        this.bettingPoolId = sparring?.bettingPoolId;
        if (options?.alreadyPlayed) {
            for (const { peerId } of this.peersHere(floor)) this.bench(peerId, 0);
        }
        if (sparring) this.sparArrivals = new Set(this.session.peers().map(peer => peer.peerId));
        const hostId = this.electFloorHost(floor);
        this.state = initialFloorState(floor, hostId, options?.missionIds);
        this.state = { ...this.state, missionItemClaims: carriedClaims };
        this.carriedMissionItemClaims = {};
        this.state = seedEscorts(this.state, options?.escorts ?? []);
        this.carriedEscorts = {};
        this.state = seedMissionFloorItems(this.state, options?.missionItems ?? []);
        if (sparring) {
            this.state = startSparringMatch(this.state, sparring.ruleset, sparring.seats);
        }
        // Every client stamps it, the host and the rest alike: the state hash
        // covers `combat`, so a peer that waited to hear it would pull a
        // snapshot on every floor. Nothing in this build reads it any more
        // (#6466); it stays for the builds before that, which go back to the
        // legacy outcome reports on a floor without it.
        this.stampHostCombat();
        if (hostId === this.session.selfId) {
            this.host = new FloorHost(floor, 0, () => this.session.throwReach());
        }
        this.publishHost();

        // The TRANSPORT's sender id, never `envelope.from` — that field is the
        // sender's own claim, and trusting it let any peer forfeit another
        // peer's seat or walk their sprite (F2; the table channel has carried
        // this exact rule since doc 26 §2).
        this.session.floorPlace = this.place;
        this.session.onFloorIntent = (envelope, fromPeerId, place) => {
            if (this.fromElsewhere(place) || this.inAnotherDungeon(this.presenceOf(fromPeerId))) return;
            if (isExitWord(envelope.intent)) {
                if (envelope.floor === undefined || envelope.floor === this.state?.floor) {
                    this.hearExitWord(fromPeerId, envelope.intent);
                }
                return;
            }
            this.enqueue(() => this.handleIntentEnvelope(fromPeerId, envelope));
        };
        this.session.onFloorEvent = (event, fromPeerId, place) => {
            if (event.floor === this.state?.floor && !this.fromElsewhere(place)) {
                this.hearPartedFloor(fromPeerId, event);
            }
            if (!this.isHostSender(fromPeerId)) {
                mplog('event', `ignored #${event.seq} from non-host ${sid(fromPeerId)}`);
                return;
            }
            if (event.floor !== this.state?.floor) return;
            this.joinHostPlace(place);
            if (this.fromElsewhere(place)) return;
            // Mid-handover the rightful host's stream is not ours to apply
            // yet — its seqs count a floor we have not taken. The snapshot we
            // are waiting for covers everything it has sent so far. A resync
            // waits on that same snapshot, for the same reason.
            if (this.handover || this.resyncing) return;
            // The host we follow left this floor for another, and orders again.
            if (this.hostAside === fromPeerId) {
                if (this.isCatchingUp()) return;
                this.hostAside = null;
                this.beginHandover(fromPeerId);
                return;
            }
            // Two hosts, found out by the rightful one's own stream: a link
            // that dropped long enough for each side to host alone, or a
            // teammate who built the floor late. This event counts THEIR
            // floor, so it is neither next in ours nor a gap in it. Stand
            // aside and take their floor (`reevaluateHost`: now, or at the
            // next tick while an effect is playing).
            if (this.host || this.mustHandOverTo(fromPeerId)) {
                this.reevaluateHost();
                return;
            }
            this.latestSeenSeq = Math.max(this.latestSeenSeq, event.seq);
            // The journal will supply these, including anything arriving while
            // a page's scene effects are still running. No unbounded live buffer.
            if (this.recovery) {
                // …unless the host we are waiting on has just been REPLACED.
                // A dead host never answers, so the in-flight request would
                // run out its timeout into a desync while the new host's
                // journal — followers retain the same bounded suffix — could
                // have served it all along. Re-point at whoever took over.
                if (
                    event.body.kind === 'hostChanged' &&
                    event.body.hostId === fromPeerId &&
                    fromPeerId !== this.recovery.hostId &&
                    this.isHostSender(fromPeerId)
                ) {
                    mplog('resync', `recovery host ${sid(this.recovery.hostId)} replaced by ${sid(fromPeerId)}`);
                    this.clearRecovery();
                    this.onRecoveryChanged?.(false);
                    this.enqueue(this.replayOf(event, fromPeerId));
                }
                return;
            }
            this.enqueue(this.replayOf(event, fromPeerId));
            // Read off the queue: applying it may be waiting on a prompt.
            if (isExitWord(event.body)) {
                this.hearNote(event);
                this.onPartyExit?.();
            }
        };
        this.session.onFloorHistoryRequest = (request, fromPeerId) => {
            if (!this.host || !this.state || this._desync() || request.floor !== this.state.floor) return;
            this.session.sendFloorHistoryPage(this.journal.page(request, this.state.seq), fromPeerId);
        };
        this.session.onFloorHistoryPage = (page, fromPeerId) => this.receiveHistoryPage(page, fromPeerId);
        this.session.onSnapshotRequest = peerId => {
            // Before answering: a handover we began towards this asker (its
            // presence reached the floor before its request did) is abandoned
            // here, and the answer then comes from the host we still are.
            this.benchSnapshotRequester(peerId);
            if (!this.host && peerId === this.streamAuthor && this.state?.match === undefined) {
                this.hostAside = peerId;
                this.followHostAside();
            }
            if (this.handover) this.retargetHandover();
            // …or the floor is being handed to us, and its host asked before
            // our next tick made us the new one: unanswered, it waits out a
            // whole sweep with its input shut.
            else if (!this.host) this.reevaluateHost();
            if (this.host && this.state) {
                // What we hold of theirs past a hole may be numbered for the
                // floor they leave: released later, it would be played on ours.
                // One that is for us is not acknowledged, and comes again.
                this.bufferedIntents.delete(peerId);
                this.intentAhead = { ...this.intentAhead, [peerId]: [] };
                // With what we have ordered and not played yet: the others
                // are past it, and refuse a floor older than their own. A
                // move decision can hold our queue for as long as it is open
                // (doc 97 §5.1), and unanswered guests would desync.
                this.session.sendSnapshot(this.withQueued(this.state), peerId);
            }
        };
        this.session.onSnapshot = (snapshot, fromPeerId, place) => {
            // A snapshot replaces the ENTIRE floor, so it is the one payload
            // that must come from the host and nobody else (F3).
            if (!this.isHostSender(fromPeerId)) {
                mplog('resync', `ignored snapshot from non-host ${sid(fromPeerId)}`);
                return;
            }
            if (snapshot.floor !== this.state?.floor) return;
            this.joinHostPlace(place);
            if (this.fromElsewhere(place)) return;
            // Asked for while a prompt or an effect holds us (the sweep). We
            // still order a floor, so it is taken once we have stood aside.
            if (this.host) return;
            if (this.handover) {
                if (fromPeerId !== this.handover.hostId) return;
                this.enqueue(() => {
                    if (this.handover?.hostId !== fromPeerId || snapshot.floor !== this.state?.floor) return;
                    this.adoptSnapshot(snapshot, fromPeerId, 'handover');
                });
                return;
            }
            if (this.resyncing) {
                this.enqueue(() => {
                    if (!this.resyncing || snapshot.floor !== this.state?.floor) return;
                    this.adoptSnapshot(snapshot, fromPeerId, 'resync');
                });
                return;
            }
            this.latestSeenSeq = Math.max(this.latestSeenSeq, snapshot.seq);
            // Here, whatever holds our queue: a prompt can stand open for
            // longer than the wait, and the host has answered.
            this.answerIntentRecovery();
            if (this.recovery) return;
            this.enqueue(() => {
                if (snapshot.floor !== this.state?.floor) return;
                if (snapshot.seq < this.state.seq) {
                    this.finishIntentRecovery();
                    return;
                }
                // Reducer snapshots omit personal HP/status/PP and the event
                // history. They cannot replace world ticks or combat effects.
                if (snapshot.seq > this.state.seq) {
                    if (this.canAdoptSnapshot()) {
                        this.adoptSnapshot(snapshot, fromPeerId, 'cold-join');
                        return;
                    }
                    this.recoverHistory(snapshot.seq, fromPeerId);
                    return;
                }
                if (snapshot.round !== this.state.round) {
                    // The same place in the stream and another round: ours is
                    // not the host's stream. Its floor is in hand, so take it.
                    this.noteDesync(
                        'snapshot-gap',
                        `Snapshot skips history: seq ${this.state.seq} → ${snapshot.seq}, round ${this.state.round} → ${snapshot.round}`,
                        false,
                    );
                    this.adoptSnapshot(snapshot, fromPeerId, 'resync');
                    this.noteResync('yes');
                    return;
                }
                mplog('resync', `applied host snapshot seq=${snapshot.seq}`);
                this.state = snapshot;
                this.streamAuthor = fromPeerId;
                this.intentOutbox = reanchorOutbox(
                    this.intentOutbox,
                    snapshot.intentSeen?.[this.session.selfId] ?? 0,
                );
                this.finishIntentRecovery();
                this.stairsTransitionSeq = Math.max(
                    this.stairsTransitionSeq,
                    stairsTransitionWatermark(snapshot, this.session.selfId),
                );
                this.shopTransactionSeq = Math.max(
                    this.shopTransactionSeq,
                    shopTransactionWatermark(snapshot, this.session.selfId),
                );
                // The snapshot carries the item ledger, so this is both the
                // late joiner's first sight of which items are already gone
                // and the heal for a client whose `claimItem` was lost —
                // the one divergence the event stream itself cannot repair.
                this.syncFloorItems();
                this.syncFloorTraps();
                this.syncFloorWalls();
                // The desync heal proper (doc 51 §3): a hash that disagreed
                // over the roster is fixed in the SCENE here, or the next
                // hash agrees and the screens still differ.
                this.syncFloorEnemies();
                if (snapshot.weather) this.onWeatherSynced?.(snapshot.weather, false);
                this.refreshRoundSignals();
            });
        };

        // Cold join (doc 10 §2): we are building a floor the party has been
        // fighting on for a while. Ask the host for it straight away rather
        // than waiting out the 5s hash or the party's next action —
        // `canAdoptSnapshot` decides what may be done with the answer.
        if (this.coldJoin && hostId !== this.session.selfId) {
            this.requestSnapshot(floor);
        }

        // Periodic desync fingerprint from the host (doc 10 §4)
        this.hashTimer = setInterval(() => this.broadcastOrCheckHash(), BALANCE.floorHashIntervalMs);
        // Presence-driven floor membership (2026-07-14): peers leave the
        // round roster ONLY when presence proves they're gone
        this.sweepTimer = setInterval(() => {
            this.noteParted();
            // A snapshot request is one unacknowledged message, and the host
            // we are waiting on may not have built the floor when it landed.
            // So is a host's that is to stand aside for a newer floor and
            // cannot yet: asking is what keeps it benched on the others.
            if (this.state && (this.handover || this.resyncing || this.standsAside())) this.requestSnapshot(this.state.floor);
            // …and the scene stops calling `reevaluateHost` while we catch up.
            if (this.coldJoinPending()) this.followColdJoinElection(true);
            // The scene's presence tick is the usual caller, and it skips
            // the call for a whole boss intro or cutscene
            // (`syncFloorProtocol`): two hosts left by a link drop there
            // stayed two hosts until the scene ended (launch day
            // 2026-12-02). The heal is the WRONG host demoting itself and
            // taking the rightful one's floor, so the sweep asks only while
            // we host; promotion stays the scene's (and the arrival
            // grace's) to time.
            // So does a recovery or a resync whose host has left (`followRecoveryHost`),
            // and a handover whose new host left before it answered
            // (`retargetHandover`): input stayed shut for the whole wait.
            else if (this.host || this.handover || this.recovery || this.resyncing) this.reevaluateHost();
            if (this.recovery?.waiting && Date.now() - this.recovery.askedAt >= INTENT_RESEND_INTERVAL_MS) this.askForHistory();
            this.sweepIntentOutbox();
            this.sweepDepartedPeers();
            this.restateExit();
            this.releaseLeave();
        }, FLOOR_SWEEP_INTERVAL_MS);
        this._syncing.set(true);
        this.refreshRoundSignals();
    }

    /**
     * Round lockstep needs the full roster BEFORE anyone acts: seed every
     * party peer expected on this floor so a client that lands first can't
     * advance rounds solo while teammates are still loading (the join-race
     * world ticks were a root desync source). Spawn tiles are deterministic
     * (same seeded BFS on every client), so no coordination is needed.
     * Peers who never show up (sat out in the hub / disconnected) are
     * removed by the presence sweep within seconds.
     */
    seedExpectedPeers(peers: { peerId: string; pos: GridPos; roomIndex?: number }[]): void {
        if (!this.state) return;
        const arrived = new Set(this.peersHere(this.state.floor).map(peer => peer.peerId));
        for (const peer of peers) {
            // Not expected here: they are out on a run of their own.
            if (this.inAnotherDungeon(this.presenceOf(peer.peerId))) continue;
            if (peer.peerId !== this.session.selfId && !arrived.has(peer.peerId)) {
                this.floorArrivals.set(peer.peerId, Date.now() + BALANCE.floorArrivalGraceMs);
            }
            if (this.state.peers[peer.peerId]) continue;
            this.state = upsertPeer(this.state, peer.peerId, peer.pos, peer.roomIndex);
        }
        // Election must use the same expected roster as turn quorum before
        // our first local intent can be acknowledged by a temporary host.
        this.reevaluateHost();
        this.refreshRoundSignals();
    }

    /**
     * Seed the shared live-enemy map from the deterministic floor spawn —
     * gives snapshots and drift reconciliation an authoritative position
     * for enemies that have never moved (doc 10 §2).
     */
    seedFloorEnemies(entries: SeededEnemy[]): void {
        if (!this.state) return;
        this.state = seedEnemies(this.state, entries);
        this.refreshRoundSignals();
    }

    /** Seed deterministic Kecleon stock into the same ledger claims use. */
    seedFloorShop(entries: { at: GridPos; itemKey: string; count: number; price: number }[]): void {
        if (!this.state) return;
        this.state = seedShopItems(this.state, entries);
        this.refreshRoundSignals();
    }

    stopFloor(preserveMissionItemClaims = false): void {
        if (preserveMissionItemClaims && this.state) {
            this.carriedMissionItemClaims = this.cloneMissionItemClaims(
                this.state.missionItemClaims ?? {},
            );
            const carried = Object.keys(this.state.carriedEscorts ?? {}).length > 0
                ? this.state.carriedEscorts!
                : Object.fromEntries(
                    Object.entries(this.state.escorts ?? {})
                        .filter(([, escort]) => !escort.defeated && escort.hp > 0),
                );
            this.carriedEscorts = this.cloneEscortStates(carried);
        } else if (!preserveMissionItemClaims) {
            this.carriedMissionItemClaims = {};
            this.carriedEscorts = {};
        }
        this.floorArrivals.clear();
        this.snapshotRequesters.clear();
        this.parted.clear();
        this.onFloorBefore = new Set();
        this.otherHosts.clear();
        this.hostAside = null;
        this.dungeonId = '';
        this.clearIntentRecovery();
        if (this.bettingPoolId) this.session.onSparArenaState?.(this.bettingPoolId, null);
        this.bettingPoolId = undefined;
        this.sparArrivals.clear();
        this.floorGeneration++;
        this.coldJoin = false;
        this.clearRecovery();
        this.clearHandover();
        this.streamAuthor = null;
        this.journal.clear();
        this.latestSeenSeq = 0;
        this.onRecoveryChanged = undefined;
        this.onIntentGiveUp = undefined;
        // The floor's outbox goes with it below; a revive still in it is the
        // scene's to refund on the next floor build (its own ledger).
        this.ownRevives.clear();
        // Unsent items are read by `takeUnsentItems` before this; nothing
        // owed crosses a floor.
        this.owedItems.clear();
        this.onReviveUnanswered = undefined;
        this.hostDecoys = undefined;
        this.onDecoysSynced = undefined;
        this.decoysOnWire = false;
        this.onWeatherSynced = undefined;
        this.pendingWork = [];
        this.pendingEffects = 0;
        this.worldTickPending = false;
        this.pendingWorldReports = [];
        this._desync.set(null);
        this.reportFloor();
        this.lastDesyncReason = null;
        this.lastUnstuck = null;
        this.endResync('left');
        this.outOfStepSince = null;
        this.engineDiagnostics = undefined;
        this.ownItems.clear();
        this.ownThrows.clear();
        this.ownThrowKills.clear();
        this.onThrowIntent = undefined;
        this.onThrowRefused = undefined;
        this.onItemRefused = undefined;
        this.onItemIntent = undefined;
        this.onItemUsed = undefined;
        this.onPeerHit = undefined;
        this.onPeerChargeLost = undefined;
        this.onPeerCue = undefined;
        this.onRoundAdvanced = undefined;
        this.onRoundRebased = undefined;
        this.onTurnTimedOut = undefined;
        this.onMatchEnded = undefined;
        this.onMatchRestarted = undefined;
        this.selfVitals = undefined;
        this.onAshore = undefined;
        this.onAshoreRefused = undefined;
        this.selfCutOff = undefined;
        this.ashoreAsk = null;
        this.onDesync = undefined;
        this.onReplayPending = undefined;
        this.onFloorAdopted = undefined;
        this.onScenePhase = undefined;
        this.onMissionCompleted = undefined;
        this.onPeerLeftRun = undefined;
        this.onPeerSwept = undefined;
        this.onEscortMoved = undefined;
        this.onEscortHpSet = undefined;
        this.onEscortDefeated = undefined;
        this.onEscortRevived = undefined;
        this.onEscortDamageIntent = undefined;
        this.state = null;
        this.host = null;
        this.publishHost();
        this.pendingClaims.clear();
        this.dropperNames.clear();
        // A trap report belongs to the floor it was sprung on (doc 39 §2.7):
        // the seq space is per floor and the next floor's watermarks start
        // empty, so anything still in flight across the transition is
        // genuinely lost — correctly, since the tile it named is gone.
        this.pendingTrapReports.clear();
        this.trapReportSeq = 0;
        this.onTrapResolved = undefined;
        this.onFloorTrapsSynced = undefined;
        // A broken wall belongs to its floor the way a trap report does: the
        // next floor is new rock, and its ledger starts empty.
        this.ownWallBreaks.clear();
        this.onWallBroken = undefined;
        this.onFloorWallsSynced = undefined;
        this.onEnemiesAdopted = undefined;
        this.onShopTurnedHostile = undefined;
        this.onShopDebtSettled = undefined;
        this.stairsTransitionSeq = 0;
        this.moveDecision = false;
        this.restockOpen = false;
        this.leaveAsked = null;
        this.leaveNotBefore = 0;
        if (this.leaveGraceTimer) clearTimeout(this.leaveGraceTimer);
        this.leaveGraceTimer = null;
        this.onPartyExit = undefined;
        this.onMoveWaitNote = undefined;
        this.shopTransactionSeq = 0;
        this.lastActions.clear();
        this.sweepStrikes.clear();
        this.pendingSpends = [];
        this.ownUpkeep.reset();
        this.reseating = false;
        this.cutsceneSince.clear();
        this.intentOutbox = createOutbox();
        this.intentSeen = {};
        this.intentAhead = {};
        this.bufferedIntents.clear();
        this.intentResends = 0;
        this.intentGiveUps = 0;
        this.waitsHeldBack = 0;
        this._round.set(0);
        this._turnClocks.set(new Map());
        this.turnClockSince.clear();
        this.turnTimerDue = 0;
        this.turnTimerNotBefore = 0;
        this.strikeReports = null;
        this.ownStrikes.clear();
        this.setMyTurn(true);
        this._roundPeers.set([]);
        this._syncing.set(false);
        this._match.set(null);
        if (this.roundTimer) clearTimeout(this.roundTimer);
        if (this.hashTimer) clearInterval(this.hashTimer);
        if (this.sweepTimer) clearInterval(this.sweepTimer);
        this.roundTimer = null;
        this.hashTimer = null;
        this.sweepTimer = null;
        this.session.onFloorIntent = undefined;
        this.session.onFloorEvent = undefined;
        this.session.onFloorHistoryRequest = undefined;
        this.session.onFloorHistoryPage = undefined;
        this.session.onSnapshotRequest = undefined;
        this.session.onSnapshot = undefined;
    }

    // ─── intents from the local player ───

    /** Route an intent through the floor's single sequenced delivery path. */
    submitIntent(intent: FloorIntent): void {
        this.submitNumbered(wireIntent(intent));
    }

    /**
     * FLOOR HOST: one of our own strikes, already resolved by our engine at
     * its hit frame (doc 55 ticket 6). It goes round our own queue as the
     * `attack` intent it always was — numbered, deduped and acknowledged
     * like a peer's — and comes out as ONE `strikeResolved` (+ its KOs).
     * A follow-up swing is its own event that spends nothing.
     */
    submitHostStrike(strike: HostStrikeOutcome): void {
        if (!this.hostResolvesCombat()) return;
        this.submitNumbered(
            {
                kind: 'attack',
                direction: strike.direction,
                moveName: strike.moveName,
                spd: strike.spd,
                // Only ever read if a successor host gets the retry: it
                // orders a `peerActed` from it, particles and all.
                vfx: strike.strikes[0]?.vfx,
                sfx: strike.strikes[0]?.sfx,
                hitDelayMs: strike.hitDelayMs,
                animMs: strike.animMs,
                ...(strike.followUp ? { followUp: true } : {}),
            },
            seq => this.ownStrikes.set(seq, strike),
        );
    }

    /** A bag use on the sequenced, retried, deduplicated action outbox. */
    submitItem(intent: Extract<FloorIntent, { kind: 'useItem' }>): boolean {
        if (!this.hostResolvesCombat() && !this.strikesViaHost()) return false;
        let sent = false;
        this.submitNumbered(wireIntent(intent), seq => {
            sent = true;
            this.ownItems.set(seq, intent.itemKey);
        });
        return sent;
    }

    /**
     * One of OUR throws, for the floor host to resolve (doc 55 ticket 8) —
     * on a host-combat floor, the host's own included, which it handles
     * inline. Numbered, retried and deduped like a strike. Returns its seq,
     * which the host's `itemUsed` / `strikeRefused` will name, or null when it
     * was not sent (not a host-combat floor, a desync, a recovery).
     * `numbered` hears the seq before anything can answer it — on the floor
     * host the answer comes back inside this call.
     */
    submitThrow(
        intent: Extract<FloorIntent, { kind: 'throwItem' }>,
        numbered?: (seq: number) => void,
    ): number | null {
        if (!this.hostResolvesCombat() && !this.strikesViaHost()) return null;
        const seqs: number[] = [];
        // The debt is keyed by the intent that is queued, and pays back the
        // item as our bag had it.
        const wire = wireIntent(intent);
        this.submitNumbered(wire, seq => {
            seqs.push(seq);
            this.ownThrows.add(seq);
            this.oweItem(wire, { itemKey: intent.itemKey, count: 1 });
            numbered?.(seq);
        });
        return seqs[0] ?? null;
    }

    /**
     * One of OUR strikes, for the floor host to resolve (doc 55 §4.4), on the
     * sequenced outbox like any intent — numbered, retried, deduped. Returns
     * its seq, which the host's `strikeResolved` / `strikeRefused` will name,
     * or null when it was not sent: not a host-combat floor, a desync, or a
     * recovery that drops spending intents. The attacker treats null as a
     * strike that never went through.
     */
    submitStrike(intent: Extract<FloorIntent, { kind: 'strike' }>): number | null {
        if (!this.strikesViaHost()) return null;
        const numbered: number[] = [];
        this.submitNumbered(intent, seq => numbered.push(seq));
        return numbered[0] ?? null;
    }

    /**
     * Stop waiting on one of our strikes (doc 55 §4.4): the attacker gave up
     * on its answer (`BALANCE.strikeOutcomeTimeoutMs`), so its spend stops
     * holding the turn gate. The outbox keeps it — a late answer still lands
     * on every copy — but our next action is no longer queued behind it.
     */
    abandonStrike(seq: number): void {
        this.releaseSpend(seq);
    }

    /** Is a `defeatEnemy` of ours for `enemyId` still unacknowledged? */
    defeatReportPending(enemyId: string): boolean {
        return this.intentOutbox.entries.some(
            entry => entry.payload.kind === 'defeatEnemy' && entry.payload.enemyId === enemyId,
        );
    }

    /** One in-flight spend no longer holds the turn gate. */
    private releaseSpend(seq: number): void {
        const before = this.pendingSpends.length;
        this.pendingSpends = this.pendingSpends.filter(pending => pending !== seq);
        if (this.pendingSpends.length !== before) this.refreshRoundSignals();
    }

    /**
     * `submitIntent`, telling `numbered` the seq the intent was given before
     * anything can handle it (the host handles its own intents inline).
     */
    private submitNumbered(intent: FloorIntent, numbered?: (seq: number) => void): void {
        if (!this.state || this._desync()) return;
        // A strike's own reports wait for the strike (`holdStrikeReports`).
        if (this.strikeReports && intent.kind !== 'attack') {
            this.strikeReports.push(() => this.submitNumbered(intent, numbered));
            return;
        }
        if ((this.recovery || this.handover || this.coldJoinPending()) && this.isSpendingIntent(intent)) return;
        if (intent.kind === 'wait' && this.waitAlreadySpent(intent.spd)) {
            this.waitsHeldBack++;
            return;
        }
        const now = Date.now();
        // A guest's free step folds the unacknowledged free steps before it
        // (doc 39 §2.5.1): their resends then carry the whole walk at once.
        // The host hands its own intents to itself and has nothing to fold.
        const allocated = this.collapsible(intent)
            ? collapseFreeStep(this.intentOutbox, intent, now)
            : allocate(this.intentOutbox, intent, now);
        this.intentOutbox = allocated.box;
        const seq = allocated.entry.seq;
        numbered?.(seq);
        mplog('intent-out', `#${seq}`, intent.kind, intent, this.host ? '(self-host)' : '→host');
        if (this.host) {
            this.runAsHost(() => this.handleIntentEnvelope(this.session.selfId, {
                from: this.session.selfId,
                floor: this.state!.floor,
                intent,
                sentAt: now,
                seq,
            }));
        } else {
            if (this.isSpendingIntent(intent)) {
                this.pendingSpends.push(seq);
                this.pendingAllowance = clampAllowance(
                    'spd' in intent ? intent.spd : undefined,
                    this.state.peers[this.session.selfId]?.allowance ?? 1,
                );
                this.refreshRoundSignals();
            }
            // Mid-handover the number is the old stream's; the host we are
            // moving to may not see it until the adoption renumbers it. A
            // cold joiner's would be ordered before it has the floor, and
            // would end its election bench (`isBenched`) early.
            const sent = !this.handover && !this.coldJoinPending() && this.session.sendFloorIntent({
                from: this.session.selfId,
                floor: this.state!.floor,
                intent,
                sentAt: now,
                seq,
            });
            if (!sent) {
                this.intentOutbox = {
                    ...this.intentOutbox,
                    entries: this.intentOutbox.entries.map(entry =>
                        entry.seq === seq
                            ? { ...entry, tries: 0, lastSentAt: now - INTENT_RESEND_INTERVAL_MS }
                            : entry,
                    ),
                };
            }
        }
    }

    /**
     * Would the host refuse this wait (`FloorHost.validate`'s
     * `allowanceSpent`), going by our own copy of the floor and the spends
     * we still have in flight? Then it is never numbered (launch-day issue
     * report, 2026-12-02). A downed player, one at the stairs or one in a
     * cutscene is passed by the scene's presence tick every 100 ms and by
     * the engine's out-of-play loop every 350 ms, and each pass used to be
     * a numbered intent the host refused and still acknowledged with an
     * ordered `intentsSeen` broadcast to the whole party: about twelve
     * events a second, for nothing, into the data channel every other
     * message waits behind. So it is one wait per player per round now. A
     * copy that lags the host's next round only delays a wait until that
     * round reaches us, and the next pass sends it.
     */
    private waitAlreadySpent(spd: number | undefined): boolean {
        const me = this.state?.peers[this.session.selfId];
        if (!me) return false;
        // The host handles its own intents behind the round it simulates
        // (`runAsHost`): one in its outbox above its own seen watermark is
        // still queued, and is in flight the way a guest's pending spend is.
        const inFlight = this.host
            ? this.intentOutbox.entries.filter(entry =>
                entry.payload.kind === 'wait' && entry.seq > seenOf(this.intentSeen, this.session.selfId)).length
            : this.pendingSpends.length;
        return me.spent + inFlight >= clampAllowance(spd, me.allowance);
    }

    /** Floor host: when each teammate's presence was first seen in a cutscene by the turn clock. */
    private readonly cutsceneSince = new Map<string, number>();

    /** Waits `waitAlreadySpent` kept off the wire (the co-op report). */
    private waitsHeldBack = 0;

    /**
     * The host's own report, in the same order a peer's would reach it:
     * behind the round the host is simulating, and behind any replay.
     */
    private runAsHost(report: () => void): void {
        if (this.worldTickPending) this.pendingWorldReports.push(report);
        else this.enqueue(report);
    }

    /**
     * One of our strikes is resolving (doc 51 §1). Its damage and KOs are
     * reported from inside the resolution, before the strike itself can be
     * sent, so hold every intent but the attack until
     * `releaseStrikeReports`. The two bracket one synchronous resolution:
     * nothing from the network can arrive between them.
     */
    holdStrikeReports(): void {
        this.strikeReports ??= [];
    }

    /** The strike is on the wire — its held reports follow it, in order. */
    releaseStrikeReports(): void {
        const held = this.strikeReports;
        this.strikeReports = null;
        for (const report of held ?? []) report();
    }

    /**
     * May this intent join the outbox's run of free steps (doc 39 §2.5.1)?
     * A step that spends allowance never does, so a collapse cannot refund a
     * turn; nor does a shopkeeper swap or a swap offer, whose `to` is not
     * just a tile walked onto.
     */
    private collapsible(intent: FloorIntent): intent is Extract<FloorIntent, { kind: 'move' }> {
        return !this.host && intent.kind === 'move' && !intent.swap && !intent.swapOffer &&
            !this.isSpendingIntent(intent);
    }

    /** Does this intent spend round allowance? (in-place reports don't). */
    private isSpendingIntent(intent: FloorIntent): boolean {
        switch (intent.kind) {
            case 'attack':
                return !intent.followUp;
            case 'strike':
            case 'useItem':
            case 'wait':
            case 'throwItem':
                return true;
            case 'move': {
                // Mirrors the reducer: steps only spend while we START in
                // combat range (or hold an arena seat); free-roam steps must
                // not hold the gate. A swap offer is a bump, not a step: if
                // the host turns it into a swap, the ordered events spend.
                if (intent.swapOffer) return false;
                // Set down by Unstuck: a turn wherever we stand.
                if (intent.ashore) return true;
                if (!this.state || !stepSpendsAction(this.state, this.session.selfId)) {
                    return false;
                }
                const me = this.state.peers[this.session.selfId];
                return !me || me.pos.x !== intent.to.x || me.pos.y !== intent.to.y;
            }
            default:
                return false;
        }
    }

    /**
     * My thrown supportive item struck a teammate — route to their owner.
     * False when it could not be queued (no floor, or a desync), the
     * contract of `reviveTeammate`. `owed` puts the item in the ledger
     * `takeUnsentItems` reads until the host has it: set on the ONE hit a
     * thrown item rides (`PEER_ITEM_HIT`'s `fromBag`), never on a second
     * teammate down a piercing line or a hit beside a host-resolved throw,
     * whose own intent carries the item, so one item is owed back once.
     */
    reportItemHitPeer(targetPeerId: string, itemKey: string, owed = false): boolean {
        if (!this.state || this._desync()) return false;
        const intent: FloorIntent = wireIntent({ kind: 'itemHitPeer', targetPeerId, itemKey });
        this.submitNumbered(intent, owed ? () => this.oweItem(intent, { itemKey, count: 1 }) : undefined);
        return true;
    }

    /** My move landed on another player: a sparring opponent, or the seat
     *  beside me. I resolved it against my cosmetic mirror of them and only
     *  their client can make it real, so the whole hit goes to them. */
    reportAttackHitPeer(
        targetPeerId: string,
        hit: PeerHit & {
            vfx?: PeerVfxHit[];
            /** Attacker's SPEED stat — the sparring hit order (doc 25 §6). */
            speed?: number;
        },
        moveName?: string,
    ): void {
        // Raised inside one of our strikes on a host-combat floor: that
        // strike's `strikeResolved` hits carry it to its owner, once.
        if (this.strikeReports && this.hostResolvesCombat()) return;
        this.submitIntent({
            kind: 'attackHitPeer',
            targetPeerId,
            ...peerHitOf(hit),
            moveName,
            vfx: hit.vfx,
            speed: hit.speed,
        });
    }

    // ─── sparring reports (doc 25 §5) ───

    /**
     * We went down — on ANY floor (owner report 2026-09-21), not just in an
     * arena. Our body leaves the shared board and our seat leaves the round
     * roster, so teammates can walk over where we fell and the round stops
     * waiting for an action we can never commit.
     *
     * The host confirms it against its own presence view before ordering
     * `peerFainted` (see FloorHost.faintPeer) — and our HP reaches presence
     * on a ~100ms sample that is NOT ordered against this intent, so the
     * first report can legitimately arrive before the evidence for it; the
     * generic outbox retains that sequence until the evidence catches up.
     */
    reportSelfFainted(byPeerId?: string): void {
        if (!this.state) return;
        this.submitIntent({ kind: 'faint', by: byPeerId });
    }

    // ─── stairs wait (doc 10 §3) ───

    /**
     * We stepped onto the stairs and are waiting for the party — or we are
     * back in the fight. Our body is already off our own combat grid; this
     * is the half the FLOOR has to agree on, because until the host orders
     * it we still count as a live round participant and the teammate who is
     * mid-fight gets a turn only when the 60s AFK backstop fires.
     *
     * It remains in the generic outbox until the ordered delivery watermark
     * lands; the transition id continues to protect newest-state semantics.
     */
    reportStairsWait(waiting: boolean): void {
        if (!this.state) return;
        this.stairsTransitionSeq = Math.max(
            this.stairsTransitionSeq,
            stairsTransitionWatermark(this.state, this.session.selfId),
        ) + 1;
        const floor = this.state.floor;
        const transitionId = this.stairsTransitionSeq;
        this.submitIntent({ kind: 'stairsWait', waiting, floor, transitionId });
    }

    // ─── leaving a Pit floor: the party waits for an open move decision (doc 97 §5) ───
    //
    // These messages run beside the event queue, not through it. A prompt
    // that is open on this screen (the counter itself, the move to forget,
    // the stairs prompt) can hold the queue for as long as it stays open:
    // the round a teammate just completed waits for our engine, and the
    // engine waits for the prompt. A host in that state would leave its
    // guests asking a silent floor, and a guest would not hear who it waits
    // for. So the host orders these at once, behind whatever it has ordered
    // already, and everybody reads them off the queue (`partyExit`). They
    // are sent unnumbered and restated until the shared floor says the same
    // (`restateExit`), which is what a lost one is healed by.

    /** Do we have a move decision open, as the scene last said? */
    private moveDecision = false;
    /** …and is it Kangaskhan's restock rather than a move (doc 104 §6)? */
    private restockOpen = false;
    /** Which part of this floor number we stand in (`PartyExit.from`): 0 the floor, else a detour room. */
    private place = 0;
    /** The way out our own finished vote was for, while it waits on the host's word. */
    private leaveAsked: Omit<PartyExit, 'from'> | null = null;
    /** FLOOR HOST: a new host lets nobody go before this, so the flags can be restated to it. */
    private leaveNotBefore = 0;
    private leaveGraceTimer: ReturnType<typeof setTimeout> | null = null;
    /** Scene callback: who is deciding, or the party's word on leaving, changed (`partyExit`). */
    onPartyExit?: () => void;

    /** Scene callback: what a teammate the party waits for wants the others to read (`MoveWaitNote`). */
    onMoveWaitNote?: (peerId: string, note: MoveWaitNote) => void;
    /** Events whose note is written already: one is heard on arrival and seen again as it is applied. */
    private readonly notesHeard = new WeakSet<FloorEvent>();

    private hearNote(event: FloorEvent): void {
        const { body } = event;
        if (body.kind !== 'peerAtStairs' || body.note === undefined || this.notesHeard.has(event)) return;
        this.notesHeard.add(event);
        if (body.peerId !== this.session.selfId) this.onMoveWaitNote?.(body.peerId, body.note);
    }

    /** Who has a move decision open, and whether the party is waiting to leave or has left. */
    partyExit(): { deciding: string[]; leave: PartyLeave | null } {
        if (!this.state) return { deciding: [], leave: null };
        const state = this.withQueued(this.state);
        return { deciding: decidingPeers(state), leave: this.leaveFromHere(state) };
    }

    /** The word on leaving the place we stand in; one for another part of this floor number is not ours. */
    private leaveFromHere(state: FloorSimState): PartyLeave | null {
        return state.partyLeave?.from === this.place ? state.partyLeave : null;
    }

    /**
     * Will the party leave on the host's word here? Not with an older host
     * (its presence has no `md`), which would never give it, nor on a floor
     * that has lost step: there every client leaves by its own clock.
     */
    partyLeavesTogether(): boolean {
        if (!this.state || this._desync()) return false;
        const hostId = this.host ? this.session.selfId : this.state.hostId;
        const host = this.session.peers().find(peer => peer.peerId === hostId);
        return host === undefined || host.md !== undefined;
    }

    /** Is this peer's open decision Kangaskhan's restock (doc 104 §6)? A host from before it says a move. */
    peerRestocks(peerId: string): boolean {
        return this.state !== null && isRestocking(this.withQueued(this.state), peerId);
    }

    /** Our move decision opened or closed; `restock`: it is Kangaskhan's restock. */
    setMoveDecision(open: boolean, restock = false): void {
        this.moveDecision = open;
        this.restockOpen = open && restock;
        this.restateExit();
    }

    /** Tell the waiting party about our open decision. Ours alone to say: only we see our input. */
    noteMoveWait(note: MoveWaitNote): void {
        if (!this.state || this.dropsActions() || !this.partyLeavesTogether()) return;
        const waiting = isAtStairs(this.withQueued(this.state), this.session.selfId);
        this.sendExitWord({ kind: 'stairsWait', waiting, floor: this.state.floor, ...this.decisionSaid(), note });
    }

    /**
     * Our copy of the stairs vote is over: ask the host whether the party may
     * leave. `landing`: by a shortcut, to that floor (`PartyExit.landing`).
     */
    askToLeave(secret: number, landing?: number): void {
        this.leaveAsked = landing === undefined ? { secret } : { secret, landing };
        this.restateExit();
    }

    /** Say what the shared floor does not say of us yet. Idempotent, so it may repeat. */
    private restateExit(): void {
        if (!this.state || this.dropsActions() || !this.partyLeavesTogether()) return;
        const state = this.withQueued(this.state);
        const about = { kind: 'stairsWait', waiting: isAtStairs(state, this.session.selfId), floor: state.floor } as const;
        const self = this.session.selfId;
        if (isDeciding(state, self) !== this.moveDecision || isRestocking(state, self) !== this.restockOpen) {
            this.sendExitWord({ ...about, ...this.decisionSaid() });
        }
        if (this.leaveAsked !== null && !this.leaveFromHere(state)) {
            this.sendExitWord({ ...about, leave: { ...this.leaveAsked, from: this.place } });
        }
    }

    /** Our open decision as a message says it. */
    private decisionSaid(): { deciding: boolean; restock?: true } {
        return { deciding: this.moveDecision, ...(this.restockOpen ? { restock: true as const } : {}) };
    }

    private sendExitWord(intent: Extract<FloorIntent, { kind: 'stairsWait' }>): void {
        if (this.host) {
            this.hearExitWord(this.session.selfId, intent);
        } else if (this.state) {
            this.session.sendFloorIntent({ from: this.session.selfId, floor: this.state.floor, intent, sentAt: Date.now() });
        }
    }

    /** FLOOR HOST: order a peer's (or our own) word on leaving, at once. */
    private hearExitWord(from: string, intent: FloorIntent): void {
        if (!this.host || !this.state || this._desync()) return;
        if (intent.kind === 'stairsWait' && intent.leave && intent.leave.from !== this.place) return;
        this.orderNow(this.host.validate(this.withQueued(this.state), from, intent));
        this.releaseLeave();
    }

    /** FLOOR HOST: let the party go if its vote is over and nobody is deciding. */
    private releaseLeave(): void {
        if (!this.host || !this.state || this._desync() || Date.now() < this.leaveNotBefore) return;
        const state = this.withQueued(this.state);
        if (this.leaveFromHere(state)) this.orderNow(this.host.releaseLeave(state));
    }

    /** FLOOR HOST: a new host waits for the flags the old one may have taken with it. */
    private holdLeaveForNewHost(): void {
        this.leaveNotBefore = Date.now() + BALANCE.partyLeave.newHostGraceMs;
        if (this.leaveGraceTimer) clearTimeout(this.leaveGraceTimer);
        this.leaveGraceTimer = setTimeout(() => this.releaseLeave(), BALANCE.partyLeave.newHostGraceMs);
    }

    /** The floor with the ordered events still queued here already on it. */
    private withQueued(state: FloorSimState): FloorSimState {
        return this.pendingWork.reduce((next, work) => {
            const event = this.eventWork.get(work);
            return event && event.seq > next.seq ? applyEvent(next, event) : next;
        }, state);
    }

    /**
     * FLOOR HOST: broadcast these and apply them right behind the last event
     * we have ordered, ahead of any work the open effect is holding. For
     * bodies with nothing to play, which is all of the exit words.
     */
    private orderNow(events: FloorEvent[]): void {
        if (events.length === 0) return;
        for (const event of events) this.journal.record(event);
        this.session.broadcastFloorEvents(events);
        for (const event of events) this.hearNote(event);
        const behind = this.pendingWork.reduce((last, work, at) => (this.eventWork.has(work) ? at : last), -1);
        if (behind < 0) {
            for (const event of events) this.applyIncoming(event);
        } else {
            this.pendingWork.splice(behind + 1, 0, ...events.map(event => this.replayOf(event)));
        }
        this.onPartyExit?.();
    }

    /** Give up the current game. Never refused. */
    forfeitMatch(): void {
        if (!this.isSparringFloor()) return;
        this.submitIntent({ kind: 'forfeit' });
    }

    /**
     * Host only: start the next game of a best-of series. Refused once the
     * series is complete — a rematch there is a NEW match with fresh
     * tickets, not another game on the same ledger entry.
     */
    requestRematch(): boolean {
        if (!this.host || !this.state?.match) return false;
        if (seriesComplete(this.state.match)) return false;
        const events = this.host.restartMatch(this.state);
        if (events.length === 0) return false;
        this.broadcastAndApply(events);
        return true;
    }

    /**
     * "x,y" tiles whose floor item has been claimed — the shared ledger that
     * makes a pickup exactly-once. Exposed for `__pmdTestApi` so a two-client
     * probe can ask BOTH clients whether they agree an item is spent, which
     * is the only way to see an item-duplication bug from outside.
     */
    claimedTiles(): string[] {
        // Read off the ledger's CURRENT instance per tile (snatch ruling,
        // 2026-09-21). A tile whose item was claimed and then re-stocked by
        // a drop is free again, and has to report as free — the probe's
        // whole job is spotting a client that still offers a spent item.
        const items = this.state?.items ?? {};
        return Object.keys(items)
            .filter(key => items[key].by !== undefined)
            .sort();
    }

    /**
     * The shared trap ledger, flattened — what the floor has AGREED about
     * its traps (doc 30 §1.2). Exposed for `__pmdTestApi.floorTraps()` so
     * two tabs can be asked the same question: a trap one client can see (or
     * has smashed) and the other cannot is exactly the bug this ledger
     * exists to prevent, and it is invisible from inside one browser.
     */
    trapLedger(): { x: number; y: number; trapType: string; gone: boolean; uses?: number }[] {
        if (!this.state) return [];
        return floorTrapLedger(this.state)
            .map(entry => ({
                x: entry.at.x,
                y: entry.at.y,
                trapType: entry.trap.trapType,
                gone: entry.trap.gone === true,
                ...(entry.trap.uses !== undefined ? { uses: entry.trap.uses } : {}),
            }))
            .sort((a, b) => a.x - b.x || a.y - b.y);
    }

    /** Series verdict once a best-of has been taken, else null. */
    seriesWinnerTeam(): string | null {
        const match = this.state?.match;
        return match ? seriesWinner(match) : null;
    }

    /**
     * Optimistic pickup — a SNATCH claim against the host's ledger, sent by
     * every client alike, the host included (owner ruling 2026-09-21).
     *
     * Remembered with the FULL picked-up count, because a lost race must
     * roll back the whole stack/pile rather than one unit, and with the time
     * it went out so an unanswered claim can be re-sent.
     */
    claimItem(
        at: GridPos,
        itemKey: string,
        count = 1,
        missionId?: string,
        { consumed = false, kept = false, holderId }: {
            consumed?: boolean;
            /** It went into our bag or one of our team's hands, so a win counts as received. */
            kept?: boolean;
            /** The ally holding it (its Pickup), so a refusal empties that hand and not the bag. */
            holderId?: string;
        } = {},
    ): void {
        // A tile we ALREADY know is claimed never reaches the host: we have
        // the authoritative answer in hand, so refuse it here rather than
        // banking the item for a round trip. (The host still refuses it on
        // arrival — this is the fast path, not the guarantee.)
        if (this.state && isItemClaimed(this.state, at)) {
            mplog('intent-out', 'claimItem refused locally — tile already claimed', at);
            this.onClaimRejected?.(at, itemKey, count, holderId);
            return;
        }
        this.pendingClaims.set(tileKey(at), {
            at: { ...at },
            itemKey,
            count,
            missionId,
            kept,
            holderId,
        });
        this.submitIntent({
            kind: 'claimItem',
            at,
            itemKey,
            missionId,
            consumed: consumed ? true : undefined,
        });
    }

    /** Is a `claimItem` of ours for `at` still in the outbox, so the host has not acknowledged it? */
    claimQueued(at: GridPos): boolean {
        return this.intentOutbox.entries.some(
            ({ payload }) => payload.kind === 'claimItem' && payload.at.x === at.x && payload.at.y === at.y,
        );
    }

    /**
     * What lies unclaimed on `at` and came out of a player's bag, ours
     * included (`party-goods.ts`), or null for the floor's own loot, a quest
     * item, a ware or an empty tile.
     */
    playerGoodsAt(at: GridPos): FloorItemInstance | null {
        const item = this.state ? floorItemAt(this.state, at) : undefined;
        return item && item.by === undefined && isPlayerGoods(item) ? item : null;
    }

    /** As `playerGoodsAt`, but only somebody else's: what would count as received from them. */
    othersGoodsAt(at: GridPos): FloorItemInstance | null {
        const item = this.playerGoodsAt(at);
        return item && item.from !== this.session.selfId ? item : null;
    }

    /** Copies of other players' goods we have picked up and the host has not answered for yet. */
    othersGoodsPending(): number {
        let copies = 0;
        for (const claim of this.pendingClaims.values()) {
            if (claim.kept && this.othersGoodsAt(claim.at)) copies += claim.count;
        }
        return copies;
    }

    /** Our claim on `item` won: report it if it was another player's. */
    private noteGoodsTaken(item: FloorItemInstance): void {
        if (!isPlayerGoods(item) || item.from === this.session.selfId) return;
        const from = item.from ?? '';
        this.onGoodsTaken?.({
            how: item.caughtBy === this.session.selfId ? 'throw' : 'floor',
            item: item.itemKey,
            count: item.count,
            from: this.session.peers().find(peer => peer.peerId === from)?.name ?? this.dropperNames.get(from) ?? '',
        });
    }

    /** Ask the host to route a helper-held quest item to our new transport id. */
    adoptMissionItem(missionId: string): void {
        const claim = this.state?.missionItemClaims?.[missionId];
        if (
            !claim ||
            claim.recipientPeerId === this.session.selfId ||
            (!claim.ownerPending && this.state?.peers[claim.recipientPeerId] !== undefined)
        ) return;
        this.submitIntent({ kind: 'adoptMissionItem', missionId });
    }

    /**
     * Hand the whole item ledger to the scene so it can make its own floor
     * match the shared one. Called after any wholesale state replacement —
     * a snapshot on join, a snapshot healing a desync.
     */
    private syncFloorItems(): void {
        if (!this.state) return;
        // Claims we were still chasing are settled by the ledger now.
        for (const [key, pending] of [...this.pendingClaims]) {
            const item = this.state.items[key];
            if (item?.by === undefined) continue;
            this.pendingClaims.delete(key);
            if (item.by !== this.session.selfId) {
                this.onClaimRejected?.({ ...pending.at }, pending.itemKey, pending.count, pending.holderId);
            } else if (pending.kept) {
                this.noteGoodsTaken(item);
            }
        }
        this.onFloorItemsSynced?.(
            floorItemLedger(this.state).filter(({ item }) => item.by !== undefined || liesOnFloor(item)),
        );
        if (this.state.missionItemClaims !== undefined) {
            for (const claim of Object.values(this.state.missionItemClaims)) {
                this.notifyMissionItemClaim(claim);
            }
        } else {
            // Mixed-build snapshot bridge: before the durable ledger, the
            // claimed tile itself carried the PR391 owner-routing verdict.
            for (const item of Object.values(this.state.items)) {
                if (
                    item.by === undefined ||
                    item.missionId === undefined ||
                    item.recipientPeerId === undefined
                ) continue;
                this.notifyMissionItemClaim({
                    missionId: item.missionId,
                    itemKey: item.itemKey,
                    count: item.count,
                    claimantPeerId: item.by,
                    ownerPeerIds: [...(item.ownerPeerIds ?? [])],
                    recipientPeerId: item.recipientPeerId,
                });
            }
        }
    }

    private notifyMissionItemClaim(claim: MissionItemClaim): void {
        this.onMissionItemClaimed?.(
            claim.missionId,
            claim.claimantPeerId,
            claim.recipientPeerId,
            claim.itemKey,
            claim.count,
            claim.ownerPending === true,
            this.state?.peers[claim.recipientPeerId] === undefined,
        );
    }

    private cloneMissionItemClaims(
        claims: Readonly<Record<string, MissionItemClaim>>,
    ): Record<string, MissionItemClaim> {
        return Object.fromEntries(
            Object.entries(claims).map(([missionId, claim]) => [
                missionId,
                { ...claim, ownerPeerIds: [...claim.ownerPeerIds] },
            ]),
        );
    }

    private cloneEscortStates(
        escorts: Readonly<Record<string, EscortLiveState>>,
    ): Record<string, EscortLiveState> {
        return Object.fromEntries(
            Object.entries(escorts).map(([escortId, escort]) => [
                escortId,
                { ...escort, pos: { ...escort.pos } },
            ]),
        );
    }

    /**
     * Hand the whole TRAP ledger to the scene, and re-anchor our own report
     * counter past whatever the shared state already remembers about us.
     *
     * The re-anchor has to happen HERE, on the way in, and before anything
     * drains the pending reports (doc 39 §2.7): a peer that left and came
     * back restarts its counter at 1, and every report it then made would be
     * at or below the host's watermark and deduped into silence.
     */
    private syncFloorTraps(): void {
        if (!this.state) return;
        const watermark = trapReportWatermark(this.state, this.session.selfId);
        this.trapReportSeq = Math.max(this.trapReportSeq, watermark);
        for (const reportId of [...this.pendingTrapReports.keys()]) {
            if (reportId <= watermark) this.pendingTrapReports.delete(reportId);
        }
        this.onFloorTrapsSynced?.(floorTrapLedger(this.state));
    }

    /**
     * Hand the whole BROKEN-WALL ledger to the scene, and re-send each wall
     * of ours the ledger does not hold (see `ownWallBreaks`). One still in
     * the outbox is already on its way and is not sent twice.
     */
    private syncFloorWalls(): void {
        if (!this.state) return;
        this.onFloorWallsSynced?.(brokenWallLedger(this.state));
        for (const at of this.ownWallBreaks.values()) {
            if (!isWallBroken(this.state, at) && !this.wallBreakQueued(at)) {
                this.submitIntent({ kind: 'breakWall', at: { ...at } });
            }
        }
    }

    /** Is a `breakWall` of ours for `at` still in the outbox? */
    private wallBreakQueued(at: GridPos): boolean {
        return this.intentOutbox.entries.some(
            entry =>
                entry.payload.kind === 'breakWall' &&
                entry.payload.at.x === at.x &&
                entry.payload.at.y === at.y,
        );
    }

    /**
     * Our leader broke the wall at `at` (Absolute Mover): the host orders it
     * for the whole floor as `wallBroken`. Costs no action, like a trap
     * report: the step onto the wall spends one.
     *
     * Sent BEFORE that step's `move` intent, which is what the scene's
     * `onWallBroken` hook gives it (the engine breaks the wall inside the
     * step's commit, and the step is mirrored after). The host does not know
     * terrain, so the order is what makes the step land on open ground: a
     * teammate replaying our move has already opened the wall.
     */
    reportWallBreak(at: GridPos): void {
        if (!this.state) return;
        const key = tileKey(at);
        if (isWallBroken(this.state, at)) return;
        this.ownWallBreaks.set(key, { x: at.x, y: at.y });
        this.submitIntent({ kind: 'breakWall', at: { x: at.x, y: at.y } });
    }

    /**
     * Is our break of the wall at `at` still waiting for its ordered
     * `wallBroken`? False once the shared ledger has the tile open, whoever
     * broke it, and for a wall we never broke.
     */
    wallBreakPending(at: GridPos): boolean {
        if (!this.state || !this.ownWallBreaks.has(tileKey(at))) return false;
        return !isWallBroken(this.state, at);
    }

    /** Hand the adopted enemy roster to the scene (see `onEnemiesAdopted`). */
    private syncFloorEnemies(): void {
        const roster = this.sharedEnemyRoster();
        if (roster) this.onEnemiesAdopted?.(roster);
    }

    /**
     * Our sim resolved a trap — the host orders it for the whole floor
     * (doc 30 §1.2). Costs no action: the step that carried the stepper onto
     * it already spent one.
     *
     * Reported for every outcome, the fail-to-trigger ones included. A trap
     * sensed by a Trap Seer or drifted over by a floater is REVEALED on our
     * floor, so it has to be revealed on everyone's — half a party routing
     * around a trap the other half cannot see is the same bug as the trap
     * itself not travelling.
     */
    reportTrap(trap: ReplicatedTrap): void {
        if (!this.state) return;
        const intent = {
            kind: 'trapSprung' as const,
            reportId: ++this.trapReportSeq,
            at: { ...trap.at },
            trapType: trap.trapType,
            outcome: trap.outcome,
            targetPeerId: trap.targetPeerId,
            targetEnemyId: trap.targetEnemyId,
            status: trap.status?.length ? [...trap.status] : undefined,
            boosts:
                trap.boosts && Object.keys(trap.boosts).length > 0
                    ? { ...trap.boosts }
                    : undefined,
        };
        this.pendingTrapReports.add(intent.reportId);
        this.submitIntent(intent);
    }

    /** One committed step: position + room + live allowance (doc 10 §3). */
    reportMove(to: GridPos, roomIndex?: number, spd?: number, swap?: boolean): void {
        this.submitIntent({ kind: 'move', to, roomIndex, spd, swap });
    }

    /**
     * We walked into the teammate standing on `to` and bumped (owner
     * 2026-11-06): no step, nothing spent. The host keeps it as an offer and
     * orders the swap if they walk back into us this round (doc 10 §3.1).
     */
    offerSwap(to: GridPos, roomIndex?: number, spd?: number): void {
        this.submitIntent({ kind: 'move', to, roomIndex, spd, swapOffer: true });
    }

    /**
     * Unstuck's last step: ask the host to set us down on `to`. Our body moves
     * on the order (`onAshore`), like every other screen's copy of it.
     */
    comeAshore(to: GridPos, roomIndex?: number, spd?: number): void {
        let asked = false;
        this.submitNumbered({ kind: 'move', to, roomIndex, spd, ashore: true }, seq => {
            asked = true;
            this.ashoreAsk = seq;
        });
        // A floor catching up drops every action of ours (`submitNumbered`).
        if (!asked) this.onAshoreRefused?.();
    }

    /**
     * The first player on this floor but `except` who may still have a way to
     * the stairs, or null when everybody standing has said they have none
     * (`PeerPresence.cof`). Anything short of a plain yes is a way: no sample,
     * another floor's, an older build's, or one that speaks of another tile
     * than the one the floor has them on, which is how a player set down a
     * moment ago keeps the next one where they are.
     */
    playerWithWay(except: string): string | null {
        const state = this.state;
        if (!state) return null;
        for (const [peerId, seat] of Object.entries(state.peers)) {
            if (peerId === except || isDowned(state, peerId)) continue;
            if (isAtStairs(state, peerId)) return peerId;
            if (peerId === this.session.selfId) {
                if (this.selfCutOff?.() !== true) return peerId;
                continue;
            }
            const seen = this.peersHere(state.floor).find(peer => peer.peerId === peerId);
            if (seen?.cof !== 1 || seen.x !== seat.pos.x || seen.y !== seat.pos.y) return peerId;
        }
        return null;
    }

    /** One of our allies traded places with the calm shopkeeper (`shopkeeperSwap`). */
    reportShopkeeperSwap(from: GridPos, to: GridPos): void {
        this.submitIntent({ kind: 'shopkeeperSwap', from, to });
    }

    /** Spend our Reviver Seed on a fallen teammate (doc 10 §5). */
    /**
     * Ask the host to stand `targetPeerId` back up (doc 10 §5). False when it
     * could not even be queued (no floor, or a desync, which drops every
     * intent): the caller's seed is then owed back at once. Once queued it
     * is answered by `onPeerRevived` / `onReviveRejected`, or settled by
     * `onReviveUnanswered`; a floor that ends first is the caller's to refund.
     */
    reviveTeammate(targetPeerId: string): boolean {
        if (!this.state || this._desync()) return false;
        const intent: FloorIntent = { kind: 'reviveTeammate', targetPeerId };
        this.submitNumbered(intent, () => this.ownRevives.set(intent, targetPeerId));
        return true;
    }

    /** Our revive of `targetPeerId` got its verdict: stop tracking it. */
    private answerOwnRevive(targetPeerId: string): void {
        for (const [intent, target] of this.ownRevives) {
            if (target === targetPeerId) this.ownRevives.delete(intent);
        }
    }

    /**
     * Revives of ours that left the outbox without a verdict reaching us
     * (`onReviveUnanswered`). The ordered path never gets here: the host
     * orders the receipt AFTER the effects of the intent (see
     * `handleIntentEnvelope`), so the `peerRevived` / `reviveRejected` has
     * already closed the entry by the time `intentsSeen` retires it. A
     * snapshot is the one retirement that can skip the verdict.
     */
    private settleRetiredRevives(): void {
        if (this.ownRevives.size === 0 || !this.state) return;
        const live = new Set(this.outbox.entries.map(entry => entry.payload));
        for (const [intent, target] of [...this.ownRevives]) {
            if (live.has(intent)) continue;
            this.ownRevives.delete(intent);
            this.onReviveUnanswered?.(target, isDowned(this.state, target));
        }
    }

    /**
     * Track an item that left our bag on `intent` until the host has it
     * (`owedItems`). Called from the `numbered` callback, so only for an
     * intent that really joined the outbox; never on the floor host.
     */
    private oweItem(intent: FloorIntent, item: OwedItem): void {
        if (this.host) return;
        this.owedItems.set(intent, item);
    }

    /**
     * Owed items whose intent left the outbox reached the host (its
     * watermark or a snapshot covered them): they are owed nothing. A
     * given-up intent stays in the outbox and is resent, so it stays here.
     */
    private settleDeliveredItems(): void {
        if (this.owedItems.size === 0) return;
        const live = new Set(this.outbox.entries.map(entry => entry.payload));
        for (const intent of [...this.owedItems.keys()]) {
            if (!live.has(intent)) this.owedItems.delete(intent);
        }
    }

    /**
     * The items whose intents never reached the host (doc 39 §3.1 step 11):
     * thrown, dropped `owed` or handed on, still in the outbox. Returned
     * once and cleared, so the scene calls it just before `stopFloor` and
     * refunds them. Empty on the floor host, whose own intents are inline.
     */
    takeUnsentItems(): OwedItem[] {
        const live = new Set(this.outbox.entries.map(entry => entry.payload));
        const unsent = [...this.owedItems]
            .filter(([intent]) => live.has(intent))
            .map(([, item]) => ({ ...item, ...(item.at ? { at: { ...item.at } } : {}) }));
        this.owedItems.clear();
        return unsent;
    }

    /** Our sim resolved an enemy KO — the host orders it for everyone. */
    reportEnemyDefeated(enemyId: string, byPlayer = true): void {
        this.submitIntent({ kind: 'defeatEnemy', enemyId, byPlayer });
    }

    /** Any party member may satisfy an agreed objective; the host orders it once. */
    reportMissionCompleted(missionId: string): void {
        this.submitIntent({ kind: 'completeMission', missionId });
    }

    /**
     * We are leaving the dungeon after a finished request while the party
     * plays on (owner 2026-12-10): the host takes us off the floor now. Sent
     * once on the way out; if it is lost, the presence sweep still takes us
     * off when our presence reports the town.
     */
    reportLeftRun(): void {
        if (!this.state?.peers[this.session.selfId]) return;
        this.submitIntent({ kind: 'leaveRun' });
    }

    /** Our hit dealt damage — the host applies it and broadcasts the new HP. */
    reportEnemyDamage(enemyId: string, damage: number): void {
        this.submitIntent({ kind: 'damageEnemy', enemyId, damage });
    }

    /** Our local sim damaged an escort; the host applies and re-broadcasts it. */
    reportEscortDamage(escortId: string, damage: number): void {
        if (damage <= 0) return;
        this.submitIntent({ kind: 'damageEscort', escortId, damage });
    }

    /** Our move inflicted status/stage effects on an enemy — order it for all. */
    reportEnemyEffect(enemyId: string, status: string[], boosts: Record<string, number>): void {
        if (status.length === 0 && Object.keys(boosts).length === 0) return;
        // Raised inside one of our strikes on a host-combat floor: that
        // strike's `strikeResolved` hits carry it to every copy (doc 55 §4.2).
        if (this.strikeReports && this.hostResolvesCombat()) return;
        this.submitIntent({
            kind: 'enemyEffect',
            enemyId,
            status: status.length > 0 ? status : undefined,
            boosts: Object.keys(boosts).length > 0 ? boosts : undefined,
        });
    }

    /**
     * We threw an item that met nothing the host owns — sent as our whirl
     * starts, with where it really flies (`flight`) and how long the whirl
     * holds it (`hitDelayMs`), so peers replay it in our order.
     */
    reportThrow(
        direction: string,
        itemKey: string,
        spd?: number,
        cue: { flight?: PeerItemFlight; hitDelayMs?: number } = {},
    ): void {
        this.submitIntent({
            kind: 'throwItem', direction, itemKey, spd,
            ...(cue.flight ? { flight: cue.flight } : {}),
            ...(cue.hitDelayMs !== undefined ? { hitDelayMs: cue.hitDelayMs, animMs: cue.hitDelayMs } : {}),
        });
    }

    /**
     * An item left our bag onto the floor — everyone else materializes it.
     * `catcher` is the teammate a thrown item was handed to, who picks it up.
     * `owed` puts it in the ledger `takeUnsentItems` reads until the host
     * has it: an item that is gone from our bag the moment we send this.
     * `spawned` says the floor made it, not a bag (`party-goods.ts`).
     * False when it could not be queued (no floor, or a desync), the
     * contract of `reviveTeammate`; a report held behind a strike
     * (`holdStrikeReports`) counts as queued.
     */
    reportItemDropped(
        at: GridPos,
        itemKey: string,
        count = 1,
        catcher?: string,
        owed = false,
        spawned = false,
    ): boolean {
        if (!this.state || this._desync()) return false;
        const intent: FloorIntent = wireIntent({
            kind: 'dropItem',
            at: { ...at },
            itemKey,
            count,
            ...(catcher !== undefined ? { catcher } : {}),
            ...(spawned ? { spawned: true as const } : {}),
        });
        this.submitNumbered(intent, owed ? () => this.oweItem(intent, { itemKey, count, at: { ...at } }) : undefined);
        return true;
    }

    /** Walked off with unpaid wares; the host validates it against the shared claims. */
    reportKecleonTheft(): void {
        this.submitIntent({ kind: 'kecleonTheft', cause: 'unpaid' });
    }

    /** Report a local payment or the exact wares successfully put back. */
    reportKecleonCheckout(action: 'paid' | 'returned', items: GridPos[] = []): void {
        this.submitIntent({
            kind: 'kecleonCheckout',
            action,
            items,
            transactionId: ++this.shopTransactionSeq,
        });
    }

    // ─── host duties ───

    /** The host's sim spawned a reinforcement — announce it to every peer. */
    hostAnnounceReinforcement(
        enemyId: string,
        species: string,
        level: number,
        at: GridPos,
        shiny = false,
        coatDraw?: number,
    ): void {
        if (!this.host || !this.state) return;
        this.broadcastAndApply([this.host.reinforceEnemy(enemyId, species, level, at, shiny, coatDraw)]);
    }

    /**
     * The host's floor clock ran out — order the eject for the party (doc 30
     * §1.3). A non-host that somehow gets here does nothing: its own engine
     * waits for the host's event, which is the point of routing it through
     * the table at all.
     */
    hostAnnounceWindEject(): void {
        if (!this.host || !this.state) return;
        this.broadcastAndApply([this.host.windEject()]);
    }

    /**
     * The floor's weather as this host's board has it (`weatherSet`): `type`
     * null is a clear sky, `turns` what it has left now. Stamped with the
     * current round, so a client that takes it later counts down from there.
     * Not the host, or no floor: nothing, and false.
     */
    hostSetWeather(type: SharedFloorWeather['type'], turns: number, announce = false): boolean {
        if (!this.host || !this.state || this._desync()) return false;
        const weather: SharedFloorWeather = {
            type,
            turns: Math.max(0, Math.min(999, Math.round(turns))),
            round: this.state.round,
        };
        this.broadcastAndApply([this.host.weatherSet(weather, announce)]);
        return true;
    }

    /**
     * The floor's weather as its host last set it, or undefined while the
     * host has not settled this floor's sky yet (or runs a build without
     * `weatherSet`).
     */
    sharedWeather(): SharedFloorWeather | undefined {
        return this.state?.weather;
    }

    /**
     * The `wab` presence of every teammate standing on our floor (party
     * presence, never our own): the weather abilities their teams bring.
     */
    floorTeammateWeatherAbilities(): string[] {
        if (!this.state) return [];
        return this.peersHere(this.state.floor)
            .filter(peer => peer.peerId !== this.session.selfId)
            .map(peer => peer.wab ?? '');
    }

    /** The host's enemy phase resolved one action — replicate it everywhere. */
    hostAnnounceEnemyAction(
        enemyId: string,
        action: 'move' | 'attack',
        direction: string,
        to?: GridPos,
        moveName?: string,
        at?: GridPos,
        hits?: ReplicatedHit[],
        end?: PeerShotEnd,
    ): void {
        if (!this.host || !this.state) return;
        this.broadcastAndApply([
            this.host.enemyActed(enemyId, action, direction, to, moveName, at, hits, end),
        ]);
    }

    /** Authoritative enemy HP after the host applied damage (`byPeerId`'s strike, if one). */
    hostSetEnemyHp(enemyId: string, hp: number, byPeerId?: string): void {
        if (!this.host || !this.state) return;
        this.broadcastAndApply([this.host.setEnemyHp(enemyId, hp, byPeerId)]);
    }

    /**
     * Statuses our authoritative copy of an enemy lost this round (doc 55:
     * the host owns an enemy's statuses, and only its engine ticks them).
     * Rides `enemyEffectSet` as `ended`, reported by us, so every other
     * client drops them and we skip our own.
     */
    hostEndEnemyStatuses(enemyId: string, statuses: string[]): void {
        if (!this.host || !this.state || statuses.length === 0) return;
        if (this.isEnemyDefeatedShared(enemyId)) return;
        this.broadcastAndApply([this.host.endEnemyStatuses(enemyId, statuses, this.session.selfId)]);
    }

    /** Host-ordered escort movement, for every other peer to replay. */
    hostAnnounceEscortMove(escortId: string, to: GridPos, direction: string): void {
        if (!this.host || !this.state) return;
        const escort = this.state.escorts?.[escortId];
        if (!escort || escort.defeated || escort.hp <= 0) return;
        this.broadcastAndApply([this.host.escortMoved(escortId, { ...to }, direction)]);
    }

    /** Authoritative escort HP after a host-simulated or peer-reported hit. */
    hostSetEscortHp(escortId: string, hp: number): void {
        if (!this.host || !this.state) return;
        const escort = this.state.escorts?.[escortId];
        if (!escort || escort.defeated) return;
        this.broadcastAndApply([
            this.host.setEscortHp(escortId, Math.max(0, Math.min(escort.maxHp, hp))),
        ]);
    }

    /** The host confirms a KO so every client removes the same escort. */
    hostDefeatEscort(escortId: string): void {
        if (!this.host || !this.state) return;
        const escort = this.state.escorts?.[escortId];
        if (!escort || escort.defeated) return;
        this.broadcastAndApply([this.host.defeatEscort(escortId)]);
    }

    /**
     * A Reviver Seed stood our engine's escort back up after its KO was
     * already ordered (`hostDefeatEscort` runs as the hit resolves, the seed
     * question after it): it is alive again for every peer and for the carry.
     */
    hostReviveEscort(escortId: string, hp: number): void {
        if (!this.host || !this.state) return;
        const escort = this.state.escorts?.[escortId];
        if (!escort || hp <= 0) return;
        // No KO ordered yet: the revive is just its new HP.
        if (!escort.defeated) return this.hostSetEscortHp(escortId, hp);
        this.broadcastAndApply([this.host.reviveEscort(escortId, Math.min(escort.maxHp, hp))]);
    }

    /** Host snapshots the survivors before the current floor is rebuilt. */
    hostCarryEscorts(): void {
        if (!this.host || !this.state) return;
        const hasLivingEscort = Object.values(this.state.escorts ?? {}).some(
            escort => !escort.defeated && escort.hp > 0,
        );
        if (!hasLivingEscort) return;
        this.broadcastAndApply([this.host.carryEscorts()]);
    }

    // ─── internals ───

    /**
     * The host's view of a peer's live HP. Everyone else arrives through
     * presence; our OWN entry does not (presence is a 3s echo of a number
     * the local engine already owns), so the scene's `selfHp` wins for self.
     * `undefined` means "no evidence" — the faint check refuses on it rather
     * than guessing a KO for someone we simply cannot see.
     */
    private hpFor(peerId: string): number | undefined {
        if (peerId === this.session.selfId) return this.selfVitals?.().hp;
        return this.session.peers().find(p => p.peerId === peerId)?.hp;
    }

    /** Presence vitals for the seated fighters — the turn-limit tiebreak. */
    private matchVitals(): PeerVitals {
        const vitals: PeerVitals = {};
        for (const peer of this.session.peers()) {
            vitals[peer.peerId] = { hp: peer.hp, maxHp: peer.maxHp };
        }
        const own = this.selfVitals?.();
        if (own) vitals[this.session.selfId] = own;
        return vitals;
    }

    /** The same eligible roster used by election and boss voting. */
    floorHostCandidates(floor: number): readonly string[] {
        const onFloor = this.peersHere(floor)
            .map(p => p.peerId)
            .concat(this.session.selfId);
        // Co-op can repair a join-time election later, but betting cancels
        // immediately on a foreign host. The agreed lobby roster gives all
        // clients the same initial election before presence catches up.
        for (const peerId of onFloor) this.sparArrivals.delete(peerId);
        for (const peerId of onFloor) this.floorArrivals.delete(peerId);
        for (const [peerId, deadline] of this.floorArrivals) {
            if (Date.now() >= deadline) this.floorArrivals.delete(peerId);
        }
        const arriving = this.session.peers()
            .filter(peer => this.sparArrivals.has(peer.peerId) || this.floorArrivals.has(peer.peerId))
            .filter(peer => !this.inAnotherDungeon(peer))
            .map(peer => peer.peerId);
        const candidates = this.newerFloors([...onFloor, ...arriving]);
        // A cold joiner is not a candidate until it has the party's floor —
        // unless nobody else is, and then its seed floor is the only one.
        const pool = this.coldJoinPending()
            ? candidates.filter(peerId => peerId !== this.session.selfId)
            : candidates;
        if (pool.length === 0) return [...new Set(candidates)].sort();
        const settled = pool.filter(peerId => !this.isBenched(peerId));
        if (settled.length > 0) return [...new Set(settled)].sort();
        // Everyone left is benched (a joiner asked while a handover from the
        // incumbent was in flight): the floor stays with whoever it seats.
        const seated = pool.filter(peerId => this.state?.peers[peerId] !== undefined);
        return [...new Set(seated.length > 0 ? seated : pool)].sort();
    }


    /**
     * Is this teammate out in another dungeon? Presence finds a floor by its
     * number, and a member may set out alone while the party is underground
     * (doc 50 §7a.5): on B20F of their own run they are not on ours, and a
     * round or an election that waits for them waits for somebody who never
     * comes. An older build names no dungeon and is taken at its floor.
     */
    private inAnotherDungeon(peer: { dungeonId?: string } | undefined): boolean {
        return !!this.dungeonId && !!peer?.dungeonId && peer.dungeonId !== this.dungeonId;
    }

    private presenceOf(peerId: string): PeerPresence | undefined {
        return this.session.peers().find(peer => peer.peerId === peerId);
    }

    /** The teammates on this floor of OUR dungeon: what every rule here means by "on the floor". */
    private peersHere(floor: number): PeerPresence[] {
        return this.session.peersOnFloor(floor).filter(peer => !this.inAnotherDungeon(peer));
    }

    private electFloorHost(floor: number): string {
        return electHost(this.floorHostCandidates(floor));
    }
    /**
     * May this sender speak for the floor? (doc 10 §2 — the table's rule,
     * `table-session.ts:231`: "a stale ex-host cannot keep writing into a
     * migrated table".)
     *
     * Two answers count, and neither is the sender's own claim:
     * - the host recorded in our reduced state, and
     * - the host our OWN presence-driven election would pick — because a
     *   migrated host's first event is its `hostChanged`, which by definition
     *   arrives from a peer we do not call host yet. Without this second
     *   clause a host handover would deadlock every remaining peer, since a
     *   plain (non-electable) peer only ever learns the new host FROM that
     *   event.
     */
    private isHostSender(fromPeerId: string): boolean {
        if (!this.state) return false;
        if (fromPeerId === this.state.hostId) return true;
        return fromPeerId === this.electFloorHost(this.state.floor);
    }

    /**
     * Receive, order and deduplicate one peer intent before gameplay sees it.
     * A gap holds later payloads; filling it releases them in sequence order.
     */
    private handleIntentEnvelope(from: string, envelope: IntentEnvelope): void {
        if (!this.host || !this.state) return;
        if (envelope.floor !== undefined && envelope.floor !== this.state.floor) return;
        if (envelope.seq === undefined) {
            this.handleIntent(from, envelope.intent, undefined);
            return;
        }
        // The host forgot this peer's numbering when it took them off the floor
        // (`peerLeftFloor`), and they have not heard yet: this is an old number.
        // Kept, it would later stand in for a new action that reuses it. Theirs
        // to send again, renumbered (`rejoinAfterSweep`).
        if (envelope.seq > 1 && from !== this.session.selfId && !this.state.peers[from] && seenOf(this.intentSeen, from) === 0) return;
        // A faint can legitimately beat the presence sample that proves it.
        // Leave it unreceived so the ONE outbox retries the same seq; do not
        // acknowledge a deferred refusal and invent a second KO mechanism.
        if (envelope.seq > seenOf(this.intentSeen, from) &&
            envelope.intent.kind === 'faint' && (this.hpFor(from) ?? 1) > 0) return;
        const bySeq = this.bufferedIntents.get(from) ?? new Map<number, IntentEnvelope>();
        if (envelope.seq > seenOf(this.intentSeen, from) && !bySeq.has(envelope.seq)) {
            bySeq.set(envelope.seq, envelope);
        }
        this.bufferedIntents.set(from, bySeq);
        const received = record(this.intentSeen, this.intentAhead, from, envelope.seq);
        this.intentSeen = received.seen;
        this.intentAhead = received.ahead;
        // A collapsed move stands for the next `via.length` seqs as well
        // (doc 39 §2.5.1): the watermark passes over them, and any of them
        // released or still buffered is an older copy of the walk it just
        // carried, never applied after it (that would walk the peer back).
        let releasable = received.ready;
        for (let i = 0; i < releasable.length; i++) {
            const intent = bySeq.get(releasable[i])?.intent;
            const span = intent?.kind === 'move' ? intent.via?.length ?? 0 : 0;
            if (span === 0) continue;
            const through = releasable[i] + span;
            const covered = cover(this.intentSeen, this.intentAhead, from, through);
            this.intentSeen = covered.seen;
            this.intentAhead = covered.ahead;
            releasable = [
                ...releasable.slice(0, i + 1),
                ...releasable.slice(i + 1).filter(seq => seq > through),
                ...covered.ready,
            ];
        }
        // Bound payload storage to the same accepted window as the seq book.
        // record() can evict a high seq when a lower missing one arrives.
        const retained = new Set([...(this.intentAhead[from] ?? []), ...releasable]);
        for (const seq of bySeq.keys()) if (!retained.has(seq)) bySeq.delete(seq);
        const released: (() => void)[] = [];
        for (const seq of releasable) {
            const ready = bySeq.get(seq);
            if (!ready) {
                this.failDesync('intent-lost', `Intent buffer lost ${sid(from)} #${seq}`);
                return;
            }
            bySeq.delete(seq);
            // One queue turn per intent: the ordered events (and their scene
            // presentation) produced by #N are unshifted ahead of #N+1.
            // Processing the whole released run inline made damage #N+1
            // land before attack/VFX #N had even reached its callback.
            released.push(() => this.handleIntent(from, ready.intent, seq));
        }
        // Receipt — including a gameplay refusal — is ordered after every
        // effect produced above. Retries therefore cannot replay a swing,
        // damage report or particle, and a successor host inherits dedupe.
        const through = seenOf(this.intentSeen, from);
        if (received.verdict === 'duplicate' && through <= (this.state.intentSeen?.[from] ?? 0)) {
            // Lost downstream ack: answer without replaying an effect or
            // manufacturing another ordered event for all party members.
            this.session.sendSnapshot(this.state, from);
        }
        if (through > (this.state.intentSeen?.[from] ?? 0)) {
            // `handleIntent` may just have queued a whole gameplay batch.
            // Queue the watermark behind it so seq order and presentation
            // order stay identical; broadcasting it immediately would put
            // the ack in front of its own move/attack during a nested drain.
            released.push(() => {
                if (!this.host || !this.state) return;
                if (through <= (this.state.intentSeen?.[from] ?? 0)) return;
                this.broadcastAndApply([this.host.intentsSeen({ [from]: through })]);
            });
        }
        // Released work belongs ahead of unrelated later arrivals already
        // waiting in the queue. Array `unshift` preserves this array order.
        this.pendingWork.unshift(...released);
    }

    /** Resend only at the transport edge; presentation is never replayed. */
    private sweepIntentOutbox(): void {
        if (!this.state || this._desync() || this.handover || this.coldJoinPending()) return;
        if (this.intentRecovery) {
            // One unacknowledged message, like the resync's own request.
            if (this.intentRecovery !== 'answered') this.requestSnapshot(this.state.floor);
            return;
        }
        // What the host has ordered already is delivered, though its word on it
        // may stand in our queue behind an open prompt or a round still
        // playing. Resending it, giving up on it and then calling the floor out
        // of step for want of an answer was a guest who read a prompt for a
        // minute (2026-12-29).
        const ordered = this.orderedOfOurs();
        const settled = this.intentOutbox.entries.filter(entry => entry.seq <= ordered);
        const unanswered = this.intentOutbox.entries.filter(entry => entry.seq > ordered);
        if (unanswered.length === 0) return;
        const now = Date.now();
        const timing = {
            intervalMs: INTENT_RESEND_INTERVAL_MS,
            maxTries: INTENT_RESEND_MAX_TRIES,
        };
        const beforeRetry: Outbox<FloorIntent> = { seq: this.intentOutbox.seq, entries: unanswered };
        const retry = dueAt(beforeRetry, now, timing);
        this.intentOutbox = { ...retry.box, entries: [...settled, ...retry.box.entries] };
        for (const entry of retry.due) {
            const envelope: IntentEnvelope = {
                from: this.session.selfId,
                floor: this.state.floor,
                intent: entry.payload,
                sentAt: entry.firstSentAt,
                seq: entry.seq,
            };
            if (this.host) {
                this.intentResends++;
                this.enqueue(() => this.handleIntentEnvelope(this.session.selfId, envelope));
            } else if (this.session.sendFloorIntent(envelope)) {
                this.intentResends++;
            } else {
                const prior = beforeRetry.entries.find(candidate => candidate.seq === entry.seq);
                if (prior) {
                    this.intentOutbox = {
                        ...this.intentOutbox,
                        entries: this.intentOutbox.entries.map(candidate =>
                            candidate.seq === entry.seq ? prior : candidate,
                        ),
                    };
                }
            }
        }
        const expired = giveUpAt(
            { ...this.intentOutbox, entries: this.intentOutbox.entries.filter(entry => entry.seq > ordered) }, now, timing,
        );
        if (expired.given.length > 0) {
            this.intentGiveUps += expired.given.length;
            // Never drop a seq here: a snapshot cannot fill a host's missing
            // upstream sequence. Keep exact payloads until its watermark
            // retires them, then resume only the still-unacknowledged ones.
            mplog('resync', `reconciling ${expired.given.length} exhausted floor intent(s)`);
            this.intentRecovery = this.awaitHost(INTENT_RESEND_INTERVAL_MS * INTENT_RESEND_MAX_TRIES, () => {
                // The host is answering: its history brings its word on these
                // too, and has a wait of its own.
                if (this.recovery) {
                    this.answerIntentRecovery();
                    return;
                }
                this.intentRecovery = null;
                this.failDesync('intent-unreconciled', 'Host did not reconcile unacknowledged actions');
            });
            this._intentRecovering.set(true);
            this.onIntentGiveUp?.();
            this.requestSnapshot(this.state.floor);
        }
    }

    /** The host's watermark for us, counting the ordered events still in our queue. */
    private orderedOfOurs(): number {
        const self = this.session.selfId;
        return this.pendingWork.reduce((through, work) => {
            const body = this.eventWork.get(work)?.body;
            return body?.kind === 'intentsSeen' ? Math.max(through, body.through[self] ?? 0) : through;
        }, this.state?.intentSeen?.[self] ?? 0);
    }

    /** The host's answer to a give-up is here: stop its clock, and let the queue reach it. */
    private answerIntentRecovery(): void {
        if (!this.intentRecovery || this.intentRecovery === 'answered') return;
        this.intentRecovery.cancel();
        this.intentRecovery = 'answered';
    }

    private clearIntentRecovery(): void {
        if (this.intentRecovery && this.intentRecovery !== 'answered') this.intentRecovery.cancel();
        this.intentRecovery = null;
        this._intentRecovering.set(false);
    }

    /** Only an accepted host snapshot starts another bounded delivery cycle. */
    private finishIntentRecovery(): void {
        if (!this.intentRecovery) return;
        this.clearIntentRecovery();
        this.intentOutbox = {
            ...this.intentOutbox,
            entries: this.intentOutbox.entries.map(entry => ({
                ...entry, tries: 0, lastSentAt: Date.now() - INTENT_RESEND_INTERVAL_MS,
            })),
        };
    }

    /** Read-only measurements for probes and deterministic network tests. */
    intentDeliveryStats(now = Date.now()): {
        pending: number;
        oldestAgeMs: number;
        maxTries: number;
        resends: number;
        giveUps: number;
        buffered: number;
        waitsHeldBack: number;
    } {
        const entries = this.intentOutbox.entries;
        return {
            pending: entries.length,
            oldestAgeMs: entries.length === 0 ? 0 : Math.max(0, now - entries[0].firstSentAt),
            maxTries: entries.reduce((max, entry) => Math.max(max, entry.tries), 0),
            resends: this.intentResends,
            giveUps: this.intentGiveUps,
            buffered: [...this.bufferedIntents.values()].reduce((sum, entries) => sum + entries.size, 0),
            waitsHeldBack: this.waitsHeldBack,
        };
    }

    /**
     * The hash the 5 s check compares, with the stream position it belongs
     * to and the intent watermarks it mixes (doc 39 §2.3). Read-only, for a
     * two-client probe (`mp-two-clients.mjs --intent-loss`): two clients at
     * the same `seq` must report the same `hash`. Null off a floor.
     */
    stateFingerprint(): { floor: number; seq: number; hash: number; intentSeen: Record<string, number> } | null {
        const state = this.state;
        if (!state) return null;
        return {
            floor: state.floor,
            seq: state.seq,
            hash: floorStateHash(state, { scene: this.partySpeaksScene() }),
            intentSeen: { ...(state.intentSeen ?? {}) },
        };
    }

    private handleIntent(from: string, intent: FloorIntent, seq: number | undefined): void {
        // A betting spectator must not influence the fight via attacks, items,
        // revives, swaps, or other gameplay intents (even with a modified client).
        if (this.bettingPoolId && !this.state?.match?.seats.includes(from)) return;
        if (!this.host || !this.state) return;
        // Our own strike, resolved at its hit frame: order its outcome.
        const own = from === this.session.selfId && intent.kind === 'attack' && seq !== undefined
            ? this.ownStrikes.get(seq)
            : undefined;
        if (own && seq !== undefined) {
            this.ownStrikes.delete(seq);
            const events = this.host.resolvedStrike(this.state, from, seq, own);
            mplog('host-validate', `own strike #${seq} →`, events.map(e => e.body.kind).join(','));
            this.broadcastAndApply(events);
            return;
        }
        // Peer damage needs the host's live engine copy (HP isn't in the
        // pure shared state) — the scene applies it, then broadcasts the
        // authoritative HP via hostSetEnemyHp
        if (intent.kind === 'damageEnemy') {
            this.onEnemyDamageIntent?.(intent.enemyId, intent.damage, from);
            return;
        }
        if (intent.kind === 'damageEscort') {
            const escort = this.state.escorts?.[intent.escortId];
            if (!escort || escort.defeated || escort.hp <= 0) return;
            this.onEscortDamageIntent?.(intent.escortId, intent.damage, from);
            return;
        }
        // Sparring KO (doc 25 §5): HP is owner-authoritative, but a faint
        // decides a match — so the host orders it only against HP it can
        // see for itself, never on the reporter's say-so.
        if (intent.kind === 'faint') {
            const events = this.host.faintPeer(this.state, from, intent.by, this.hpFor(from));
            if (events.length > 0) this.broadcastAndApply(events);
            return;
        }
        // A teammate left the dungeon after a finished request (owner
        // 2026-12-10): off the floor now, not after the presence sweep's
        // strikes, so the round they were part of is not held for them.
        if (intent.kind === 'leaveRun') {
            if (!this.state.peers[from]) return;
            this.broadcastDepartures(this.host.peerDeparture(this.state, from, 'leftRun'));
            return;
        }
        // Unstuck's last step: only while nobody else on the floor has a way.
        if (intent.kind === 'move' && intent.ashore) {
            const other = this.playerWithWay(from);
            const events = other === null ? this.host.comeAshore(this.state, from, intent) : [];
            mplog('host-validate', `ashore from ${sid(from)} →`, other === null ? events.length : `${sid(other)} has a way`);
            if (events.length > 0) this.broadcastAndApply(events);
            return;
        }
        // Make sure the peer exists in shared state before validating moves
        // (never off a swap offer: its `to` is the TEAMMATE's tile)
        if (intent.kind === 'move' && !intent.swapOffer && !this.state.peers[from]) {
            // A collapsed walk seats them where it starts, so its steps count.
            const first = intent.via?.[0];
            this.state = first
                ? upsertPeer(this.state, from, { ...first })
                : upsertPeer(this.state, from, intent.to, intent.roomIndex);
        }
        // A throw that carries its thrower's sheet is the host's to resolve
        // (doc 55 ticket 8). One without (an older peer) keeps `peerThrew`.
        if (intent.kind === 'throwItem' && intent.sheet && seq !== undefined && !isSparring(this.state)) {
            const events = this.host.throwItem(this.state, from, seq, intent,
                () => this.onThrowIntent?.(from, seq, intent) ?? 'sheet');
            mplog('host-validate', `throw #${seq} from ${sid(from)} →`, events.map(e => e.body.kind).join(','));
            this.broadcastAndApply(events);
            return;
        }
        if (intent.kind === 'useItem' && seq !== undefined) {
            const events = this.host.useItem(this.state, from, seq, intent,
                () => this.onItemIntent?.(from, seq, intent) ?? 'sheet');
            this.broadcastAndApply(events);
            return;
        }
        const strike = intent.kind === 'strike' && seq !== undefined
            ? { seq, resolve: this.strikeResolver(from, seq, intent) }
            : undefined;
        const events = this.host.validate(this.state, from, intent, strike);
        mplog(
            'host-validate',
            `${intent.kind} from ${sid(from)} →`,
            events.length > 0 ? events.map(e => e.body.kind).join(',') : 'REJECTED/no-op',
        );
        if (events.length > 0) {
            this.broadcastAndApply(events);
        }
        // A claim used to be the one intent the host answered PRIVATELY: a
        // rejection was handled right here, and only when the host itself
        // had sent it. That is why snatching worked in exactly one
        // direction, and it is also what made the duplication invisible in
        // single-box testing (the thrower is usually the host, so the
        // thrower's rollback worked and the catcher's did not).
        //
        // `FloorHost.validate` now settles EVERY claim into a broadcast —
        // `itemClaimed` for the winner, `itemClaimRejected` for the loser —
        // and `broadcastAndApply` applies both locally too, so the host
        // hears its own verdict through `applyIncoming` like everybody else
        // and there is nothing left to special-case.
    }

    /**
     * A peer's admitted strike, resolved by the scene's engine
     * (`onStrikeIntent`). No hook — a host with no dungeon scene under it —
     * has no body to resolve with, which is the sheet refusal.
     */
    private strikeResolver(
        from: string,
        seq: number,
        intent: Extract<FloorIntent, { kind: 'strike' }>,
    ): StrikeResolver {
        return () => this.onStrikeIntent?.(from, seq, intent) ?? 'sheet';
    }

    private broadcastAndApply(batch: FloorEvent[]): void {
        if (this._desync()) return;
        const events = batch.map(event => this.withHostDecoys(event));
        // Journal the whole allocated batch before transport/scene callbacks.
        for (const event of events) this.journal.record(event);
        // Trystero doesn't loop sends back to self — apply locally too
        this.session.broadcastFloorEvents(events);
        if (this.worldTickPending) {
            // The host's current tick publishes its own enemy outcomes.
            // Those belong inside the barrier; new peer intents wait outside.
            for (const event of events) this.applyIncoming(event);
        } else {
            // Queue the WHOLE generated batch before invoking scene hooks:
            // a hook can submit another intent, whose newly allocated seqs
            // must follow this batch (including its roundAdvanced).
            this.pendingWork.unshift(...events.map(event => this.replayOf(event)));
            this.drainWork();
        }
    }

    /**
     * FLOOR HOST of a host-combat floor: put our standing decoys on an event
     * that carries the list (doc 55 §4.12, `DecoyState`). Only while one
     * stands, plus once more, empty, after the last one fell — so a floor
     * nobody casts Substitute on sends nothing new at all.
     */
    private withHostDecoys(event: FloorEvent): FloorEvent {
        if (!this.hostDecoys || !this.hostResolvesCombat() || !isDecoyCarrier(event.body)) return event;
        const decoys = this.hostDecoys();
        if (decoys.length === 0 && !this.decoysOnWire) return event;
        this.decoysOnWire = decoys.length > 0;
        return { ...event, body: { ...event.body, decoys } };
    }

    private applyIncoming(event: FloorEvent, fromPeerId?: string): void {
        if (!this.state || this._desync() || event.floor !== this.state.floor) return;

        mplog('event', `#${event.seq}`, event.body.kind, event.body);

        if (event.body.kind === 'stateHash') {
            this.checkRemoteHash(event.seq, event.body.hash, fromPeerId, event.body.round);
            return;
        }

        // ─── a new host behind us (doc 10 §4) ───
        //
        // A migrated host resumes numbering from ITS OWN last applied seq
        // (`migrateHostIfNeeded`), and a surviving peer can legitimately be
        // ahead of it: the old host's last broadcast reached one client and
        // not the other before it vanished, and nobody can serve those
        // events any more. What we applied past that point is on no other
        // floor, a whole round of it at worst, and the new host's events
        // reuse its numbers.
        //
        // Rewinding only our counter (what this did until 2026-12-29) kept
        // that world: the next round was then one we had already had (a round
        // or snapshot gap), and an action the old host had acknowledged left
        // a hole in our numbering that the new one waits on for ever. It is
        // the handover case: take the new host's floor whole, and renumber
        // what it never saw. Told by the author, not by `hostChanged` alone,
        // which is dropped when it beats the presence that elects its sender.
        if (event.seq <= this.state.seq && fromPeerId !== undefined && this.isNewAuthor(fromPeerId)) {
            this.beginHandover(fromPeerId);
            return;
        }

        // Live duplicates and replayed echoes must never fire effects twice.
        if (event.seq <= this.state.seq) return;
        if (event.seq !== this.state.seq + 1) {
            this.recoverHistory(event.seq, fromPeerId);
            return;
        }
        if (event.body.kind === 'roundAdvanced' && event.body.round !== this.state.round + 1) {
            this.failDesync(
                'round-gap',
                `Round gap: expected ${this.state.round + 1}, received ${event.body.round}`,
            );
            return;
        }

        this.journal.record(event);
        const before = this.state;
        this.state = applyEvent(this.state, event);
        this.streamAuthor = fromPeerId ?? this.session.selfId;
        if (this.state.scene && this.state.scene !== before.scene) this.onScenePhase?.(this.state.scene);
        // The host's board is the list's source; everybody else follows it.
        if (!this.host && isDecoyCarrier(event.body) && event.body.decoys) {
            this.onDecoysSynced?.(event.body.decoys);
        }
        // …and the host's sky is everybody's sky.
        if (!this.host && event.body.kind === 'weatherSet' && this.state.weather) {
            this.onWeatherSynced?.(this.state.weather, event.body.announce === true);
        }

        if (event.body.kind === 'intentsSeen') {
            const through = event.body.through[this.session.selfId];
            if (through !== undefined) {
                this.intentOutbox = retireThrough(this.intentOutbox, through);
                this.pendingSpends = this.pendingSpends.filter(seq => seq > through);
                // Heard, and no order came ahead of this: it was refused.
                if (this.ashoreAsk !== null && this.ashoreAsk <= through) {
                    this.ashoreAsk = null;
                    this.onAshoreRefused?.();
                }
            }
        }
        if (event.body.kind === 'peerLeftFloor') this.floorArrivals.delete(event.body.peerId);
        if (event.body.kind === 'peerLeftFloor' && this.host) {
            const pruned = prune(this.intentSeen, this.intentAhead, event.body.peerId);
            this.intentSeen = pruned.seen;
            this.intentAhead = pruned.ahead;
            this.bufferedIntents.delete(event.body.peerId);
        }

        if (event.body.kind === 'peerLeftFloor' && event.body.peerId === this.session.selfId &&
            event.body.reason !== 'leftRun' && !this.host) {
            this.rejoinAfterSweep(before.peers[this.session.selfId]);
        }

        // Optimistic-gate bookkeeping: our echo landed → one intent is no
        // longer in flight (moveRejected clears its slot further down)
        const selfBefore = before.peers[this.session.selfId]?.spent ?? 0;
        const selfAfter = this.state.peers[this.session.selfId]?.spent ?? 0;
        if (selfAfter > selfBefore) this.pendingSpends.shift();
        if (event.body.kind === 'peerMoved' && event.body.peerId === this.session.selfId) {
            // A step past the allowance (the host had timed the turn out)
            // is the charged turn's, though it raises nothing.
            const allowance = this.state.peers[this.session.selfId]?.allowance ?? 1;
            this.ownUpkeep.landed(
                event.body.to,
                selfAfter > selfBefore || selfAfter >= allowance,
                allowance,
                event.body.swap === true,
            );
        }

        // HUD flavor: remember the last committed action per peer this round
        if (event.body.kind === 'peerMoved') {
            this.lastActions.set(event.body.peerId, 'moved');
            // Every committed STEP, in order — unlike the 100ms presence
            // sample, this can't skip a tile a peer walked across. Tile
            // triggers (Monster Houses) hang off it.
            // A collapsed walk (doc 39 §2.5.1) is every tile of it, in order.
            if (event.body.peerId !== this.session.selfId) {
                for (const tile of event.body.via ?? []) this.onPeerStepped?.(event.body.peerId, { ...tile });
                this.onPeerStepped?.(event.body.peerId, { ...event.body.to });
            }
        }

        // Teammate swap (doc 10 §3.1): a host-ordered step of US. Mutual
        // (`swap`): we and a teammate walked into each other, and neither
        // client moved on its own. Free: Volt Switch's trade behind its
        // strike (or an older host's one-sided trade).
        // Walk it now (the drift back-stop would catch it late and silently).
        if (event.body.kind === 'peerMoved' && event.body.ashore) {
            if (event.body.peerId === this.session.selfId) this.ashoreAsk = null;
            this.onAshore?.(event.body.peerId, { ...event.body.to });
        } else if (
            event.body.kind === 'peerMoved' &&
            event.body.peerId === this.session.selfId &&
            (event.body.free || event.body.swap)
        ) {
            this.onSwapped?.({ ...event.body.to }, event.body.swap === true);
        }
        if (event.body.kind === 'peerActed') {
            this.lastActions.set(event.body.peerId, event.body.moveName || 'attacked');
        }
        if (event.body.kind === 'strikeResolved') {
            this.lastActions.set(event.body.peerId, event.body.moveName || 'attacked');
        }
        if (event.body.kind === 'peerWaited') this.lastActions.set(event.body.peerId, 'waited');
        // A turn the host timed out: say so once, on the wait that finished it
        if (event.body.kind === 'peerWaited' && event.body.timedOut) {
            const peer = this.state.peers[event.body.peerId];
            if (peer && peer.spent >= peer.allowance) this.onTurnTimedOut?.(event.body.peerId);
        }

        // SNATCH, settled (owner ruling 2026-09-21). Every resolved claim
        // reaches every client, so there are exactly three cases here and
        // no client is left out of any of them:
        //   - we won it: our optimistic pickup stands, stop re-asserting;
        //   - we lost a race we had entered: roll the pickup back;
        //   - we were never in the race: the item simply leaves our floor.
        if (event.body.kind === 'itemClaimed') {
            const key = tileKey(event.body.at);
            const pending = this.pendingClaims.get(key);
            const mine = event.body.peerId === this.session.selfId;
            // Is the verdict about what is on the tile NOW? The ledger
            // reducer ignores a claim on an instance the tile has moved on
            // from (a full-bag swap claims and drops on the SAME tile, and a
            // host replay of the standing claim can land after the drop), so
            // the scene must too, or it retires the fresh stack on our floor
            // while the ledger and the dropper still hold it. A tile with no
            // ledger entry is a seed item: any claim on it is current.
            const onTile = floorItemAt(before, event.body.at);
            const current = onTile === undefined || onTile.id === event.body.instanceId;
            this.pendingClaims.delete(key);
            if (mine && pending?.kept && onTile !== undefined && current) this.noteGoodsTaken(onTile);
            if (!mine) {
                if (pending !== undefined) {
                    this.onClaimRejected?.(event.body.at, pending.itemKey, pending.count, pending.holderId);
                }
                if (current) this.onItemSnatched?.({ ...event.body.at }, event.body.peerId);
            }
            if (!mine && current) {
                // Somebody else took it: retire the tile HERE too, or the
                // item keeps sitting on our floor inviting a second pickup
                // that the host can only ever refuse. Floor spawns had this
                // all along and it merely looked like a ghost sprite; for a
                // THROWN item it was the duplication itself, because the
                // thrower's floor copy is one the thrower created.
                this.onPeerClaimedItem?.({ ...event.body.at }, event.body.itemKey);
                const settledNow =
                    !isItemClaimed(before, event.body.at) &&
                    floorItemAt(this.state, event.body.at)?.by === event.body.peerId;
                if (settledNow && !event.body.consumed) {
                    this.onPeerPickedUp?.(event.body.itemKey, event.body.peerId);
                }
            }
            if (event.body.missionId !== undefined) {
                const wasClaimed = before.missionItemClaims?.[event.body.missionId];
                const settled = this.state.missionItemClaims?.[event.body.missionId];
                if (!wasClaimed && settled) this.notifyMissionItemClaim(settled);
            }
        }

        if (event.body.kind === 'missionItemAdopted') {
            const beforeClaim = before.missionItemClaims?.[event.body.missionId];
            const settled = this.state.missionItemClaims?.[event.body.missionId];
            if (
                beforeClaim?.recipientPeerId !== settled?.recipientPeerId &&
                settled !== undefined
            ) {
                this.notifyMissionItemClaim(settled);
            }
        }

        const stillLies = event.body.kind === 'itemClaimRejected' && event.body.outOfReach === true &&
            !isItemClaimed(this.state, event.body.at);
        if (event.body.kind === 'itemClaimRejected' && stillLies) {
            // Too far away, and nobody has it: only the claimant has
            // anything to undo, and the item stays on every floor.
            if (event.body.peerId === this.session.selfId) {
                const key = tileKey(event.body.at);
                const pending = this.pendingClaims.get(key);
                if (pending !== undefined) {
                    mplog('resync', 'claim out of reach — putting the pickup back at', event.body.at);
                    this.pendingClaims.delete(key);
                    this.onClaimOutOfReach?.(
                        event.body.at, pending.itemKey, pending.count, pending.kept, pending.holderId,
                    );
                }
            }
        } else if (event.body.kind === 'itemClaimRejected') {
            // Our claim lost — un-bank the pickup we already applied
            // locally. Rolled back against the PENDING record, never the
            // event: the event says which tile, only we know how big the
            // stack we optimistically took was. No pending record means we
            // never banked anything, so there is nothing to take back.
            if (event.body.peerId === this.session.selfId) {
                const key = tileKey(event.body.at);
                const pending = this.pendingClaims.get(key);
                if (pending !== undefined) {
                    mplog('resync', 'claim rejected — rolling back pickup at', event.body.at);
                    this.pendingClaims.delete(key);
                    this.onClaimRejected?.(event.body.at, pending.itemKey, pending.count, pending.holderId);
                }
            }
            // Everyone, loser included, learns the tile is spent
            this.onPeerClaimedItem?.({ ...event.body.at }, event.body.itemKey);
        }

        if (
            (event.body.kind === 'peerRevived' || event.body.kind === 'reviveRejected') &&
            event.body.byPeerId === this.session.selfId
        ) {
            this.answerOwnRevive(event.body.peerId);
        }
        if (event.body.kind === 'peerRevived') {
            if (event.body.peerId === this.session.selfId) {
                this.onRevived?.(event.body.byPeerId);
            }
            this.onPeerRevived?.(event.body.peerId, event.body.byPeerId);
        }

        // Our seed bought nothing — refund it (the host's reason is always
        // "there is nobody down under that id", so there is none to carry).
        if (
            event.body.kind === 'reviveRejected' &&
            event.body.byPeerId === this.session.selfId
        ) {
            this.onReviveRejected?.(event.body.peerId);
        }

        if (event.body.kind === 'shopTurnedHostile') {
            this.onShopTurnedHostile?.(event.body.byPeerId);
        }

        if (
            event.body.kind === 'shopDebtSettled' &&
            (
                event.body.transactionId === undefined ||
                shopTransactionWatermark(this.state, event.body.peerId) >
                    shopTransactionWatermark(before, event.body.peerId)
            )
        ) {
            this.onShopDebtSettled?.(
                event.body.peerId,
                event.body.action,
                event.body.items.map(item => ({ ...item, at: { ...item.at } })),
            );
        }

        // A trap resolved somewhere on the floor (doc 30 §1.2).
        //
        // Gated on the reducer having actually TAKEN it — `trapResolved`
        // no-ops at or below the reporter's watermark, and a re-asserted
        // report that arrives after the original landed must reveal nothing
        // twice and, above all, must not fire a second effect on a shared
        // enemy. Checking the watermark rather than the event is the same
        // trick `matchEnded` uses on `state.match !== before.match`.
        if (event.body.kind === 'trapResolved') {
            const body = event.body;
            const applied =
                trapReportWatermark(this.state, body.byPeerId) >
                trapReportWatermark(before, body.byPeerId);
            if (body.byPeerId === this.session.selfId) {
                // Ordered at last — stop re-asserting this one and every
                // earlier report, which the host's contiguous watermark has
                // necessarily passed too.
                for (const reportId of [...this.pendingTrapReports.keys()]) {
                    if (reportId <= body.reportId) this.pendingTrapReports.delete(reportId);
                }
                // Our own sim already ran this one, so nothing is replayed.
                // The one thing it could not know is the floor's COUNT of a
                // trap with a use limit: a teammate may have sprung the same
                // Summon Trap before this report was ordered, and then the
                // floor has spent a trap we still hold armed. The ledger's
                // entry goes to the scene the way a snapshot's does.
                const entry = floorTrapAt(this.state, body.at);
                if (applied && entry?.uses !== undefined) {
                    this.onFloorTrapsSynced?.([{ at: { ...body.at }, trap: entry }]);
                }
            } else if (applied) {
                // Everyone EXCEPT the reporter, whose own sim already ran it.
                this.onTrapResolved?.({
                    byPeerId: body.byPeerId,
                    at: { ...body.at },
                    trapType: body.trapType,
                    outcome: body.outcome,
                    targetPeerId: body.targetPeerId,
                    targetEnemyId: body.targetEnemyId,
                    status: body.status,
                    boosts: body.boosts,
                    ledger: floorTrapAt(this.state, body.at),
                });
            }
        }

        // A wall broke somewhere on the floor (Absolute Mover). Only when the
        // reducer actually opened it: a second report of the same wall is
        // ordered (it consumes a seq) and changes nothing.
        if (
            event.body.kind === 'wallBroken' &&
            !isWallBroken(before, event.body.at) &&
            isWallBroken(this.state, event.body.at)
        ) {
            this.onWallBroken?.({ ...event.body.at });
        }

        if (event.body.kind === 'peerItemApplied') {
            this.waitForEffect(this.onPeerItemApplied?.(
                event.body.targetPeerId,
                event.body.byPeerId,
                event.body.itemKey,
            ));
        }

        if (event.body.kind === 'peerAttackApplied') {
            const body = event.body;
            this.waitForEffect(this.onPeerAttackApplied?.(
                body.targetPeerId,
                body.byPeerId,
                { ...peerHitOf(body), vfx: body.vfx },
                body.moveName,
            ));
        }

        // ─── a player went down (doc 10 §5, doc 25 §5) ───
        if (event.body.kind === 'peerFainted') {
            this.onPeerFainted?.(event.body.peerId, event.body.by);
        }
        if (event.body.kind === 'peerForfeited') {
            this.onPeerForfeited?.(event.body.peerId, event.body.reason);
        }
        if (event.body.kind === 'matchEnded' && this.state.match !== before.match) {
            this.refreshRoundSignals();
            const body = event.body;
            mplog('turn', `match ${body.game} ended — ${body.winnerTeam ?? 'draw'} (${body.reason})`);
            this.onMatchEnded?.(
                { winnerTeam: body.winnerTeam, reason: body.reason },
                body.game,
            );
        }
        if (event.body.kind === 'matchRestarted' && this.state.match !== before.match) {
            this.pendingSpends = [];
            this.lastActions.clear();
            // A new game is a new turn for everyone, whatever the round says
            this.turnClockSince.clear();
            this.refreshRoundSignals();
            this.onMatchRestarted?.(event.body.game);
        }

        // Optimistic-move rollback (doc 10 §4): only the SENDER reacts
        if (event.body.kind === 'moveRejected' && event.body.peerId === this.session.selfId) {
            mplog('resync', `move rejected (${event.body.reason}) — rolling back to`, event.body.at);
            this.pendingSpends.shift();
            this.ownUpkeep.refused();
            this.onMoveRejected?.(event.body.at, event.body.reason);
        }

        // Enemy lifecycle (doc 10 §2): the author already applied it locally
        // — including its own EXP, which is why the killer is skipped here.
        // The roster is read back off the reducer rather than the event body
        // so both halves of the fan-out (this, and the snapshot back-stop
        // below) quote the same frozen list.
        // On a co-op floor a non-host's own kill is the host's too (doc 55
        // §4.4): nothing removed or paid for it here, so it takes the same
        // path a teammate's does. `creditedDefeats` keeps a kill this client
        // did settle (a trap) from paying twice.
        // So is the host's own kill with a thrown item (`ownThrowKills`).
        const ownKillIsOrdered = this.strikesViaHost();
        if (
            event.body.kind === 'enemyDefeated' &&
            (event.body.byPeerId !== this.session.selfId ||
                ownKillIsOrdered ||
                this.ownThrowKills.delete(event.body.enemyId))
        ) {
            this.onEnemyDefeated?.(
                event.body.enemyId,
                event.body.byPeerId,
                this.defeatParticipants(event.body.enemyId),
            );
        }
        if (
            event.body.kind === 'peerLeftFloor' &&
            event.body.peerId !== this.session.selfId &&
            before.peers[event.body.peerId]
        ) {
            if (event.body.reason === 'leftRun') this.onPeerLeftRun?.(event.body.peerId);
            else this.onPeerSwept?.(event.body.peerId);
        }
        if (event.body.kind === 'missionCompleted') {
            const wasDone = (before.completedMissions ?? []).includes(event.body.missionId);
            const isDone = (this.state.completedMissions ?? []).includes(event.body.missionId);
            if (!wasDone && isDone) {
                this.onMissionCompleted?.(event.body.missionId, event.body.byPeerId);
            }
        }
        // The floor's clock ran out (doc 30 §1.3). The host already settled
        // its own collapse before broadcasting; the rest follow here.
        if (event.body.kind === 'windEjected' && !this.host) {
            this.onWindEjected?.();
        }
        if (event.body.kind === 'enemyReinforced' && !this.host) {
            this.waitForEffect(this.onEnemyReinforced?.({
                enemyId: event.body.enemyId,
                species: event.body.species,
                level: event.body.level,
                at: event.body.at,
                shiny: event.body.shiny === true,
                ...(event.body.coatDraw !== undefined ? { coatDraw: event.body.coatDraw } : {}),
            }));
        }
        // Host-authoritative enemy replication: the host already executed
        // these in its own engine — only puppet clients replay them. The
        // exception is the shopkeeper trading places with a walker (`swap`):
        // the host's sim ordered that step without ever taking it.
        if (event.body.kind === 'enemyActed' && (!this.host || event.body.swap)) {
            this.waitForEffect(this.onEnemyActed?.({
                enemyId: event.body.enemyId,
                action: event.body.action,
                direction: event.body.direction,
                to: event.body.to,
                moveName: event.body.moveName,
                at: event.body.at,
                hits: event.body.hits,
                end: event.body.end,
                swap: event.body.swap,
            }));
        }
        if (event.body.kind === 'enemyHpSet' && !this.host) {
            this.onEnemyHpSet?.(event.body.enemyId, event.body.hp, event.body.byPeerId);
        }
        if (event.body.kind === 'escortMoved' && !this.host) {
            this.onEscortMoved?.(event.body.escortId, { ...event.body.to }, event.body.direction);
        }
        if (event.body.kind === 'escortHpSet' && !this.host) {
            this.onEscortHpSet?.(event.body.escortId, event.body.hp);
        }
        if (event.body.kind === 'escortDefeated' && !this.host) {
            this.onEscortDefeated?.(event.body.escortId);
        }
        if (event.body.kind === 'escortRevived' && !this.host) {
            this.onEscortRevived?.(event.body.escortId, event.body.hp);
        }
        // Everyone EXCEPT the reporter applies (the reporter's own combat
        // resolution already did — this includes the HOST when a puppet
        // reported, unlike the host-authored enemyActed/enemyHpSet events)
        if (event.body.kind === 'enemyEffectSet' && event.body.byPeerId !== this.session.selfId) {
            this.onEnemyEffect?.({
                enemyId: event.body.enemyId,
                byPeerId: event.body.byPeerId,
                status: event.body.status,
                boosts: event.body.boosts,
                ended: event.body.ended,
            });
        }
        // Everyone EXCEPT the dropper materializes it (they already have it
        // on their own floor from the local trap/swap)
        if (event.body.kind === 'itemDropped' && event.body.byPeerId !== this.session.selfId) {
            const { byPeerId, at } = event.body;
            const dropper = this.session.peers().find(peer => peer.peerId === byPeerId);
            if (dropper) this.dropperNames.set(byPeerId, dropper.name);
            // Our own check, whatever the host let through (doc 100 §4.8):
            // an item a trade refuses is not laid here.
            const laid = floorItemAt(this.state, at);
            if (laid && liesOnFloor(laid)) {
                this.onPeerItemDropped?.(
                    { ...at },
                    localItemKey(event.body.itemKey, event.body.boxFoe),
                    event.body.count ?? 1,
                    event.body.catcherPeerId === this.session.selfId,
                    byPeerId,
                );
            } else {
                mplog('event', `drop of ${event.body.itemKey} from ${sid(byPeerId)} not laid: it can't change hands`);
            }
        }
        if (event.body.kind === 'itemUsed') {
            if (event.body.peerId === this.session.selfId) {
                this.ownItems.delete(event.body.seq);
                this.ownThrows.delete(event.body.seq);
                if (this.host && event.body.action === 'throw') {
                    for (const hit of event.body.hits ?? []) {
                        if (hit.fainted && hit.targetEnemyId) this.ownThrowKills.add(hit.targetEnemyId);
                    }
                }
            }
            this.waitForEffect(this.onItemUsed?.(event.body, this.host !== null));
        }
        if (event.body.kind === 'peerThrew' && event.body.peerId !== this.session.selfId) {
            this.onPeerThrew?.(event.body);
        }
        // A host-resolved strike (doc 55 §4.5): the attacker's own client is
        // the one screen that does not replay it — it swung already, and
        // draws the outcome onto that swing (§4.4).
        if (event.body.kind === 'strikeResolved' && event.body.peerId !== this.session.selfId) {
            this.waitForEffect(this.onStrikeResolved?.(event.body, this.host !== null));
        } else if (event.body.kind === 'strikeResolved' && !this.host) {
            this.onOwnStrikeResolved?.(event.body);
        }
        if (event.body.kind === 'strikeRefused') {
            mplog('host', `strike #${event.body.seq} from ${sid(event.body.peerId)} refused: ${event.body.reason}`);
            if (event.body.peerId === this.session.selfId) {
                // Nothing will spend it now: the gate opens on the refusal.
                this.releaseSpend(event.body.seq);
                const item = this.ownItems.get(event.body.seq);
                this.ownItems.delete(event.body.seq);
                if (item) this.onItemRefused?.(item);
                else if (this.ownThrows.delete(event.body.seq)) this.onThrowRefused?.(event.body.seq, event.body.reason);
                else this.onStrikeRefused?.(event.body.seq, event.body.reason);
            }
        }
        if (event.body.kind === 'peerActed' && event.body.peerId !== this.session.selfId) {
            this.onPeerActed?.({
                peerId: event.body.peerId,
                direction: event.body.direction,
                moveName: event.body.moveName,
                vfx: event.body.vfx,
                hitDelayMs: event.body.hitDelayMs,
                animMs: event.body.animMs,
                sfx: event.body.sfx,
            });
        }

        if (event.body.kind === 'peerWaited' && event.body.chargeLost && event.body.peerId !== this.session.selfId) {
            this.onPeerChargeLost?.(event.body.peerId);
        }

        const body = event.body;
        const ghostHit = (hit: ReplicatedHit, delayMs = 0) => {
            if (hit.targetPeerId && hit.targetPeerId !== this.session.selfId && !hit.miss) {
                this.onPeerHit?.(hit.targetPeerId, hit, delayMs);
            }
        };
        if (body.kind === 'enemyActed') {
            for (const hit of body.hits ?? []) ghostHit(hit);
        }
        if (body.kind === 'strikeResolved' || body.kind === 'itemUsed') {
            if (body.kind === 'strikeResolved') {
                for (const [index, swing] of body.strikes.entries()) {
                    for (const hit of swing.hits) {
                        ghostHit(hit, (body.hitDelayMs ?? 0) + index * (body.animMs ?? 0));
                    }
                }
            } else {
                for (const hit of body.hits ?? []) ghostHit(hit);
            }
            if (body.self) ghostHit({ ...body.self, damage: body.self.damage ?? 0, targetPeerId: body.peerId });
        }
        if (body.kind === 'peerCue' && body.peerId !== this.session.selfId) {
            this.onPeerCue?.(body);
        }

        if (event.body.kind === 'roundAdvanced') {
            mplog('turn', `round ${event.body.round} begins — world tick`);
            this.lastActions.clear();
            this.pendingSpends = [];
            this.worldTickPending = true;
            const generation = this.floorGeneration;
            const tick = this.onRoundAdvanced?.(
                event.body.round,
                this.ownUpkeep.roundClosed(
                    selfBefore,
                    !isDowned(before, this.session.selfId) && !isAtStairs(before, this.session.selfId),
                ),
            );
            if (tick) {
                this.waitForEffect(tick.then(() => {
                    if (generation === this.floorGeneration) {
                        this.worldTickPending = false;
                        this.pendingWork.unshift(...this.pendingWorldReports.splice(0));
                    }
                }));
            } else {
                this.worldTickPending = false;
            }
            // Turn limit (doc 25 §6): checked AFTER the advance landed, so
            // the round it compares against is the one every client sees.
            // Host only — it reads presence HP, which is not shared state.
            if (this.host && this.state) {
                const limit = this.host.checkTurnLimit(this.state, this.matchVitals());
                if (limit.length > 0) this.broadcastAndApply(limit);
            }
        }

        if (
            event.body.kind === 'peerLeftFloor' &&
            before.hostId === event.body.peerId &&
            this.state
        ) {
            this.migrateHostIfNeeded();
        }

        // Doc 97 §5.3: a player who left holds nobody, and a new host may
        // never have heard a flag the old one took with it.
        if (event.body.kind === 'peerLeftFloor' && this.host) this.releaseLeave();
        if (event.body.kind === 'hostChanged' && !this.host) this.restateExit();
        this.hearNote(event);
        if (event.body.kind === 'peerLeftFloor' || isExitWord(event.body)) this.onPartyExit?.();

        this.refreshRoundSignals();
    }

    /**
     * Join-race repair (doc 10 §4): two peers can briefly both elect
     * themselves host — each entered the floor before the other's presence
     * carried the new floor number. The scene calls this every presence
     * tick; the peer that is no longer the rightful host demotes itself and
     * resyncs from the winner's authoritative stream.
     *
     * The late-host case (doc 51 §3 B) is the same race stretched out: a
     * launcher hosted alone because its teammate had not arrived, and the
     * teammate, the lower id, built the floor later and started its own
     * stream at seq 0. Whoever holds the copy that did not get as far hands
     * over (`beginHandover`), with anyone who followed it (`newerFloors`).
     */
    reevaluateHost(): void {
        if (!this.state) return;
        this.noteParted();
        if (this.handover) {
            this.retargetHandover();
            return;
        }
        if (this.coldJoinPending()) {
            this.followColdJoinElection(false);
            return;
        }
        this.followRecoveryHost();
        if (this.isCatchingUp()) return;
        const rightful = this.electFloorHost(this.state.floor);
        if (this.host && rightful !== this.session.selfId) {
            mplog('host', `demoting self — rightful host is ${sid(rightful)}`);
            this.host = null;
            this.ownStrikes.clear();
            this.intentSeen = {};
            this.intentAhead = {};
            this.bufferedIntents.clear();
            this.pendingWorldReports = [];
            this.state = { ...this.state, hostId: rightful };
            if (this.mustHandOverTo(rightful)) {
                this.beginHandover(rightful);
            } else {
                this.requestSnapshot(this.state.floor);
                this.refreshRoundSignals();
            }
        } else if (!this.host && rightful === this.session.selfId) {
            // The interloper demoted (or everyone else left) without a
            // hostChanged event — claim the floor from the last seq
            this.migrateHostIfNeeded();
        } else if (!this.host && this.mustHandOverTo(rightful)) {
            mplog('host', `following ${sid(rightful)} — ${sid(this.streamAuthor ?? '')} hosted in its absence`);
            this.beginHandover(rightful);
        }
    }

    /** We order a floor, and a teammate who was away is back with a newer one. */
    private standsAside(): boolean {
        if (!this.host || !this.state || this.parted.size === 0) return false;
        return this.parted.has(this.electFloorHost(this.state.floor));
    }

    /** Is `peerId` a host whose stream is not the one we have been applying? */
    private isNewAuthor(peerId: string): boolean {
        return !this.host && this.streamAuthor !== null && this.streamAuthor !== peerId && this.isHostSender(peerId);
    }

    /** Did this come from another part of our floor number (a detour room, or the floor beside it)? */
    private fromElsewhere(place: number | undefined): boolean {
        // A build that does not say is taken at its word on the floor alone.
        return place !== undefined && place !== this.session.floorPlace;
    }

    /**
     * A cold joiner is told the floor's number and builds the floor itself,
     * whichever room of it the party is in. It has nothing of its own to
     * protect, so it takes the host's part as the one it speaks from: held
     * to its own it would hear nobody, with its input shut.
     */
    private joinHostPlace(place: number | undefined): void {
        if (place !== undefined && this.coldJoinPending()) this.session.floorPlace = place;
    }

    /**
     * The host we wait on for history or for its whole floor has left. It
     * will never answer, and the election used to wait for the wait: ten
     * seconds of closed input, a desync, ten more, and the offer to rejoin a
     * party that was only us. Follow whoever the floor falls to. If that is
     * us, the floor we hold is the only one left, and good.
     */
    private followRecoveryHost(): void {
        if (!this.state || (!this.recovery && !this.resyncing)) return;
        const awaited = this.recovery?.hostId ?? this.state.hostId;
        const rightful = this.electFloorHost(this.state.floor);
        const here = this.peersHere(this.state.floor).some(peer => peer.peerId === awaited);
        if (here || rightful === awaited) return;
        mplog('host', `${sid(awaited)} left while we waited on it — following ${sid(rightful)}`);
        if (this.recovery) {
            this.clearRecovery();
            // Nobody can serve what only that host had ordered.
            this.latestSeenSeq = this.state.seq;
            this.finishIntentRecovery();
            this.onRecoveryChanged?.(false);
        } else if (rightful === this.session.selfId) {
            this.migrateHostIfNeeded();
            this.onRoundRebased?.(this.state.round);
            this.endResync('yes');
        } else {
            this.state = { ...this.state, hostId: rightful };
            this.requestSnapshot(this.state.floor);
        }
        this.refreshRoundSignals();
    }

    /**
     * Has our floor come from a stream `rightful` never saw, while both of
     * them are standing on it? Then two hosts have each numbered their own
     * events from the same seq, and neither stream can be caught up to from
     * the other: the rightful host's events arrive at or below our seq and
     * read as duplicates, and no hash is ever compared at a seq we share.
     *
     * NOT an ordinary migration. There the old host has LEFT, the new host
     * continues from its own last seq and announces itself, and
     * `applyIncoming`'s re-anchor keeps the world we already applied. Both
     * hosts still on the floor is what separates the two.
     */
    private mustHandOverTo(rightful: string): boolean {
        if (!this.state || rightful === this.session.selfId) return false;
        const author = this.streamAuthor;
        if (author === null || author === rightful) return false;
        const onFloor = new Set(this.peersHere(this.state.floor).map(peer => peer.peerId));
        return onFloor.has(rightful) && (author === this.session.selfId || onFloor.has(author));
    }

    /**
     * Stop applying the stream we hold and take `hostId`'s floor whole, at
     * whatever seq it has reached (doc 51 §3 B). Input stays closed
     * (`isCatchingUp`) until its snapshot lands, live events from it are
     * dropped, and nothing of ours is sent to it: the snapshot covers the
     * first, and `adoptSnapshot` renumbers the second.
     */
    private beginHandover(hostId: string): void {
        if (!this.state) return;
        mplog('host', `handover — taking ${sid(hostId)}'s floor from seq ${this.state.seq}`);
        this.clearHandover();
        if (this.recovery) {
            // History from the stream we are leaving is moot.
            this.clearRecovery();
            this.onRecoveryChanged?.(false);
        }
        this.pendingWork = [];
        this.state = { ...this.state, hostId };
        const floor = this.state.floor;
        this.handover = {
            hostId,
            timer: this.awaitHost(BALANCE.floorHostHandoverTimeoutMs, () => {
                if (this.state?.floor !== floor) return;
                this.failDesync('handover', `Floor host ${sid(hostId)} did not hand over its floor`);
            }),
        };
        this.onReplayPending?.();
        this.requestSnapshot(floor);
        this.refreshRoundSignals();
    }

    /**
     * A cold joiner waiting for the floor follows the election among the
     * OTHERS on it: the snapshot has to come from whoever holds it now. Left
     * alone on the floor, it claims the one it built, which is then the only
     * one there is. `ask` re-sends the request (the sweep's cadence); a
     * request is one unacknowledged message, like the handover's.
     */
    private followColdJoinElection(ask: boolean): void {
        if (!this.state) return;
        const rightful = this.electFloorHost(this.state.floor);
        if (rightful === this.session.selfId) {
            mplog('host', 'cold join — nobody else holds this floor, claiming the seed floor');
            this.migrateHostIfNeeded();
            this.refreshRoundSignals();
            return;
        }
        const moved = rightful !== this.state.hostId;
        if (moved) this.state = { ...this.state, hostId: rightful };
        if (moved || ask) this.requestSnapshot(this.state.floor);
        this.refreshRoundSignals();
    }

    /** Presence moved while a handover was pending: follow the election. */
    private retargetHandover(): void {
        if (!this.state || !this.handover) return;
        const rightful = this.electFloorHost(this.state.floor);
        if (rightful === this.handover.hostId) return;
        mplog('host', `handover to ${sid(this.handover.hostId)} abandoned — rightful host is ${sid(rightful)}`);
        this.clearHandover();
        this.state = { ...this.state, hostId: rightful };
        if (rightful === this.session.selfId) {
            // Nobody took our floor from us, so it is still whole: claim it.
            this.migrateHostIfNeeded();
        } else if (this.mustHandOverTo(rightful)) {
            this.beginHandover(rightful);
        }
        this.refreshRoundSignals();
    }

    private clearHandover(): void {
        this.handover?.timer.cancel();
        this.handover = null;
    }

    /**
     * Stamp a co-op floor `combat: 'host'` (doc 55 §4.11). Never on a spar:
     * its owner-authoritative hit model is out of scope (doc 25). Kept for
     * the hash and for builds before #6466, which read it; this one does not.
     */
    private stampHostCombat(): void {
        if (!this.state || this.state.combat === 'host' || this.state.teams !== undefined) return;
        this.state = { ...this.state, combat: 'host' };
    }

    /** The one writer of `hostId`: whoever holds a FloorHost, else the state's host. */
    private publishHost(): void {
        this._hostId.set(this.host ? this.session.selfId : (this.state?.hostId ?? null));
        this.reportFloor();
    }

    /** Host drop (doc 10 §4): next lowest peer resumes from the last seq. */
    private migrateHostIfNeeded(): void {
        if (!this.state) return;
        const newHostId = this.electFloorHost(this.state.floor);
        if (newHostId === this.session.selfId && !this.host) {
            // A floor adopted from an older host had no `combat`: stamp it
            // for the builds that still read it.
            this.stampHostCombat();
            this.host = new FloorHost(this.state.floor, this.state.seq, () => this.session.throwReach());
            this.intentSeen = { ...(this.state.intentSeen ?? {}) };
            this.intentAhead = {};
            this.bufferedIntents.clear();
            this.intentOutbox = reanchorOutbox(
                this.intentOutbox,
                this.state.intentSeen?.[this.session.selfId] ?? 0,
            );
            this.finishIntentRecovery();
            this.publishHost();
            this.holdLeaveForNewHost();
            this.broadcastAndApply([this.host.announceHost(newHostId)]);
        }
    }

    /**
     * Keep one clock per player the round is waiting on (every client), and
     * the host's timer on the earliest of them. Called from
     * `refreshRoundSignals`, i.e. after every applied event.
     *
     * A player's clock starts when the round starts waiting on THEM: the
     * first time this client sees them as a laggard at this (round, spent).
     * So a new round restarts it, an action inside a two-action turn
     * restarts it, and so does stepping into combat range mid-round (they
     * were not a laggard before). The one thing it never does is inherit an
     * earlier round boundary: the 60s backstop this replaced was armed on
     * `roundAdvanced`, so somebody who walked into a fight 50s into a
     * free-roam round was timed out 10s later.
     *
     * The clocks are per client, but every client builds them from the same
     * ordered events, so they agree to within the hop that delivered the
     * event. Only the host's clock ever ORDERS anything.
     */
    private updateTurnClocks(): void {
        const state = this.state;
        const next = new Map<string, { round: number; spent: number; since: number }>();
        const clocks = new Map<string, number>();
        const eligible = state && !this._desync()
            ? new Set(turnClockPeers(state, this.presentOnFloor(state.floor)))
            : new Set<string>();
        if (state && eligible.size > 0) {
            const now = Date.now();
            for (const peerId of roundLaggards(state).filter(id => eligible.has(id))) {
                const spent = state.peers[peerId]?.spent ?? 0;
                const prev = this.turnClockSince.get(peerId);
                const since =
                    prev && prev.round === state.round && prev.spent === spent ? prev.since : now;
                next.set(peerId, { round: state.round, spent, since });
                clocks.set(peerId, since + BALANCE.coopTurnTimeoutMs);
            }
        }
        this.turnClockSince = next;
        const current = this._turnClocks();
        const same =
            current.size === clocks.size &&
            [...clocks].every(([peerId, at]) => current.get(peerId) === at);
        if (!same) this._turnClocks.set(clocks);
        this.armTurnTimer();
    }

    /** Us, and every teammate whose presence puts them on this floor. */
    private presentOnFloor(floor: number): Set<string> {
        const here = new Set(this.peersHere(floor).map(p => p.peerId));
        here.add(this.session.selfId);
        return here;
    }

    /**
     * Host only: one timer, on the earliest clock (never before
     * `turnTimerNotBefore`, the retry floor). Idempotent, so every refresh
     * may call it.
     */
    private armTurnTimer(): void {
        const deadlines = [...this._turnClocks().values()];
        const due = !this.host || deadlines.length === 0
            ? 0
            : Math.max(Math.min(...deadlines), this.turnTimerNotBefore);
        if (due === this.turnTimerDue) return;
        if (this.roundTimer) clearTimeout(this.roundTimer);
        this.roundTimer = null;
        this.turnTimerDue = due;
        if (due === 0) return;
        this.roundTimer = setTimeout(
            () => this.onTurnClockExpired(),
            Math.max(0, due - Date.now()),
        );
    }

    /**
     * Host only: a player sat on their turn for `BALANCE.coopTurnTimeoutMs`
     * — resolve it as a wait (`FloorHost.timeoutRound`) so the round goes
     * on. Peers watching a cutscene are exempt: they'll act when it ends,
     * and auto-waiting them let boss-cinematic watchers get skipped round
     * after round while a teammate's rounds free-ran. When nothing can be
     * resolved right now (mid-replay, or the only overdue player is in a
     * cutscene), look again in a second rather than spinning.
     */
    private onTurnClockExpired(): void {
        this.roundTimer = null;
        this.turnTimerDue = 0;
        if (!this.host || !this.state || this._desync()) return;
        const now = Date.now();
        const retry = () => {
            this.turnTimerNotBefore = now + BALANCE.coopTurnClockRetryMs;
            this.armTurnTimer();
        };
        if (this.isCatchingUp()) return retry();
        // A watcher is exempt for `readerHoldMs` at most (launch day
        // 2026-12-02): a guest whose presence said "in a cutscene" for good
        // (a boss intro replayed after a rejoin, a scene that never ended)
        // held the host's round open forever, "waiting for" a player whose
        // turns never came. Past the hold the turn clock speaks for them.
        const watching = new Set(
            this.session
                .peers()
                .filter(p => p.inCutscene === 1)
                .map(p => p.peerId),
        );
        for (const peerId of [...this.cutsceneSince.keys()]) {
            if (!watching.has(peerId)) this.cutsceneSince.delete(peerId);
        }
        for (const peerId of watching) if (!this.cutsceneSince.has(peerId)) this.cutsceneSince.set(peerId, now);
        const inCutscene = new Set(
            [...watching].filter(peerId => now - (this.cutsceneSince.get(peerId) ?? now) < BALANCE.partySceneWait.readerHoldMs),
        );
        const overdue = [...this._turnClocks()]
            .filter(([, at]) => at <= now)
            .map(([peerId]) => peerId);
        const timeout = this.host.timeoutRound(this.state, overdue, inCutscene);
        if (timeout.length === 0) return retry();
        mplog('turn', `turn clock expired — skipping [${overdue.map(sid).join(',')}]`);
        this.broadcastAndApply(timeout);
    }

    /**
     * Presence-driven floor membership (2026-07-14): the host removes a
     * peer from the round roster only when presence proves they're not in
     * the fight — they disconnected (gone from the session) or report the
     * hub. Slow/AFK-but-present peers are auto-waited by the round timer
     * instead; the old timeout-drop kicked cinematic watchers and slow
     * loaders, which is how one player could free-run rounds solo.
     */
    private sweepDepartedPeers(): void {
        if (!this.host || !this.state || this.isCatchingUp()) return;
        const present = new Map(this.session.peers().map(p => [p.peerId, p]));
        const events: FloorEvent[] = [];
        for (const peerId of Object.keys(this.state.peers)) {
            if (peerId === this.session.selfId) continue;
            const presence = present.get(peerId);
            const verdict = this.inAnotherDungeon(presence)
                ? 'other-floor'
                : presenceSweepVerdict(presence, this.state.floor);
            if (verdict === 'present') {
                // Seen on this floor at least once: from here on a
                // disconnect is a real departure (doc 39 §2.11 part 2).
                this.sparArrivals.delete(peerId);
                this.sweepStrikes.delete(peerId);
                continue;
            }
            const strikes = (this.sweepStrikes.get(peerId) ?? 0) + 1;
            this.sweepStrikes.set(peerId, strikes);
            // Sparring (doc 25 §6): a seat that leaves mid-fight FORFEITS
            // before it is dropped from the roster. Without this the match
            // would just quietly stop being a match — the survivor would be
            // left standing in an arena with no verdict and no record. The
            // forfeit is ordered first so `matchEnded` can ride the same
            // batch; the peerLeftFloor below still removes them.
            //
            // A seat still in `sparArrivals` has never produced presence on
            // this floor — its `dojoStart` may simply not have landed yet
            // (doc 39 §2.11 part 2). It is PENDING, not absent, and a dropped
            // packet must never become a recorded forfeit: if it never turns
            // up, the opener's unacked start aborts the match instead.
            if (
                this.state.match !== undefined &&
                this.state.match.result === undefined &&
                this.state.match.seats.includes(peerId) &&
                !this.sparArrivals.has(peerId) &&
                strikes >= SPAR_SWEEP_STRIKES_FORFEIT
            ) {
                const forfeit = this.host.forfeitPeer(this.state, peerId, 'disconnect');
                if (forfeit.length > 0) {
                    mplog('turn', `presence sweep: ${sid(peerId)} ${verdict} — forfeits the match`);
                    this.broadcastAndApply(forfeit);
                }
            }
            // How long we hold a round open for someone who isn't here.
            // 'other-floor' is POSITIVE evidence (their presence names a
            // different floor) — it used to sit through the full hub grace
            // window at 4×3s, stalling every round for 12s. 'in-hub' keeps
            // the longer window: a floor transition can briefly report hub.
            const needed =
                verdict === 'gone'
                    ? SWEEP_STRIKES_GONE
                    : verdict === 'other-floor'
                      ? SWEEP_STRIKES_OTHER_FLOOR
                      : SWEEP_STRIKES_HUB;
            if (strikes >= needed) {
                this.sweepStrikes.delete(peerId);
                mplog('turn', `presence sweep: ${sid(peerId)} ${verdict} — leaving floor`);
                const scratch = events.reduce(applyEvent, this.state);
                events.push(...this.host.peerDeparture(scratch, peerId));
            }
        }
        this.broadcastDepartures(events);
    }

    /**
     * FLOOR HOST: order departures (the presence sweep's, a `leaveRun`), and
     * the round's advance when they complete it for everyone who already
     * acted.
     */
    private broadcastDepartures(events: FloorEvent[]): void {
        if (!this.host || !this.state || events.length === 0) return;
        let scratch = this.state;
        for (const event of events) scratch = applyEvent(scratch, event);
        if (roundShouldAdvance(this.state, scratch)) {
            // Sparring: the round's buffered peer hits resolve before it
            // turns over, exactly as they do on every other advance path
            for (const hit of this.host.flushPeerHits()) {
                events.push(hit);
                scratch = applyEvent(scratch, hit);
            }
            events.push(this.host.advanceRound(scratch.round + 1));
        }
        this.broadcastAndApply(events);
    }

    private broadcastOrCheckHash(): void {
        if (!this.state || this.isCatchingUp()) return;
        if (this.host) {
            this.broadcastAndApply([
                this.host.stateHashEvent(floorStateHash(this.state, { scene: this.partySpeaksScene() }), this.state.round),
            ]);
        }
    }

    private checkRemoteHash(seq: number, remoteHash: number, fromPeerId?: string, hostRound?: number): void {
        if (!this.state || this.host) return;
        // Only comparable when we've applied everything up to the hash event
        if (this.state.seq < seq) {
            this.recoverHistory(seq, fromPeerId);
            return;
        }
        if (this.state.seq !== seq) return;
        if (floorStateHash(this.state, { scene: this.partySpeaksScene() }) !== remoteHash) {
            mplog('resync', `state hash mismatch at seq ${seq} (round ${this.state.round}, host ${hostRound ?? '?'}) — requesting snapshot`);
            // The one Sentry-visible trace a desync leaves (rounds only, no ids).
            this.eventLog.noteFloorDesync('hash-mismatch', this.state.round, hostRound);
            this.requestSnapshot(this.state.floor);
        }
    }

    /**
     * Resolves the moment `myTurn` is open — now, if it already is (doc 51
     * §1). The turn engine sleeps on this instead of polling the gate, so
     * the host's reply, or the end of a replay that closed input, wakes it
     * in the same task that opened the gate.
     */
    whenMyTurn(): Promise<void> {
        if (this._myTurn()) return Promise.resolve();
        return new Promise(resolve => this.myTurnWaiters.push(resolve));
    }

    /** The one writer of `myTurn`: opening it releases `whenMyTurn`. */
    private setMyTurn(open: boolean): void {
        this._myTurn.set(open);
        if (!open || this.myTurnWaiters.length === 0) return;
        for (const wake of this.myTurnWaiters.splice(0)) wake();
    }

    private refreshRoundSignals(): void {
        this.publishHost();
        this.updateTurnClocks();
        if (!this.state) return;
        if (this.bettingPoolId) this.session.onSparArenaState?.(this.bettingPoolId, this.state);
        // In-flight spends retire only through the ordered intent watermark.
        // An arbitrary age used to reopen input after five seconds and let a
        // guest act again while the host was merely lagged.
        const me = this.state.peers[this.session.selfId];
        if (me) this.reseating = false;
        // Danger-scoped gate (2026-07-15): only ENGAGED players wait for
        // the round — in combat range, or having already acted this round.
        // Cleared floors/free-roamers act freely (the "stuck in turn-based
        // after the room was cleared" fix). In an arena `engagedPeers`
        // answers "do I hold a live seat" instead, which is the same gate
        // asked the way a spar means it.
        const engagedNow = engagedPeers(this.state);
        const selfEngaged =
            me !== undefined &&
            (engagedNow.has(this.session.selfId) || this.pendingSpends.length > 0);
        // The allowance in shared state is the last turn's until this turn's
        // first action is ordered. One that ends a faster turn (a boost that
        // wore off, no extra step from Nimble Stepper) closes the gate at
        // once, or a second action would leave only to be refused.
        const allowance = this.pendingSpends.length > 0
            ? Math.min(me?.allowance ?? 1, this.pendingAllowance)
            : me?.allowance ?? 1;
        const canAct =
            !this.isCatchingUp() &&
            !this.reseating &&
            (!me || !selfEngaged || me.spent + this.pendingSpends.length < allowance);
        if (this._myTurn() !== canAct) {
            mplog(
                'turn',
                canAct
                    ? `actions available (round ${this.state.round})`
                    : `allowance spent — waiting on [${roundLaggards(this.state).map(sid).join(',')}]`,
            );
        }
        this.setMyTurn(canAct);
        this._round.set(this.state.round);
        this._match.set(this.state.match ?? null);
        const danger = peersInDanger(this.state);
        this._roundPeers.set(
            Object.values(this.state.peers).map(p => ({
                peerId: p.peerId,
                spent: p.spent,
                allowance: clampAllowance(undefined, p.allowance),
                lastAction: this.lastActions.get(p.peerId) ?? null,
                inDanger: danger.has(p.peerId),
                engaged: engagedNow.has(p.peerId),
                downed: this.isDownedShared(p.peerId),
                atStairs: this.isAtStairsShared(p.peerId),
                team: this.state?.teams?.[p.peerId],
            })),
        );
    }
}
