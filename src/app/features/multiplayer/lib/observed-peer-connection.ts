/**
 * Every party peer connection, watched from the inside (doc 52 §4).
 *
 * Trystero builds its `RTCPeerConnection`s itself, and `room.getPeers()`
 * lists only the ones that CONNECTED. A pairing that fails is never visible
 * there, and that is the case these diagnostics exist for. So `joinRoom` is
 * handed a thin subclass as its `rtcPolyfill` (a documented Trystero option,
 * read by its `peer.ts` as `new (rtcPolyfill ?? RTCPeerConnection)(config)`),
 * and the subclass attaches listeners and forwards everything else to the
 * real class. `window.RTCPeerConnection` is never touched.
 *
 * What it reports, as `PeerConnectionReport`s:
 *
 *  - `ice-gather`: the local candidates by type when gathering completes,
 *    as `host:2 srflx:1 relay:2`. Counted from each `icecandidate` event's
 *    `type`, which is `host` for an mDNS host too;
 *  - `ice-state` / `pc-state`: every `iceconnectionstatechange` /
 *    `connectionstatechange`, as `checking→failed`;
 *  - `ice-remote`: the remote candidates by type the checks saw (`getStats`
 *    `remote-candidate`), on `failed` and once after `connected`;
 *  - (snapshot only) `remoteApplied`: every remote candidate
 *    `addIceCandidate` accepted, by the type its candidate line declares,
 *    with an mDNS (`.local`) host counted as `mdns`. The stats above list
 *    only the candidates the checks got to, so a Safari peer whose mDNS
 *    hosts arrived but could not be resolved read as "sent nothing" there;
 *  - `ice-route`: the selected pair's route and relay protocol, once after
 *    `connected` (`summarizeLinkStats`, the diagnostics dialog's reducer).
 *
 * Trystero keeps a pool of 20 pre-built offers, each its own connection that
 * gathers and then usually waits, unanswered, until it expires. Reporting
 * those would bury a join under twenty identical `ice-gather` entries. So a
 * connection says nothing until it starts PAIRING (a remote description is
 * applied, i.e. the offer was answered, or its ICE or connection state
 * leaves `new`), and its gather entry, if gathering finished first, is
 * reported at that moment. Every connection's local types still reach
 * `gathered`, which is what the summary's "types gathered" reads: a pool
 * that produced no relay candidate is the answer to "did TURN work?" even
 * when nobody answered an offer.
 *
 * Privacy (doc 49 §3): only enums and counts leave this file. A local
 * candidate's `type` and a stats entry's `type`/`candidateType` are the only
 * fields read, never `address`, `port`, `url` or `usernameFragment`. A
 * remote candidate's line is read for two facts, its `typ` token and whether
 * its address ends in `.local` (`appliedCandidateType`), and is never kept.
 */

import {
    CANDIDATE_TYPES,
    UNKNOWN_LINK,
    type AppliedCandidateType,
    type ObservedConnectionDiagnostics,
    asCandidateType,
    candidateRelayProtocol,
    summarizeLinkStats,
    type CandidateType,
    type IceRoute,
    type PeerLinkStats,
} from './connection-diagnostics';

import { BALANCE } from '../../../shared/config/balance.config';

export type CandidateCounts = Record<CandidateType, number>;

export type PeerConnectionReportKind = 'ice-gather' | 'ice-state' | 'pc-state' | 'ice-remote' | 'ice-route' | 'ice-restart';

export interface PeerConnectionReport {
    kind: PeerConnectionReportKind;
    /** Enums and counts only (see the file header). */
    detail: string;
    /** `ice-route` only: the route, for the summary. */
    route?: IceRoute;
    /** `ice-route` only: how a relayed link reaches its TURN server. */
    relayProtocol?: PeerLinkStats['relayProtocol'];
}

export interface PeerConnectionSink {
    scope?(): object | null;
    observing?(pc: RTCPeerConnection): boolean;
    watch?(pc: RTCPeerConnection, snapshot: ObservedConnectionDiagnostics, detach: () => void): void;
    changed?(pc: RTCPeerConnection, snapshot: ObservedConnectionDiagnostics): void;
    /** Every connection's local candidates once gathering completes, paired or pooled. */
    gathered(counts: CandidateCounts): void;
    /** One entry for a connection that has started pairing. */
    report(pc: RTCPeerConnection, report: PeerConnectionReport): void;
}

export const emptyCandidateCounts = (): CandidateCounts => ({ host: 0, srflx: 0, prflx: 0, relay: 0 });

export type AppliedCandidateCounts = Record<AppliedCandidateType, number>;

export const emptyAppliedCounts = (): AppliedCandidateCounts => ({ host: 0, mdns: 0, srflx: 0, prflx: 0, relay: 0 });

