import { DestroyRef, Injectable, computed, inject, signal } from '@angular/core';
import { BALANCE } from '../../../shared/config/balance.config';
import {
    CANDIDATE_TYPES,
    durationBucket,
    linkDropCause,
    relaySocketCounts,
    relaySocketState,
    type JoinAttemptDiagnostics,
    type JoinFailureCategory,
    type LinkDropCause,
    type ObservedConnectionDiagnostics,
    type CandidateType,
    type IceRoute,
} from '../lib/connection-diagnostics';
import { attachMpLogSink } from '../lib/mp-debug';
import {
    MpEventLog,
    PeerAliases,
    mplogDetail,
    payloadFacts,
    rttStats,
    scrubMpDetail,
    type MpLogEntry,
    type MpLogRoom,
    type MpRttStats,
} from '../../../shared/lib/net/mp-event-log';
import {
    observePeerConnections,
    type PeerConnectionReport,
    type PeerConnectionSink,
} from '../lib/observed-peer-connection';
import { CrashReportService } from '../../../core/services/crash-report/crash-report.service';
import { PARTY_SIGNALING_RELAYS } from '../config/signaling.config';
import { SignalingClock, type SignalingSocket } from '../lib/signaling-clock';
import type { LinkUpkeepSink } from '../lib/peer-link-upkeep';

/** Round trips kept per peer for `summary()` — the party service keeps as many. */
const RTT_SAMPLES_KEPT = 12;

/** What a relay round trip is logged against: the world has one link, not one per peer. */
export const MP_LOG_RELAY = 'relay';

/**
 * A player-trade step the log records (doc 54 TR-4), beside the `trade`
 * action's own send/recv entries: what the messages DID. The two
 * `take-after-*` are the outcomes the protocol detects but cannot prevent
 * (doc 54 §4.4): a `take` for an escrow already taken back, and one for an
 * escrow already refunded (only a modified client sends that).
 */
export type MpTradeLogEvent =
    | 'ask'
    | 'escrow'
    | 'commit'
    | 'settle'
    | 'refund'
    | 'reclaim'
    | 'take-after-reclaim'
    | 'take-after-refund';

/** How many characters of a trade id the log keeps: enough to follow one trade, too few to answer for it. */
const TRADE_TAG_CHARS = 4;

/** Every failure `pairingFailure` reports; anything else is dropped. */
const FAILURE_CATEGORIES: readonly JoinFailureCategory[] = ['password', 'pairing', 'join-error', 'unavailable', 'no-peer'];

/** Where every connectivity report is filed in Sentry. */
const CONNECTIVITY_WHERE = 'party/connectivity';

/**
 * A connected peer whose link went away, held for
 * `BALANCE.partyLinkRecoverWindowMs` before it is reported. Keyed by the raw
 * peer id in memory only; nothing here is ever sent but enums and buckets.
 */
interface PendingLinkDrop {
    cause: LinkDropCause;
    route: IceRoute;
    turn: string;
    leftAt: number;
    /** The departed peer was the floor host when it left. */
    wasHost: boolean;
    /** Leave to rejoin, once the same id came back. */
    recoveredMs: number | null;
    /** Leave to the next floor `host` entry naming somebody else (`wasHost` only). */
    migrationMs: number | null;
    /** Party peers still linked right after this one left. */
    peersLeft: number;
    timer: ReturnType<typeof setTimeout>;
}

/**
 * Why a join has no teammate yet, for the join notice (`MpEventLogService.joinUnanswered`):
 * `no-peer` when a relay answered and nobody was in the room (or the relays
 * could not be read), `no-relay` when no relay socket is open at all, and
 * `no-route` when a teammate DID answer (the offer and answer were
 * exchanged) but no network path between the two devices connected: the
 * `pairing` failure, set at once rather than after the no-peer wait.
 */
export type JoinUnanswered = 'no-peer' | 'no-relay' | 'no-route';

/**
 * How far a join got before it failed, as one searchable tag (`stage`):
 * `signaling` with no relay socket open, `announced` with one open and no
 * offer answered yet, `pairing` once an offer was answered (ICE checks
 * running), `connected` once a link came up. Read off what the log has
 * observed, never a guess.
 */
export type JoinStage = 'signaling' | 'announced' | 'pairing' | 'connected';

/** A party link lost, as `MpEventLogService.onLinkLost` hears it. */
export interface PartyLinkLost {
    cause: LinkDropCause;
    /** Party peers still linked right after this one left. */
    peersLeft: number;
}

/**
 * How the party reached (or could reach) a peer, as one searchable tag:
 * `turn` through a TURN relay, `p2p` on a direct route, `turn-not-gathered`
 * when TURN credentials were held and no relay candidate came of them,
 * `stun-only` with no TURN at all, `unknown` when the route was never read.
 */
type TransportTag = 'turn' | 'p2p' | 'turn-not-gathered' | 'stun-only' | 'unknown';

function routeTransport(route: IceRoute): TransportTag {
    if (route === 'relayed') return 'turn';
    return route === 'unknown' ? 'unknown' : 'p2p';
}

/** One link, as `summary()` reports it. */
export interface MpLogRttSummary extends MpRttStats {
    room: MpLogRoom;
    /** A peer's alias, or `MP_LOG_RELAY`. */
    peer: string;
}

/** How one credential fetch ended (doc 52 §4 `turn-creds`). */
export type MpTurnFetchOutcome = `ok ttl=${number}` | 'unconfigured' | 'signed-out' | 'timeout' | 'error';

/**
 * The connectivity line (doc 52 §4): what the issue report says about how
 * this device reaches its party. Enums and aliases only.
 */
export interface MpLogConnectivity {
    /**
     * The route each link settled on, by alias. A link that connected before
     * Trystero named its peer reads as its connection counter (`pc3`).
     */
    routes: { peer: string; route: IceRoute }[];
    /** Every local candidate type any connection gathered this session, pooled offers included. */
    localCandidates: CandidateType[];
    /** Whether the party room holds TURN credentials; null before any party join. */
    turn: boolean | null;
    /** The last `rejoin` entry's detail (a status or a follow outcome), or null if none ran. */
    rejoin: string | null;
}

