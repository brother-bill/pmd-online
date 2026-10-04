/**
 * What a party link is actually riding on, reduced from the browser's own
 * `RTCPeerConnection.getStats()` (design doc 49 §3).
 *
 * Sanitized by construction: the reducer copies ENUMS and NUMBERS out of the
 * report and nothing else. It never reads a candidate's `address`, `ip`,
 * `port`, `url`, `relatedAddress` or `usernameFragment`, so the result is
 * safe to paste into a bug report or print from a probe.
 *
 * What the browser will and will not tell us about a DATA channel:
 * - `route`: yes. The selected candidate pair names both candidate types.
 * - ICE round trip: yes, `currentRoundTripTime` on that pair. It comes from
 *   STUN consent checks, below the SCTP layer our messages ride on.
 * - Packet loss and jitter: NO. `packetsLost` and `jitter` are RTP
 *   (audio/video) stats. SCTP retransmits under the hood and reports
 *   nothing. The nearest proxies are the consent checks answered vs sent
 *   (`consentChecks`) and the spread of our own app-level pings
 *   (`pingSpread`). Both are labelled as proxies wherever they are shown.
 */

export type CandidateType = 'host' | 'srflx' | 'prflx' | 'relay';

/**
 * - `direct-lan`: host to host, same network.
 * - `direct-nat`: peer to peer through NAT (STUN-discovered).
 * - `relayed`: through a TURN server. A signed-in player's party room gets
 *   api-time's TURN credentials (doc 52 §2.4, `TurnCredentialsService`), and
 *   ICE picks a relay only for a pair no direct route connects; a guest, or
 *   a deployment with no TURN server, never reads this.
 * - `unknown`: no selected pair yet, or the stats could not be read.
 */
export type IceRoute = 'direct-lan' | 'direct-nat' | 'relayed' | 'unknown';

export interface PeerLinkStats {
    route: IceRoute;
    localCandidate: CandidateType | null;
    remoteCandidate: CandidateType | null;
    /** Transport between the two candidates. */
    protocol: 'udp' | 'tcp' | null;
    /** Transport to the TURN server, for a relayed local candidate only. */
    relayProtocol: 'udp' | 'tcp' | 'tls' | null;
    /** ICE consent-check round trip on the selected pair, in ms. */
    iceRttMs: number | null;
    /** Consent checks sent vs answered. A LOSS PROXY, not packet loss. */
    consentChecks: { sent: number; answered: number } | null;
}

export const UNKNOWN_LINK: PeerLinkStats = {
    route: 'unknown',
    localCandidate: null,
    remoteCandidate: null,
    protocol: null,
    relayProtocol: null,
    iceRttMs: null,
    consentChecks: null,
};

/** The slice of an `RTCStats` entry this reducer reads. Everything is optional. */
interface StatsEntry {
    id?: unknown;
    type?: unknown;
    selectedCandidatePairId?: unknown;
    selected?: unknown;
    nominated?: unknown;
    state?: unknown;
    localCandidateId?: unknown;
    remoteCandidateId?: unknown;
    candidateType?: unknown;
    protocol?: unknown;
    relayProtocol?: unknown;
    currentRoundTripTime?: unknown;
    requestsSent?: unknown;
    responsesReceived?: unknown;
}

export const CANDIDATE_TYPES: readonly CandidateType[] = ['host', 'srflx', 'prflx', 'relay'];

/**
 * A remote candidate the peer sent and we applied, by type. An mDNS host
 * (a `.local` name in place of the address) is `mdns` and never also
 * `host`: it is the host candidate a browser hides its address behind,
 * and whether the other side could resolve it is the question.
 */
export type AppliedCandidateType = 'host' | 'mdns' | 'srflx' | 'prflx' | 'relay';

export const APPLIED_CANDIDATE_TYPES: readonly AppliedCandidateType[] = ['host', 'mdns', 'srflx', 'prflx', 'relay'];

export const asCandidateType = (value: unknown): CandidateType | null =>
    typeof value === 'string' && (CANDIDATE_TYPES as readonly string[]).includes(value)
        ? (value as CandidateType)
        : null;

