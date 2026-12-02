import type {
    FloorRoundDiagnostics,
    PartyConnectionDiagnostics,
    PeerDiagnostics,
    RelaySocketState,
} from '../../../lib/connection-diagnostics';
import type { MpLogEntry } from '../../../../../shared/lib/net/mp-event-log';
import type { IssueReportSummary } from '../../../lib/issue-report';

/**
 * What the copied report adds from the anonymised issue summary
 * (`IssueSummaryService`): the party's report tag, each link's session ping
 * and TURN transport, and the link health numbers. Aliases and numbers only.
 */
export type ConnectionReportHealth = Pick<IssueReportSummary, 'reportTag' | 'links' | 'health' | 'turnClock' | 'attempts'>;

export interface ConnectionReportMember {
    peerId: string;
    name: string;
    species: string;
}

export type ConnectionReportTranslate = (key: string, params?: Record<string, unknown>) => string;

const finiteNonNegative = (value: unknown): number | null =>
    typeof value === 'number' && Number.isFinite(value) && value >= 0 ? value : null;

const whole = (value: number): number => Math.round(value);

/** Keep player-visible names on one short line; transport identifiers are never formatted. */
function cleanLabel(value: string, fallback: string): string {
    const clean = Array.from(value.replace(/[\p{Cc}\p{Zl}\p{Zp}]/gu, ' ')
        .replace(/\s+/g, ' ')
        .trim())
        .slice(0, 64)
        .join('');
    return clean || fallback;
}

function candidateKey(value: PeerDiagnostics['localCandidate']): string {
    switch (value) {
        case 'host':
        case 'srflx':
        case 'prflx':
        case 'relay':
            return `story.party.status.report.candidate.${value}`;
        default:
            return 'story.party.status.report.unavailable';
    }
}

function relayStateKey(state: RelaySocketState): string {
    switch (state) {
        case 'connecting':
        case 'open':
        case 'closing':
        case 'closed':
            return `story.party.status.report.relay-state.${state}`;
        default:
            return 'story.party.status.report.unavailable';
    }
}

function routeKey(route: PeerDiagnostics['route']): string {
    switch (route) {
        case 'direct-lan':
        case 'direct-nat':
        case 'relayed':
            return `story.party.status.report.route.${route}`;
        default:
            return 'story.party.status.report.route.unknown';
    }
}

function protocolKey(protocol: PeerDiagnostics['protocol']): string | null {
    switch (protocol) {
        case 'udp':
        case 'tcp':
            return `story.party.status.report.protocol.${protocol}`;
        default:
            return null;
    }
}

function safeTimestamp(value: string): string | null {
    const parsed = Date.parse(value);
    return Number.isFinite(parsed) ? new Date(parsed).toISOString() : null;
}

