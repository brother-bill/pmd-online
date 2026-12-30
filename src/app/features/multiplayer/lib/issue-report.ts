/**
 * The player's issue report (doc 51 §6): what "Experiencing issues? Send a
 * report" sends next to the player's own words.
 *
 * Anonymised by construction, like `connection-diagnostics.ts`: the builder
 * copies NUMBERS, BOOLEANS and closed ENUMS out of its inputs, and names a
 * peer only by the event log's per-session alias (`P1`, `me`, `relay`). It
 * never reads a name, a species, a share code, a relay URL or a chat line,
 * and a peer id handed to it leaves only as its alias.
 */

import {
    BUG_REPORT_CONNECTION_LIMITS,
    BUG_REPORT_ENGINE_STATES,
    BUG_REPORT_GATHERING_STATES,
    BUG_REPORT_ICE_STATES,
    BUG_REPORT_LOG_DIRS,
    BUG_REPORT_PARTY_TAG,
    BUG_REPORT_PEER_ALIAS,
    BUG_REPORT_PEER_CONNECTION_STATES,
    BUG_REPORT_REJOIN_OUTCOME,
    BUG_REPORT_SIGNALLING_STATES,
    BUG_REPORT_WORLD_REASONS,
    BUG_REPORT_WORLD_STATES,
    BUG_REPORT_WORLD_UNAVAILABLE,
    scrubReportText,
    type BugReportAttempt,
    type BugReportAttemptConnection,
    type BugReportCandidateType,
    type BugReportConnection,
    type BugReportHealth,
    type BugReportRecentEvent,
    type BugReportRound,
    type BugReportWorld,
} from '@singularity/pmd-contracts';
import type { ChatUi } from '../../../core/services/ui-settings/ui-settings.service';
import { BALANCE } from '../../../shared/config/balance.config';
import { PRESENCE_LOCATIONS, type PresenceLocation } from '../../../shared/config/scene-registry';
import {
    APPLIED_CANDIDATE_TYPES,
    CANDIDATE_TYPES,
    type AppliedCandidateType,
    type CandidateType,
    type FloorRoundDiagnostics,
    type IceRoute,
    type JoinAttemptDiagnostics,
    type ObservedConnectionDiagnostics,
    type PartyConnectionDiagnostics,
    type RecordedJoinFailure,
    type RelaySocketState,
    type SignalingFacts,
} from './connection-diagnostics';
import type { MpLogDir, MpLogEntry, MpLogRoom } from '../../../shared/lib/net/mp-event-log';
import {
    LINK_DEGRADED_KINDS,
    MESSAGE_KINDS,
    OTHER_MESSAGE_KIND,
    type LinkDegradedKind,
    type LinkHealthFacts,
    type LinkPingStats,
    type MessageRate,
} from './link-health';
import { DESYNC_CAUSES, desyncHistoryText, type FloorDesyncRecord } from './floor-desync';
import { parseReportTag } from './party-report-tag';
import { SIGNALING_KIND } from './signaling-delivery';
import { turnReportTags, type TurnAccount } from './turn-report-tags';
import { WORLD_UNAVAILABLE_CAUSE } from './world-availability';

/** What the event log knows, as `MpEventLogService.summary()` reports it. */
export interface IssueReportLogFacts {
    entries: number;
    dropped: number;
    sessionMs: number;
    traffic: Record<MpLogRoom, { send: number; recv: number }>;
    rtt: { room: MpLogRoom; peer: string; samples: number; medianMs: number; jitterMs: number }[];
    /** The floor host's alias, or null off a floor. */
    host: string | null;
    hostChanges: number;
    desyncs: number;
    /** The last few desyncs, oldest first, whatever floor they were on. Absent reads as none known. */
    recentDesyncs?: readonly FloorDesyncRecord[];
    recoveries: number;
    /** The connectivity line (doc 52 §4). Absent reads as nothing known. */
    connectivity?: IssueReportConnectivity;
    /** Link health (`MpLogSummary.health`). Absent reads as nothing known. */
    health?: LinkHealthFacts;
}

/**
 * The connectivity line (doc 52 §4): the route per link, the local
 * candidate types gathered, whether TURN credentials were present, and the
 * last rejoin outcome.
 */
export interface IssueReportConnectivity {
    routes: { peer: string; route: IceRoute }[];
    /** How each relayed link reached its TURN server, by the same key as `routes`. */
    relayProtocols?: { peer: string; protocol: RelayProtocol }[];
    localCandidates: CandidateType[];
    turn: boolean | null;
    /** Whether the last TURN fetch was made signed in (`turnReportTags`); absent or null when none ran. */
    account?: TurnAccount | null;
    rejoin: string | null;
}

/**
 * What the player could see of the chat and the log ("log/chat not visible",
 * in-game report 8108).
 */
export interface IssueReportChat {
    /** `ChatService.chatEnabled`: the guild induction gave it, or a party opened it. */
    unlocked: boolean;
    /** Settings → Chat, one switch for the chat and the dungeon log. */
    ui: ChatUi;
}

export interface IssueReportInput {
    /** `BuildVersionService.version()`. */
    build: string;
    inParty: boolean;
    /** Teammates connected now, not counting us. */
    connectedPeers: number;
    inWorld: boolean;
    /** Our own presence (`PartySessionService.localWhereabouts()`). */
    location: PresenceLocation;
    floor: number;
    /** `IssueSummaryService.chat()`. */
    chat: IssueReportChat;
    log: IssueReportLogFacts;
    /** The party's links, or null outside a party or when they could not be read. */
    diagnostics: Pick<PartyConnectionDiagnostics, 'peers'> | null;
    /** The event log's alias for a peer id (`MpEventLogService.alias`). */
    alias: (peerId: string) => string;
    /**
     * The party connection attempts the event log kept (`attemptSnapshots`),
     * party or not: a failed or ended join is exactly what a report is for.
     */
    attempts?: readonly JoinAttemptDiagnostics[];
    /** `FloorSyncService.intentDeliveryStats()`; ignored off a floor. */
    intentDelivery?: IssueReportIntentDelivery | null;
    /** The co-op turn clock now (`IssueSummaryService`); ignored off a floor. */
    turnClock?: IssueReportTurnClock | null;
    /** Zosma's side now (`PartySessionService.worldState`, `worldTransitions`, `WorldAvailabilityService`). */
    world?: IssueReportWorldInput;
}

/** What the session knows about Zosma, handed over as it is. */
export interface IssueReportWorldInput {
    state: { state: string; reason?: string; restarting?: true };
    transitions: readonly { at: number; state: string; reason: string | null }[];
    /** Why the Zosma row reads "unavailable" now (`WorldUnavailableCause`), or null. */
    unavailable: string | null;
}

/**
 * Zosma in a report (owner 2026-12-02): where the world side stands, why the
 * row reads "unavailable" if it does, and its last few state changes, oldest
 * first. Closed words and times only.
 */
export interface IssueReportWorld {
    state: string;
    reason: string | null;
    unavailable: string | null;
    transitions: { at: string | null; state: string; reason: string | null }[];
}