/**
 * The type of a remote candidate as `addIceCandidate` is handed it: the token
 * after `typ` in its line, and `mdns` for a host whose address (the fifth
 * field) is a `.local` name. Null for an end-of-candidates marker or a line
 * that names no known type. Nothing else in the line is looked at, and the
 * line itself goes no further than this function.
 */
export function appliedCandidateType(candidate: RTCIceCandidateInit | null | undefined): AppliedCandidateType | null {
    const line = candidate?.candidate;
    if (typeof line !== 'string') return null;
    const fields = line.trim().split(/\s+/);
    const typ = fields.indexOf('typ');
    const type = typ >= 0 ? asCandidateType(fields[typ + 1]) : null;
    if (type === 'host' && fields[4]?.toLowerCase().endsWith('.local')) return 'mdns';
    return type;
}

/**
 * `host:2 srflx:1 relay:2`. Host, srflx and relay are always written, so a
 * missing relay reads as `relay:0`; prflx (only ever remote, learned from a
 * check) only when there is one.
 */
export function formatCandidateCounts(counts: CandidateCounts): string {
    return CANDIDATE_TYPES.filter(type => type !== 'prflx' || counts.prflx > 0)
        .map(type => `${type}:${counts[type]}`)
        .join(' ');
}

/** Candidates of one side in a stats report, by type. Reads `type` and `candidateType` only. */
export function countStatsCandidates(
    report: { values(): Iterable<unknown> } | readonly unknown[],
    side: 'local-candidate' | 'remote-candidate',
): CandidateCounts {
    const counts = emptyCandidateCounts();
    const entries = Array.isArray(report) ? report : (report as { values(): Iterable<unknown> }).values();
    for (const entry of entries) {
        if (typeof entry !== 'object' || entry === null) continue;
        const { type, candidateType } = entry as { type?: unknown; candidateType?: unknown };
        const kind = type === side ? asCandidateType(candidateType) : null;
        if (kind) counts[kind] += 1;
    }
    return counts;
}

/**
 * `relayed tcp relay↔srflx` / `direct-nat srflx↔host`: the route, how we
 * reach the TURN server when relayed, and the selected pair's two candidate
 * types, ours first (ticket 5337 follow-up: "TURN over TCP on one side,
 * server-reflexive UDP on the other" had to be read off two reports).
 */
export function formatRoute(link: PeerLinkStats): string {
    const route = link.relayProtocol ? `${link.route} ${link.relayProtocol}` : link.route;
    if (link.localCandidate === null || link.remoteCandidate === null) return route;
    return `${route} ${link.localCandidate}↔${link.remoteCandidate}`;
}

export type RelayProtocolCounts = Record<'udp' | 'tcp' | 'tls', number>;

/**
 * ` (udp:1 tcp:1)`: how each gathered relay candidate reached the TURN
 * server, from the browser's own `relayProtocol`. Empty when no relay
 * candidate said, so a browser without the field reads as before.
 */
export function formatRelayProtocols(counts: RelayProtocolCounts): string {
    const known = (['udp', 'tcp', 'tls'] as const).filter(protocol => counts[protocol] > 0);
    return known.length ? ` (${known.map(protocol => `${protocol}:${counts[protocol]}`).join(' ')})` : '';
}

/**
 * `base` with every instance watched into `sink`. Everything else about the
 * class (its statics, its prototype, the configuration it is built with) is
 * `base`'s own.
 */
/**
 * What a peer's data channel still holds unsent, in bytes: the queue every
 * later message to that peer waits behind (launch-day reports 2026-12-02,
 * a 44 ms ICE round trip under a 385 ms game ping). Null when it cannot be
 * read: a connection this file did not build, or no open channel yet.
 */
export function sendBacklogBytes(connection: unknown): number | null {
    if (typeof connection !== 'object' || connection === null) return null;
    const read = (connection as { sendBacklog?: unknown }).sendBacklog;
    if (typeof read !== 'function') return null;
    const bytes: unknown = read.call(connection);
    return typeof bytes === 'number' && Number.isFinite(bytes) ? bytes : null;
}