/**
 * What the log knows about the session, anonymised (doc 51 §6 reads it for
 * the issue report). Party size and the floor are not the log's to know; the
 * report takes them from their own services.
 */
export interface MpLogSummary {
    /** Entries held now, and entries the bound has already pushed out. */
    entries: number;
    dropped: number;
    /** Milliseconds since the log began. */
    sessionMs: number;
    /** Messages per room and direction since the log began, evicted ones included. */
    traffic: Record<MpLogRoom, { send: number; recv: number }>;
    rtt: MpLogRttSummary[];
    /** The floor host's alias now, or null off a floor. */
    host: string | null;
    hostChanges: number;
    desyncs: number;
    recoveries: number;
    connectivity: MpLogConnectivity;
}

/**
 * The multiplayer event log (doc 51 §5, §7): one bounded ring
 * (`BALANCE.mpEventLogCap`) that interleaves the party room, the Zosma world
 * room and floor sync on one clock, so a report about "we partied up in
 * Zosma and then…" can be read in order.
 *
 *  - `PartySessionService` records every party action's send and receive
 *    (its `admittedOnly` Proxy), every world action's, the rooms opening and
 *    closing, peers joining and leaving, and round-trip samples.
 *  - Every `mplog` line lands here as a `sys` entry, whether or not the
 *    console is on (`attachMpLogSink`).
 *  - `FloorSyncService` reports its host, desync and recovering signals
 *    (`noteFloor`): floor sync depends on the log, never the reverse.
 *  - Connectivity (doc 52 §4): every party peer connection reports through
 *    `peerConnectionClass()`, Trystero's `rtcPolyfill`; the TURN fetch, the
 *    relay sockets, the page lifecycle and the rejoin through their own
 *    methods below.
 *
 * Nothing here stores a name, a share code, a relay URL, an IP or a payload;
 * `mp-event-log.ts` says how.
 */
@Injectable({ providedIn: 'root' })
export class MpEventLogService {
    private readonly crashReports = inject(CrashReportService);
    private attemptOrdinal = 0;
    private readonly _attemptsRecorded = signal(0);
    /** Join attempts begun this session, so a screen can offer their diagnostics. */
    readonly attemptsRecorded = this._attemptsRecorded.asReadonly();
    private currentAttempt: JoinAttemptDiagnostics | null = null;
    private endedAttempt: JoinAttemptDiagnostics | null = null;
    private readonly watched = new Map<object, { snapshot: ObservedConnectionDiagnostics; detach: () => void }>();
    private socketTimer?: ReturnType<typeof setInterval>;
    private readonly socketListeners = new Map<EventTarget, () => void>();
    private lastTurn: JoinAttemptDiagnostics['turn'] = null;
    /** Local candidate types gathered since the current attempt began, pooled offers included. */
    private readonly attemptLocalTypes = new Set<CandidateType>();
    /**
     * Outcome telemetry. `attemptFirstPeerMs` is the current attempt's first
     * `onPeerJoin`, measured from `beginAttempt` — not the party service's
     * `firstPeerAfterJoinMs`, which is a minimum over the peers connected NOW.
     */
    private attemptFirstPeerMs: number | null = null;
    private noPeerTimer?: ReturnType<typeof setTimeout>;
    private readonly _joinUnanswered = signal<JoinUnanswered | null>(null);
    /**
     * Set `BALANCE.partyJoinNoPeerMs` into a join that still has no peer, and
     * cleared by a peer, the next attempt or the leave: what the join notice
     * tells the player to do instead of "waiting…" for ever (PMD-ONLINE-Y).
     */
    readonly joinUnanswered = this._joinUnanswered.asReadonly();
    /** A paired breadcrumb waiting for its link's route (`flushPaired`). */
    private pendingPaired: {
        peer: string;
        attempt: number;
        facts: Record<string, string>;
        timer: ReturnType<typeof setTimeout>;
    } | null = null;
    /** Peers the party let go because sends to them stopped draining (`noteSendStall`). */
    private readonly stalledLinks = new Set<string>();
    /** Party peers admitted and not yet gone, by id: a leave of one of these is a link drop. */
    private readonly linkedPeers = new Set<string>();
    /** Each named peer's observed connection, by id: what a drop is classified from. */
    private readonly linkSnapshots = new Map<string, ObservedConnectionDiagnostics>();
    private readonly linkDrops = new Map<string, PendingLinkDrop>();
    /**
     * A bound connection this log was NOT watching, followed from its join
     * for its ICE and connection states only, so its drop has a cause
     * (`bindPeerConnection`). By peer id; ended with the link.
     */
    private readonly fallbackLinks = new Map<string, { transitions: ObservedConnectionDiagnostics['transitions']; stop: () => void }>();
    /**
     * A party link was lost for a reason other than a teammate leaving
     * (`graceful`): the rejoin path holds the room for it
     * (`PartyRejoinService`). One listener, set by that service's `start`.
     */
    onLinkLost?: (lost: PartyLinkLost) => void;
    /**
     * A join the player is waiting on stopped looking like it will connect
     * by itself (`joinUnanswered` became `no-route` or `no-relay`). The party
     * session retries once from here (`PartySessionService.joinParty`'s
     * `retryOnce`). One listener, set by that service.
     */
    onJoinStuck?: (why: JoinUnanswered) => void;