/**
 * The co-op turn clock (doc 51 §1): the floor's round, how many players it
 * is waiting on, and how long the longest of them has been waited for.
 */
export interface IssueReportTurnClock {
    round: number;
    waitingOn: number;
    waitedMs: number;
}

type RelayProtocol = 'udp' | 'tcp' | 'tls';

/**
 * Link health (owner 2026-12-02), copied out of the event log's facts:
 * messages per second by kind over the last 30 s, each data channel's send
 * buffer, link drops by cause, rejoin statuses and their history, and the
 * degraded kinds (`LinkHealthMonitor`). Numbers and closed words only.
 */
export interface IssueReportHealth {
    rates: MessageRate[];
    buffered: { peer: string; currentBytes: number | null; maxBytes: number }[];
    drops: Record<LinkDropCauseKey, number>;
    rejoins: Record<RejoinCountKey, number>;
    /** Session milliseconds of each rejoin status change, oldest first. */
    rejoinHistory: { t: number; state: string }[];
    degraded: { tripped: LinkDegradedKind[]; active: LinkDegradedKind[] };
}

type LinkDropCauseKey = 'graceful' | 'ice-disconnected' | 'ice-failed' | 'unbound' | 'stalled';
type RejoinCountKey = 'rejoining' | 'rejoined' | 'empty' | 'offline' | 'full';
const DROP_CAUSE_KEYS: readonly LinkDropCauseKey[] = ['graceful', 'ice-disconnected', 'ice-failed', 'unbound', 'stalled'];
const REJOIN_COUNT_KEYS: readonly RejoinCountKey[] = ['rejoining', 'rejoined', 'empty', 'offline', 'full'];
/** How many kinds a report lists: the busiest first. */
const RATE_KINDS_CAP = 40;

/**
 * Upstream delivery health on this floor (`FloorSyncService.
 * intentDeliveryStats`): the intents still waiting for the host's
 * acknowledgement, and what the resend loop has done this floor. Doc 39's
 * audit asked for these from live sessions.
 */
export interface IssueReportIntentDelivery {
    pending: number;
    oldestAgeMs: number;
    maxTries: number;
    resends: number;
    giveUps: number;
    buffered: number;
}

/** One link: the round trip the log measured, and the ICE route it rides on. */
export interface IssueReportLink {
    room: MpLogRoom;
    peer: string;
    /** Null for a link with a route but no round trip measured yet. */
    samples: number | null;
    medianMs: number | null;
    jitterMs: number | null;
    /** The ICE route kind; null for the Zosma relay, which is not a peer link. */
    route: IceRoute | null;
    /** How a relayed link reaches its TURN server; null when not relayed or unread. */
    relayProtocol: RelayProtocol | null;
    /** The game ping over the whole session (`samples`, `medianMs` above are the last twelve). */
    session: LinkPingStats | null;
}

export interface IssueReportSummary {
    build: string;
    /**
     * The party's random report tag (`party-report-tag.ts`): the same on
     * every member's report of one party, so two can be matched. Null when
     * this device never held one.
     */
    reportTag: string | null;
    party: { active: boolean; size: number };
    inWorld: boolean;
    location: PresenceLocation | 'unknown';
    /** The dungeon floor, or null anywhere else. */
    floor: number | null;
    /** Whether this device referees the floor; null off a floor (the town has no host). */
    isHost: boolean | null;
    chat: IssueReportChat;
    links: IssueReportLink[];
    hostChanges: number;
    desyncs: number;
    /** The last few desyncs, oldest first, kept across floor changes: closed words and numbers only. */
    recentDesyncs: FloorDesyncRecord[];
    recoveries: number;
    connectivity: IssueReportConnectivity;
    /** Upstream intent delivery; null off a floor. */
    intentDelivery: IssueReportIntentDelivery | null;
    /** The co-op turn clock; null off a floor. */
    turnClock: IssueReportTurnClock | null;
    health: IssueReportHealth;
    world: IssueReportWorld;
    /** `exportJoinAttempts`: the session's join attempts, minus anything identifying. */
    attempts: IssueReportAttempt[];
    log: {
        entries: number;
        dropped: number;
        sessionMs: number;
        traffic: Record<MpLogRoom, { send: number; recv: number }>;
    };
}

/** What `CrashReportService.captureFeedback` hands Sentry as the hint's attachments. */
export interface IssueReportAttachment {
    filename: string;
    data: string;
    contentType: 'application/json';
}

type TransitionKind = 'signalling' | 'gathering' | 'ice' | 'connection';
type StatsState = 'not-requested' | 'pending' | 'available' | 'unavailable';

/**
 * One observed peer connection of an attempt, as a report carries it. Every
 * state is one of the WebRTC enum's own words or `unknown`; nothing here can
 * hold a peer id, an address or a URL.
 */
export interface IssueReportAttemptConnection {
    /** The event log's counter for the connection (`pc3`). */
    label: string;
    /**
     * `member`: Trystero bound it to a peer, named by alias. `attempt`: it
     * started pairing but no peer was ever bound. `pooled`: an offer Trystero
     * prepared that never paired.
     */
    role: 'member' | 'attempt' | 'pooled';
    peer: string | null;
    updatedAt: string | null;
    signalling: string;
    gathering: string;
    ice: string;
    connection: string;
    /** Milliseconds after the attempt started, oldest first. */
    transitions: { afterMs: number | null; kind: TransitionKind; state: string }[];
    /** Counted from this device's own candidate events, so zero is a real zero. */
    localCandidates: Record<CandidateType, number>;
    /** Null until a statistics read succeeded: unknown is not zero. */
    remoteCandidates: Record<CandidateType, number> | null;
    /**
     * Remote candidates this device applied, mDNS hosts apart. Counted as
     * they were added, so zero is a real zero: the peer's candidates never
     * arrived, rather than arrived and never checked.
     */
    remoteAppliedCandidates: Record<AppliedCandidateType, number>;
    stats: StatsState;
    /** The selected candidate pair; null unless `stats` is `available`. */
    selected: {
        route: IceRoute;
        local: CandidateType | null;
        remote: CandidateType | null;
        protocol: 'udp' | 'tcp' | null;
        relayProtocol: 'udp' | 'tcp' | 'tls' | null;
        iceRttMs: number | null;
    } | null;
}

/** One party connection attempt (`MpEventLogService.attemptSnapshots`), exportable. */
export interface IssueReportAttempt {
    ordinal: number;
    intent: 'create' | 'join' | null;
    /** `current`: still in progress when the snapshot was taken. */
    state: 'current' | 'ended';
    startedAt: string | null;
    endedAt: string | null;
    measuredAt: string | null;
    /** Each signalling socket's state; null when they could not be read. */
    sockets: RelaySocketState[] | null;
    /**
     * What each signaling relay did for the room, by its position in the
     * pinned list, and whose events came back (`signaling-delivery.ts`). Null
     * when the sockets could not be read. Not in the bug report's contract:
     * there the `signaling` event-log entry says it (`reportRecentEvents`).
     */
    signaling: SignalingFacts | null;
    /** How the TURN credential request ended; null when none had. */
    turn: JoinAttemptDiagnostics['turn'];
    connectedPeers: number;
    failure: RecordedJoinFailure | null;
    /**
     * Time in signaling: the attempt's start to the first connection that
     * began pairing (an offer answered). Null when none did.
     */
    signalingMs: number | null;
    /** False when this browser could not be watched at all — then no connection list means nothing. */
    observerAvailable: boolean;
    connections: IssueReportAttemptConnection[];
}

