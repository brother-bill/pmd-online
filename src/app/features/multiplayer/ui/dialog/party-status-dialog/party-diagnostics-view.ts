import type {
    AppliedCandidateType,
    CandidateType,
    IceRoute,
    PartyConnectionDiagnostics,
    RelaySocketState,
} from '../../../lib/connection-diagnostics';
import {
    exportJoinAttempts,
    type IssueReportAttempt,
    type IssueReportAttemptConnection,
} from '../../../lib/issue-report';

/** A member connected now, by name: this screen only. */
export interface ConnectionReportMember {
    peerId: string;
    name: string;
    species: string;
}

export type ConnectionReportTranslate = (key: string, params?: Record<string, unknown>) => string;

/**
 * Party Status's diagnostics view, as lines of words. It reads the attempts
 * through `exportJoinAttempts` — the very shape a report sends — so what the
 * player sees and what a report carries cannot disagree, and every value the
 * browser never told us reads as "unknown", never as 0 or as a success.
 *
 * Two things here are LOCAL ONLY and appear in no export: the room
 * identifier (it contains the private party code) and the names of the
 * members connected now.
 */

export interface DiagnosticsConnectionView {
    label: string;
    lines: string[];
}

export interface DiagnosticsAttemptView {
    ordinal: number;
    heading: string;
    current: boolean;
    facts: string[];
    /** Member connections, anonymous attempts and pooled offers, always in that order. */
    groups: DiagnosticsConnectionGroup[];
}

export interface DiagnosticsConnectionGroup {
    role: IssueReportAttemptConnection['role'];
    headingKey: string;
    connections: DiagnosticsConnectionView[];
}

const GROUP_HEADING_KEY: Record<IssueReportAttemptConnection['role'], string> = {
    member: 'story.party.status.diag.member-connections-heading',
    attempt: 'story.party.status.diag.attempts-heading',
    pooled: 'story.party.status.diag.pooled-heading',
};

export interface DiagnosticsView {
    /** True while an attempt is in progress; false for a historical snapshot. */
    current: boolean;
    snapshotKey: string;
    measuredAt: string;
    /** The exact room identifier, for this screen only — never exported. */
    roomId: string | null;
    members: DiagnosticsConnectionView[];
    attempts: DiagnosticsAttemptView[];
}

const CANDIDATE_KEY: Record<AppliedCandidateType, string> = {
    host: 'story.party.status.report.candidate.host',
    mdns: 'story.party.status.diag.candidate-mdns',
    srflx: 'story.party.status.report.candidate.srflx',
    prflx: 'story.party.status.report.candidate.prflx',
    relay: 'story.party.status.report.candidate.relay',
};

const ROUTE_KEY: Record<Exclude<IceRoute, 'unknown'>, string> = {
    'direct-lan': 'story.party.status.report.route.direct-lan',
    'direct-nat': 'story.party.status.report.route.direct-nat',
    relayed: 'story.party.status.report.route.relayed',
};

const SOCKET_KEY: Record<RelaySocketState, string> = {
    connecting: 'story.party.status.report.relay-state.connecting',
    open: 'story.party.status.report.relay-state.open',
    closing: 'story.party.status.report.relay-state.closing',
    closed: 'story.party.status.report.relay-state.closed',
};

const TURN_KEY: Record<NonNullable<IssueReportAttempt['turn']> | 'unknown', string> = {
    ok: 'story.party.status.diag.turn-value.ok',
    unconfigured: 'story.party.status.diag.turn-value.unconfigured',
    'signed-out': 'story.party.status.diag.turn-value.signed-out',
    timeout: 'story.party.status.diag.turn-value.timeout',
    error: 'story.party.status.diag.turn-value.error',
    unknown: 'story.party.status.diag.turn-value.unknown',
};

const FAILURE_KEY: Record<NonNullable<IssueReportAttempt['failure']>, string> = {
    password: 'story.party.status.diag.failure-value.password',
    pairing: 'story.party.status.diag.failure-value.pairing',
    'join-error': 'story.party.status.diag.failure-value.join-error',
    unavailable: 'story.party.status.diag.failure-value.unavailable',
};

const STATS_KEY: Record<IssueReportAttemptConnection['stats'], string> = {
    'not-requested': 'story.party.status.diag.stats.not-requested',
    pending: 'story.party.status.diag.stats.pending',
    available: 'story.party.status.diag.stats.available',
    unavailable: 'story.party.status.diag.stats.unavailable',
};

const INTENT_KEY = {
    create: 'story.party.status.diag.intent.create',
    join: 'story.party.status.diag.intent.join',
    unknown: 'story.party.status.diag.intent.unknown',
} as const;

function timeText(value: string | null, t: ConnectionReportTranslate): string {
    return value ?? t('story.party.status.diag.unknown');
}

function candidateList(counts: Partial<Record<AppliedCandidateType, number>>, t: ConnectionReportTranslate): string {
    const present = (Object.keys(CANDIDATE_KEY) as AppliedCandidateType[]).filter(type => (counts[type] ?? 0) > 0);
    if (present.length === 0) return t('story.party.status.diag.candidates-none');
    return present.map(type => `${t(CANDIDATE_KEY[type])} ${counts[type]}`).join(', ');
}

function candidateName(type: CandidateType | null, t: ConnectionReportTranslate): string {
    return type ? t(CANDIDATE_KEY[type]) : t('story.party.status.diag.unknown');
}

function routeName(route: IceRoute, t: ConnectionReportTranslate): string {
    return route === 'unknown' ? t('story.party.status.diag.unknown') : t(ROUTE_KEY[route]);
}