    beginAttempt(intent: 'create' | 'join'): void {
        this.endAttempt();
        this._attemptsRecorded.set(this.attemptOrdinal + 1);
        this.attemptLocalTypes.clear();
        this.currentAttempt = { ordinal: ++this.attemptOrdinal, intent, startedAt: Date.now(), endedAt: null,
            measuredAt: Date.now(), sockets: null, turn: this.lastTurn, connectedPeers: 0,
            failure: null, observerAvailable: typeof globalThis.RTCPeerConnection === 'function', connections: [] };
        this.attemptFirstPeerMs = null;
        this._joinUnanswered.set(null);
        this.signalingClock.reset();
        const attempt = this.currentAttempt;
        if (intent === 'join') this.noPeerTimer = setTimeout(() => this.checkNoPeer(attempt), BALANCE.partyJoinNoPeerMs);
        this.crashReports.connectivityBreadcrumb({ event: 'attempt-start', attempt: this.attemptOrdinal });
    }

    /**
     * `BALANCE.partyJoinNoPeerMs` into a join with nobody there. The join
     * notice changes from "waiting" to what to do (`joinUnanswered`). When a
     * relay answered, it is also the `no-peer` report: a wrong code, or a
     * host that is gone. With no relay open it is not reported: that is the
     * network, and the socket breadcrumbs already say so.
     *
     * Nothing is retried, because nothing failed: the room stays open and
     * Trystero keeps announcing on every relay, so a teammate who opens the
     * party later still connects. TURN is no fallback here either; it only
     * matters once there is a peer to reach.
     */
    private checkNoPeer(attempt: JoinAttemptDiagnostics): void {
        if (this.currentAttempt !== attempt || this.attemptFirstPeerMs !== null) return;
        // A teammate that answered and could not be reached already said so.
        if (this._joinUnanswered() === 'no-route') return;
        const anyOpen = attempt.sockets?.some(state => state === 'open') === true;
        const why: JoinUnanswered = anyOpen || attempt.sockets === null ? 'no-peer' : 'no-relay';
        this._joinUnanswered.set(why);
        if (anyOpen) this.pairingFailure('no-peer');
        if (why === 'no-relay') this.onJoinStuck?.(why);
    }

    endAttempt(): void {
        clearInterval(this.socketTimer);
        this.socketTimer = undefined;
        clearTimeout(this.noPeerTimer);
        this.noPeerTimer = undefined;
        this._joinUnanswered.set(null);
        for (const remove of this.socketListeners.values()) remove();
        this.socketListeners.clear();
        this.signalingClock.unwatch();
        if (this.currentAttempt) {
            this.currentAttempt.endedAt = Date.now();
            for (const { snapshot } of this.watched.values()) {
                if (snapshot.stats === 'pending') snapshot.stats = 'unavailable';
            }
            this.endedAttempt = this.attemptSnapshots().find(a => a.ordinal === this.currentAttempt?.ordinal) ?? null;
            this.crashReports.connectivityBreadcrumb({ event: 'attempt-end', attempt: this.currentAttempt.ordinal });
        }
        this.currentAttempt = null;
        for (const entry of this.watched.values()) entry.detach();
        this.watched.clear();
    }

    noteConnectedPeerCount(count: number): void {
        if (this.currentAttempt) this.currentAttempt.connectedPeers = count;
    }

    /** No identifiers or URLs: suitable for an exported report. */
    attemptSnapshots(): JoinAttemptDiagnostics[] {
        if (this.currentAttempt) {
            this.currentAttempt.measuredAt = Date.now();
            this.currentAttempt.connections = [...this.watched.values()].map(entry => entry.snapshot);
        }
        return structuredClone([this.endedAttempt, this.currentAttempt].filter((a): a is JoinAttemptDiagnostics => a !== null));
    }

    /**
     * `no-peer` is reported but not recorded on the attempt
     * (`RecordedJoinFailure`): the diagnostics a player sees stay as they were.
     */
    pairingFailure(category: JoinFailureCategory): void {
        const attempt = this.currentAttempt;
        if (!attempt || attempt.failure === category || !FAILURE_CATEGORIES.includes(category)) return;
        if (category !== 'no-peer') attempt.failure = category;
        this.crashReports.connectivityBreadcrumb({ event: 'pairing-failed', attempt: attempt.ordinal });
        this.crashReports.captureDegradation(CONNECTIVITY_WHERE, `Party connection failed: ${category}`,
            this.failureTags(attempt, category));
        // A teammate answered and no path connected: the player hears it now
        // (the join notice's `no-route`), not after the no-peer wait. Only
        // while nobody is linked yet: a second teammate failing to pair
        // beside a live one is not this join failing.
        if (category === 'pairing' && this.attemptFirstPeerMs === null) {
            clearTimeout(this.noPeerTimer);
            this.noPeerTimer = undefined;
            this._joinUnanswered.set('no-route');
            this.onJoinStuck?.('no-route');
        }
    }

    /** How far `attempt` got (`JoinStage`), from what the log observed. */
    private joinStage(attempt: JoinAttemptDiagnostics): JoinStage {
        if (this.attemptFirstPeerMs !== null || attempt.connectedPeers > 0) return 'connected';
        for (const { snapshot } of this.watched.values()) if (snapshot.pairing) return 'pairing';
        if (attempt.failure === 'pairing') return 'pairing';
        return attempt.sockets?.some(state => state === 'open') ? 'announced' : 'signaling';
    }

    /**
     * ICE candidates seen in this attempt, as counts by type: the local ones
     * every watched connection gathered, and the remote ones the far side
     * sent that were applied. Counts only; a candidate's address never leaves
     * the observer (`observed-peer-connection.ts`).
     */
    private candidateTags(): Record<string, string> {
        const local = { host: 0, srflx: 0, relay: 0 };
        const remote = { host: 0, srflx: 0, relay: 0 };
        for (const { snapshot } of this.watched.values()) {
            local.host += snapshot.local.host;
            local.srflx += snapshot.local.srflx;
            local.relay += snapshot.local.relay;
            // An mDNS name is a host candidate whose address is hidden.
            remote.host += snapshot.remoteApplied.host + snapshot.remoteApplied.mdns;
            remote.srflx += snapshot.remoteApplied.srflx;
            remote.relay += snapshot.remoteApplied.relay;
        }
        const counts = (c: typeof local): string => `host:${c.host} srflx:${c.srflx} relay:${c.relay}`;
        return {
            local_candidates: counts(local),
            remote_candidates: counts(remote),
            // On its own so a query can ask "was TURN in play" in one tag:
            // a relay candidate exists only if TURN credentials worked.
            relay_candidates: String(local.relay),
        };
    }

