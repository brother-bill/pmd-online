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
    type SignalingFacts,
} from '../lib/connection-diagnostics';
import { attachMpLogSink } from '../lib/mp-debug';
import type { FloorDesyncFacts, FloorDesyncRecord, ResyncOutcome } from '../lib/floor-desync';
import {
    LinkHealthMonitor,
    MessageRateWindow,
    SessionPingStats,
    type LinkDegradedKind,
    type LinkHealthFacts,
    type RejoinStep,
} from '../lib/link-health';
import { mergeReportTag, mintReportTag, parseReportTag } from '../lib/party-report-tag';
import { turnReportTags, type TurnAccount } from '../lib/turn-report-tags';
import {
    HeartbeatFolder,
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
    sendBacklogBytes,
    type PeerConnectionReport,
    type PeerConnectionSink,
} from '../lib/observed-peer-connection';
import { CrashReportService } from '../../../core/services/crash-report/crash-report.service';
import { medianMs, rttBucket } from '../../../core/services/crash-report/paired-outcomes';
import { PARTY_SIGNALING_RELAYS } from '../config/signaling.config';
import { SignalingClock, type SignalingSocket } from '../lib/signaling-clock';
import { SIGNALING_KIND, SignalingDelivery, signalingTags, signalingVerdict, type RelaySocketReading } from '../lib/signaling-delivery';
import type { LinkDropRestartEvent, LinkUpkeepSink } from '../lib/peer-link-upkeep';
import { PageSleep } from '../lib/page-sleep';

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
export const FAILURE_CATEGORIES: readonly JoinFailureCategory[] = ['password', 'pairing', 'join-error', 'unavailable', 'no-peer', 'no-signaling'];

/** Where every connectivity report is filed in Sentry. */
export const CONNECTIVITY_WHERE = 'party/connectivity';

/** The message of a pairing failure's report: one Sentry issue per category. */
export const connectionFailedMessage = (category: JoinFailureCategory): string => `Party connection failed: ${category}`;

/** The message of a link drop's report: one Sentry issue per cause. */
export const linkDroppedMessage = (cause: LinkDropCause): string => `Party link dropped: ${cause}`;

/**
 * The message of a link's report when a drop restart (`peer-link-upkeep.ts`)
 * had it connected again before Trystero closed it: a drop that never
 * became one. Its `past_close` tag says whether the link was down past
 * Trystero's own close (`TRYSTERO_DISCONNECTED_CLOSE_MS`), which is what
 * makes it a drop the last read would have counted (doc 49 §7.6.4 (c)).
 */
export const LINK_HELD_MESSAGE = 'Party link held: ice-restart';

/** Trystero 0.27 closes a link this long after ICE reads `disconnected` (`peer.mjs`, `disconnectedCloseDelayMs`). */
export const TRYSTERO_DISCONNECTED_CLOSE_MS = 5_000;

/** Every `LinkDropCause`, so a report's drop counts always list all of them. */
export const DROP_CAUSES: readonly LinkDropCause[] = ['graceful', 'ice-disconnected', 'ice-failed', 'unbound', 'stalled'];

/** The rejoin statuses counted (`RejoinStatus` but `idle`); a follow outcome is history only. */
const REJOIN_COUNTED: readonly string[] = ['rejoining', 'rejoined', 'empty', 'offline', 'full'];

/** How often a party send may read the data channels' buffers. */
const BUFFER_READ_GAP_MS = 250;

type RelayProtocol = 'udp' | 'tcp' | 'tls';

/**
 * A connected peer whose link went away, held for
 * `BALANCE.partyLinkRecoverWindowMs` before it is reported. Keyed by the raw
 * peer id in memory only; nothing here is ever sent but enums and buckets.
 */
interface PendingLinkDrop {
    cause: LinkDropCause;
    route: IceRoute;
    turn: string;
    /** The room held TURN when the link went (`noteTurn`); null when unknown. */
    offered: boolean | null;
    /** How the attempt the link was made in began; null with none. */
    intent: 'create' | 'join' | null;
    /** Whether the last TURN fetch was a signed-in one when the link went; null when none ran. */
    account: TurnAccount | null;
    leftAt: number;
    /** The departed peer was the floor host when it left. */
    wasHost: boolean;
    /** Leave to rejoin, once the same id came back. */
    recoveredMs: number | null;
    /** Leave to the next floor `host` entry naming somebody else (`wasHost` only). */
    migrationMs: number | null;
    /** Party peers still linked right after this one left. */
    peersLeft: number;
    /** A drop restart was tried on the link before it closed (`tried`), or none was (`none`). */
    restart: 'tried' | 'none';
    /** Whether the page was hidden when the link went (`page`). */
    page: 'hidden' | 'visible';
    timer: ReturnType<typeof setTimeout>;
}

/**
 * Why a join has no teammate yet, for the join notice (`MpEventLogService.joinUnanswered`):
 * `no-peer` when a relay answered and nobody was in the room (or the relays
 * could not be read), `no-signaling` when no relay delivered anything for the
 * room, not even our own announcement (`signaling-delivery.ts`: every socket
 * closed, or open and silent), so whether anybody is there cannot be known,
 * and `no-route` when a teammate DID answer (the offer and answer were
 * exchanged) but no network path between the two devices connected: the
 * `pairing` failure, set at once rather than after the no-peer wait.
 */