/** An alias the event log hands out; anything else is not written down. */
const ALIAS = /^(?:P\d{1,4}|me|relay)$/;
/** …plus the counter a connection is logged under before Trystero names its peer. */
const LINK_ALIAS = /^(?:P\d{1,4}|pc\d{1,5})$/;
/** What a `rejoin` entry says (`PartyRejoinService`): a status, or how the follow ended. */
const REJOIN_OUTCOME = /^(?:rejoining|rejoined|empty|offline|full|follow (?:dungeon|none|blocked:[a-z-]{1,32}))$/;
/**
 * A rejoin window held open for a pairing in progress (`PartyRejoinService`:
 * `extend 15s (pairing in progress, open 45s)`). The history keeps it as the
 * bare word `extend`: its own time is on the step, and the seconds are
 * `BALANCE`'s and the window's, which the steps around it already date (#5342).
 */
const REJOIN_EXTEND = /^extend(?: |$)/;
/** One rejoin history step as the report keeps it, or null for one it does not write down. */
const rejoinStep = (state: unknown): string | null => {
    if (typeof state !== 'string') return null;
    if (state === 'idle' || REJOIN_OUTCOME.test(state)) return state;
    return REJOIN_EXTEND.test(state) ? 'extend' : null;
};
const ROUTES: readonly IceRoute[] = ['direct-lan', 'direct-nat', 'relayed', 'unknown'];
const ROOMS: readonly MpLogRoom[] = ['party', 'world'];

const safeAlias = (value: string): string => (ALIAS.test(value) ? value : '[peer]');

const count = (value: unknown): number =>
    typeof value === 'number' && Number.isFinite(value) && value >= 0 ? Math.round(value) : 0;

const measure = (value: unknown): number | null =>
    typeof value === 'number' && Number.isFinite(value) && value >= 0 ? Math.round(value) : null;

const RELAY_PROTOCOLS: readonly RelayProtocol[] = ['udp', 'tcp', 'tls'];
const TURN_ACCOUNTS: readonly TurnAccount[] = ['signed-in', 'signed-out'];

const connectivity = (facts: IssueReportConnectivity | undefined): IssueReportConnectivity => ({
    routes: (facts?.routes ?? []).map(link => ({
        peer: LINK_ALIAS.test(link.peer) ? link.peer : '[peer]',
        route: ROUTES.includes(link.route) ? link.route : 'unknown',
    })),
    relayProtocols: (Array.isArray(facts?.relayProtocols) ? facts.relayProtocols : []).flatMap(link => {
        const protocol = oneOfOr(link?.protocol, RELAY_PROTOCOLS, null);
        return protocol ? [{ peer: LINK_ALIAS.test(link.peer) ? link.peer : '[peer]', protocol }] : [];
    }),
    localCandidates: CANDIDATE_TYPES.filter(type => facts?.localCandidates?.includes(type)),
    turn: typeof facts?.turn === 'boolean' ? facts.turn : null,
    // Optional: written only when known, so a report from before it reads the same.
    ...(oneOfOr(facts?.account, TURN_ACCOUNTS, null) ? { account: oneOfOr(facts?.account, TURN_ACCOUNTS, null) } : {}),
    rejoin: typeof facts?.rejoin === 'string' && REJOIN_OUTCOME.test(facts.rejoin) ? facts.rejoin : null,
});

const intentDelivery = (stats: IssueReportIntentDelivery | null | undefined): IssueReportIntentDelivery | null =>
    stats
        ? {
              pending: count(stats.pending),
              oldestAgeMs: count(stats.oldestAgeMs),
              maxTries: count(stats.maxTries),
              resends: count(stats.resends),
              giveUps: count(stats.giveUps),
              buffered: count(stats.buffered),
          }
        : null;

const traffic = (log: IssueReportLogFacts): IssueReportSummary['log']['traffic'] => ({
    party: { send: count(log.traffic?.party?.send), recv: count(log.traffic?.party?.recv) },
    world: { send: count(log.traffic?.world?.send), recv: count(log.traffic?.world?.recv) },
});

const STATES: Record<TransitionKind, readonly string[]> = {
    signalling: [
        'stable',
        'have-local-offer',
        'have-remote-offer',
        'have-local-pranswer',
        'have-remote-pranswer',
        'closed',
    ],
    gathering: ['new', 'gathering', 'complete'],
    ice: ['new', 'checking', 'connected', 'completed', 'disconnected', 'failed', 'closed'],
    connection: ['new', 'connecting', 'connected', 'disconnected', 'failed', 'closed'],
};
const TRANSITION_KINDS = Object.keys(STATES) as TransitionKind[];
const STATS_STATES: readonly StatsState[] = ['not-requested', 'pending', 'available', 'unavailable'];
const SOCKET_STATES: readonly RelaySocketState[] = ['connecting', 'open', 'closing', 'closed'];
const TURN_OUTCOMES: readonly NonNullable<JoinAttemptDiagnostics['turn']>[] = [
    'ok',
    'unconfigured',
    'signed-out',
    'consent-required',
    'banned',
    'timeout',
    'error',
];
const FAILURES: readonly RecordedJoinFailure[] = ['password', 'pairing', 'join-error', 'unavailable'];
const PC_LABEL = /^pc\d{1,5}$/;
const PEER_ALIAS = /^P\d{1,4}$/;

const oneOfOr = <T extends string>(value: unknown, allowed: readonly T[], fallback: T | null): T | null =>
    typeof value === 'string' && (allowed as readonly string[]).includes(value) ? (value as T) : fallback;

const state = (kind: TransitionKind, value: unknown): string => oneOfOr(value, STATES[kind], 'unknown') ?? 'unknown';

/** An ISO time, or null for anything that is not a plausible epoch millisecond. */
const isoTime = (value: unknown): string | null =>
    typeof value === 'number' && Number.isFinite(value) && value > 0 && value < 8.64e15
        ? new Date(value).toISOString()
        : null;

const candidateCounts = (value: unknown): Record<CandidateType, number> => {
    const counts = (value ?? {}) as Partial<Record<CandidateType, unknown>>;
    return Object.fromEntries(CANDIDATE_TYPES.map(type => [type, count(counts[type])])) as Record<
        CandidateType,
        number
    >;
};

const appliedCounts = (value: unknown): Record<AppliedCandidateType, number> => {
    const counts = (value ?? {}) as Partial<Record<AppliedCandidateType, unknown>>;
    return Object.fromEntries(APPLIED_CANDIDATE_TYPES.map(type => [type, count(counts[type])])) as Record<
        AppliedCandidateType,
        number
    >;
};

/** A connection as handed over: typed, but read as if it might not be. */
type LooseConnection = Partial<ObservedConnectionDiagnostics> | undefined;