function peerLines(peer: PeerDiagnostics, member: ConnectionReportMember, t: ConnectionReportTranslate): string[] {
    const lines = [
        t('story.party.status.report.peer', {
            name: cleanLabel(member.name, t('story.party.status.report.member-unknown')),
            species: cleanLabel(member.species, t('story.party.status.report.species-unknown')),
        }),
    ];

    if (peer.connectedAfterJoinMs === null || finiteNonNegative(peer.connectedAfterJoinMs) === null) {
        lines.push(t('story.party.status.report.peer-join-unavailable'));
    } else {
        lines.push(
            t('story.party.status.report.peer-join', {
                ms: whole(peer.connectedAfterJoinMs),
            }),
        );
    }

    if (peer.route === 'unknown') {
        lines.push(t('story.party.status.report.route-unavailable'));
    } else {
        lines.push(
            t('story.party.status.report.route-line', {
                route: t(routeKey(peer.route)),
                local: t(candidateKey(peer.localCandidate)),
                remote: t(candidateKey(peer.remoteCandidate)),
            }),
        );
    }

    if (peer.iceRttMs === null || finiteNonNegative(peer.iceRttMs) === null) {
        lines.push(t('story.party.status.report.ice-rtt-unavailable'));
    } else {
        lines.push(t('story.party.status.report.ice-rtt', { ms: whole(peer.iceRttMs) }));
    }

    if (peer.pingRttMs === null || finiteNonNegative(peer.pingRttMs) === null) {
        lines.push(t('story.party.status.report.game-ping-unavailable'));
    } else {
        lines.push(t('story.party.status.report.game-ping', { ms: whole(peer.pingRttMs) }));
    }
    // The same ping behind the game's own queue, where the probe channel gave the one above.
    const queued = finiteNonNegative(peer.queuedPingRttMs);
    if (peer.pingPath === 'probe' && queued !== null) {
        lines.push(t('story.party.status.report.queued-ping', { ms: whole(queued) }));
    }

    const jitter = finiteNonNegative(peer.pingSpread.jitterMs);
    const samples = finiteNonNegative(peer.pingSpread.samples);
    if (jitter === null || samples === null || samples < 2) {
        lines.push(t('story.party.status.report.jitter-unavailable'));
    } else {
        lines.push(
            t('story.party.status.report.jitter', {
                ms: whole(jitter),
                samples: whole(samples),
            }),
        );
    }

    const sent = finiteNonNegative(peer.consentChecks?.sent);
    const answered = finiteNonNegative(peer.consentChecks?.answered);
    if (sent === null || answered === null || sent < 1) {
        lines.push(t('story.party.status.report.loss-unavailable'));
    } else {
        lines.push(
            t('story.party.status.report.loss', {
                answered: whole(Math.min(answered, sent)),
                sent: whole(sent),
            }),
        );
    }

    const protocol = protocolKey(peer.protocol);
    lines.push(
        protocol
            ? t('story.party.status.report.peer-transport', { protocol: t(protocol) })
            : t('story.party.status.report.peer-transport-unavailable'),
    );

    if (peer.route === 'relayed') {
        const relayProtocol = peer.relayProtocol;
        const safeRelayProtocol = relayProtocol === 'udp' || relayProtocol === 'tcp' || relayProtocol === 'tls';
        lines.push(
            safeRelayProtocol
                ? t('story.party.status.report.turn-transport', {
                      protocol: t(`story.party.status.report.relay-protocol.${relayProtocol}`),
                  })
                : t('story.party.status.report.turn-transport-unavailable'),
        );
    }

    return lines;
}

/**
 * Build a pasteable text report from the sanitized snapshot and current
 * presence. It intentionally drops peer IDs, relay URLs and any peer that
 * no longer has a current party presence; the share code is never an input.
 */
export function formatConnectionReport(
    diagnostics: PartyConnectionDiagnostics,
    currentMembers: readonly ConnectionReportMember[],
    t: ConnectionReportTranslate,
    health?: ConnectionReportHealth,
): string {
    const lines = [
        t('story.party.status.report.title'),
        t('story.party.status.report.measured-at', {
            value: safeTimestamp(diagnostics.measuredAt) ?? t('story.party.status.report.unavailable'),
        }),
    ];

    if (diagnostics.joinedBy === 'create') {
        lines.push(t('story.party.status.report.join-created'));
    } else if (diagnostics.joinedBy === 'join') {
        lines.push(t('story.party.status.report.joined'));
    } else {
        lines.push(t('story.party.status.report.join-method-unavailable'));
    }

    const firstPeerTime = finiteNonNegative(diagnostics.firstPeerAfterJoinMs);
    lines.push(
        firstPeerTime === null
            ? t('story.party.status.report.first-peer-unavailable')
            : t('story.party.status.report.first-peer', { ms: whole(firstPeerTime) }),
    );

    lines.push('', t('story.party.status.report.relays-heading'));
    if (diagnostics.relays.length === 0) {
        lines.push(t('story.party.status.report.relays-unavailable'));
    } else {
        diagnostics.relays.forEach((relay, index) => {
            lines.push(
                t('story.party.status.report.relay', {
                    index: index + 1,
                    state: t(relayStateKey(relay.state)),
                }),
            );
        });
    }

    lines.push('', t('story.party.status.report.peers-heading'));
    const membersByPeerId = new Map(currentMembers.map(member => [member.peerId, member]));
    const presentPeers = diagnostics.peers
        .flatMap(peer => {
            const member = membersByPeerId.get(peer.peerId);
            return member ? [{ peer, member }] : [];
        })
        .sort((a, b) => {
            const first = cleanLabel(a.member.name, '').toLocaleLowerCase();
            const second = cleanLabel(b.member.name, '').toLocaleLowerCase();
            return first < second ? -1 : first > second ? 1 : 0;
        });

    if (presentPeers.length === 0) {
        lines.push(t('story.party.status.report.peers-unavailable'));
    } else {
        for (const { peer, member } of presentPeers) lines.push(...peerLines(peer, member, t));
    }

    lines.push('', t('story.party.status.report.proxy-note'));
    if (diagnostics.game !== undefined) lines.push('', ...gameLines(diagnostics.game, t));
    if (health !== undefined) lines.push('', t('story.party.status.report.health-heading'), ...healthLines(health));
    if (diagnostics.recentEvents !== undefined) lines.push('', ...eventLines(diagnostics.recentEvents, t));
    return lines.join('\n');
}

