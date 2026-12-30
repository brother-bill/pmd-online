/**
 * Party link health (owner 2026-12-02, after ticket 5337: co-op high ping
 * and a desync, diagnosed from two reports that could not be matched and
 * whose event logs had already pushed the start out).
 *
 * Three pure pieces `MpEventLogService` feeds from what the party already
 * does. None of them sends anything:
 *
 *  - `SessionPingStats`: a link's game ping over the WHOLE session (min,
 *    median, max, count), in a fixed histogram, so a long session costs no
 *    more memory than a short one. The event log's own `rtt` keeps only the
 *    last twelve samples, and a report used to say "2 samples".
 *  - `MessageRateWindow`: messages per second by kind and direction over
 *    the last `BALANCE.partyLinkHealth.rateWindowMs`, in one-second buckets.
 *  - `LinkHealthMonitor`: decides when a link is degraded (`LinkDegradedKind`)
 *    and trips each kind at most ONCE per session, sampled, which is the one
 *    automatic Sentry message a session can send per kind.
 *
 * Everything that leaves these classes is a number, a boolean or one of a
 * closed set of words; a peer is whatever key the caller hands in (the event
 * log hands aliases).
 */

import { BALANCE } from '../../../shared/config/balance.config';

/** A link's game ping over the session. Null fields when nothing was measured. */
export interface LinkPingStats {
    samples: number;
    minMs: number | null;
    /** The histogram's median: exact to its bucket (10 ms below 1 s, 100 ms below 10 s). */
    medianMs: number | null;
    maxMs: number | null;
}

/** Bucket edges: 10 ms wide below 1 s, 100 ms wide below 10 s, one bucket above. */
const FINE_MS = 10;
const FINE_UNTIL_MS = 1_000;
const COARSE_MS = 100;
const COARSE_UNTIL_MS = 10_000;
const FINE_BUCKETS = FINE_UNTIL_MS / FINE_MS;
const COARSE_BUCKETS = (COARSE_UNTIL_MS - FINE_UNTIL_MS) / COARSE_MS;
const BUCKETS = FINE_BUCKETS + COARSE_BUCKETS + 1;

function bucketOf(ms: number): number {
    if (ms < FINE_UNTIL_MS) return Math.floor(ms / FINE_MS);
    if (ms < COARSE_UNTIL_MS) return FINE_BUCKETS + Math.floor((ms - FINE_UNTIL_MS) / COARSE_MS);
    return BUCKETS - 1;
}

/** A bucket's middle, the value its samples are reported as. The last bucket has no top: its floor. */
function bucketValue(bucket: number): number {
    if (bucket < FINE_BUCKETS) return bucket * FINE_MS + FINE_MS / 2;
    if (bucket < BUCKETS - 1) return FINE_UNTIL_MS + (bucket - FINE_BUCKETS) * COARSE_MS + COARSE_MS / 2;
    return COARSE_UNTIL_MS;
}

/** One link's pings over the session: min, max and count exact, the median to its bucket. */
export class SessionPingStats {
    private readonly counts = new Uint32Array(BUCKETS);
    private total = 0;
    private min = Infinity;
    private max = -Infinity;

    add(ms: number): void {
        if (!Number.isFinite(ms) || ms < 0) return;
        const value = Math.round(ms);
        this.counts[bucketOf(value)] += 1;
        this.total += 1;
        this.min = Math.min(this.min, value);
        this.max = Math.max(this.max, value);
    }

    stats(): LinkPingStats {
        if (this.total === 0) return { samples: 0, minMs: null, medianMs: null, maxMs: null };
        const middle = Math.ceil(this.total / 2);
        let seen = 0;
        let median = this.max;
        for (let bucket = 0; bucket < BUCKETS; bucket++) {
            seen += this.counts[bucket];
            if (seen >= middle) {
                median = bucketValue(bucket);
                break;
            }
        }
        // A bucket's middle can sit outside what was seen (one sample of 3 ms reads 5).
        median = Math.min(this.max, Math.max(this.min, Math.round(median)));
        return { samples: this.total, minMs: this.min, medianMs: median, maxMs: this.max };
    }
}