    /**
     * What a failure's Sentry warning is searchable by: enums only, so "no
     * TURN" and "TURN gathered but failed" are two different queries. Never a
     * URL, an address, a peer id or a share code.
     */
    private failureTags(attempt: JoinAttemptDiagnostics, category: JoinFailureCategory): Record<string, string> {
        const tags = this.attemptTags(attempt);
        const transport: TransportTag = attempt.turn?.startsWith('ok')
            ? (tags['relay_gathered'] === 'yes' ? 'turn' : 'turn-not-gathered')
            : 'stun-only';
        return {
            ...tags,
            ...this.candidateTags(),
            reason: category,
            stage: this.joinStage(attempt),
            peers: String(attempt.connectedPeers),
            transport,
            // What ICE was allowed to try: STUN always (Trystero's own list),
            // TURN only when the room held credentials.
            transports_tried: attempt.turn === 'ok' ? 'stun,turn' : 'stun',
            // Whether the ROOM held TURN when it failed: the join's set, or a
            // late one applied after it (`noteTurn`). `turn` above is the
            // last fetch's outcome (`turn-creds`), `none` if none ran.
            turn_in_room: this.turnPresent === null ? 'unknown' : this.turnPresent ? 'yes' : 'no',
            sockets_open: attempt.sockets?.some(state => state === 'open') ? '1+' : '0',
        };
    }

    /** The tags a failure and a pairing share: how this device set out to reach its party. */
    private attemptTags(attempt: JoinAttemptDiagnostics): Record<string, string> {
        const gathered = new Set(this.attemptLocalTypes);
        for (const { snapshot } of this.watched.values()) {
            for (const type of CANDIDATE_TYPES) if (snapshot.local[type] > 0) gathered.add(type);
        }
        const localTypes = [...gathered].sort();
        return {
            turn: attempt.turn ?? 'none',
            intent: attempt.intent,
            relay_gathered: gathered.has('relay') ? 'yes' : 'no',
            local_types: localTypes.length > 0 ? localTypes.join(',') : 'none',
        };
    }

    /**
     * The current attempt's first peer arrived: its time is logged, the
     * no-peer check stands down, and a `paired` breadcrumb carries the time
     * to first peer and the route. A breadcrumb, not an issue
     * (PMD-ONLINE-H): pairing is what a working party does, and it rides on
     * whatever report comes next, where it says how this session connected.
     */
    private noteFirstPeer(peerId: string): void {
        const attempt = this.currentAttempt;
        if (!attempt || this.attemptFirstPeerMs !== null) return;
        const ms = Math.max(0, Date.now() - attempt.startedAt);
        this.attemptFirstPeerMs = ms;
        clearTimeout(this.noPeerTimer);
        this.noPeerTimer = undefined;
        this._joinUnanswered.set(null);
        const peer = this.aliases.alias(peerId);
        this.push({ room: 'party', dir: 'sys', kind: 'first-peer', peer, detail: `${Math.round(ms)}ms` });
        // One attempt's breadcrumb still waiting for a route goes out first.
        this.flushPaired();
        const facts = { ttfp: durationBucket(ms), ...this.attemptTags(attempt) };
        // The route is read once ICE connects, which is nearly always before
        // the data channel opens; when it is not, wait one stats read for it.
        if (this.routes.has(peer)) {
            this.sendPaired(peer, attempt.ordinal, facts);
            return;
        }
        this.pendingPaired = {
            peer,
            attempt: attempt.ordinal,
            facts,
            timer: setTimeout(() => this.flushPaired(), BALANCE.mpDiagnosticStatsTimeoutMs),
        };
    }

    private flushPaired(peer?: string): void {
        const pending = this.pendingPaired;
        if (!pending || (peer !== undefined && peer !== pending.peer)) return;
        clearTimeout(pending.timer);
        this.pendingPaired = null;
        this.sendPaired(pending.peer, pending.attempt, pending.facts);
    }

    private sendPaired(peer: string, attempt: number, facts: Record<string, string>): void {
        this.crashReports.connectivityBreadcrumb({
            event: 'paired',
            attempt,
            facts: { ...facts, route: this.routes.get(peer) ?? 'unknown' },
        });
    }

    /**
     * The party let `peerId` go because what it sent stopped draining
     * (`PartySessionService.peerSendFailed`, PMD-ONLINE-1K). Logged now; the
     * link drop that follows is classified `stalled` rather than read off
     * the connection, whose `closed` would otherwise read as graceful.
     */
    noteSendStall(peerId: string, channel: string): void {
        if (!this.linkedPeers.has(peerId)) return;
        this.stalledLinks.add(peerId);
        this.push({ room: 'party', dir: 'sys', kind: 'send-stall', peer: this.aliases.alias(peerId), detail: channel });
    }

    /** An admitted party peer arrived: a peer that dropped within the window has recovered. */
    private notePeerAdmitted(peerId: string): void {
        this.noteFirstPeer(peerId);
        this.linkedPeers.add(peerId);
        const drop = this.linkDrops.get(peerId);
        if (!drop || drop.recoveredMs !== null) return;
        drop.recoveredMs = Math.max(0, Date.now() - drop.leftAt);
        this.push({ room: 'party', dir: 'sys', kind: 'link-recovered', peer: this.aliases.alias(peerId),
            detail: `after=${durationBucket(drop.recoveredMs)}` });
    }