const seconds = (ms: number): string => `${(ms / 1000).toFixed(1)}s`;
const orNone = (parts: readonly string[]): string => (parts.length > 0 ? parts.join(', ') : 'none');

/**
 * The link health section (owner 2026-12-02), one fact per line, in the
 * log's own words like the event lines below it: these are numbers for
 * whoever reads the report, and the report tag is what matches it with a
 * teammate's.
 */
export function healthLines(health: ConnectionReportHealth): string[] {
    const lines = [`report tag: ${health.reportTag ?? 'none'}`];
    for (const link of health.links) {
        const session = link.session;
        const ping = session
            ? `ping min ${session.minMs ?? '?'} / median ${session.medianMs ?? '?'} / max ${session.maxMs ?? '?'} ms over ${session.samples}`
            : 'ping not measured';
        const route = link.route === null ? '' : ` · ${link.route}${link.relayProtocol ? ` ${link.relayProtocol}` : ''}`;
        lines.push(`${link.room} ${link.peer}: ${ping}${route}`);
    }
    const rates = health.health.rates.map(rate => `${rate.kind} ${rate.sendPerS}↑ ${rate.recvPerS}↓`);
    lines.push(`messages/s, last 30s: ${orNone(rates)}`);
    const buffers = health.health.buffered.map(
        link => `${link.peer} now ${link.currentBytes ?? '?'} B, max ${link.maxBytes} B`,
    );
    lines.push(`send buffer: ${orNone(buffers)}`);
    const drops = Object.entries(health.health.drops).filter(([, n]) => n > 0).map(([cause, n]) => `${cause} ${n}`);
    lines.push(`link drops: ${orNone(drops)}`);
    const rejoins = Object.entries(health.health.rejoins).filter(([, n]) => n > 0).map(([status, n]) => `${status} ${n}`);
    lines.push(`rejoins: ${orNone(rejoins)}`);
    lines.push(`rejoin history: ${orNone(health.health.rejoinHistory.map(step => `+${seconds(step.t)} ${step.state}`))}`);
    const signaling = health.attempts.map(
        attempt => `#${attempt.ordinal} ${attempt.signalingMs === null ? 'never paired' : `${attempt.signalingMs} ms`}`,
    );
    lines.push(`signaling: ${orNone(signaling)}`);
    const clock = health.turnClock;
    lines.push(
        clock
            ? `turn clock: round ${clock.round}, waiting on ${clock.waitingOn}, ${seconds(clock.waitedMs)} waited`
            : 'turn clock: off a floor',
    );
    const { tripped, active } = health.health.degraded;
    lines.push(`degraded: ${orNone(active)} now, ${orNone(tripped)} this session`);
    return lines;
}

/** How many event-log entries a report carries (owner playtest 2026-10-06). */
export const REPORT_RECENT_EVENTS = 30;

/**
 * The floor's game state (owner playtest 2026-10-06): everything the round
 * lockstep decides a turn with, so a report of a frozen player says WHICH
 * half froze. Ids arrive here already as event-log aliases.
 */