/**
 * Every message kind the party and world rooms carry: the channel names
 * `PartySessionService` makes (the café's `ck*` family is the restaurant's
 * `KITCHEN_ACTIONS`, and the dojo's three are its spar lobby). A rate is
 * kept by one of these words or as `other`, so a report's rate list is a
 * closed set however a channel is named. A new channel belongs here:
 * `mp-event-log.service.spec.ts` fails until it is.
 */
export const MESSAGE_KINDS: readonly string[] = [
    'presence', 'rttProbe', 'rttReply', 'runStart', 'diagTag', 'meshLinks', 'partyFull',
    'missionReq', 'missionRsp', 'intent', 'event', 'cutState', 'cutSignal', 'cutReq',
    'pVote', 'stairsVote', 'stairsRdy', 'lateNumber', 'pEscape', 'emote', 'sparBets', 'sparRdy', 'dojoStart', 'sparLobby', 'sparAck',
    'tblIntent', 'tblEvent', 'tblHello', 'tblBye', 'tblSnapReq', 'tblSnap',
    'ckIntent', 'ckFrame', 'ckHello', 'ckBye', 'ckSnapReq', 'ckSnap', 'ckHistReq', 'ckHist',
    'rhythm', 'trade', 'homeSnap', 'plotDirty', 'gardenWater', 'exSet', 'chat', 'whereReq', 'whereAt',
    'floorHistReq', 'floorHist', 'snapReq', 'snap', 'pInvite', 'pInviteRe',
    'spPack', 'spHave', 'spPhase', 'roomSync',
];

/** Where a kind not in `MESSAGE_KINDS` is counted. */
export const OTHER_MESSAGE_KIND = 'other';

/** One message kind's rate over the window, per direction, in messages per second. */
export interface MessageRate {
    room: 'party' | 'world';
    kind: string;
    sendPerS: number;
    recvPerS: number;
}

interface RateBucket {
    second: number;
    counts: Map<string, { send: number; recv: number }>;
}

/**
 * Messages per second by room, kind (`MESSAGE_KINDS`, or `other`) and
 * direction over the last `windowMs`, in one-second buckets: memory is the
 * window's seconds times the kinds that were used, however busy the link.
 */
export class MessageRateWindow {
    private readonly buckets: RateBucket[];

    constructor(private readonly windowMs: number = BALANCE.partyLinkHealth.rateWindowMs) {
        const seconds = Math.max(1, Math.ceil(windowMs / 1000));
        this.buckets = Array.from({ length: seconds }, () => ({ second: -1, counts: new Map() }));
    }

    record(room: MessageRate['room'], dir: 'send' | 'recv', kind: string, now: number): void {
        const second = Math.floor(now / 1000);
        const bucket = this.buckets[second % this.buckets.length];
        if (bucket.second !== second) {
            bucket.second = second;
            bucket.counts.clear();
        }
        const key = `${room}\u0000${MESSAGE_KINDS.includes(kind) ? kind : OTHER_MESSAGE_KIND}`;
        const count = bucket.counts.get(key) ?? { send: 0, recv: 0 };
        count[dir] += 1;
        bucket.counts.set(key, count);
    }