    /**
     * An admitted party peer left. Classified by its observed connection's
     * last transitions and logged now; reported when the recovery window
     * closes, so the report can say whether it came back.
     */
    private noteLinkDrop(peerId: string): void {
        if (!this.linkedPeers.delete(peerId)) return;
        this.reportLinkDrop(peerId);
        const alias = this.aliases.alias(peerId);
        const snapshot = this.linkSnapshots.get(peerId);
        const fallback = this.fallbackLinks.get(peerId);
        // A rejoin is a new connection, bound afresh; this one is spent.
        this.linkSnapshots.delete(peerId);
        this.endFallbackLink(peerId);
        const cause: LinkDropCause = this.stalledLinks.delete(peerId) ? 'stalled' : linkDropCause(snapshot ?? fallback);
        this.linkDrops.set(peerId, {
            cause,
            route: this.routes.get(alias) ?? snapshot?.link.route ?? 'unknown',
            turn: this.lastTurn ?? 'none',
            leftAt: Date.now(),
            wasHost: this.floorHost === peerId,
            recoveredMs: null,
            migrationMs: null,
            peersLeft: this.linkedPeers.size,
            timer: setTimeout(() => this.reportLinkDrop(peerId), BALANCE.partyLinkRecoverWindowMs),
        });
        this.push({ room: 'party', dir: 'sys', kind: 'link-drop', peer: alias, detail: cause });
        if (cause !== 'graceful') this.onLinkLost?.({ cause, peersLeft: this.linkedPeers.size });
    }

    private endFallbackLink(peerId: string): void {
        this.fallbackLinks.get(peerId)?.stop();
        this.fallbackLinks.delete(peerId);
    }

    /**
     * Follow a connection the observer is not watching, for its drop's cause
     * only: its ICE and connection states from now on, the state it is in
     * already counted as its first step. That is a Trystero shared peer
     * carried over a leave and rejoin of the same code (its observer ended
     * with the attempt before), or one built where no observer was.
     */
    private followUnwatched(peerId: string, connection: object): void {
        this.endFallbackLink(peerId);
        if (!(connection instanceof EventTarget)) return;
        const pc = connection as EventTarget & Partial<Pick<RTCPeerConnection, 'iceConnectionState' | 'connectionState'>>;
        const transitions: ObservedConnectionDiagnostics['transitions'] = [];
        const record = (kind: 'ice' | 'connection', state: string | undefined): void => {
            if (state === undefined) return;
            transitions.push({ at: Date.now(), kind, state });
            transitions.splice(0, Math.max(0, transitions.length - BALANCE.mpDiagnosticTransitionCap));
        };
        record('ice', pc.iceConnectionState);
        record('connection', pc.connectionState);
        const onIce = (): void => record('ice', pc.iceConnectionState);
        const onConnection = (): void => record('connection', pc.connectionState);
        pc.addEventListener('iceconnectionstatechange', onIce);
        pc.addEventListener('connectionstatechange', onConnection);
        this.fallbackLinks.set(peerId, {
            transitions,
            stop: () => {
                pc.removeEventListener('iceconnectionstatechange', onIce);
                pc.removeEventListener('connectionstatechange', onConnection);
            },
        });
    }

    /**
     * One drop's report. A `graceful` drop (a teammate left: a closed tab, a
     * Leave, a reload) is a breadcrumb, not an issue (PMD-ONLINE-K): it is
     * how a party normally ends. Every other cause is a real failure, sent
     * once per cause per session, tagged with the reason, the peers left and
     * the transport the link was on.
     */
    private reportLinkDrop(peerId: string): void {
        const drop = this.linkDrops.get(peerId);
        if (!drop) return;
        clearTimeout(drop.timer);
        this.linkDrops.delete(peerId);
        const tags = {
            route: drop.route,
            turn: drop.turn,
            recovered: drop.recoveredMs === null ? 'no' : 'yes',
            recover_ms: drop.recoveredMs === null ? 'none' : durationBucket(drop.recoveredMs),
            was_host: drop.wasHost ? 'yes' : 'no',
            ...(drop.wasHost ? { migration_ms: drop.migrationMs === null ? 'none' : durationBucket(drop.migrationMs) } : {}),
            peers: String(drop.peersLeft),
        };
        if (drop.cause === 'graceful') {
            this.crashReports.connectivityBreadcrumb({
                event: 'link-drop',
                attempt: this.attemptOrdinal,
                facts: { ...tags, cause: drop.cause },
            });
            return;
        }
        this.crashReports.captureDegradation(CONNECTIVITY_WHERE, `Party link dropped: ${drop.cause}`, {
            ...tags,
            reason: drop.cause,
            transport: routeTransport(drop.route),
        });
    }

    watchRelaySockets(read: () => Record<string, { readyState: number }> | null): void {
        clearInterval(this.socketTimer);
        for (const remove of this.socketListeners.values()) remove();
        this.socketListeners.clear();
        const attempt = this.currentAttempt;
        const sample = (): void => {
            if (!attempt || this.currentAttempt !== attempt) return;
            let states: JoinAttemptDiagnostics['sockets'] = null;
            try {
                const sockets = read();
                const values = Object.values(sockets ?? {}).slice(0, BALANCE.mpDiagnosticConnectionCap);
                this.signalingClock.watch(signalingSockets(sockets));
                states = sockets === null ? null : values.map(s => relaySocketState(s.readyState));
                for (const [target, remove] of this.socketListeners) {
                    if (!values.includes(target as EventTarget & { readyState: number })) {
                        remove(); this.socketListeners.delete(target);
                    }
                }
                for (const socket of values) {
                    if (!(socket instanceof EventTarget) || this.socketListeners.has(socket)) continue;
                    for (const event of ['open', 'close', 'error']) socket.addEventListener(event, sample);
                    this.socketListeners.set(socket, () => {
                        for (const event of ['open', 'close', 'error']) socket.removeEventListener(event, sample);
                    });
                }
            }
            catch { /* An unavailable map is explicit, not an empty map. */ }
            if (JSON.stringify(states) === JSON.stringify(attempt.sockets)) return;
            attempt.sockets = states;
            this.crashReports.connectivityBreadcrumb({ event: 'socket-change', attempt: attempt.ordinal });
        };
        sample();
        this.socketTimer = setInterval(sample, BALANCE.mpDiagnosticSocketPollMs);
    }