const oneOf = <T extends string>(value: unknown, allowed: readonly T[]): T | null =>
    typeof value === 'string' && (allowed as readonly string[]).includes(value) ? (value as T) : null;

const finite = (value: unknown): number | null =>
    typeof value === 'number' && Number.isFinite(value) ? value : null;

/**
 * Reduce one peer connection's stats report. It accepts the report itself
 * (any object with `values()`) or a plain array of entries, so a spec can
 * hand-write one without a browser.
 */
export function summarizeLinkStats(
    report: { values(): Iterable<unknown> } | readonly unknown[],
): PeerLinkStats {
    const entries = [...(Array.isArray(report) ? report : (report as { values(): Iterable<unknown> }).values())]
        .filter((entry): entry is StatsEntry => typeof entry === 'object' && entry !== null);
    const byId = new Map<unknown, StatsEntry>(entries.map(entry => [entry.id, entry]));

    // Chromium and Safari name the pair on the transport. Firefox has no
    // transport entry and flags the pair `selected`. Failing both, take a
    // nominated pair that succeeded, which is what ICE ended up using.
    const transport = entries.find(e => e.type === 'transport' && e.selectedCandidatePairId);
    const pair =
        (transport ? byId.get(transport.selectedCandidatePairId) : undefined) ??
        entries.find(e => e.type === 'candidate-pair' && e.selected === true) ??
        entries.find(e => e.type === 'candidate-pair' && e.nominated === true && e.state === 'succeeded');
    if (!pair) return UNKNOWN_LINK;

    const local = byId.get(pair.localCandidateId);
    const remote = byId.get(pair.remoteCandidateId);
    const localCandidate = asCandidateType(local?.candidateType);
    const remoteCandidate = asCandidateType(remote?.candidateType);
    const rtt = finite(pair.currentRoundTripTime);
    const sent = finite(pair.requestsSent);
    const answered = finite(pair.responsesReceived);
    return {
        route: routeOf(localCandidate, remoteCandidate),
        localCandidate,
        remoteCandidate,
        protocol: oneOf(local?.protocol, ['udp', 'tcp'] as const),
        relayProtocol:
            localCandidate === 'relay' ? oneOf(local?.relayProtocol, ['udp', 'tcp', 'tls'] as const) : null,
        iceRttMs: rtt === null ? null : Math.round(rtt * 1000),
        consentChecks: sent === null || answered === null ? null : { sent, answered },
    };
}

function routeOf(local: CandidateType | null, remote: CandidateType | null): IceRoute {
    if (local === null || remote === null) return 'unknown';
    if (local === 'relay' || remote === 'relay') return 'relayed';
    if (local === 'host' && remote === 'host') return 'direct-lan';
    return 'direct-nat';
}

export interface PingSpread {
    samples: number;
    /** Median of the kept app-level round trips. */
    medianMs: number | null;
    /**
     * Mean absolute change between consecutive round trips, the RFC 3550
     * idea applied to our pings. A JITTER PROXY: it includes both clocks'
     * timer slop, and it is a round trip, not one way.
     */
    jitterMs: number | null;
}

/** Summarize the app-level ping samples kept for one peer, oldest first. */
export function pingSpread(samples: readonly number[]): PingSpread {
    if (samples.length === 0) return { samples: 0, medianMs: null, jitterMs: null };
    const sorted = [...samples].sort((a, b) => a - b);
    const mid = Math.floor(sorted.length / 2);
    const medianMs =
        sorted.length % 2 === 1 ? sorted[mid] : Math.round((sorted[mid - 1] + sorted[mid]) / 2);
    let jitterMs: number | null = null;
    if (samples.length >= 2) {
        let total = 0;
        for (let i = 1; i < samples.length; i++) total += Math.abs(samples[i] - samples[i - 1]);
        jitterMs = Math.round(total / (samples.length - 1));
    }
    return { samples: samples.length, medianMs, jitterMs };
}