function exportConnection(
    connection: LooseConnection,
    startedAt: unknown,
): IssueReportAttemptConnection {
    const peer = typeof connection?.peer === 'string' && PEER_ALIAS.test(connection.peer) ? connection.peer : null;
    const stats = oneOfOr(connection?.stats, STATS_STATES, 'unavailable') ?? 'unavailable';
    const link = connection?.link;
    const start = typeof startedAt === 'number' && Number.isFinite(startedAt) ? startedAt : null;
    return {
        label: typeof connection?.pc === 'string' && PC_LABEL.test(connection.pc) ? connection.pc : '[pc]',
        role: peer ? 'member' : connection?.pairing === true ? 'attempt' : 'pooled',
        peer,
        updatedAt: isoTime(connection?.measuredAt),
        signalling: state('signalling', connection?.signalling),
        gathering: state('gathering', connection?.gathering),
        ice: state('ice', connection?.ice),
        connection: state('connection', connection?.connection),
        transitions: (Array.isArray(connection?.transitions) ? connection.transitions : [])
            .slice(-BALANCE.mpDiagnosticTransitionCap)
            .flatMap((step: Partial<ObservedConnectionDiagnostics['transitions'][number]> | undefined) => {
                const kind = oneOfOr(step?.kind, TRANSITION_KINDS, null);
                if (!kind) return [];
                const at = measure(step?.at);
                return [{
                    afterMs: at === null || start === null ? null : Math.max(0, at - Math.round(start)),
                    kind,
                    state: state(kind, step?.state),
                }];
            }),
        localCandidates: candidateCounts(connection?.local),
        remoteCandidates: stats === 'available' ? candidateCounts(connection?.remote) : null,
        remoteAppliedCandidates: appliedCounts(connection?.remoteApplied),
        stats,
        selected:
            stats === 'available'
                ? {
                      route: oneOfOr(link?.route, ROUTES, 'unknown') ?? 'unknown',
                      local: oneOfOr(link?.localCandidate, CANDIDATE_TYPES, null),
                      remote: oneOfOr(link?.remoteCandidate, CANDIDATE_TYPES, null),
                      protocol: oneOfOr(link?.protocol, ['udp', 'tcp'] as const, null),
                      relayProtocol: oneOfOr(link?.relayProtocol, ['udp', 'tcp', 'tls'] as const, null),
                      iceRttMs: measure(link?.iceRttMs),
                  }
                : null,
    };
}

/**
 * The attempt snapshot, copied field by field out of an allow-list. This is
 * what the issue report carries (Party Status's diagnostics view showed it
 * too, until #6979); the room identifier is never an input.
 */
export function exportJoinAttempts(attempts: readonly JoinAttemptDiagnostics[] | null | undefined): IssueReportAttempt[] {
    return (Array.isArray(attempts) ? attempts : [])
        .filter(attempt => Number.isSafeInteger(attempt?.ordinal) && attempt.ordinal >= 1)
        .slice(-BALANCE.mpDiagnosticAttemptExportCap)
        .map(attempt => ({
            ordinal: attempt.ordinal,
            intent: oneOfOr(attempt.intent, ['create', 'join'] as const, null),
            state: attempt.endedAt === null ? 'current' : 'ended',
            startedAt: isoTime(attempt.startedAt),
            endedAt: isoTime(attempt.endedAt),
            measuredAt: isoTime(attempt.measuredAt),
            sockets: Array.isArray(attempt.sockets)
                ? attempt.sockets
                      .slice(0, BALANCE.mpDiagnosticConnectionCap)
                      .flatMap((socket: unknown) => oneOfOr(socket, SOCKET_STATES, null) ?? [])
                : null,
            signaling: exportSignaling(attempt.signaling),
            turn: oneOfOr(attempt.turn, TURN_OUTCOMES, null),
            connectedPeers: count(attempt.connectedPeers),
            failure: oneOfOr(attempt.failure, FAILURES, null),
            signalingMs: signalingMs(attempt),
            observerAvailable: attempt.observerAvailable === true,
            connections: (Array.isArray(attempt.connections) ? attempt.connections : [])
                .slice(0, BALANCE.mpDiagnosticConnectionCap)
                .map((connection: LooseConnection) => exportConnection(connection, attempt.startedAt)),
        }));
}

/** The relays' facts, copied field by field: positions, words and flags, never a URL. */
function exportSignaling(facts: SignalingFacts | null | undefined): SignalingFacts | null {
    if (!facts || !Array.isArray(facts.relays)) return null;
    return {
        relays: facts.relays.slice(0, BALANCE.mpDiagnosticConnectionCap).map(relay => ({
            relay: count(relay?.relay),
            state: oneOfOr(relay?.state, SOCKET_STATES, 'closed') ?? 'closed',
            announced: relay?.announced === true,
            delivered: relay?.delivered === true,
            refused: relay?.refused === true,
        })),
        heard: oneOfOr(facts.heard, ['peer', 'own', 'none'] as const, 'none') ?? 'none',
        observed: facts.observed === true,
    };
}

/** The attempt's start to its first connection's pairing start; null when none paired. */
function signalingMs(attempt: JoinAttemptDiagnostics): number | null {
    const start = measure(attempt.startedAt);
    if (start === null) return null;
    let first: number | null = null;
    for (const connection of Array.isArray(attempt.connections) ? attempt.connections : []) {
        const at = measure(connection?.pairingStartedAt);
        if (at !== null && (first === null || at < first)) first = at;
    }
    return first === null ? null : Math.max(0, first - start);
}

const pingStats = (stats: Partial<LinkPingStats> | undefined): LinkPingStats | null =>
    stats && count(stats.samples) > 0
        ? { samples: count(stats.samples), minMs: measure(stats.minMs), medianMs: measure(stats.medianMs), maxMs: measure(stats.maxMs) }
        : null;

/** Messages per second: a non-negative number to two places. */
const rate = (value: unknown): number =>
    typeof value === 'number' && Number.isFinite(value) && value >= 0 ? Math.round(value * 100) / 100 : 0;

const turnClock = (clock: IssueReportTurnClock | null | undefined): IssueReportTurnClock | null =>
    clock ? { round: count(clock.round), waitingOn: count(clock.waitingOn), waitedMs: count(clock.waitedMs) } : null;