function connectionView(connection: IssueReportAttemptConnection, t: ConnectionReportTranslate): DiagnosticsConnectionView {
    const stats = t(STATS_KEY[connection.stats]);
    const lines = [
        t('story.party.status.diag.conn-states', {
            signalling: connection.signalling,
            gathering: connection.gathering,
            ice: connection.ice,
            connection: connection.connection,
        }),
        t('story.party.status.diag.conn-local', { list: candidateList(connection.localCandidates, t) }),
        connection.remoteCandidates
            ? t('story.party.status.diag.conn-remote', { list: candidateList(connection.remoteCandidates, t) })
            : t('story.party.status.diag.conn-remote-unknown', { stats }),
        t('story.party.status.diag.conn-remote-applied', { list: candidateList(connection.remoteAppliedCandidates, t) }),
        connection.selected
            ? t('story.party.status.diag.conn-selected', {
                  local: candidateName(connection.selected.local, t),
                  remote: candidateName(connection.selected.remote, t),
                  route: routeName(connection.selected.route, t),
              })
            : t('story.party.status.diag.conn-selected-unknown', { stats }),
        t('story.party.status.diag.conn-updated', { value: timeText(connection.updatedAt, t) }),
    ];
    const label = connection.peer
        ? t('story.party.status.diag.conn-label-peer', { label: connection.label, peer: connection.peer })
        : t('story.party.status.diag.conn-label', { label: connection.label });
    return { label, lines };
}

function attemptView(attempt: IssueReportAttempt, t: ConnectionReportTranslate): DiagnosticsAttemptView {
    const current = attempt.state === 'current';
    const facts = [
        t('story.party.status.diag.started-at', { value: timeText(attempt.startedAt, t) }),
        current
            ? t('story.party.status.diag.ended-pending')
            : t('story.party.status.diag.ended-at', { value: timeText(attempt.endedAt, t) }),
        t('story.party.status.diag.updated-at', { value: timeText(attempt.measuredAt, t) }),
        attempt.sockets === null
            ? t('story.party.status.diag.sockets-unknown')
            : attempt.sockets.length === 0
              ? t('story.party.status.diag.sockets-none')
              : t('story.party.status.diag.sockets', {
                    list: attempt.sockets.map(state => t(SOCKET_KEY[state])).join(', '),
                }),
        t('story.party.status.diag.turn', { value: t(TURN_KEY[attempt.turn ?? 'unknown']) }),
        t('story.party.status.diag.connected-peers', { count: attempt.connectedPeers }),
        attempt.failure
            ? t('story.party.status.diag.failure', { value: t(FAILURE_KEY[attempt.failure]) })
            : t('story.party.status.diag.failure-none'),
        attempt.observerAvailable
            ? t('story.party.status.diag.observed', { count: attempt.connections.length })
            : t('story.party.status.diag.observer-unavailable'),
    ];
    const roles: IssueReportAttemptConnection['role'][] = ['member', 'attempt', 'pooled'];
    return {
        ordinal: attempt.ordinal,
        heading: t('story.party.status.diag.attempt-heading', {
            ordinal: attempt.ordinal,
            intent: t(INTENT_KEY[attempt.intent ?? 'unknown']),
            state: t(current ? 'story.party.status.diag.state.current' : 'story.party.status.diag.state.ended'),
        }),
        current,
        facts,
        groups: roles.map(role => ({
            role,
            headingKey: GROUP_HEADING_KEY[role],
            connections: attempt.connections.filter(c => c.role === role).map(c => connectionView(c, t)),
        })),
    };
}

/** The members connected NOW, by name — this screen only. */
function memberViews(
    diagnostics: PartyConnectionDiagnostics,
    members: readonly ConnectionReportMember[],
    t: ConnectionReportTranslate,
): DiagnosticsConnectionView[] {
    const named = new Map(members.map(member => [member.peerId, member]));
    return diagnostics.peers.map(peer => {
        const member = named.get(peer.peerId);
        const label = member
            ? t('story.party.status.diag.member-name', { name: member.name, species: member.species })
            : t('story.party.status.diag.member-unnamed');
        const selected =
            peer.route === 'unknown' && !peer.localCandidate && !peer.remoteCandidate
                ? t('story.party.status.diag.member-selected-unknown')
                : t('story.party.status.diag.conn-selected', {
                      local: candidateName(peer.localCandidate, t),
                      remote: candidateName(peer.remoteCandidate, t),
                      route: routeName(peer.route, t),
                  });
        return { label, lines: [selected] };
    });
}

export function buildDiagnosticsView(
    diagnostics: PartyConnectionDiagnostics,
    members: readonly ConnectionReportMember[],
    t: ConnectionReportTranslate,
): DiagnosticsView {
    const exported = exportJoinAttempts(diagnostics.attempts);
    const current = exported.some(attempt => attempt.state === 'current');
    const measured = Date.parse(diagnostics.measuredAt);
    return {
        current,
        snapshotKey:
            exported.length === 0
                ? 'story.party.status.diag.empty'
                : current
                  ? 'story.party.status.diag.snapshot-current'
                  : 'story.party.status.diag.snapshot-historical',
        measuredAt: Number.isFinite(measured)
            ? new Date(measured).toISOString()
            : t('story.party.status.diag.unknown'),
        roomId: typeof diagnostics.roomId === 'string' && diagnostics.roomId ? diagnostics.roomId : null,
        members: memberViews(diagnostics, members, t),
        // Newest first: the attempt being investigated is usually the last one.
        attempts: [...exported].reverse().map(attempt => attemptView(attempt, t)),
    };
}