export type RelaySocketState = 'connecting' | 'open' | 'closing' | 'closed';

const SOCKET_STATES: readonly RelaySocketState[] = ['connecting', 'open', 'closing', 'closed'];

/** WebSocket `readyState` (0-3) as a word; anything else reads as closed. */
export function relaySocketState(readyState: unknown): RelaySocketState {
    return typeof readyState === 'number' ? (SOCKET_STATES[readyState] ?? 'closed') : 'closed';
}

/**
 * Relay sockets by state, as `open:2 connecting:1 closed:0` — counts only,
 * never a URL (doc 49 §3). A closing socket counts as closed.
 */
export function relaySocketCounts(sockets: Record<string, { readyState: number } | undefined> | null): string {
    const counts = { open: 0, connecting: 0, closed: 0 };
    for (const socket of Object.values(sockets ?? {})) {
        const state = relaySocketState(socket?.readyState);
        counts[state === 'closing' ? 'closed' : state] += 1;
    }
    return `open:${counts.open} connecting:${counts.connecting} closed:${counts.closed}`;
}

export interface PeerDiagnostics extends PeerLinkStats {
    /** Trystero's per-session random id, not a network identifier. */
    peerId: string;
    pingRttMs: number | null;
    pingSpread: PingSpread;
    /**
     * Our `joinRoom` to this peer's data channel opening. It is the
     * time-to-connect only for peers already in the room when we joined.
     * For a later arrival it is simply how long we had waited.
     */
    connectedAfterJoinMs: number | null;
}

export interface PartyConnectionDiagnostics {
    /** Local view only; never included in exportable attempt snapshots. */
    roomId?: string | null;
    attempts?: JoinAttemptDiagnostics[];
    measuredAt: string;
    /** `create`: we opened the room, so there was nobody to connect to. */
    joinedBy: 'create' | 'join' | null;
    /** Our `joinRoom` to the FIRST peer's channel. The headline join time. */
    firstPeerAfterJoinMs: number | null;
    relays: { url: string; state: RelaySocketState }[];
    peers: PeerDiagnostics[];
}

/** Exportable diagnostics: deliberately no room id, peer id or relay URL. */
export interface ObservedConnectionDiagnostics {
    pc: string;
    peer?: string;
    pairing: boolean;
    measuredAt: number;
    signalling: RTCSignalingState | 'unavailable';
    gathering: RTCIceGatheringState;
    ice: RTCIceConnectionState;
    connection: RTCPeerConnectionState;
    transitions: { at: number; kind: 'signalling' | 'gathering' | 'ice' | 'connection'; state: string }[];
    local: Record<CandidateType, number>;
    /** What the checks saw (`getStats`); only meaningful once `stats` is `available`. */
    remote: Record<CandidateType, number>;
    /**
     * Every remote candidate `addIceCandidate` accepted, counted as it was
     * applied. Unlike `remote` it needs no stats read, so a peer whose
     * candidates arrived but never paired still shows them.
     */
    remoteApplied: Record<AppliedCandidateType, number>;
    stats: 'not-requested' | 'pending' | 'available' | 'unavailable';
    link: PeerLinkStats;
}

export type JoinFailureCategory = 'password' | 'pairing' | 'join-error' | 'unavailable';

export function joinFailureCategory(error: unknown): JoinFailureCategory {
    if (typeof error !== 'string') return 'join-error';
    if (error.startsWith('incorrect room password')) return 'password';
    if (error.startsWith('could not connect to peer ')) return 'pairing';
    return 'join-error';
}

export interface JoinAttemptDiagnostics {
    ordinal: number;
    startedAt: number;
    endedAt: number | null;
    measuredAt: number;
    intent: 'create' | 'join';
    sockets: RelaySocketState[] | null;
    turn: 'ok' | 'unconfigured' | 'signed-out' | 'timeout' | 'error' | null;
    connectedPeers: number;
    failure: JoinFailureCategory | null;
    observerAvailable: boolean;
    connections: ObservedConnectionDiagnostics[];
}
