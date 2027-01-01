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

import type { EngineRoundDiagnostics } from '../../../shared/types/engine-round-diagnostics';
import type { MpLogEntry } from '../../../shared/lib/net/mp-event-log';
import type { JoinError } from './room-transport';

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

/**
 * How a relay candidate reached the TURN server, from the browser's own
 * `RTCIceCandidate.relayProtocol` (not in every browser, nor in TypeScript's
 * DOM types yet); null when it does not say.
 */
export function candidateRelayProtocol(candidate: unknown): 'udp' | 'tcp' | 'tls' | null {
    if (typeof candidate !== 'object' || candidate === null) return null;
    const protocol = (candidate as { relayProtocol?: unknown }).relayProtocol;
    return protocol === 'udp' || protocol === 'tcp' || protocol === 'tls' ? protocol : null;
}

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

/** Whose events the relays brought back for a room, the most telling first (`signaling-delivery.ts`). */
export type SignalingHeard = 'peer' | 'own' | 'none';

/** One relay in an attempt, by its 1-based position in `PARTY_SIGNALING_RELAYS`. */
export interface RelaySignaling {
    relay: number;
    state: RelaySocketState;
    /** Our announcement for this room went out on it. */
    announced: boolean;
    /** It delivered an event for this room, our own included. */
    delivered: boolean;
    /** It answered one of our events with a refusal (`OK false`). */
    refused: boolean;
}

/** What an attempt's signaling came to so far. */
export interface SignalingFacts {
    relays: RelaySignaling[];
    heard: SignalingHeard;
    /** False when an open socket's messages could not be listened to: silence then proves nothing. */
    observed: boolean;
}

export interface PeerDiagnostics extends PeerLinkStats {
    /** Trystero's per-session random id, not a network identifier. */
    peerId: string;
    /** The game ping: the probe channel's round trip where it answers, else `queuedPingRttMs`. */
    pingRttMs: number | null;
    /**
     * The same ping through Trystero's ordered channel, behind whatever the
     * game queued there. Its gap to `pingRttMs` is that queue.
     */
    queuedPingRttMs?: number | null;
    /** Which path `pingRttMs` came over: the probe channel, or the game's channel. */
    pingPath?: 'probe' | 'channel' | null;
    pingSpread: PingSpread;
    /**
     * This peer's time to connect: from its pairing start (or our
     * `joinRoom`, if that came later) to its data channel opening. Measured
     * from our join alone it was how long we had WAITED for a later arrival
     * — the owner's report read 541901 ms for a link that took 5.7 s
     * (playtest 2026-10-06) — so the pairing start is taken when the event
     * log observed this peer's connection.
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
    /**
     * The FIRST peer's time to connect: its pairing start (or our join,
     * whichever came later) to its channel opening. The headline join time.
     */
    firstPeerAfterJoinMs: number | null;
    relays: { url: string; state: RelaySocketState }[];
    peers: PeerDiagnostics[];
    /** The floor's game state when this was measured; absent off a floor. */
    game?: FloorRoundDiagnostics | null;
    /** The newest multiplayer event-log entries, oldest first (aliases, no ids). */
    recentEvents?: MpLogEntry[];
}

/**
 * The game half of a co-op report (owner playtest 2026-10-06), from
 * `FloorSyncService.roundDiagnostics`. The owner's report carried only
 * transport facts while the fault was game state, so this is everything the
 * round lockstep decides a turn with. `hostId` is a raw peer id here; the
 * report prints it as an event-log alias.
 */
export interface FloorRoundDiagnostics {
    floor: number;
    hostId: string | null;
    hosting: boolean;
    seq: number;
    /** FloorSync's round: the last `roundAdvanced` applied. */
    round: number;
    /** The turn engine's ledger, when a scene has one wired. */
    engine: EngineRoundDiagnostics | null;
    /** Why the floor is desynced now, or null. */
    desync: string | null;
    /** The last desync's reason this floor, kept after a resync healed it. */
    lastDesync: string | null;
    /**
     * What the last Unstuck on this floor found and did (co-op ticket
     * 2026-10-06), id-free: rounds, gate, buffer, engine state, outcome.
     */
    lastUnstuck: string | null;
    resyncing: boolean;
    recovering: boolean;
    handover: boolean;
    turn: {
        /** `myTurn`: may the engine take our next action? */
        open: boolean;
        engaged: boolean;
        spent: number;
        allowance: number;
        /** Our actions on the wire that the host has not ordered yet. */
        pendingSpends: number;
        catchingUp: boolean;
        /** Scene effects (world ticks, replays) the event stream waits on. */
        pendingEffects: number;
        /** Ordered work queued behind them. */
        pendingWork: number;
        /** Peer ids the round is waiting on (printed as aliases). */
        waitingOn: string[];
    };
}

/** Exportable diagnostics: deliberately no room id, peer id or relay URL. */
export interface ObservedConnectionDiagnostics {
    pc: string;
    peer?: string;
    pairing: boolean;
    /**
     * When pairing began: the far side's description applied, or the first
     * ICE/connection state change — not the connection's creation, which
     * for a pooled offer is our own join, minutes before anybody answers.
     */
    pairingStartedAt?: number;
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
    /**
     * Each remote offer or answer applied, newest last (at most four: an ICE
     * restart adds one), with whether the tab was hidden then. Times only,
     * never the description.
     */
    signalMarks?: { at: number; remote: 'offer' | 'answer'; hidden: boolean }[];
}