function gameLines(game: FloorRoundDiagnostics | null, t: ConnectionReportTranslate): string[] {
    const yesNo = (value: boolean) =>
        t(value ? 'story.party.status.report.game.yes' : 'story.party.status.report.game.no');
    const none = () => t('story.party.status.report.game.none-value');
    const lines = [t('story.party.status.report.game.heading')];
    if (game === null) return [...lines, t('story.party.status.report.game.none')];
    lines.push(
        t('story.party.status.report.game.floor', { floor: game.floor, round: game.round, seq: game.seq }),
        game.hostId === null
            ? t('story.party.status.report.game.host-none')
            : t('story.party.status.report.game.host', { host: game.hostId }),
        game.desync === null
            ? t('story.party.status.report.game.desync-none')
            : t('story.party.status.report.game.desync', { reason: oneLine(game.desync) }),
    );
    if (game.lastDesync !== null && game.desync === null) {
        lines.push(t('story.party.status.report.game.last-desync', { reason: oneLine(game.lastDesync) }));
    }
    if (game.lastUnstuck) {
        lines.push(t('story.party.status.report.game.last-unstuck', { detail: oneLine(game.lastUnstuck) }));
    }
    lines.push(t('story.party.status.report.game.catching-up', {
        resync: yesNo(game.resyncing),
        recovery: yesNo(game.recovering),
        handover: yesNo(game.handover),
    }));
    const engine = game.engine;
    if (engine === null) {
        lines.push(t('story.party.status.report.game.engine-none'));
    } else {
        lines.push(t('story.party.status.report.game.engine', {
            state: t(`story.party.status.report.game.engine-state.${engine.state}`),
            last: engine.lastProcessedRound,
            active: engine.activeRound ?? none(),
            queued: engine.pendingRounds.length > 0 ? engine.pendingRounds.join(', ') : none(),
        }));
        if (engine.roundGap !== null) {
            lines.push(t('story.party.status.report.game.engine-gap', { reason: oneLine(engine.roundGap) }));
        }
    }
    const turn = game.turn;
    lines.push(t('story.party.status.report.game.turn', {
        gate: t(turn.open ? 'story.party.status.report.game.gate-open' : 'story.party.status.report.game.gate-closed'),
        engaged: yesNo(turn.engaged),
        spent: turn.spent,
        allowance: turn.allowance,
        pending: turn.pendingSpends,
        effects: turn.pendingEffects,
        work: turn.pendingWork,
        waiting: turn.waitingOn.length > 0
            ? turn.waitingOn.join(', ')
            : t('story.party.status.report.game.nobody'),
    }));
    return lines;
}

/** The newest event-log entries, one line each, oldest first. */
function eventLines(events: readonly MpLogEntry[], t: ConnectionReportTranslate): string[] {
    const recent = events.slice(-REPORT_RECENT_EVENTS);
    const heading = t('story.party.status.report.game.events-heading', { count: recent.length });
    if (recent.length === 0) return [heading, t('story.party.status.report.game.events-none')];
    return [heading, ...recent.map(formatEventLine)];
}

/** `+12.3s party recv floorEvent #41 p2 — roundAdvanced`: the log's own facts, untranslated. */
export function formatEventLine(entry: MpLogEntry): string {
    const at = finiteNonNegative(entry.t);
    const parts = [
        at === null ? '+?s' : `+${(at / 1000).toFixed(1)}s`,
        entry.room,
        entry.dir,
        entry.kind,
    ];
    if (entry.seq !== undefined) parts.push(`#${entry.seq}`);
    if (entry.peer !== undefined) parts.push(entry.peer);
    // A folded heartbeat burst (`HeartbeatFolder`).
    if (entry.count !== undefined) parts.push(`×${entry.count} over ${((entry.spanMs ?? 0) / 1000).toFixed(1)}s`);
    const line = parts.join(' ');
    return entry.detail ? `${line} — ${oneLine(entry.detail)}` : line;
}

/** A reason or detail on one line of the report. */
function oneLine(text: string): string {
    return text.replace(/[\p{Cc}\p{Zl}\p{Zp}]/gu, ' ').replace(/\s+/g, ' ').trim();
}
