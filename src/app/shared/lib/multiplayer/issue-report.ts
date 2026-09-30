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

import { PRESENCE_LOCATIONS, type PresenceLocation } from '../../config/scene-registry';
import {
    CANDIDATE_TYPES,
    type CandidateType,
    type IceRoute,
    type PartyConnectionDiagnostics,
} from './connection-diagnostics';
import type { MpLogEntry, MpLogRoom } from './mp-event-log';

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

const traffic = (log: IssueReportLogFacts): IssueReportSummary['log']['traffic'] => ({
    party: { send: count(log.traffic?.party?.send), recv: count(log.traffic?.party?.recv) },
    world: { send: count(log.traffic?.world?.send), recv: count(log.traffic?.world?.recv) },
});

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
        log: {
            entries: count(input.log.entries),
            dropped: count(input.log.dropped),
            sessionMs: count(input.log.sessionMs),
            traffic: traffic(input.log),
        },
    };
}

/**
 * The searchable facts, as Sentry tags (string values). The build is the
 * event's release already; it is repeated as a tag so an unstamped build,
 * which sends no release, still says which one it was.
 */
export function issueReportTags(summary: IssueReportSummary): Record<string, string> {
    return {
        build: summary.build,
        'party.size': String(summary.party.size),
        in_world: String(summary.inWorld),
        location: summary.location,
        'floor.host': summary.isHost === null ? 'none' : summary.isHost ? 'me' : 'teammate',
        desyncs: String(summary.desyncs),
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