export type JoinUnanswered = 'no-peer' | 'no-signaling' | 'no-route';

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
    /** A drop restart was tried on the link before it closed (`peer-link-upkeep.ts`). */
    restart: 'tried' | 'none';
    /** Our own page had just slept (`PageSleep`): the far side let us go a while ago, and may have left the room since. */
    slept?: true;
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
export type MpTurnFetchOutcome = `ok ttl=${number}` | `ok ttl=${number} guest` | 'unconfigured' | 'signed-out' | 'consent-required' | 'banned' | 'timeout' | 'error';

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
    /** How each relayed link reaches its TURN server, by the same key as `routes`. */
    relayProtocols?: { peer: string; protocol: RelayProtocol }[];
    /** Whether the party room holds TURN credentials; null before any party join. */
    turn: boolean | null;
    /** Whether the last TURN fetch was made signed in (`turnReportTags`); null before any. */
    account?: TurnAccount | null;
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
    /** The last few desyncs, oldest first, kept across floor changes (`BALANCE.mpDesyncHistoryCap`). */
    recentDesyncs: FloorDesyncRecord[];
    recoveries: number;
    connectivity: MpLogConnectivity;
    /** Link health (owner 2026-12-02): session pings, message rates, buffers, drops, rejoins, the report tag. */
    health: LinkHealthFacts;
}

/**
 * What the Co-op panel's hint reads (`MpEventLogService.linkHint`): the
 * kinds degraded now, and whether a live link is relayed over TCP or TLS,
 * which is a firewall or a VPN in the way.
 */