/** The link health facts, copied out of an allow-list (`IssueReportHealth`). */
function health(facts: Partial<LinkHealthFacts> | undefined): IssueReportHealth {
    const drops = (facts?.drops ?? {}) as Record<string, unknown>;
    const rejoins = (facts?.rejoins ?? {}) as Record<string, unknown>;
    const kinds = (value: unknown): LinkDegradedKind[] =>
        LINK_DEGRADED_KINDS.filter(kind => Array.isArray(value) && value.includes(kind));
    return {
        rates: (Array.isArray(facts?.rates) ? facts.rates : [])
            .filter(entry =>
                (entry?.room === 'party' || entry?.room === 'world') &&
                (MESSAGE_KINDS.includes(entry.kind) || entry.kind === OTHER_MESSAGE_KIND))
            .slice(0, RATE_KINDS_CAP)
            .map(entry => ({ room: entry.room, kind: entry.kind, sendPerS: rate(entry.sendPerS), recvPerS: rate(entry.recvPerS) })),
        buffered: (Array.isArray(facts?.buffered) ? facts.buffered : [])
            .slice(0, BALANCE.mpDiagnosticConnectionCap)
            .map(link => ({ peer: safeAlias(String(link?.peer)), currentBytes: measure(link?.currentBytes), maxBytes: count(link?.maxBytes) })),
        drops: Object.fromEntries(DROP_CAUSE_KEYS.map(cause => [cause, count(drops[cause])])) as Record<LinkDropCauseKey, number>,
        rejoins: Object.fromEntries(REJOIN_COUNT_KEYS.map(status => [status, count(rejoins[status])])) as Record<RejoinCountKey, number>,
        rejoinHistory: (Array.isArray(facts?.rejoinHistory) ? facts.rejoinHistory : [])
            .slice(-BALANCE.partyLinkHealth.rejoinHistoryCap)
            .flatMap(step => {
                const state = rejoinStep(step?.state);
                return state === null ? [] : [{ t: count(step.t), state }];
            }),
        degraded: { tripped: kinds(facts?.degraded?.tripped), active: kinds(facts?.degraded?.active) },
    };
}

const WORLD_STATES = ['off', 'connecting', 'in', 'refused', 'lost'] as const;
/** Every reason a refused or lost world can carry (`WorldSessionState`). */
const WORLD_REASONS = [
    'auth', 'full', 'closed', 'version', 'banned', 'moved', 'abuse', 'idle', 'lost', 'unavailable',
    'relay-restart', 'restarting',
] as const;

/** Zosma's state and transitions, copied out of an allow-list (`IssueReportWorld`). */
function world(input: IssueReportWorldInput | undefined): IssueReportWorld {
    const unavailable = input?.unavailable;
    return {
        state: oneOfOr(input?.state.state, WORLD_STATES, 'off') ?? 'off',
        reason: oneOfOr(input?.state.reason ?? (input?.state.restarting ? 'restarting' : undefined), WORLD_REASONS, null),
        unavailable: typeof unavailable === 'string' && WORLD_UNAVAILABLE_CAUSE.test(unavailable) ? unavailable : null,
        transitions: (Array.isArray(input?.transitions) ? input.transitions : [])
            .slice(-BALANCE.worldAvailability.transitionCap)
            .map(step => ({
                at: isoTime(step?.at),
                state: oneOfOr(step?.state, WORLD_STATES, 'off') ?? 'off',
                reason: oneOfOr(step?.reason, WORLD_REASONS, null),
            })),
    };
}

export function buildIssueReportSummary(input: IssueReportInput): IssueReportSummary {
    const onFloor = input.location === 'dungeon' && input.floor >= 1;
    const routes = new Map<string, IceRoute>();
    const relayProtocols = new Map<string, RelayProtocol>();
    for (const peer of input.diagnostics?.peers ?? []) {
        const route = ROUTES.includes(peer.route) ? peer.route : 'unknown';
        const alias = safeAlias(input.alias(peer.peerId));
        routes.set(alias, route);
        const protocol = route === 'relayed' ? oneOfOr(peer.relayProtocol, RELAY_PROTOCOLS, null) : null;
        if (protocol) relayProtocols.set(alias, protocol);
    }
    const sessionPings = new Map<string, LinkPingStats | null>();
    for (const ping of Array.isArray(input.log.health?.pings) ? input.log.health.pings : []) {
        if (ROOMS.includes(ping?.room)) sessionPings.set(`${ping.room}:${safeAlias(String(ping.peer))}`, pingStats(ping));
    }

    const links: IssueReportLink[] = input.log.rtt
        .filter(link => ROOMS.includes(link.room))
        .map(link => {
            const peer = safeAlias(link.peer);
            const route = link.room === 'party' ? (routes.get(peer) ?? null) : null;
            if (link.room === 'party') routes.delete(peer);
            return {
                room: link.room,
                peer,
                samples: measure(link.samples),
                medianMs: measure(link.medianMs),
                jitterMs: measure(link.jitterMs),
                route,
                relayProtocol: link.room === 'party' ? (relayProtocols.get(peer) ?? null) : null,
                session: sessionPings.get(`${link.room}:${peer}`) ?? null,
            };
        });
    // A teammate whose route is known but who has not answered a ping yet.
    for (const [peer, route] of routes) {
        links.push({
            room: 'party', peer, samples: null, medianMs: null, jitterMs: null, route,
            relayProtocol: relayProtocols.get(peer) ?? null, session: null,
        });
    }

    const host = input.log.host;
    return {
        build: input.build,
        reportTag: parseReportTag(input.log.health?.reportTag),
        party: { active: input.inParty, size: input.inParty ? count(input.connectedPeers) + 1 : 1 },
        inWorld: input.inWorld,
        location: PRESENCE_LOCATIONS.includes(input.location) ? input.location : 'unknown',
        floor: onFloor ? count(input.floor) : null,
        isHost: onFloor && host !== null ? host === 'me' : null,
        chat: { unlocked: input.chat.unlocked, ui: input.chat.ui },
        links,
        hostChanges: count(input.log.hostChanges),
        desyncs: count(input.log.desyncs),
        recentDesyncs: recentDesyncs(input.log.recentDesyncs),
        recoveries: count(input.log.recoveries),
        connectivity: connectivity(input.log.connectivity),
        intentDelivery: onFloor ? intentDelivery(input.intentDelivery) : null,
        turnClock: onFloor ? turnClock(input.turnClock) : null,
        health: health(input.log.health),
        world: world(input.world),
        attempts: exportJoinAttempts(input.attempts),
        log: {
            entries: count(input.log.entries),
            dropped: count(input.log.dropped),
            sessionMs: count(input.log.sessionMs),
            traffic: traffic(input.log),
        },
    };
}

/** The kept desyncs, copied field by field: a cause outside the closed list is left out. */
function recentDesyncs(records: readonly FloorDesyncRecord[] | undefined): FloorDesyncRecord[] {
    return (records ?? []).filter(record => DESYNC_CAUSES.includes(record.cause)).map(record => ({
        cause: record.cause,
        floor: measure(record.floor),
        round: measure(record.round),
        stopped: record.stopped === true,
        resync: record.resync ? { outcome: record.resync.outcome, ms: count(record.resync.ms) } : null,
    }));
}

/** Worst first: a relayed link is the one a report is most likely about. */
const ROUTE_SEVERITY: readonly IceRoute[] = ['relayed', 'unknown', 'direct-nat', 'direct-lan'];

/** What `worstRoute` reads: a summary, or the bug report's connection section built from one. */
interface RouteFacts {
    readonly links: readonly { readonly route: IceRoute | null }[];
    readonly connectivity: { readonly routes: readonly { readonly route: IceRoute }[] };
}

/** The worst route any link reports, from the live links and the connectivity line; `none` with no link. */
export function worstRoute(summary: RouteFacts): IceRoute | 'none' {
    const seen = new Set<IceRoute | null>([
        ...summary.links.map(link => link.route),
        ...summary.connectivity.routes.map(link => link.route),
    ]);
    return ROUTE_SEVERITY.find(route => seen.has(route)) ?? 'none';
}

