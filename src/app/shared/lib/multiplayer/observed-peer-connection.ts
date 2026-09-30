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
 *  - `ice-route`: the selected pair's route and relay protocol, once after
 *    `connected` (`summarizeLinkStats`, the diagnostics dialog's reducer).
 *
 * Trystero keeps a pool of 20 pre-built offers, each its own connection that
 * gathers and then usually waits, unanswered, until it expires. Reporting
 * those would bury a join under twenty identical `ice-gather` entries. So a
 * connection says nothing until it starts PAIRING (its ICE or connection
 * state leaves `new`), and its gather entry, if gathering finished first, is
 * reported at that moment. Every connection's local types still reach
 * `gathered`, which is what the summary's "types gathered" reads: a pool
 * that produced no relay candidate is the answer to "did TURN work?" even
 * when nobody answered an offer.
 *
 * Privacy (doc 49 §3): only enums and counts leave this file. A candidate's
 * `type` and a stats entry's `type`/`candidateType` are the only fields
 * read, never its `candidate` string, `address`, `port`, `url` or
 * `usernameFragment`.
 */

import {
    CANDIDATE_TYPES,
    asCandidateType,
    summarizeLinkStats,
    type CandidateType,
    type IceRoute,
    type PeerLinkStats,
} from './connection-diagnostics';

export type CandidateCounts = Record<CandidateType, number>;

export type PeerConnectionReportKind = 'ice-gather' | 'ice-state' | 'pc-state' | 'ice-remote' | 'ice-route';

export interface PeerConnectionReport {
    kind: PeerConnectionReportKind;
    /** Enums and counts only (see the file header). */
    detail: string;
    /** `ice-route` only: the route, for the summary. */
    route?: IceRoute;
}

export interface PeerConnectionSink {
    /** Every connection's local candidates once gathering completes, paired or pooled. */
    gathered(counts: CandidateCounts): void;
    /** One entry for a connection that has started pairing. */
    report(pc: RTCPeerConnection, report: PeerConnectionReport): void;
}

export const emptyCandidateCounts = (): CandidateCounts => ({ host: 0, srflx: 0, prflx: 0, relay: 0 });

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

/** `relayed tls` / `direct-nat`: the route, and how we reach the TURN server when relayed. */
export function formatRoute(link: PeerLinkStats): string {
    return link.relayProtocol ? `${link.route} ${link.relayProtocol}` : link.route;
}

/**
 * `base` with every instance watched into `sink`. Everything else about the
 * class (its statics, its prototype, the configuration it is built with) is
 * `base`'s own.
 */
export function observePeerConnections(
    base: typeof RTCPeerConnection,
    sink: PeerConnectionSink,
): typeof RTCPeerConnection {
    return class ObservedPeerConnection extends base {
        constructor(configuration?: RTCConfiguration) {
            super(configuration);
            watchPeerConnection(this, sink);
        }
    };
}

function watchPeerConnection(pc: RTCPeerConnection, sink: PeerConnectionSink): void {
    let local = emptyCandidateCounts();
    let iceState = pc.iceConnectionState;
    let pcState = pc.connectionState;
    let pairing = false;
    /** A gather that finished before pairing started, reported when it does. */
    let heldGather: string | null = null;
    let readConnected = false;

    const report = (kind: PeerConnectionReportKind, detail: string, route?: IceRoute): void =>
        sink.report(pc, route ? { kind, detail, route } : { kind, detail });

    const startPairing = (): void => {
        if (pairing) return;
        pairing = true;
        if (heldGather !== null) report('ice-gather', heldGather);
        heldGather = null;
    };

    const readStats = async (withRoute: boolean): Promise<void> => {
        let stats: RTCStatsReport;
        try {
            stats = await pc.getStats();
        } catch {
            // A connection closing under us: say so rather than nothing.
            report('ice-remote', 'unreadable');
            return;
        }
        report('ice-remote', formatCandidateCounts(countStatsCandidates(stats, 'remote-candidate')));
        if (!withRoute) return;
        const link = summarizeLinkStats(stats);
        report('ice-route', formatRoute(link), link.route);
    };

    pc.addEventListener('icecandidate', event => {
        const type = asCandidateType((event as RTCPeerConnectionIceEvent).candidate?.type);
        if (type) local[type] += 1;
    });

    pc.addEventListener('icegatheringstatechange', () => {
        // An ICE restart gathers afresh; its entry counts only its own candidates.
        if (pc.iceGatheringState === 'gathering') local = emptyCandidateCounts();
        if (pc.iceGatheringState !== 'complete') return;
        sink.gathered({ ...local });
        const detail = formatCandidateCounts(local);
        if (pairing) report('ice-gather', detail);
        else heldGather = detail;
    });

    pc.addEventListener('iceconnectionstatechange', () => {
        const next = pc.iceConnectionState;
        if (next === iceState) return;
        const prev = iceState;
        iceState = next;
        startPairing();
        report('ice-state', `${prev}→${next}`);
        if (next === 'failed') {
            void readStats(false);
        } else if ((next === 'connected' || next === 'completed') && !readConnected) {
            readConnected = true;
            void readStats(true);
        }
    });

    pc.addEventListener('connectionstatechange', () => {
        const next = pc.connectionState;
        if (next === pcState) return;
        const prev = pcState;
        pcState = next;
        startPairing();
        report('pc-state', `${prev}→${next}`);
    });
}