    private readonly origin = Date.now();
    private readonly log = new MpEventLog(BALANCE.mpEventLogCap);
    private readonly aliases = new PeerAliases();
    /** Bumped on every push, so `entries` recomputes only when read after one. */
    private readonly revision = signal(0);
    private readonly rttSamples = new Map<string, { room: MpLogRoom; peer: string; samples: number[] }>();
    private readonly traffic: MpLogSummary['traffic'] = {
        party: { send: 0, recv: 0 },
        world: { send: 0, recv: 0 },
    };
    private floorHost: string | null = null;
    private floorDesync: string | null = null;
    private floorRecovering = false;
    private hostChanges = 0;
    private desyncs = 0;
    private recoveries = 0;
    /** Connectivity (doc 52 §4). */
    private readonly observedClasses = new WeakMap<typeof RTCPeerConnection, typeof RTCPeerConnection>();
    /** A connection no peer has claimed yet, by its counter label (`pc3`). */
    private readonly pcLabels = new WeakMap<object, string>();
    /** A connection Trystero named on `onPeerJoin`, by peer id. */
    private readonly pcPeers = new WeakMap<object, string>();
    private pcCount = 0;
    private readonly routes = new Map<string, IceRoute>();
    private readonly localTypes = new Set<CandidateType>();
    private turnPresent: boolean | null = null;
    private lastRejoin: string | null = null;
    /** Offer→answer timing per relay (`signaling-clock.ts`), into `signal` entries. */
    private readonly signalingClock = new SignalingClock(detail => this.push({ room: 'party', dir: 'sys', kind: 'signal', detail }));
    /** An ICE restart's steps (`peer-link-upkeep.ts`), logged like the connection's other reports. */
    readonly linkUpkeepSink: LinkUpkeepSink = {
        report: (pc, detail, route) => this.notePeerConnection(pc, route ? { kind: 'ice-restart', detail, route } : { kind: 'ice-restart', detail }),
    };
    private readonly pcSink: PeerConnectionSink = {
        observing: pc => this.watched.has(pc),
        scope: () => this.currentAttempt ?? (this.attemptOrdinal === 0 ? this : null),
        watch: (pc, snapshot, detach) => {
            if (!this.currentAttempt) { return; }
            snapshot.pc = `pc${++this.pcCount}`;
            this.pcLabels.set(pc, snapshot.pc);
            if (this.watched.size >= BALANCE.mpDiagnosticConnectionCap) {
                const oldest = [...this.watched].find(([, entry]) => !entry.snapshot.pairing) ?? this.watched.entries().next().value;
                if (oldest) { oldest[1].detach(); this.watched.delete(oldest[0]); }
            }
            this.watched.set(pc, { snapshot, detach });
        },
        changed: (_pc, snapshot) => {
            if (snapshot.pairing && (snapshot.ice === 'failed' || snapshot.connection === 'failed')) this.pairingFailure('pairing');
        },
        gathered: counts => {
            for (const type of CANDIDATE_TYPES) {
                if (counts[type] === 0) continue;
                this.localTypes.add(type);
                if (this.currentAttempt) this.attemptLocalTypes.add(type);
            }
        },
        report: (pc, report) => this.notePeerConnection(pc, report),
    };

    /** Everything held, oldest first — a signal for a view that shows the log. */
    readonly entries = computed(() => {
        this.revision();
        return this.log.toArray();
    });

    constructor() {
        const detach = attachMpLogSink({
            line: (tag, args) => this.system('party', tag, { detail: mplogDetail(args, this.aliases) }),
            peer: id => void this.aliases.alias(id),
        });
        inject(DestroyRef).onDestroy(() => {
            detach();
            this.endAttempt();
            clearTimeout(this.pendingPaired?.timer);
            for (const drop of this.linkDrops.values()) clearTimeout(drop.timer);
            for (const peer of [...this.fallbackLinks.keys()]) this.endFallbackLink(peer);
        });
    }

    /** A copy of the log, oldest first — what a report attaches. */
    snapshot(): MpLogEntry[] {
        return this.log.toArray();
    }

    summary(): MpLogSummary {
        const rtt: MpLogRttSummary[] = [];
        for (const { room, peer, samples } of this.rttSamples.values()) {
            const stats = rttStats(samples);
            if (stats) rtt.push({ room, peer, ...stats });
        }
        return {
            entries: this.log.size,
            dropped: this.log.dropped,
            sessionMs: this.now(),
            traffic: {
                party: { ...this.traffic.party },
                world: { ...this.traffic.world },
            },
            rtt,
            host: this.floorHost === null ? null : this.aliases.alias(this.floorHost),
            hostChanges: this.hostChanges,
            desyncs: this.desyncs,
            recoveries: this.recoveries,
            connectivity: {
                routes: [...this.routes].map(([peer, route]) => ({ peer, route })),
                localCandidates: CANDIDATE_TYPES.filter(type => this.localTypes.has(type)),
                turn: this.turnPresent,
                rejoin: this.lastRejoin,
            },
        };
    }

    /**
     * The alias `peerId` is logged under — what the issue report names a
     * teammate's link by (doc 51 §6), so its route and its round trip meet.
     */
    alias(peerId: string): string {
        return this.aliases.alias(peerId);
    }

    /** One of our own ids (the party's `selfId`, the world's from `welcome`): it logs as `me`. */
    noteSelf(id: string | null): void {
        if (id) this.aliases.self(id);
    }

    /** We sent `kind` in `room`, to `target` or to everyone. */
    send(room: MpLogRoom, kind: string, payload: unknown, target?: string | string[] | null): void {
        this.traffic[room].send += 1;
        this.push({
            room,
            dir: 'send',
            kind,
            ...payloadFacts(kind, payload),
            ...(typeof target === 'string' ? { peer: this.aliases.alias(target) } : {}),
        });
    }