export interface PartyLinkHint {
    kinds: LinkDegradedKind[];
    relayedOverTcp: boolean;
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
    private readonly _reportTag = signal<string | null>(null);
    /**
     * The party's report tag (`party-report-tag.ts`): minted on a create,
     * heard on a join, kept after the party ends until the next one begins,
     * so a report sent just after leaving still matches its teammate's.
     */
    readonly reportTag = this._reportTag.asReadonly();
    /**
     * A party link stayed degraded (`LinkHealthMonitor`): once per kind per
     * session, sampled. One listener, set by `PartyLinkHealthService.start`.
     */
    onLinkDegraded?: (kind: LinkDegradedKind) => void;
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
    /** Whether the last TURN fetch was made signed in; null before any. */
    private lastAccount: TurnAccount | null = null;
    /** Local candidate types gathered since the current attempt began, pooled offers included. */
    private readonly attemptLocalTypes = new Set<CandidateType>();
    /**
     * Outcome telemetry. `attemptFirstPeerMs` is the current attempt's first
     * `onPeerJoin`, measured from `beginAttempt` — not the party service's
     * `firstPeerAfterJoinMs`, which is a minimum over the peers connected NOW.
     */
    private attemptFirstPeerMs: number | null = null;
    private noPeerTimer?: ReturnType<typeof setTimeout>;
    private noSignalingTimer?: ReturnType<typeof setTimeout>;
    /** The relay sockets as last polled (`watchRelaySockets`); null when they could not be read. */
    private relayReadings: RelaySocketReading[] | null = null;
    private readonly _joinUnanswered = signal<JoinUnanswered | null>(null);
    /**
     * Set `BALANCE.partyJoinNoPeerMs` into a join that still has no peer, and
     * cleared by a peer, the next attempt or the leave: what the join notice
     * tells the player to do instead of "waiting…" for ever (PMD-ONLINE-Y).
     * `no-signaling` comes sooner (`BALANCE.partyNoSignalingMs`), is the one
     * a party WE created gets too, and also clears the moment a relay
     * delivers something for the room.
     */
    readonly joinUnanswered = this._joinUnanswered.asReadonly();
    /** A paired breadcrumb waiting for its link's route (`flushPaired`). */
    private pendingPaired: {
        peer: string;
        attempt: number;
        facts: Record<string, string>;
        timer: ReturnType<typeof setTimeout>;
    } | null = null;
    /**
     * The attempt's first link, waiting for its first game pings before it
     * is counted (`settlePairedOutcome`). By raw peer id, in memory only.
     */
    private pendingOutcome: {
        peerId: string;
        alias: string;
        samples: number[];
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
    /** Whether our own page slept, from the party's heartbeat (`pageBeat`). */
    private readonly pageSleep = new PageSleep();
    /**
     * A party link was lost for a reason other than a teammate leaving
     * (`graceful`): the rejoin path holds the room for it
     * (`PartyRejoinService`). One that reads as graceful the moment our page
     * wakes from a long sleep is lost too: the party let us go meanwhile.
     * One listener, set by that service's `start`.
     */
    onLinkLost?: (lost: PartyLinkLost) => void;
    /**
     * A join the player is waiting on stopped looking like it will connect
     * by itself (`joinUnanswered` became `no-route`). The party
     * session retries once from here (`PartySessionService.joinParty`'s
     * `retryOnce`). One listener, set by that service.
     */
    onJoinStuck?: (why: JoinUnanswered) => void;

    beginAttempt(intent: 'create' | 'join'): void {
        this.endAttempt();
        // A new party's tag: made by its creator, heard by a joiner (`hearReportTag`).
        this._reportTag.set(intent === 'create' ? mintReportTag() : null);
        if (intent === 'create') this.push({ room: 'party', dir: 'sys', kind: 'report-tag', detail: this._reportTag() ?? '' });
        this._attemptsRecorded.set(this.attemptOrdinal + 1);
        this.attemptLocalTypes.clear();
        this.currentAttempt = { ordinal: ++this.attemptOrdinal, intent, startedAt: Date.now(), endedAt: null,
            measuredAt: Date.now(), sockets: null, turn: this.lastTurn, connectedPeers: 0,
            failure: null, observerAvailable: typeof globalThis.RTCPeerConnection === 'function', connections: [] };
        this.attemptFirstPeerMs = null;
        this._joinUnanswered.set(null);
        this.signalingClock.reset();
        this.signalingDelivery.reset();
        this.relayReadings = null;
        this.armJoinChecks(this.currentAttempt);
        this.breadcrumb({ event: 'attempt-start', attempt: this.attemptOrdinal });
    }

    /** (Re)start the two waits an attempt with no peer is judged by. Nobody has to join a party we created. */
    private armJoinChecks(attempt: JoinAttemptDiagnostics): void {
        clearTimeout(this.noSignalingTimer);
        clearTimeout(this.noPeerTimer);
        this.noSignalingTimer = setTimeout(() => this.checkSignaling(attempt), BALANCE.partyNoSignalingMs);
        this.noPeerTimer = attempt.intent === 'join'
            ? setTimeout(() => this.checkNoPeer(attempt), BALANCE.partyJoinNoPeerMs)
            : undefined;
    }

    /** What the relays did for the current room so far. */
    private signalingFacts(): SignalingFacts | null {
        return this.signalingDelivery.facts(this.relayReadings);
    }

    /**
     * `BALANCE.partyNoSignalingMs` into a room with no peer: has any relay
     * delivered anything for it, our own announcement included? None has, so
     * the player is told the party service cannot be reached instead of
     * waiting on a room nobody can find, and it is reported once.
     *
     * Not judged while the page is hidden: a browser throttles the timers the
     * announcements run on and may close the sockets, and
     * `PartyRejoinService` holds Trystero's reconnects then. The waits start
     * again when it is shown (`page`). A device that says it is offline is
     * told, and not reported: that is not the relays.
     */
    private checkSignaling(attempt: JoinAttemptDiagnostics): void {
        if (this.currentAttempt !== attempt || this.attemptFirstPeerMs !== null || this.pageHidden) return;
        // A teammate that answered was heard through a relay.
        if (this._joinUnanswered() !== null) return;
        if (signalingVerdict(this.signalingFacts()) !== 'none') return;
        const { relays_open, relays_refused } = signalingTags(this.signalingFacts());
        this.push({ room: 'party', dir: 'sys', kind: SIGNALING_KIND, detail: `none delivered (open ${relays_open}, refused ${relays_refused})` });
        this._joinUnanswered.set('no-signaling');
        if (globalThis.navigator?.onLine !== false) this.pairingFailure('no-signaling');
    }

    /** The attempt's first event came back from a relay: signaling works, and a "cannot reach" notice is over. */
    private noteSignalingDelivered(relay: number): void {
        const attempt = this.currentAttempt;
        if (!attempt) return;
        this.push({ room: 'party', dir: 'sys', kind: SIGNALING_KIND,
            detail: `relay ${relay} delivered after ${durationBucket(Date.now() - attempt.startedAt)}` });
        if (this._joinUnanswered() !== 'no-signaling') return;
        this._joinUnanswered.set(null);
        // The room can be found from now on, so nobody has had time to answer yet.
        this.armJoinChecks(attempt);
    }

    /**
     * `BALANCE.partyJoinNoPeerMs` into a join with nobody there. The join
     * notice changes from "waiting" to what to do (`joinUnanswered`). When a
     * relay answered, it is also the `no-peer` report: a wrong code, or a
     * host that is gone. With nothing delivered by any relay it says nothing:
     * an empty room is not something we can know then (`checkSignaling`).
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
        if (signalingVerdict(this.signalingFacts()) === 'none') {
            this.checkSignaling(attempt);
            return;
        }
        this._joinUnanswered.set('no-peer');
        if (attempt.sockets?.some(state => state === 'open')) this.pairingFailure('no-peer');
    }

    endAttempt(): void {
        this.settlePairedOutcome();
        clearInterval(this.socketTimer);
        this.socketTimer = undefined;
        clearTimeout(this.noPeerTimer);
        this.noPeerTimer = undefined;
        clearTimeout(this.noSignalingTimer);
        this.noSignalingTimer = undefined;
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
            this.breadcrumb({ event: 'attempt-end', attempt: this.currentAttempt.ordinal });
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
            this.currentAttempt.signaling = this.signalingFacts();
            this.currentAttempt.connections = [...this.watched.values()].map(entry => entry.snapshot);
        }
        return structuredClone([this.endedAttempt, this.currentAttempt].filter((a): a is JoinAttemptDiagnostics => a !== null));
    }

    /**
     * `no-peer` and `no-signaling` are reported but not recorded on the attempt
     * (`RecordedJoinFailure`): the diagnostics a player sees stay as they were.
     */
    pairingFailure(category: JoinFailureCategory): void {
        const attempt = this.currentAttempt;
        if (!attempt || attempt.failure === category || !FAILURE_CATEGORIES.includes(category)) return;
        if (category !== 'no-peer' && category !== 'no-signaling') attempt.failure = category;
        this.breadcrumb({ event: 'pairing-failed', attempt: attempt.ordinal });
        this.crashReports.captureDegradation(CONNECTIVITY_WHERE, connectionFailedMessage(category),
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
            // A failed join made no link, so `turn_used` is `none`.
            ...turnReportTags({ offered: this.turnPresent, route: 'none', intent: attempt.intent, account: this.lastAccount }),
            sockets_open: attempt.sockets?.some(state => state === 'open') ? '1+' : '0',
            // Which relays, by position in the pinned list: open, and heard from.
            ...signalingTags(this.signalingFacts()),
            ...this.tagFact(),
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
        clearTimeout(this.noSignalingTimer);
        this.noSignalingTimer = undefined;
        this._joinUnanswered.set(null);
        const peer = this.aliases.alias(peerId);
        this.push({ room: 'party', dir: 'sys', kind: 'first-peer', peer, detail: `${Math.round(ms)}ms` });
        // One attempt's breadcrumb still waiting for a route goes out first.
        this.flushPaired();
        const facts = { ttfp: durationBucket(ms), ...this.attemptTags(attempt) };
        // Counted once its first pings answer (`settlePairedOutcome`).
        this.settlePairedOutcome();
        this.pendingOutcome = {
            peerId,
            alias: peer,
            samples: [],
            timer: setTimeout(() => this.settlePairedOutcome(), BALANCE.pairedOutcomeWaitMs),
        };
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
        this.breadcrumb({
            event: 'paired',
            attempt,
            facts: { ...facts, route: this.routes.get(peer) ?? 'unknown' },
        });
    }

    /**
     * Counts the attempt's first link (`CrashReportService.countPairedOutcome`,
     * doc 49 §7.6.4 (b)): its route as read now, the last TURN fetch's
     * account, and the median of the pings it collected as a bucket. Called
     * once `BALANCE.pairedOutcomeRttSamples` pings answered, at
     * `BALANCE.pairedOutcomeWaitMs`, or when the link, the attempt or the
     * page ends first, so every first link is counted exactly once: an
     * unbiased denominator, which the `paired` breadcrumb is not.
     */
    private settlePairedOutcome(): void {
        const pending = this.pendingOutcome;
        if (!pending) return;
        clearTimeout(pending.timer);
        this.pendingOutcome = null;
        this.crashReports.countPairedOutcome({
            route: this.routes.get(pending.alias) ?? 'unknown',
            account: this.lastAccount ?? 'unknown',
            rtt: rttBucket(medianMs(pending.samples)),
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

    /**
     * The party let `peerId` go because nothing came from it any more
     * (`PartySessionService.letSilentPeerGo`): a `stalled` link too, seen
     * from the receiving end.
     */
    noteLinkSilent(peerId: string): void {
        if (!this.linkedPeers.has(peerId)) return;
        this.stalledLinks.add(peerId);
        this.push({ room: 'party', dir: 'sys', kind: 'link-silent', peer: this.aliases.alias(peerId) });
    }

    /** The party's heartbeat ran: our page is awake. */
    pageBeat(): void {
        this.pageSleep.beat(Date.now());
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
        if (this.pendingOutcome?.peerId === peerId) this.settlePairedOutcome();
        this.reportLinkDrop(peerId);
        const alias = this.aliases.alias(peerId);
        const snapshot = this.linkSnapshots.get(peerId);
        const fallback = this.fallbackLinks.get(peerId);
        // A rejoin is a new connection, bound afresh; this one is spent.
        this.linkSnapshots.delete(peerId);
        this.endFallbackLink(peerId);
        const cause: LinkDropCause = this.stalledLinks.delete(peerId) ? 'stalled' : linkDropCause(snapshot ?? fallback);
        const restart = this.dropRestarts.delete(peerId);
        this.dropCounts[cause] += 1;
        this.linkConnections.delete(peerId);
        this.health.forget(alias);
        this.linkDrops.set(peerId, {
            cause,
            route: this.routes.get(alias) ?? snapshot?.link.route ?? 'unknown',
            turn: this.lastTurn ?? 'none',
            offered: this.turnPresent,
            intent: (this.currentAttempt ?? this.endedAttempt)?.intent ?? null,
            account: this.lastAccount,
            leftAt: Date.now(),
            wasHost: this.floorHost === peerId,
            recoveredMs: null,
            migrationMs: null,
            peersLeft: this.linkedPeers.size,
            restart: restart ? 'tried' : 'none',
            page: this.pageHidden ? 'hidden' : 'visible',
            timer: setTimeout(() => this.reportLinkDrop(peerId), BALANCE.partyLinkRecoverWindowMs),
        });
        // The far side closing on a page that slept reads as a teammate
        // leaving. It is counted as one (`cause`), but the player lost a link.
        const awake = this.pageSleep.awakeFor(Date.now());
        const closedAsleep = cause === 'graceful' && awake !== null && awake <= BALANCE.partyPingProbeMs;
        this.push({ room: 'party', dir: 'sys', kind: 'link-drop', peer: alias, detail: closedAsleep ? `${cause} page-slept` : cause });
        if (cause === 'graceful' && !closedAsleep) return;
        // A close that never reached us is noticed by ICE, or at the latest by
        // our own pings (`letSilentPeerGo`): 15 s after waking in a browser.
        const slept = awake !== null && awake <= BALANCE.partyPingStaleMs + 2 * BALANCE.partyPingProbeMs;
        this.onLinkLost?.({ cause, peersLeft: this.linkedPeers.size, restart: restart ? 'tried' : 'none', ...(slept ? { slept } : {}) });
    }

    /**
     * A drop episode's step on a party link (`peer-link-upkeep.ts`). `tried`
     * marks the link, so its drop, if it comes, is tagged `restart:tried`.
     * `held` is the link connected again before Trystero closed it: no drop
     * is ever recorded for it, so it is reported on its own
     * (`LINK_HELD_MESSAGE`), with how long it was down and whether that was
     * past Trystero's close. A warning, not `info`, on purpose: an `info`
     * degradation is never an event, and this one has to be counted on the
     * same budget as the drops it stands beside (`expected-network.ts`). A connection no admitted
     * peer is bound to (still pairing, or refused) is logged only.
     */
    private noteDropRestart(pc: object, event: LinkDropRestartEvent): void {
        const peerId = this.pcPeers.get(pc);
        const linked = peerId !== undefined && this.linkedPeers.has(peerId);
        const peer = peerId !== undefined ? this.aliases.alias(peerId) : (this.pcLabels.get(pc) ?? 'pc?');
        if (event.kind === 'tried') {
            if (linked) this.dropRestarts.add(peerId);
            this.push({ room: 'party', dir: 'sys', kind: 'link-restart', peer, detail: `tried by=${event.by}` });
            return;
        }
        const down = durationBucket(event.downMs);
        const pastClose = event.downMs >= TRYSTERO_DISCONNECTED_CLOSE_MS;
        this.push({ room: 'party', dir: 'sys', kind: 'link-held', peer, detail: `down=${down}${pastClose ? ' past-close' : ''}` });
        if (!linked) return;
        this.dropRestarts.delete(peerId);
        const route = this.routes.get(peer) ?? 'unknown';
        this.crashReports.captureDegradation(CONNECTIVITY_WHERE, LINK_HELD_MESSAGE, {
            route,
            turn: this.lastTurn ?? 'none',
            down_ms: down,
            past_close: pastClose ? 'yes' : 'no',
            page: this.pageHidden ? 'hidden' : 'visible',
            peers: String(this.linkedPeers.size),
            ...turnReportTags({ offered: this.turnPresent, route, intent: (this.currentAttempt ?? this.endedAttempt)?.intent ?? null, account: this.lastAccount }),
            ...this.tagFact(),
            transport: routeTransport(route),
        });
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
            restart: drop.restart,
            page: drop.page,
            ...turnReportTags({ offered: drop.offered, route: drop.route, intent: drop.intent, account: drop.account }),
            ...this.tagFact(),
        };
        if (drop.cause === 'graceful') {
            this.breadcrumb({
                event: 'link-drop',
                attempt: this.attemptOrdinal,
                facts: { ...tags, cause: drop.cause },
            });
            return;
        }
        this.crashReports.captureDegradation(CONNECTIVITY_WHERE, linkDroppedMessage(drop.cause), {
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
                const relays = signalingSockets(sockets);
                this.signalingClock.watch(relays);
                this.relayReadings = sockets === null ? null : relays.map(({ relay, socket }) => ({
                    relay,
                    state: relaySocketState((socket as { readyState?: unknown } | undefined)?.readyState),
                    watched: this.signalingClock.watches(socket),
                }));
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
            this.breadcrumb({ event: 'socket-change', attempt: attempt.ordinal });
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
    /** The last few desyncs, oldest first (`noteFloorDesync`): a floor change keeps them. */
    private readonly recentDesyncs: FloorDesyncRecord[] = [];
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
    private readonly _turnInRoom = signal<boolean | null>(null);
    /** `noteTurn` as a signal: whether the party room holds TURN now, null before any join said. */
    readonly turnInRoom = this._turnInRoom.asReadonly();
    private lastRejoin: string | null = null;
    /** Link health (owner 2026-12-02); see `link-health.ts`. */
    private readonly folder = new HeartbeatFolder(BALANCE.mpLogBurstGapMs, BALANCE.mpLogBurstSpanMs);
    private readonly rates = new MessageRateWindow();
    private readonly sessionPings = new Map<string, { room: MpLogRoom; peer: string; stats: SessionPingStats }>();
    private readonly health = new LinkHealthMonitor();
    private readonly dropCounts = Object.fromEntries(DROP_CAUSES.map(cause => [cause, 0])) as Record<LinkDropCause, number>;
    private readonly rejoinCounts = new Map<string, number>();
    private readonly rejoinHistory: RejoinStep[] = [];
    private readonly relayProtocols = new Map<string, RelayProtocol>();
    /** Each linked peer's connection, by id, for its data channel's buffer (`sendBacklogBytes`). */
    private readonly linkConnections = new Map<string, object>();
    /** The largest send buffer read on each link this session, by alias. */
    private readonly bufferedMax = new Map<string, number>();
    private lastBufferRead = 0;
    /** Offer→answer timing per relay (`signaling-clock.ts`), into `signal` entries. */
    private readonly signalingClock = new SignalingClock(
        detail => this.push({ room: 'party', dir: 'sys', kind: 'signal', detail }),
        undefined,
        undefined,
        (relay, data, direction) => this.signalingDelivery.frame(relay, data, direction),
    );
    /** Which relays delivered anything for the current room (`signaling-delivery.ts`). */
    private readonly signalingDelivery = new SignalingDelivery(relay => this.noteSignalingDelivered(relay));
    /** An ICE restart's steps (`peer-link-upkeep.ts`), logged like the connection's other reports. */
    readonly linkUpkeepSink: LinkUpkeepSink = {
        report: (pc, detail, route, relayProtocol) =>
            this.notePeerConnection(pc, route ? { kind: 'ice-restart', detail, route, relayProtocol } : { kind: 'ice-restart', detail }),
        dropRestart: (pc, event) => this.noteDropRestart(pc, event),
    };
    /** Linked peers whose current link had a drop restart tried (by this side's offer, or its ask). */
    private readonly dropRestarts = new Set<string>();
    /** The page was hidden at its last lifecycle entry (`page`). */
    private pageHidden = false;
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
        this.health.onTrip = (kind, send) => {
            this.push({ room: 'party', dir: 'sys', kind: 'link-degraded', detail: send ? kind : `${kind} unsampled` });
            if (send) this.onLinkDegraded?.(kind);
        };
        const detach = attachMpLogSink({
            line: (tag, args) => this.system('party', tag, { detail: mplogDetail(args, this.aliases) }),
            peer: id => void this.aliases.alias(id),
        });
        inject(DestroyRef).onDestroy(() => {
            detach();
            // Torn down, not played out: a first link still waiting is not counted.
            clearTimeout(this.pendingOutcome?.timer);
            this.pendingOutcome = null;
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
            recentDesyncs: this.recentDesyncs.map(record => ({ ...record })),
            recoveries: this.recoveries,
            connectivity: {
                routes: [...this.routes].map(([peer, route]) => ({ peer, route })),
                localCandidates: CANDIDATE_TYPES.filter(type => this.localTypes.has(type)),
                relayProtocols: [...this.relayProtocols].map(([peer, protocol]) => ({ peer, protocol })),
                turn: this.turnPresent,
                account: this.lastAccount,
                rejoin: this.lastRejoin,
            },
            health: this.healthFacts(),
        };
    }

    private healthFacts(): LinkHealthFacts {
        const now = Date.now();
        const current = new Map<string, number | null>();
        for (const [peerId, connection] of this.linkConnections) {
            current.set(this.aliases.alias(peerId), this.readBuffered(connection));
        }
        const buffered = new Set([...this.bufferedMax.keys(), ...current.keys()]);
        return {
            reportTag: this._reportTag(),
            pings: [...this.sessionPings.values()].map(({ room, peer, stats }) => ({ room, peer, ...stats.stats() })),
            rates: this.rates.rates(now),
            buffered: [...buffered].map(peer => ({
                peer,
                currentBytes: current.get(peer) ?? null,
                maxBytes: Math.max(this.bufferedMax.get(peer) ?? 0, current.get(peer) ?? 0),
            })),
            drops: { ...this.dropCounts },
            rejoins: Object.fromEntries(this.rejoinCounts),
            rejoinHistory: this.rejoinHistory.map(step => ({ ...step })),
            degraded: { tripped: this.health.tripped(), active: this.health.active(now) },
        };
    }

    /**
     * The Co-op panel's hint: what is degraded now, and whether a live link
     * is relayed over TCP or TLS. Read on the panel's own clock; it sends nothing.
     */
    linkHint(now = Date.now()): PartyLinkHint {
        let relayedOverTcp = false;
        for (const peerId of this.linkedPeers) {
            const alias = this.aliases.alias(peerId);
            const protocol = this.relayProtocols.get(alias);
            if (this.routes.get(alias) === 'relayed' && (protocol === 'tcp' || protocol === 'tls')) relayedOverTcp = true;
        }
        return { kinds: this.health.active(now), relayedOverTcp };
    }

    /**
     * The party's tag as a teammate handed it (the `diagTag` channel). Kept
     * when there is none yet; when two differ, the lower wins on every
     * member (`mergeReportTag`).
     */
    hearReportTag(tag: string | null): void {
        const next = mergeReportTag(this._reportTag(), parseReportTag(tag));
        if (next === this._reportTag()) return;
        this._reportTag.set(next);
        this.push({ room: 'party', dir: 'sys', kind: 'report-tag', detail: next ?? '' });
    }

    /** The party's report tag as a Sentry tag, when there is one. */
    private tagFact(): { party_tag?: string } {
        const tag = this._reportTag();
        return tag === null ? {} : { party_tag: tag };
    }

    /** Every connectivity breadcrumb carries the party's report tag, when there is one. */
    private breadcrumb(value: Parameters<CrashReportService['connectivityBreadcrumb']>[0]): void {
        const tag = this._reportTag();
        this.crashReports.connectivityBreadcrumb(tag === null ? value : { ...value, facts: { ...value.facts, party_tag: tag } });
    }

    /** The connection's open channel's queued bytes (`sendBacklogBytes`, the party's own read), or null. */
    private readBuffered(connection: object): number | null {
        const bytes = sendBacklogBytes(connection);
        return typeof bytes === 'number' && Number.isFinite(bytes) && bytes >= 0 ? bytes : null;
    }

    /**
     * Read every linked data channel's send buffer: a property read, no
     * traffic. Done as the party sends (at most every `BUFFER_READ_GAP_MS`)
     * and on each ping, which is when a buffer that is not draining grows.
     */
    private sampleBuffers(now: number): void {
        if (now - this.lastBufferRead < BUFFER_READ_GAP_MS) return;
        this.lastBufferRead = now;
        for (const [peerId, connection] of this.linkConnections) {
            const bytes = this.readBuffered(connection);
            if (bytes === null) continue;
            const alias = this.aliases.alias(peerId);
            this.bufferedMax.set(alias, Math.max(this.bufferedMax.get(alias) ?? 0, bytes));
            this.health.buffered(alias, bytes, now);
        }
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
        const now = Date.now();
        this.rates.record(room, 'send', kind, now);
        if (room === 'party') this.sampleBuffers(now);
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
        this.rates.record(room, 'recv', kind, Date.now());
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
            this.linkConnections.clear();
            this.linkSnapshots.clear();
            for (const peer of [...this.fallbackLinks.keys()]) this.endFallbackLink(peer);
            this.stalledLinks.clear();
            this.dropRestarts.clear();
            this.pageSleep.reset();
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
        const session = this.sessionPings.get(key) ?? { room, peer, stats: new SessionPingStats() };
        session.stats.add(ms);
        this.sessionPings.set(key, session);
        if (room === 'party') {
            const now = Date.now();
            const outcome = this.pendingOutcome;
            if (outcome && outcome.peerId === peerId) {
                outcome.samples.push(ms);
                if (outcome.samples.length >= BALANCE.pairedOutcomeRttSamples) this.settlePairedOutcome();
            }
            this.health.rtt(peer, ms, now);
            this.lastBufferRead = 0;
            this.sampleBuffers(now);
        }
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
        this.linkConnections.set(peerId, connection);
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
            this.breadcrumb({ event: 'peer-connected', attempt: this.currentAttempt.ordinal });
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
        // The rewrite replaced entries an open burst may point at.
        this.folder.reset();
        const route = this.routes.get(label);
        if (route !== undefined) {
            this.routes.delete(label);
            this.routes.set(alias, route);
        }
        const protocol = this.relayProtocols.get(label);
        if (protocol !== undefined) {
            this.relayProtocols.delete(label);
            this.relayProtocols.set(alias, protocol);
        }
        this.revision.update(value => value + 1);
    }

    /** One TURN credential fetch ended (`TurnCredentialsService`). */
    turnCredentials(outcome: MpTurnFetchOutcome): void {
        const ok = /^ok ttl=\d+( guest)?$/.test(outcome);
        this.lastTurn = ok ? 'ok'
            : outcome === 'unconfigured' || outcome === 'signed-out' || outcome === 'consent-required' || outcome === 'banned' || outcome === 'timeout' || outcome === 'error' ? outcome : null;
        // A guest set (`ok … guest`, owner 2026-12-06) or a server that
        // refused a guest (`signed-out`) is a signed-out fetch.
        if (this.lastTurn !== null) this.lastAccount = outcome === 'signed-out' || outcome.endsWith(' guest') ? 'signed-out' : 'signed-in';
        if (this.currentAttempt) this.currentAttempt.turn = this.lastTurn;
        this.push({ room: 'party', dir: 'sys', kind: 'turn-creds', detail: outcome });
    }

    /** Whether the party room holds TURN credentials now: set on every join, and when a late set arrives. */
    noteTurn(present: boolean): void {
        this.turnPresent = present;
        this._turnInRoom.set(present);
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
        if (detail === 'hidden' || detail === 'visible') this.pageHidden = detail === 'hidden';
        // The page is going away: count the first link now, with what it has.
        else this.settlePairedOutcome();
        this.push({ room: 'party', dir: 'sys', kind: 'page', detail });
        // Silence while hidden was not judged (`checkSignaling`): wait again.
        const attempt = this.currentAttempt;
        if (detail === 'visible' && attempt && this.attemptFirstPeerMs === null && this._joinUnanswered() === null
            && signalingVerdict(this.signalingFacts()) === 'none') this.armJoinChecks(attempt);
    }

    /**
     * A `RejoinStatus` transition, or how the follow that came after it
     * ended (`follow dungeon`, `follow none`, `follow blocked:<reason>`).
     * The summary keeps the last one that is not `idle`.
     */
    rejoin(detail: string): void {
        if (detail !== 'idle') this.lastRejoin = detail;
        this.push({ room: 'party', dir: 'sys', kind: 'rejoin', detail });
        this.rejoinHistory.push({ t: this.now(), state: detail });
        this.rejoinHistory.splice(0, Math.max(0, this.rejoinHistory.length - BALANCE.partyLinkHealth.rejoinHistoryCap));
        if (REJOIN_COUNTED.includes(detail)) this.rejoinCounts.set(detail, (this.rejoinCounts.get(detail) ?? 0) + 1);
        if (detail === 'rejoining') this.health.rejoin(Date.now());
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
        // A relayed report that names no protocol (an ICE restart's step, or a
        // read that missed the local candidate) keeps the one already known:
        // the link still reaches the same TURN server, and dropping it here
        // left the Co-op hint's "firewall or VPN" line unable to fire after a
        // restart (#5342). Only a route that is not relayed clears it.
        if (report.route === 'relayed') {
            if (report.relayProtocol) this.relayProtocols.set(peer, report.relayProtocol);
        } else if (report.route) {
            this.relayProtocols.delete(peer);
        }
        this.push({ room: 'party', dir: 'sys', kind: report.kind, peer, detail: report.detail });
        if (report.route) this.flushPaired(peer);
    }

    /**
     * A floor that stopped agreeing with its host (2026-12-02), as one
     * breadcrumb on the next report: what was seen (`hash-mismatch`, the
     * periodic hash disagreed; `desync`, the stream could not be applied)
     * and both round numbers, ours and the host's when the hash carried it.
     * A `desync` also carries its closed cause word, its floor and whether
     * play stopped for it (`why`), and is kept for the co-op report.
     * Rounds and closed words only: never an id, a name or the desync's own
     * text, and the event log line beside it says the same.
     */
    noteFloorDesync(cause: 'hash-mismatch' | 'desync', round: number | undefined, hostRound?: number, why?: Omit<FloorDesyncFacts, 'round'>): void {
        const facts: Record<string, string> = { cause };
        if (why) {
            facts['desync_cause'] = why.cause;
            if (why.floor !== null) facts['floor'] = String(why.floor);
            facts['stopped'] = why.stopped ? 'yes' : 'no';
            this.recentDesyncs.push({ ...why, round: round ?? null, resync: null });
            this.recentDesyncs.splice(0, Math.max(0, this.recentDesyncs.length - BALANCE.mpDesyncHistoryCap));
        }
        if (round !== undefined) facts['round'] = String(round);
        if (hostRound !== undefined) facts['host_round'] = String(hostRound);
        this.floorFacts('floor-desync', facts);
        // A state-hash mismatch is one of the link health kinds (owner 2026-12-02).
        if (cause === 'hash-mismatch') this.health.hashMismatch(Date.now());
    }

    /**
     * How the resync after the last desync ended, and how long the floor was
     * out of step: `ms` runs from the desync to the host's floor taken, the
     * give-up, or the floor being left.
     */
    noteFloorResync(outcome: ResyncOutcome, ms: number): void {
        const last = this.recentDesyncs.at(-1);
        const facts: Record<string, string> = {};
        if (last) {
            last.resync = { outcome, ms };
            facts['desync_cause'] = last.cause;
            if (last.floor !== null) facts['floor'] = String(last.floor);
        }
        facts['resynced'] = outcome;
        facts['resync_ms'] = String(ms);
        this.floorFacts('floor-resync', facts);
    }

    /** One floor-sync fact line: in the event log, and as a breadcrumb inside a party attempt. */
    private floorFacts(event: 'floor-desync' | 'floor-resync', facts: Record<string, string>): void {
        this.push({ room: 'party', dir: 'sys', kind: event, detail: Object.entries(facts).map(([k, v]) => `${k}=${v}`).join(' ') });
        if (this.attemptOrdinal < 1) return;
        this.crashReports.connectivityBreadcrumb({ event, attempt: this.attemptOrdinal, facts });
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
        const full: MpLogEntry = { t: this.now(), ...entry };
        // A heartbeat that continues its burst raises that line's count instead.
        if (!this.folder.fold(full)) this.log.push(full);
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