/**
 * Whether a relay candidate was gathered. With no candidate at all nothing
 * was gathered to look at, which is `unknown` rather than `no`.
 */
function relayGathered(candidates: readonly CandidateType[]): 'yes' | 'no' | 'unknown' {
    if (candidates.length === 0) return 'unknown';
    return candidates.includes('relay') ? 'yes' : 'no';
}

/** Worst first: TCP and TLS to the TURN server are a firewall or a VPN in the way. */
const RELAY_SEVERITY: readonly RelayProtocol[] = ['tcp', 'tls', 'udp'];

/** The worst TURN transport any link used, live or from the connectivity line; `none` with no relayed link. */
function worstRelayProtocol(summary: IssueReportSummary): RelayProtocol | 'none' {
    const seen = new Set<RelayProtocol | null>([
        ...summary.links.map(link => link.relayProtocol),
        ...(summary.connectivity.relayProtocols ?? []).map(link => link.protocol),
    ]);
    return RELAY_SEVERITY.find(protocol => seen.has(protocol)) ?? 'none';
}

/** Intents the resend loop gave up on, bucketed; `none` off a floor. */
function giveUpBucket(delivery: IssueReportIntentDelivery | null): 'none' | '0' | '1-2' | '3+' {
    if (!delivery) return 'none';
    if (delivery.giveUps === 0) return '0';
    return delivery.giveUps <= 2 ? '1-2' : '3+';
}

/**
 * The searchable facts, as Sentry tags (string values): enums and buckets
 * only, so every value is one of a closed set. The build is the event's
 * release already; it is repeated as a tag so an unstamped build, which
 * sends no release, still says which one it was.
 */
export function issueReportTags(summary: IssueReportSummary): Record<string, string> {
    const turn = summary.connectivity.turn;
    // Newest last (`MpEventLogService.attemptSnapshots`).
    const attempt = summary.attempts.at(-1) ?? null;
    return {
        ...turnReportTags({
            offered: turn,
            route: worstRoute(summary),
            intent: attempt?.intent ?? null,
            account: summary.connectivity.account ?? null,
        }),
        build: summary.build,
        'party.size': String(summary.party.size),
        in_world: String(summary.inWorld),
        location: summary.location,
        'chat.unlocked': String(summary.chat.unlocked),
        'chat.ui': summary.chat.ui,
        'floor.host': summary.isHost === null ? 'none' : summary.isHost ? 'me' : 'teammate',
        desyncs: String(summary.desyncs),
        'route.worst': worstRoute(summary),
        turn: turn === null ? 'unknown' : turn ? 'yes' : 'no',
        relay_gathered: relayGathered(summary.connectivity.localCandidates),
        'intent.giveups': giveUpBucket(summary.intentDelivery),
        party_tag: summary.reportTag ?? 'none',
        relay_protocol: worstRelayProtocol(summary),
        degraded: summary.health.degraded.tripped.length > 0 ? summary.health.degraded.tripped.join(',') : 'none',
        'world.state': summary.world.reason === null ? summary.world.state : `${summary.world.state}:${summary.world.reason}`,
        'world.unavailable': summary.world.unavailable ?? 'none',
    };
}

/** The two JSON files a report carries: the summary above and the event log itself. */
export function issueReportAttachments(
    summary: IssueReportSummary,
    log: readonly MpLogEntry[],
): IssueReportAttachment[] {
    return [
        { filename: 'issue-summary.json', data: JSON.stringify(summary, null, 2), contentType: 'application/json' },
        { filename: 'mp-event-log.json', data: JSON.stringify(log), contentType: 'application/json' },
    ];
}

/** The copy fallback: the same three things the send would have carried, as one text. */
export function formatIssueReportText(
    message: string,
    summary: IssueReportSummary,
    log: readonly MpLogEntry[],
): string {
    return JSON.stringify({ message, summary, log }, null, 2);
}

// ── The bug report's connection section (#6942) ────────────────────────────

/**
 * An event or message kind as the contract takes it (`bug-report-connection.ts`
 * keeps its own copy private): one identifier, no spaces, no text. Anything
 * else is sent as `other`.
 */
const REPORT_KIND = /^[A-Za-z][A-Za-z0-9_.:-]{0,47}$/;
/** `Date.prototype.toISOString` in the years 0000 to 9999: what `z.iso.datetime()` takes. */
const REPORT_INSTANT = /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}(?:\.\d+)?Z$/;
/** The largest a report's message rate may be (`RateSchema`). */
const REPORT_RATE_MAX = 1_000_000;
/** The largest floor and party size the section carries. */
const REPORT_SMALL_MAX = 999;
const CONNECTION_LABEL = /^(?:pc\d{1,6}|\[pc\])$/;
const MEMBER_ALIAS = /^P\d{1,6}$/;
const REPORT_LOG_DIRS: readonly MpLogDir[] = BUG_REPORT_LOG_DIRS;

const L = BUG_REPORT_CONNECTION_LIMITS;

/** A count the contract takes: a whole number from 0 to `MAX_SAFE_INTEGER`. */
const safeCount = (value: unknown): number => Math.min(Number.MAX_SAFE_INTEGER, count(value));
const safeMeasure = (value: unknown): number | null => {
    const measured = measure(value);
    return measured === null ? null : Math.min(Number.MAX_SAFE_INTEGER, measured);
};
const reportAlias = (value: unknown): string =>
    typeof value === 'string' && BUG_REPORT_PEER_ALIAS.test(value) ? value : '[peer]';
const reportKind = (value: unknown): string =>
    typeof value === 'string' && REPORT_KIND.test(value) ? value : OTHER_MESSAGE_KIND;
const reportInstant = (value: string | null | undefined): string | null =>
    typeof value === 'string' && value.length <= 32 && REPORT_INSTANT.test(value) ? value : null;
const reportRate = (value: unknown): number => Math.min(REPORT_RATE_MAX, rate(value));
const reportRejoin = (value: unknown): string | null =>
    typeof value === 'string' && value.length <= 64 && BUG_REPORT_REJOIN_OUTCOME.test(value) ? value : null;
const roundText = (value: string | null | undefined): string | null =>
    typeof value === 'string' ? scrubReportText(value, L.roundTextMaxChars) : null;
const flag = (value: unknown): boolean => value === true;
const small = (value: unknown, min: number): number => Math.max(min, Math.min(REPORT_SMALL_MAX, count(value)));

/**
 * Whether this session had anything online to report: a party (now, or a
 * report tag held, or party traffic), Zosma (now, or any state change or
 * world traffic), or a recorded party join attempt. Without any of them the
 * bug report's connection section is null rather than a page of zeros.
 */
export function hadOnlineSession(summary: IssueReportSummary): boolean {
    const { party, world } = summary.log.traffic;
    return (
        summary.party.active ||
        summary.inWorld ||
        summary.reportTag !== null ||
        summary.attempts.length > 0 ||
        summary.world.state !== 'off' ||
        summary.world.transitions.length > 0 ||
        party.send + party.recv + world.send + world.recv > 0
    );
}