    /** `peerId` sent us `kind` in `room`. `bytes` is the payload's size when the caller has measured it. */
    recv(room: MpLogRoom, kind: string, payload: unknown, peerId: string, bytes?: number): void {
        this.traffic[room].recv += 1;
        this.push({ room, dir: 'recv', kind, ...payloadFacts(kind, payload, bytes), peer: this.aliases.alias(peerId) });
    }

    /**
     * Something happened that is not a message: a room opened, a peer left, a
     * status changed. `detail` is scrubbed like an `mplog` line, so it may
     * name a peer by id.
     */
    system(room: MpLogRoom, kind: string, extra: { peer?: string; detail?: string } = {}): void {
        this.push({
            room,
            dir: 'sys',
            kind,
            ...(extra.peer ? { peer: this.aliases.alias(extra.peer) } : {}),
            ...(extra.detail ? { detail: scrubMpDetail(extra.detail, this.aliases) } : {}),
        });
        // The party service logs an admitted peer's arrival and departure,
        // and our own leave, here; the outcome telemetry reads them off
        // these entries. Our own leave is not a drop of anybody's link.
        if (room !== 'party') return;
        if (kind === 'leave') {
            this.linkedPeers.clear();
            this.linkSnapshots.clear();
            for (const peer of [...this.fallbackLinks.keys()]) this.endFallbackLink(peer);
            this.stalledLinks.clear();
        }
        else if (kind === 'peerJoin' && extra.peer) this.notePeerAdmitted(extra.peer);
        else if (kind === 'peerLeave' && extra.peer) this.noteLinkDrop(extra.peer);
    }

    /**
     * One step of a player trade. `outcome` is a word (`out`, `prompt`,
     * `busy`, `ok`, `refused`, …), and the trade id is kept as its first
     * four characters only: the log follows a trade, it never holds the id
     * a reply would have to quote. Items and counts are payload, so never.
     */
    trade(event: MpTradeLogEvent, tradeId: string, extra: { peer?: string | null; outcome?: string } = {}): void {
        const detail = [event, extra.outcome, `#${tradeId.slice(0, TRADE_TAG_CHARS)}`].filter(Boolean).join(' ');
        this.system('party', 'trade', { ...(extra.peer ? { peer: extra.peer } : {}), detail });
    }

    /** One measured round trip to `peerId`, or to the Zosma relay (`null`: the world's one link). */
    rtt(room: MpLogRoom, peerId: string | null, ms: number): void {
        const peer = peerId === null ? MP_LOG_RELAY : this.aliases.alias(peerId);
        const key = `${room}:${peer}`;
        const kept = this.rttSamples.get(key) ?? { room, peer, samples: [] };
        kept.samples = [...kept.samples, ms].slice(-RTT_SAMPLES_KEPT);
        this.rttSamples.set(key, kept);
        this.push({ room, dir: 'sys', kind: 'rtt', peer, detail: `${Math.round(ms)}ms` });
    }

    /**
     * The `rtcPolyfill` for a party `joinRoom`: `base` (the browser's own
     * class by default) with every connection it builds reporting into this
     * log. Undefined where there is no WebRTC at all, which leaves Trystero
     * on its own default.
     */
    peerConnectionClass(
        base: typeof RTCPeerConnection | undefined = globalThis.RTCPeerConnection,
    ): typeof RTCPeerConnection | undefined {
        if (!base) return undefined;
        let observed = this.observedClasses.get(base);
        if (!observed) {
            observed = observePeerConnections(base, this.pcSink);
            this.observedClasses.set(base, observed);
        }
        return observed;
    }

    /**
     * Is a pairing still under way (ticket 5337 follow-up): an offer sent
     * that Trystero has not let go, an answer exchanged whose ICE is still
     * being given its chance (`SignalingClock.inProgress`), or a watched
     * connection that is answered and still checking. The rejoin window is
     * extended on this rather than leaving a pairing seconds from done.
     */
    pairingInProgress(): boolean {
        if (this.signalingClock.inProgress()) return true;
        for (const { snapshot } of this.watched.values()) {
            if (!snapshot.pairing) continue;
            if ((snapshot.ice === 'new' || snapshot.ice === 'checking')
                && (snapshot.connection === 'new' || snapshot.connection === 'connecting')) return true;
        }
        return false;
    }

    /**
     * When pairing on `connection` began (`ObservedConnectionDiagnostics.
     * pairingStartedAt`), or null for a connection this log is not watching.
     */
    pairingStartedAt(connection: object): number | null {
        return this.watched.get(connection)?.snapshot.pairingStartedAt ?? null;
    }

    /**
     * Trystero named the peer behind `connection` (its `onPeerJoin`, through
     * `room.getPeers()`). Its entries so far were logged under a counter
     * (`pc3`); they, and its route, move to the peer's alias now.
     */
    bindPeerConnection(peerId: string, connection: object): void {
        const observed = this.watched.get(connection);
        if (observed) {
            observed.snapshot.peer = this.aliases.alias(peerId);
            this.linkSnapshots.set(peerId, observed.snapshot);
            this.endFallbackLink(peerId);
        } else {
            // Not watched (see `followUnwatched`): a drop of it used to read
            // `unknown` (Sentry 2026-12-02), with no cause to act on.
            this.linkSnapshots.delete(peerId);
            this.followUnwatched(peerId, connection);
        }
        if (this.currentAttempt) {
            this.crashReports.connectivityBreadcrumb({ event: 'peer-connected', attempt: this.currentAttempt.ordinal });
        }
        this.adoptConnectionLabel(peerId, connection);
        // Called on every `onPeerJoin`, a refused peer's too: it paired.
        // After the adoption, so a route read under `pc3` is the peer's now.
        this.noteFirstPeer(peerId);
    }