export function observePeerConnections(
    base: typeof RTCPeerConnection,
    sink: PeerConnectionSink,
): typeof RTCPeerConnection {
    return class ObservedPeerConnection extends base {
        private observedScope: object | null | undefined;
        private observer: ConnectionWatch | undefined;
        private remoteDescriptionSet = false;
        /** The data channel Trystero opened on this connection (see `sendBacklogBytes`). */
        private sendChannel: RTCDataChannel | undefined;

        constructor(configuration?: RTCConfiguration) {
            super(configuration);
            this.attachObserver();
            // The answering side's channel arrives this way; Trystero sets
            // `ondatachannel`, which a listener does not displace.
            this.addEventListener('datachannel', event => {
                this.sendChannel = (event as RTCDataChannelEvent).channel;
            });
        }

        // The offering side's channel: Trystero opens exactly one ("data").
        // A negotiated channel is ours (`peer-link-upkeep.ts`), not the one Trystero's queue is on.
        override createDataChannel(label: string, init?: RTCDataChannelInit): RTCDataChannel {
            const channel = super.createDataChannel(label, init);
            if (!init?.negotiated) this.sendChannel = channel;
            return channel;
        }

        /** Bytes queued on this connection's channel and not yet sent (`sendBacklogBytes`). */
        sendBacklog(): number | null {
            const channel = this.sendChannel;
            return channel && channel.readyState === 'open' ? channel.bufferedAmount : null;
        }

        // A pooled offer can be checked out by a later room. Adopt it only
        // when Trystero applies that room's remote description, not on close.
        override setRemoteDescription(description: RTCSessionDescriptionInit): Promise<void> {
            if (!this.remoteDescriptionSet && (this.observedScope !== sink.scope?.() || sink.observing?.(this) === false)) {
                this.attachObserver();
            }
            this.remoteDescriptionSet = true;
            const applied = super.setRemoteDescription(description);
            // Answered is pairing, even if ICE never leaves `new` after it.
            const observer = this.observer;
            const type = description?.type;
            applied.then(() => observer?.remoteDescriptionApplied(type), () => undefined);
            return applied;
        }

        // Trystero passes only the candidate. Read its type now, so the line
        // itself is never held while the browser applies it.
        override addIceCandidate(candidate?: RTCIceCandidateInit | null): Promise<void> {
            const type = appliedCandidateType(candidate);
            const applied = super.addIceCandidate(candidate);
            const observer = this.observer;
            if (type) applied.then(() => observer?.remoteCandidateApplied(type), () => undefined);
            return applied;
        }

        private attachObserver(): void {
            this.observer?.detach();
            this.observer = undefined;
            this.observedScope = sink.scope?.();
            if (sink.scope && !this.observedScope) return;
            this.observer = watchPeerConnection(this, sink);
        }
    };
}

interface ConnectionWatch {
    detach(): void;
    remoteDescriptionApplied(type: RTCSdpType | undefined): void;
    remoteCandidateApplied(type: AppliedCandidateType): void;
}