/** What the bug report's connection section is built from, read at one moment (`IssueSummaryService`). */
export interface BugReportConnectionInput {
    summary: IssueReportSummary;
    /** The floor's round state with every peer id already aliased; null off a floor. */
    round: FloorRoundDiagnostics | null;
    /** The event log's entries, oldest first; the newest `recentEventsMax` are kept. */
    events: readonly MpLogEntry[];
}

function reportTransition(
    step: IssueReportAttemptConnection['transitions'][number],
): BugReportAttemptConnection['transitions'][number] {
    const afterMs = safeMeasure(step.afterMs);
    switch (step.kind) {
        case 'signalling':
            return { afterMs, kind: 'signalling', state: oneOfOr(step.state, BUG_REPORT_SIGNALLING_STATES, 'unknown') ?? 'unknown' };
        case 'gathering':
            return { afterMs, kind: 'gathering', state: oneOfOr(step.state, BUG_REPORT_GATHERING_STATES, 'unknown') ?? 'unknown' };
        case 'ice':
            return { afterMs, kind: 'ice', state: oneOfOr(step.state, BUG_REPORT_ICE_STATES, 'unknown') ?? 'unknown' };
        case 'connection':
            return { afterMs, kind: 'connection', state: oneOfOr(step.state, BUG_REPORT_PEER_CONNECTION_STATES, 'unknown') ?? 'unknown' };
    }
}

const reportCandidates = (counts: Record<CandidateType, number>): Record<BugReportCandidateType, number> => ({
    host: safeCount(counts.host),
    srflx: safeCount(counts.srflx),
    prflx: safeCount(counts.prflx),
    relay: safeCount(counts.relay),
});

function reportConnection(connection: IssueReportAttemptConnection): BugReportAttemptConnection {
    const applied = connection.remoteAppliedCandidates;
    const selected = connection.selected;
    return {
        label: CONNECTION_LABEL.test(connection.label) ? connection.label : '[pc]',
        role: connection.role,
        peer: connection.peer !== null && MEMBER_ALIAS.test(connection.peer) ? connection.peer : null,
        updatedAt: reportInstant(connection.updatedAt),
        signalling: oneOfOr(connection.signalling, BUG_REPORT_SIGNALLING_STATES, 'unknown') ?? 'unknown',
        gathering: oneOfOr(connection.gathering, BUG_REPORT_GATHERING_STATES, 'unknown') ?? 'unknown',
        ice: oneOfOr(connection.ice, BUG_REPORT_ICE_STATES, 'unknown') ?? 'unknown',
        connection: oneOfOr(connection.connection, BUG_REPORT_PEER_CONNECTION_STATES, 'unknown') ?? 'unknown',
        transitions: connection.transitions.slice(-L.transitionsMax).map(reportTransition),
        localCandidates: reportCandidates(connection.localCandidates),
        remoteCandidates: connection.remoteCandidates ? reportCandidates(connection.remoteCandidates) : null,
        remoteAppliedCandidates: {
            host: safeCount(applied.host),
            mdns: safeCount(applied.mdns),
            srflx: safeCount(applied.srflx),
            prflx: safeCount(applied.prflx),
            relay: safeCount(applied.relay),
        },
        stats: connection.stats,
        selected: selected ? { ...selected, iceRttMs: safeMeasure(selected.iceRttMs) } : null,
    };
}

function reportAttempt(attempt: IssueReportAttempt): BugReportAttempt {
    return {
        ordinal: Math.max(1, safeCount(attempt.ordinal)),
        intent: attempt.intent,
        state: attempt.state,
        startedAt: reportInstant(attempt.startedAt),
        endedAt: reportInstant(attempt.endedAt),
        measuredAt: reportInstant(attempt.measuredAt),
        sockets: attempt.sockets ? attempt.sockets.slice(0, L.connectionsMax) : null,
        // `banned` is not in the report's contract, and an api-time without it would refuse
        // the whole report. The log's `turn-creds` line still says which it was.
        turn: attempt.turn === 'banned' ? 'error' : attempt.turn,
        connectedPeers: safeCount(attempt.connectedPeers),
        failure: attempt.failure,
        signalingMs: safeMeasure(attempt.signalingMs),
        observerAvailable: attempt.observerAvailable,
        connections: attempt.connections.slice(0, L.connectionsMax).map(reportConnection),
    };
}

function reportHealth(health: IssueReportHealth): BugReportHealth {
    const drops = health.drops;
    const rejoins = health.rejoins;
    return {
        rates: health.rates.slice(0, L.rateKindsMax).map(entry => ({
            room: entry.room,
            kind: reportKind(entry.kind),
            sendPerS: reportRate(entry.sendPerS),
            recvPerS: reportRate(entry.recvPerS),
        })),
        buffered: health.buffered.slice(0, L.connectionsMax).map(link => ({
            peer: reportAlias(link.peer),
            currentBytes: safeMeasure(link.currentBytes),
            maxBytes: safeCount(link.maxBytes),
        })),
        drops: {
            graceful: safeCount(drops.graceful),
            'ice-disconnected': safeCount(drops['ice-disconnected']),
            'ice-failed': safeCount(drops['ice-failed']),
            unbound: safeCount(drops.unbound),
            stalled: safeCount(drops.stalled),
        },
        rejoins: {
            rejoining: safeCount(rejoins.rejoining),
            rejoined: safeCount(rejoins.rejoined),
            empty: safeCount(rejoins.empty),
            offline: safeCount(rejoins.offline),
            full: safeCount(rejoins.full),
        },
        rejoinHistory: health.rejoinHistory.slice(-L.rejoinHistoryMax).flatMap(step => {
            const state = step.state === 'idle' ? 'idle' : reportRejoin(step.state);
            return state === null ? [] : [{ t: safeCount(step.t), state }];
        }),
        degraded: { tripped: [...health.degraded.tripped], active: [...health.degraded.active] },
    };
}

function reportWorld(world: IssueReportWorld): BugReportWorld {
    const unavailable = world.unavailable;
    return {
        state: oneOfOr(world.state, BUG_REPORT_WORLD_STATES, 'off') ?? 'off',
        reason: oneOfOr(world.reason, BUG_REPORT_WORLD_REASONS, null),
        unavailable:
            typeof unavailable === 'string' && unavailable.length <= 32 && BUG_REPORT_WORLD_UNAVAILABLE.test(unavailable)
                ? unavailable
                : null,
        transitions: world.transitions.slice(-L.worldTransitionsMax).map(step => ({
            at: reportInstant(step.at),
            state: oneOfOr(step.state, BUG_REPORT_WORLD_STATES, 'off') ?? 'off',
            reason: oneOfOr(step.reason, BUG_REPORT_WORLD_REASONS, null),
        })),
    };
}

/**
 * The floor's round state as the contract takes it: the aliases checked,
 * the free text scrubbed (`scrubReportText`) and cut, every list capped.
 */