    private adoptConnectionLabel(peerId: string, connection: object): void {
        if (this.pcPeers.has(connection)) return;
        this.pcPeers.set(connection, peerId);
        const label = this.pcLabels.get(connection);
        if (label === undefined) return;
        const alias = this.aliases.alias(peerId);
        this.log.rewrite(entry => (entry.peer === label ? { ...entry, peer: alias } : entry));
        const route = this.routes.get(label);
        if (route !== undefined) {
            this.routes.delete(label);
            this.routes.set(alias, route);
        }
        this.revision.update(value => value + 1);
    }

    /** One TURN credential fetch ended (`TurnCredentialsService`). */
    turnCredentials(outcome: MpTurnFetchOutcome): void {
        this.lastTurn = /^ok ttl=\d+$/.test(outcome) ? 'ok'
            : outcome === 'unconfigured' || outcome === 'signed-out' || outcome === 'timeout' || outcome === 'error' ? outcome : null;
        if (this.currentAttempt) this.currentAttempt.turn = this.lastTurn;
        this.push({ room: 'party', dir: 'sys', kind: 'turn-creds', detail: outcome });
    }

    /** Whether the party room holds TURN credentials now: set on every join, and when a late set arrives. */
    noteTurn(present: boolean): void {
        this.turnPresent = present;
    }

    /**
     * Trystero's relay sockets (`RELAY_SOCKETS`), counted by state. The
     * map's keys, the URLs, are never read, and a map that cannot be read
     * logs nothing: a diagnostic never breaks the join it describes.
     */
    relaySockets(read: () => Record<string, { readyState: number } | undefined> | null): void {
        let sockets: Record<string, { readyState: number } | undefined> | null;
        try {
            sockets = read();
        } catch {
            return;
        }
        this.push({ room: 'party', dir: 'sys', kind: 'relay-sockets', detail: relaySocketCounts(sockets) });
    }

    /** The page lifecycle: `hidden`, `visible`, `pagehide persisted=true`. */
    page(detail: 'hidden' | 'visible' | `pagehide persisted=${boolean}`): void {
        this.push({ room: 'party', dir: 'sys', kind: 'page', detail });
    }

    /**
     * A `RejoinStatus` transition, or how the follow that came after it
     * ended (`follow dungeon`, `follow none`, `follow blocked:<reason>`).
     * The summary keeps the last one that is not `idle`.
     */
    rejoin(detail: string): void {
        if (detail !== 'idle') this.lastRejoin = detail;
        this.push({ room: 'party', dir: 'sys', kind: 'rejoin', detail });
    }

    private notePeerConnection(pc: object, report: PeerConnectionReport): void {
        const peerId = this.pcPeers.get(pc);
        let peer: string;
        if (peerId !== undefined) {
            peer = this.aliases.alias(peerId);
        } else {
            peer = this.pcLabels.get(pc) ?? `pc${++this.pcCount}`;
            this.pcLabels.set(pc, peer);
        }
        if (report.route) this.routes.set(peer, report.route);
        this.push({ room: 'party', dir: 'sys', kind: report.kind, peer, detail: report.detail });
        if (report.route) this.flushPaired(peer);
    }

    /**
     * A floor that stopped agreeing with its host (2026-12-02), as one
     * breadcrumb on the next report: what was seen (`hash-mismatch`, the
     * periodic hash disagreed; `desync`, the stream could not be applied)
     * and both round numbers, ours and the host's when the hash carried it.
     * Rounds only: never an id, a name or the desync's own text, and the
     * event log line beside it says the same.
     */
    noteFloorDesync(cause: 'hash-mismatch' | 'desync', round: number | undefined, hostRound?: number): void {
        const facts: Record<string, string> = { cause };
        if (round !== undefined) facts['round'] = String(round);
        if (hostRound !== undefined) facts['host_round'] = String(hostRound);
        this.push({ room: 'party', dir: 'sys', kind: 'floor-desync', detail: Object.entries(facts).map(([k, v]) => `${k}=${v}`).join(' ') });
        if (this.attemptOrdinal < 1) return;
        this.crashReports.connectivityBreadcrumb({ event: 'floor-desync', attempt: this.attemptOrdinal, facts });
    }

    /**
     * Floor sync's state as it stands: its host, the reason for a desync and
     * whether it is recovering. `FloorSyncService` calls this whenever one of
     * them changes; only a change is logged or counted.
     */
    noteFloor(host: string | null, desync: string | null, recovering: boolean): void {
        if (host !== this.floorHost) {
            if (host !== null && this.floorHost !== null) this.hostChanges += 1;
            if (host !== null) {
                for (const [departed, drop] of this.linkDrops) {
                    if (drop.wasHost && drop.migrationMs === null && host !== departed) {
                        drop.migrationMs = Math.max(0, Date.now() - drop.leftAt);
                    }
                }
            }
            this.floorHost = host;
            this.system('party', 'host', host === null ? { detail: 'none' } : { peer: host });
        }
        if (desync !== this.floorDesync) {
            this.floorDesync = desync;
            if (desync !== null) {
                this.desyncs += 1;
                this.system('party', 'desync', { detail: desync });
            }
        }
        if (recovering !== this.floorRecovering) {
            this.floorRecovering = recovering;
            if (recovering) this.recoveries += 1;
            this.system('party', 'recovering', { detail: recovering ? 'start' : 'end' });
        }
    }

    private push(entry: Omit<MpLogEntry, 't'>): void {
        this.log.push({ t: this.now(), ...entry });
        this.revision.update(value => value + 1);
    }

    private now(): number {
        return Date.now() - this.origin;
    }
}

/**
 * Trystero's relay sockets with their position in `PARTY_SIGNALING_RELAYS`
 * (1-based; a relay not on the list goes by its place in the map, after
 * them). The URL is read here to find the position and goes no further.
 */
function signalingSockets(sockets: Record<string, unknown> | null): SignalingSocket[] {
    return Object.entries(sockets ?? {}).map(([url, socket], index) => {
        const pinned = PARTY_SIGNALING_RELAYS.indexOf(url);
        return { relay: pinned >= 0 ? pinned + 1 : PARTY_SIGNALING_RELAYS.length + index + 1, socket };
    });
}