    /** The busiest kinds first; a rate is to two decimal places. */
    rates(now: number): MessageRate[] {
        const newest = Math.floor(now / 1000);
        const oldest = newest - this.buckets.length + 1;
        const totals = new Map<string, { send: number; recv: number }>();
        for (const bucket of this.buckets) {
            if (bucket.second < oldest || bucket.second > newest) continue;
            for (const [key, count] of bucket.counts) {
                const total = totals.get(key) ?? { send: 0, recv: 0 };
                total.send += count.send;
                total.recv += count.recv;
                totals.set(key, total);
            }
        }
        const seconds = this.windowMs / 1000;
        const perS = (n: number): number => Math.round((n / seconds) * 100) / 100;
        return [...totals]
            .map(([key, count]) => {
                const [room, kind] = key.split('\u0000');
                return { room: room as MessageRate['room'], kind, sendPerS: perS(count.send), recvPerS: perS(count.recv) };
            })
            .sort((a, b) => b.sendPerS + b.recvPerS - (a.sendPerS + a.recvPerS) || (a.kind < b.kind ? -1 : 1));
    }
}

/**
 * Why a party link reads as degraded:
 *  - `ping`: its game ping median stayed above the bound for the window;
 *  - `buffer`: a data channel's send buffer stayed full (messages backing up);
 *  - `rejoins`: the party rejoined `rejoinCount` times inside the window;
 *  - `hash`: the floor's state hash disagreed with the host's.
 */
export type LinkDegradedKind = 'ping' | 'buffer' | 'rejoins' | 'hash';

export const LINK_DEGRADED_KINDS: readonly LinkDegradedKind[] = ['ping', 'buffer', 'rejoins', 'hash'];

/** The monitor's bounds, `BALANCE.partyLinkHealth` by default (numbers, not the table's literal types). */
export type LinkHealthConfig = Record<
    | 'pingWindowMs'
    | 'pingMedianMs'
    | 'pingMinSamples'
    | 'bufferedBytes'
    | 'bufferedForMs'
    | 'rejoinCount'
    | 'rejoinWindowMs'
    | 'hashHintMs'
    | 'reportSampleRate',
    number
>;

interface PingWindow {
    /** When this link's first ping in the current run of samples was taken. */
    since: number;
    samples: { at: number; ms: number }[];
}

const medianOf = (values: readonly number[]): number => {
    const sorted = [...values].sort((a, b) => a - b);
    const mid = Math.floor(sorted.length / 2);
    return sorted.length % 2 === 1 ? sorted[mid] : (sorted[mid - 1] + sorted[mid]) / 2;
};

/**
 * Whether the party's links are degraded, from the pings, buffer reads,
 * rejoins and hash checks the party already makes. Each kind TRIPS at most
 * once per session: the first time its condition holds, `onTrip` is called
 * if the sample (`reportSampleRate`) says so, and never again for that kind,
 * sampled or not. `active` is the live answer for a hint on screen, and is
 * not limited.
 */
export class LinkHealthMonitor {
    private readonly pings = new Map<string, PingWindow>();
    private readonly bufferedOver = new Map<string, number>();
    private rejoins: number[] = [];
    private lastHashMismatch: number | null = null;
    private readonly trippedKinds = new Set<LinkDegradedKind>();
    /**
     * Called once per kind per session, when it first trips. `send` is the
     * sample's verdict: false means the kind is recorded and never reported.
     */
    onTrip?: (kind: LinkDegradedKind, send: boolean) => void;

    constructor(
        private readonly config: LinkHealthConfig = BALANCE.partyLinkHealth,
        private readonly random: () => number = Math.random,
    ) {}

    /** One game ping to `peer`. */
    rtt(peer: string, ms: number, now: number): void {
        if (!Number.isFinite(ms) || ms < 0) return;
        const window = this.pings.get(peer) ?? { since: now, samples: [] };
        window.samples.push({ at: now, ms });
        // Keep one sample older than the window, so "measured for the whole window" can be read.
        const cutoff = now - this.config.pingWindowMs;
        while (window.samples.length > 1 && window.samples[1].at <= cutoff) window.samples.shift();
        this.pings.set(peer, window);
        if (this.pingDegraded(window, now)) this.trip('ping');
    }