/**
 * A peer's time to connect (`PeerDiagnostics.connectedAfterJoinMs`): its
 * channel opening, measured from whichever came LATER, our join or the
 * moment pairing with it began. A peer already in the room pairs as we
 * join; a later arrival begins pairing when it arrives, and measuring it
 * from our join reported the wait for it instead (owner playtest
 * 2026-10-06: 541901 ms for a 5.7 s link). Without a pairing start (no
 * observer, a fake transport) it falls back to our join.
 */
export function connectTimeMs(connectedAt: number, joinedAt: number, pairingStartedAt: number | null): number {
    return Math.max(0, connectedAt - Math.max(joinedAt, pairingStartedAt ?? joinedAt));
}

/**
 * The last two are the event log's own, for what Trystero reports as nothing
 * at all: `no-peer` (`BALANCE.partyJoinNoPeerMs`), a join that reached a relay
 * and found nobody, and `no-signaling` (`BALANCE.partyNoSignalingMs`), a room
 * for which no relay delivered any event, not even our own announcement
 * (`signaling-delivery.ts`).
 */
export type JoinFailureCategory = 'password' | 'pairing' | 'join-error' | 'unavailable' | 'no-peer' | 'no-signaling';

/**
 * The failures an attempt's diagnostics RECORD, in the contract's own words
 * (`BUG_REPORT_JOIN_FAILURES`). `no-peer` and `no-signaling` are not among
 * them: the room is still open and may yet connect. The attempt's
 * `signaling` says what the relays did.
 */
export type RecordedJoinFailure = Exclude<JoinFailureCategory, 'no-peer' | 'no-signaling'>;

/** A duration as a telemetry tag: coarse enough to search on, too coarse to fingerprint anybody. */
export type DurationBucket = '<1s' | '1-3s' | '3-10s' | '10-30s' | '>30s';

/** Each bucket holds its lower edge: 1000 ms is `1-3s`, 30 000 ms is `>30s`. */
export function durationBucket(ms: number): DurationBucket {
    if (ms < 1_000) return '<1s';
    if (ms < 3_000) return '1-3s';
    if (ms < 10_000) return '3-10s';
    if (ms < 30_000) return '10-30s';
    return '>30s';
}

/**
 * Why a connected link went away, read off its observed connection:
 *  - `graceful`: it was still connected (or went connected→closed) when the
 *    peer left — a `leave` message, a closed tab;
 *  - `ice-disconnected`: ICE lost the far side and never got it back
 *    (Trystero closes a link 5 s into `disconnected`);
 *  - `ice-failed`: ICE or the connection reached `failed`;
 *  - `unbound`: Trystero listed no connection for the peer when it joined,
 *    so there was nothing to read. It was `unknown` until 2026-12-02, which
 *    also covered a connection the log had stopped watching (a Trystero
 *    shared peer carried over a leave and rejoin of the same code, whose
 *    observer ended with the attempt before it). That one is now watched
 *    from its join (`MpEventLogService.bindPeerConnection`) and classified
 *    like any other;
 *  - `stalled`: WE let it go, because its data channel stopped draining
 *    and nothing sent to it got through (`PartySessionService.peerSendFailed`,
 *    PMD-ONLINE-1K), or because nothing came from it any more
 *    (`letSilentPeerGo`; the log says `link-silent` before the drop). Never
 *    read off the transitions: the event log is told.
 */
export type LinkDropCause = 'graceful' | 'ice-disconnected' | 'ice-failed' | 'unbound' | 'stalled';

/**
 * Classify a drop by the connection's transitions since it last connected:
 * a `failed` among them wins over a `disconnected`. Signalling and gathering
 * transitions are not about the link and are skipped.
 */
export function linkDropCause(
    connection: Pick<ObservedConnectionDiagnostics, 'transitions'> | undefined,
): Exclude<LinkDropCause, 'stalled'> {
    if (!connection) return 'unbound';
    const since: string[] = [];
    for (const { kind, state } of connection.transitions) {
        if (kind !== 'ice' && kind !== 'connection') continue;
        if (state === 'connected' || state === 'completed') since.length = 0;
        else since.push(state);
    }
    if (since.includes('failed')) return 'ice-failed';
    if (since.includes('disconnected')) return 'ice-disconnected';
    return 'graceful';
}

/** A join error's code (`room-transport.ts`) as the category reports carry. */
export function joinFailureCategory(code: JoinError['code']): RecordedJoinFailure {
    if (code === 'decrypt-failed') return 'password';
    if (code === 'peer-connect-failed') return 'pairing';
    return 'join-error';
}

export interface JoinAttemptDiagnostics {
    ordinal: number;
    startedAt: number;
    endedAt: number | null;
    measuredAt: number;
    intent: 'create' | 'join';
    sockets: RelaySocketState[] | null;
    /** What each relay did for this room; null when the sockets could not be read. */
    signaling?: SignalingFacts | null;
    turn: 'ok' | 'unconfigured' | 'signed-out' | 'consent-required' | 'banned' | 'timeout' | 'error' | null;
    connectedPeers: number;
    failure: RecordedJoinFailure | null;
    observerAvailable: boolean;
    connections: ObservedConnectionDiagnostics[];
}
