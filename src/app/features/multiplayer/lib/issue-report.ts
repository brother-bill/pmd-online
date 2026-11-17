/**
 * The player's issue report (doc 51 §6): what "Experiencing issues? Send a
 * report" sends next to the player's own words.
 *
 * Anonymised by construction, like `connection-diagnostics.ts`: the builder
 * copies NUMBERS, BOOLEANS and closed ENUMS out of its inputs, and names a
 * peer only by the event log's per-session alias (`P1`, `me`, `relay`). It
 * never reads a name, a species, a share code, a relay URL or a chat line,
 * and a peer id handed to it leaves only as its alias. That is why it is a
 * new builder: `party-connection-report.ts` names every teammate.
 */

import { BALANCE } from '../../../shared/config/balance.config';
import { PRESENCE_LOCATIONS, type PresenceLocation } from '../../../shared/config/scene-registry';
import {
    APPLIED_CANDIDATE_TYPES,
    CANDIDATE_TYPES,
    type AppliedCandidateType,
    type CandidateType,
    type IceRoute,
    type JoinAttemptDiagnostics,
    type ObservedConnectionDiagnostics,
    type PartyConnectionDiagnostics,
    type RecordedJoinFailure,
    type RelaySocketState,
} from './connection-diagnostics';
import type { MpLogEntry, MpLogRoom } from '../../../shared/lib/net/mp-event-log';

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
    recoveries: number;
    /** The connectivity line (doc 52 §4). Absent reads as nothing known. */
    connectivity?: IssueReportConnectivity;
}

/**
 * The connectivity line (doc 52 §4): the route per link, the local
 * candidate types gathered, whether TURN credentials were present, and the
 * last rejoin outcome.
 */
export interface IssueReportConnectivity {
    routes: { peer: string; route: IceRoute }[];
    localCandidates: CandidateType[];
    turn: boolean | null;
    rejoin: string | null;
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
}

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
}

export interface IssueReportSummary {
    build: string;
    party: { active: boolean; size: number };
    inWorld: boolean;
    location: PresenceLocation | 'unknown';
    /** The dungeon floor, or null anywhere else. */
    floor: number | null;
    /** Whether this device referees the floor; null off a floor (the town has no host). */
    isHost: boolean | null;
    links: IssueReportLink[];
    hostChanges: number;
    desyncs: number;
    recoveries: number;
    connectivity: IssueReportConnectivity;
    /** Upstream intent delivery; null off a floor. */
    intentDelivery: IssueReportIntentDelivery | null;
    /** `exportJoinAttempts`: the same snapshot Party Status copies, minus anything identifying. */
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
    /** How the TURN credential request ended; null when none had. */
    turn: JoinAttemptDiagnostics['turn'];
    connectedPeers: number;
    failure: RecordedJoinFailure | null;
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
const ROUTES: readonly IceRoute[] = ['direct-lan', 'direct-nat', 'relayed', 'unknown'];
const ROOMS: readonly MpLogRoom[] = ['party', 'world'];

const safeAlias = (value: string): string => (ALIAS.test(value) ? value : '[peer]');

const count = (value: unknown): number =>
    typeof value === 'number' && Number.isFinite(value) && value >= 0 ? Math.round(value) : 0;

const measure = (value: unknown): number | null =>
    typeof value === 'number' && Number.isFinite(value) && value >= 0 ? Math.round(value) : null;

const connectivity = (facts: IssueReportConnectivity | undefined): IssueReportConnectivity => ({
    routes: (facts?.routes ?? []).map(link => ({
        peer: LINK_ALIAS.test(link.peer) ? link.peer : '[peer]',
        route: ROUTES.includes(link.route) ? link.route : 'unknown',
    })),
    localCandidates: CANDIDATE_TYPES.filter(type => facts?.localCandidates?.includes(type)),
    turn: typeof facts?.turn === 'boolean' ? facts.turn : null,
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
 * what both the issue report and Party Status's "Copy diagnostics" carry,
 * so the two can never disagree; the room identifier is never an input.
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
            turn: oneOfOr(attempt.turn, TURN_OUTCOMES, null),
            connectedPeers: count(attempt.connectedPeers),
            failure: oneOfOr(attempt.failure, FAILURES, null),
            observerAvailable: attempt.observerAvailable === true,
            connections: (Array.isArray(attempt.connections) ? attempt.connections : [])
                .slice(0, BALANCE.mpDiagnosticConnectionCap)
                .map((connection: LooseConnection) => exportConnection(connection, attempt.startedAt)),
        }));
}

/** Party Status's "Copy diagnostics": the exported attempts and nothing else. */
export function formatAttemptExport(attempts: readonly IssueReportAttempt[]): string {
    return JSON.stringify({ attempts }, null, 2);
}

export function buildIssueReportSummary(input: IssueReportInput): IssueReportSummary {
    const onFloor = input.location === 'dungeon' && input.floor >= 1;
    const routes = new Map<string, IceRoute>();
    for (const peer of input.diagnostics?.peers ?? []) {
        const route = ROUTES.includes(peer.route) ? peer.route : 'unknown';
        routes.set(safeAlias(input.alias(peer.peerId)), route);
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
            };
        });
    // A teammate whose route is known but who has not answered a ping yet.
    for (const [peer, route] of routes) {
        links.push({ room: 'party', peer, samples: null, medianMs: null, jitterMs: null, route });
    }

    const host = input.log.host;
    return {
        build: input.build,
        party: { active: input.inParty, size: input.inParty ? count(input.connectedPeers) + 1 : 1 },
        inWorld: input.inWorld,
        location: PRESENCE_LOCATIONS.includes(input.location) ? input.location : 'unknown',
        floor: onFloor ? count(input.floor) : null,
        isHost: onFloor && host !== null ? host === 'me' : null,
        links,
        hostChanges: count(input.log.hostChanges),
        desyncs: count(input.log.desyncs),
        recoveries: count(input.log.recoveries),
        connectivity: connectivity(input.log.connectivity),
        intentDelivery: onFloor ? intentDelivery(input.intentDelivery) : null,
        attempts: exportJoinAttempts(input.attempts),
        log: {
            entries: count(input.log.entries),
            dropped: count(input.log.dropped),
            sessionMs: count(input.log.sessionMs),
            traffic: traffic(input.log),
        },
    };
}

/** Worst first: a relayed link is the one a report is most likely about. */
const ROUTE_SEVERITY: readonly IceRoute[] = ['relayed', 'unknown', 'direct-nat', 'direct-lan'];

/** The worst route any link reports, from the live links and the connectivity line; `none` with no link. */
function worstRoute(summary: IssueReportSummary): IceRoute | 'none' {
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
    return {
        build: summary.build,
        'party.size': String(summary.party.size),
        in_world: String(summary.inWorld),
        location: summary.location,
        'floor.host': summary.isHost === null ? 'none' : summary.isHost ? 'me' : 'teammate',
        desyncs: String(summary.desyncs),
        'route.worst': worstRoute(summary),
        turn: turn === null ? 'unknown' : turn ? 'yes' : 'no',
        relay_gathered: relayGathered(summary.connectivity.localCandidates),
        'intent.giveups': giveUpBucket(summary.intentDelivery),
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