export function reportRound(game: FloorRoundDiagnostics | null, history: readonly FloorDesyncRecord[] = []): BugReportRound | null {
    if (!game) return null;
    const engine = game.engine;
    const turn = game.turn;
    return {
        floor: small(game.floor, 0),
        hostId: game.hostId === null ? null : reportAlias(game.hostId),
        hosting: flag(game.hosting),
        seq: safeCount(game.seq),
        round: safeCount(game.round),
        engine: engine
            ? {
                  state: oneOfOr(engine.state, BUG_REPORT_ENGINE_STATES, 'halted') ?? 'halted',
                  lastProcessedRound: safeCount(engine.lastProcessedRound),
                  activeRound: safeMeasure(engine.activeRound),
                  pendingRounds: (Array.isArray(engine.pendingRounds) ? engine.pendingRounds : [])
                      .slice(0, L.pendingRoundsMax)
                      .map(safeCount),
                  roundGap: roundText(engine.roundGap),
              }
            : null,
        desync: roundText(game.desync),
        // The contract has one text for it, so the ones before it (on this
        // floor or an earlier one) go in the same line, ahead of the reason.
        lastDesync: roundText(
            [desyncHistoryText(history), game.lastDesync].filter(text => text).join(' | ') || null,
        ),
        lastUnstuck: roundText(game.lastUnstuck),
        resyncing: flag(game.resyncing),
        recovering: flag(game.recovering),
        handover: flag(game.handover),
        turn: {
            open: flag(turn.open),
            engaged: flag(turn.engaged),
            spent: safeCount(turn.spent),
            allowance: safeCount(turn.allowance),
            pendingSpends: safeCount(turn.pendingSpends),
            catchingUp: flag(turn.catchingUp),
            pendingEffects: safeCount(turn.pendingEffects),
            pendingWork: safeCount(turn.pendingWork),
            waitingOn: (Array.isArray(turn.waitingOn) ? turn.waitingOn : []).slice(0, L.waitingOnMax).map(reportAlias),
        },
    };
}

/**
 * The newest `recentEventsMax` event-log entries, oldest first: closed
 * words, an alias, numbers, and the `detail` scrubbed. An entry in a room or
 * direction the contract does not know is left out.
 *
 * The newest `signaling` entry (what the relays did for the last party room)
 * is always among them, in the oldest one's place when it is older: a player
 * writes "can't join" minutes later, from a square whose presence has pushed
 * it out of the window.
 */
export function reportRecentEvents(events: readonly MpLogEntry[]): BugReportRecentEvent[] {
    const recent = events.slice(-L.recentEventsMax);
    const signaling = events.filter(entry => entry?.kind === SIGNALING_KIND).at(-1);
    if (signaling && !recent.includes(signaling)) recent.splice(0, 1, signaling);
    return recent.flatMap(entry => {
        const room = oneOfOr(entry?.room, ROOMS, null);
        const dir = oneOfOr(entry?.dir, REPORT_LOG_DIRS, null);
        if (!room || !dir) return [];
        const out: BugReportRecentEvent = { t: safeCount(entry.t), room, dir, kind: reportKind(entry.kind) };
        if (entry.seq !== undefined) out.seq = safeCount(entry.seq);
        if (entry.bytes !== undefined) out.bytes = safeCount(entry.bytes);
        if (entry.peer !== undefined) out.peer = reportAlias(entry.peer);
        if (typeof entry.detail === 'string') out.detail = scrubReportText(entry.detail, L.eventDetailMaxChars);
        if (entry.count !== undefined) out.count = safeCount(entry.count);
        if (entry.spanMs !== undefined) out.spanMs = safeCount(entry.spanMs);
        return [out];
    });
}

/**
 * The anonymised summary, the floor's round state and the newest event-log
 * entries as `BugReportDiagnostics.connection` (`BugReportConnectionSchema`,
 * pmd-contracts #97): the summary minus its build (the report has its own),
 * every list cut to the contract's cap and every word checked against the
 * contract's list. Null when the session had nothing online (`hadOnlineSession`).
 */
export function buildBugReportConnection(input: BugReportConnectionInput): BugReportConnection | null {
    const { summary } = input;
    if (!hadOnlineSession(summary)) return null;
    const connectivity = summary.connectivity;
    const log = summary.log;
    return {
        reportTag: summary.reportTag !== null && BUG_REPORT_PARTY_TAG.test(summary.reportTag) ? summary.reportTag : null,
        party: { active: summary.party.active, size: small(summary.party.size, 1) },
        inWorld: summary.inWorld,
        location: summary.location,
        floor: summary.floor === null ? null : small(summary.floor, 0),
        isHost: summary.isHost,
        links: summary.links.slice(0, L.linksMax).map(link => ({
            room: link.room,
            peer: reportAlias(link.peer),
            samples: safeMeasure(link.samples),
            medianMs: safeMeasure(link.medianMs),
            jitterMs: safeMeasure(link.jitterMs),
            route: link.route,
            relayProtocol: link.relayProtocol,
            session: link.session
                ? {
                      samples: safeCount(link.session.samples),
                      minMs: safeMeasure(link.session.minMs),
                      medianMs: safeMeasure(link.session.medianMs),
                      maxMs: safeMeasure(link.session.maxMs),
                  }
                : null,
        })),
        hostChanges: safeCount(summary.hostChanges),
        desyncs: safeCount(summary.desyncs),
        recoveries: safeCount(summary.recoveries),
        connectivity: {
            routes: connectivity.routes.slice(0, L.connectionsMax).map(link => ({ peer: reportAlias(link.peer), route: link.route })),
            ...(connectivity.relayProtocols
                ? {
                      relayProtocols: connectivity.relayProtocols
                          .slice(0, L.connectionsMax)
                          .map(link => ({ peer: reportAlias(link.peer), protocol: link.protocol })),
                  }
                : {}),
            localCandidates: [...connectivity.localCandidates],
            turn: connectivity.turn,
            ...(connectivity.account !== undefined ? { account: connectivity.account } : {}),
            rejoin: reportRejoin(connectivity.rejoin),
        },
        intentDelivery: summary.intentDelivery
            ? {
                  pending: safeCount(summary.intentDelivery.pending),
                  oldestAgeMs: safeCount(summary.intentDelivery.oldestAgeMs),
                  maxTries: safeCount(summary.intentDelivery.maxTries),
                  resends: safeCount(summary.intentDelivery.resends),
                  giveUps: safeCount(summary.intentDelivery.giveUps),
                  buffered: safeCount(summary.intentDelivery.buffered),
              }
            : null,
        turnClock: summary.turnClock
            ? {
                  round: safeCount(summary.turnClock.round),
                  waitingOn: safeCount(summary.turnClock.waitingOn),
                  waitedMs: safeCount(summary.turnClock.waitedMs),
              }
            : null,
        health: reportHealth(summary.health),
        world: reportWorld(summary.world),
        attempts: summary.attempts.slice(-L.attemptsMax).map(reportAttempt),
        log: {
            entries: safeCount(log.entries),
            dropped: safeCount(log.dropped),
            sessionMs: safeCount(log.sessionMs),
            traffic: {
                party: { send: safeCount(log.traffic.party.send), recv: safeCount(log.traffic.party.recv) },
                world: { send: safeCount(log.traffic.world.send), recv: safeCount(log.traffic.world.recv) },
            },
        },
        round: reportRound(input.round, summary.recentDesyncs),
        recentEvents: reportRecentEvents(input.events),
    };
}
