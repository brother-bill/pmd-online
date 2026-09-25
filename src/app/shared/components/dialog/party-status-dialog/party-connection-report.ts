import type {
    PartyConnectionDiagnostics,
    PeerDiagnostics,
    RelaySocketState,
} from '../../../lib/multiplayer/connection-diagnostics';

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
    return lines.join('\n');
}