function watchPeerConnection(pc: RTCPeerConnection, sink: PeerConnectionSink): ConnectionWatch {
    let active = true;
    let statsRevision = 0;
    const timers = new Set<ReturnType<typeof setTimeout>>();
    const listeners: (() => void)[] = [];
    const detach = (): void => {
        active = false;
        for (const timer of timers) clearTimeout(timer);
        timers.clear();
        for (const remove of listeners) remove();
        listeners.length = 0;
    };
    const listen = (kind: string, handler: EventListener): void => {
        pc.addEventListener(kind, handler);
        listeners.push(() => pc.removeEventListener(kind, handler));
    };
    const snapshot: ObservedConnectionDiagnostics = {
        pc: '', pairing: false, measuredAt: Date.now(),
        signalling: pc.signalingState ?? 'unavailable', gathering: pc.iceGatheringState,
        ice: pc.iceConnectionState, connection: pc.connectionState,
        transitions: [], local: emptyCandidateCounts(), remote: emptyCandidateCounts(), remoteApplied: emptyAppliedCounts(),
        stats: typeof pc.getStats === 'function' ? 'not-requested' : 'unavailable', link: { ...UNKNOWN_LINK },
    };
    const changed = (): void => {
        if (!active) return;
        snapshot.measuredAt = Date.now();
        snapshot.local = { ...local };
        sink.changed?.(pc, snapshot);
    };
    const transition = (kind: 'signalling' | 'gathering' | 'ice' | 'connection', state: string): void => {
        snapshot.transitions.push({ at: Date.now(), kind, state });
        snapshot.transitions = snapshot.transitions.slice(-BALANCE.mpDiagnosticTransitionCap);
        changed();
    };
    let local = emptyCandidateCounts();
    let relayProtocols: RelayProtocolCounts = { udp: 0, tcp: 0, tls: 0 };
    /**
     * When the far side's offer or answer was applied here, and whether this
     * tab was hidden then (ticket 5337 follow-up, timing marks). The socket
     * side of the same exchange is `signaling-clock.ts`.
     */
    const markSignal = (type: RTCSdpType | undefined): void => {
        if (type !== 'offer' && type !== 'answer') return;
        const hidden = typeof document !== 'undefined' && document.visibilityState === 'hidden';
        snapshot.signalMarks = [...(snapshot.signalMarks ?? []), { at: Date.now(), remote: type, hidden }].slice(-4);
    };
    let iceState = pc.iceConnectionState;
    let pcState = pc.connectionState;
    let pairing = false;
    /** A gather that finished before pairing started, reported when it does. */
    let heldGather: string | null = null;
    let readConnected = false;

    const report = (kind: PeerConnectionReportKind, detail: string, link?: PeerLinkStats): void =>
        { if (active) sink.report(pc, link ? { kind, detail, route: link.route, relayProtocol: link.relayProtocol } : { kind, detail }); };

    const startPairing = (): void => {
        if (pairing) return;
        pairing = true;
        snapshot.pairing = true;
        snapshot.pairingStartedAt = Date.now();
        if (heldGather !== null) report('ice-gather', heldGather);
        heldGather = null;
    };

    const readStats = async (withRoute: boolean): Promise<void> => {
        snapshot.stats = 'pending';
        changed();
        let stats: RTCStatsReport;
        const revision = ++statsRevision;
        const timer = setTimeout(() => {
            timers.delete(timer);
            if (!active || revision !== statsRevision) return;
            statsRevision += 1;
            snapshot.stats = 'unavailable';
            changed();
        }, BALANCE.mpDiagnosticStatsTimeoutMs);
        timers.add(timer);
        try {
            stats = await pc.getStats();
        } catch {
            // A connection closing under us: say so rather than nothing.
            if (!active || revision !== statsRevision) return;
            snapshot.stats = 'unavailable';
            changed();
            report('ice-remote', 'unreadable');
            return;
        } finally {
            clearTimeout(timer);
            timers.delete(timer);
        }
        if (!active || revision !== statsRevision) return;
        snapshot.stats = 'available';
        snapshot.remote = countStatsCandidates(stats, 'remote-candidate');
        const localStats = countStatsCandidates(stats, 'local-candidate');
        if (Object.values(localStats).some(count => count > 0)) local = localStats;
        snapshot.link = summarizeLinkStats(stats);
        changed();
        report('ice-remote', formatCandidateCounts(countStatsCandidates(stats, 'remote-candidate')));
        if (!withRoute) return;
        const link = summarizeLinkStats(stats);
        report('ice-route', formatRoute(link), link);
    };

    listen('icecandidate', event => {
        const candidate = (event as RTCPeerConnectionIceEvent).candidate;
        const type = asCandidateType(candidate?.type);
        if (type) local[type] += 1;
        const protocol = candidateRelayProtocol(candidate);
        if (type === 'relay' && protocol) relayProtocols[protocol] += 1;
        changed();
    });

    listen('icegatheringstatechange', () => {
        if (pc.iceGatheringState === 'gathering') {
            local = emptyCandidateCounts();
            relayProtocols = { udp: 0, tcp: 0, tls: 0 };
        }
        snapshot.gathering = pc.iceGatheringState;
        transition('gathering', snapshot.gathering);
        // An ICE restart gathers afresh; its entry counts only its own candidates.
        if (pc.iceGatheringState !== 'complete') return;
        sink.gathered({ ...local });
        const detail = formatCandidateCounts(local) + formatRelayProtocols(relayProtocols);
        if (pairing) report('ice-gather', detail);
        else heldGather = detail;
    });

    listen('iceconnectionstatechange', () => {
        const next = pc.iceConnectionState;
        if (next === iceState) return;
        const prev = iceState;
        iceState = next;
        if (next !== 'closed') startPairing();
        snapshot.ice = next;
        transition('ice', next);
        if (!pairing) return;
        report('ice-state', `${prev}→${next}`);
        if (next === 'failed') {
            void readStats(false);
        } else if ((next === 'connected' || next === 'completed') && !readConnected) {
            readConnected = true;
            void readStats(true);
        }
    });

    listen('connectionstatechange', () => {
        const next = pc.connectionState;
        if (next === pcState) return;
        const prev = pcState;
        pcState = next;
        if (next !== 'closed') startPairing();
        snapshot.connection = next;
        transition('connection', next);
        if (!pairing) return;
        if (next === 'failed') void readStats(false);
        report('pc-state', `${prev}→${next}`);
    });
    listen('signalingstatechange', () => {
        snapshot.signalling = pc.signalingState ?? 'unavailable';
        transition('signalling', snapshot.signalling);
    });
    sink.watch?.(pc, snapshot, detach);
    return {
        detach,
        remoteDescriptionApplied: type => {
            if (!active) return;
            markSignal(type);
            if (!pairing) startPairing();
            changed();
        },
        remoteCandidateApplied: type => {
            if (!active) return;
            snapshot.remoteApplied = { ...snapshot.remoteApplied, [type]: snapshot.remoteApplied[type] + 1 };
            changed();
        },
    };
}