    /** A read of `peer`'s data channel `bufferedAmount`. */
    buffered(peer: string, bytes: number, now: number): void {
        if (!Number.isFinite(bytes) || bytes <= this.config.bufferedBytes) {
            this.bufferedOver.delete(peer);
            return;
        }
        const since = this.bufferedOver.get(peer) ?? now;
        this.bufferedOver.set(peer, since);
        if (now - since >= this.config.bufferedForMs) this.trip('buffer');
    }

    /** The party began a rejoin (`RejoinStatus` `rejoining`). */
    rejoin(now: number): void {
        this.rejoins = [...this.rejoins.filter(at => now - at < this.config.rejoinWindowMs), now];
        if (this.rejoins.length >= this.config.rejoinCount) this.trip('rejoins');
    }

    /** The floor's state hash disagreed with the host's. */
    hashMismatch(now: number): void {
        this.lastHashMismatch = now;
        this.trip('hash');
    }

    /** `peer`'s link is gone: its ping window and buffer reads with it. */
    forget(peer: string): void {
        this.pings.delete(peer);
        this.bufferedOver.delete(peer);
    }

    /** The kinds degraded right now, in `LINK_DEGRADED_KINDS` order. */
    active(now: number): LinkDegradedKind[] {
        const kinds = new Set<LinkDegradedKind>();
        for (const window of this.pings.values()) if (this.pingDegraded(window, now)) kinds.add('ping');
        for (const since of this.bufferedOver.values()) if (now - since >= this.config.bufferedForMs) kinds.add('buffer');
        const recent = this.rejoins.filter(at => now - at < this.config.rejoinWindowMs);
        if (recent.length >= this.config.rejoinCount) kinds.add('rejoins');
        if (this.lastHashMismatch !== null && now - this.lastHashMismatch < this.config.hashHintMs) kinds.add('hash');
        return LINK_DEGRADED_KINDS.filter(kind => kinds.has(kind));
    }

    /** Every kind that has tripped this session, sent or not. */
    tripped(): LinkDegradedKind[] {
        return LINK_DEGRADED_KINDS.filter(kind => this.trippedKinds.has(kind));
    }

    private pingDegraded(window: PingWindow, now: number): boolean {
        if (now - window.since < this.config.pingWindowMs) return false;
        const inWindow = window.samples.filter(sample => now - sample.at <= this.config.pingWindowMs);
        if (inWindow.length < this.config.pingMinSamples) return false;
        return medianOf(inWindow.map(sample => sample.ms)) > this.config.pingMedianMs;
    }

    private trip(kind: LinkDegradedKind): void {
        if (this.trippedKinds.has(kind)) return;
        this.trippedKinds.add(kind);
        const rate = this.config.reportSampleRate;
        this.onTrip?.(kind, rate > 0 && this.random() < rate);
    }
}

/** One link's session ping, as the event log reports it. */
export interface LinkPingFacts extends LinkPingStats {
    room: 'party' | 'world';
    /** An alias, or `relay` for the Zosma relay. */
    peer: string;
}

/** One link's data channel send buffer, in bytes. */
export interface LinkBufferFacts {
    peer: string;
    /** Null when the channel could not be read now (the link is gone). */
    currentBytes: number | null;
    maxBytes: number;
}

/** A rejoin status change (`RejoinStatus`, or how its follow ended), at a session time. */
export interface RejoinStep {
    t: number;
    state: string;
}

/**
 * The link health facts the event log adds to its summary
 * (`MpLogSummary.health`). The issue report copies them out of an allow-list.
 */
export interface LinkHealthFacts {
    /** The party's report tag (`party-report-tag.ts`): the last party's, kept after it ends. */
    reportTag: string | null;
    pings: LinkPingFacts[];
    rates: MessageRate[];
    buffered: LinkBufferFacts[];
    /** Link drops this session, by cause (`LinkDropCause`). */
    drops: Record<string, number>;
    /** Rejoin statuses reached this session, by status. */
    rejoins: Record<string, number>;
    rejoinHistory: RejoinStep[];
    degraded: { tripped: LinkDegradedKind[]; active: LinkDegradedKind[] };
}
