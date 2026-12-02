/**
 * The multiplayer event log's pure parts (doc 51 §5, §7): a bounded ring
 * buffer, the per-session peer aliases, and the functions that turn a
 * payload or an `mplog` line into what the log may keep.
 *
 * `MpEventLogService` owns one of each and feeds it from the party room, the
 * Zosma world room and floor sync. Everything here is plain data on purpose,
 * so the bound, the eviction order and the privacy rules are testable
 * without a transport.
 *
 * Privacy (the log can leave the machine in an issue report, ticket 10):
 *
 *  - a peer id becomes an alias (`P1`, `P2`, … in order of first sight; our
 *    own ids are `me`);
 *  - a payload is never stored. The log keeps its size (`bytes`), its
 *    envelope `seq` for the known seq'd channels, and, for `chat`, the kind
 *    `k` alone — never `t` (free text) or `p` (the phrase or emote id);
 *  - an `mplog` line keeps its strings and numbers only, with peer ids
 *    rewritten to aliases and anything shaped like a share code or an
 *    unaliased id blanked. Its object arguments (intents, event bodies) are
 *    payloads, and are dropped.
 */

import { isRecord } from '../util/is-record';

export type MpLogRoom = 'party' | 'world';
export type MpLogDir = 'send' | 'recv' | 'sys';

export interface MpLogEntry {
    /** Milliseconds since the log's session began. One clock for both rooms. */
    t: number;
    room: MpLogRoom;
    dir: MpLogDir;
    /** The action name for `send`/`recv`; the event's name (or `mplog` tag) for `sys`. */
    kind: string;
    /** The envelope sequence of a floor or table message. */
    seq?: number;
    /** The payload's JSON length. */
    bytes?: number;
    /** The other end, as an alias. Absent for a broadcast send. */
    peer?: string;
    detail?: string;
    /**
     * A folded heartbeat burst (`HeartbeatFolder`): how many messages this
     * one line stands for, and the milliseconds from the first to the last.
     * Absent on a line that stands for one; `bytes` is then the largest.
     */
    count?: number;
    spanMs?: number;
}

/** A `detail` never grows past this (an `mplog` line can be long). */
export const MP_LOG_DETAIL_MAX_CHARS = 160;

/** The alias our own ids (party and world) are logged under. */
export const MP_LOG_SELF_ALIAS = 'me';

/**
 * A fixed-capacity ring: `push` past the capacity evicts the OLDEST entry,
 * and `toArray` returns what is left, oldest first.
 */
export class MpEventLog<T = MpLogEntry> {
    private readonly slots: T[] = [];
    /** Where the next push lands once the ring is full (the oldest entry). */
    private head = 0;
    private evicted = 0;

    constructor(readonly capacity: number) {
        if (!Number.isInteger(capacity) || capacity < 1) {
            throw new RangeError(`MpEventLog: capacity must be a positive integer, got ${capacity}`);
        }
    }

    push(entry: T): void {
        if (this.slots.length < this.capacity) {
            this.slots.push(entry);
            return;
        }
        this.slots[this.head] = entry;
        this.head = (this.head + 1) % this.capacity;
        this.evicted += 1;
    }

    get size(): number {
        return this.slots.length;
    }

    /** How many entries have been pushed out since the log began. */
    get dropped(): number {
        return this.evicted;
    }

    /** Replace every held entry with `fn(entry)`, in place: the order and the bound are untouched. */
    rewrite(fn: (entry: T) => T): void {
        for (let i = 0; i < this.slots.length; i++) this.slots[i] = fn(this.slots[i]);
    }

    /** A copy, oldest first. */
    toArray(): T[] {
        return [...this.slots.slice(this.head), ...this.slots.slice(0, this.head)];
    }
}

/**
 * The messages that repeat on a timer whatever the party is doing: presence
 * (a 3 s heartbeat, and 20 Hz while walking) and the ping and its echo.
 * They used to be one entry each, so a 512-entry log covered seconds of a
 * walk and the events a report is for were long evicted (ticket 5337's two
 * reports had dropped 2,297 and 5,622 entries).
 */
export const MP_LOG_FOLDED_KINDS: readonly string[] = ['presence', 'rttProbe', 'rttReply'];

/**
 * Folds heartbeat messages (`MP_LOG_FOLDED_KINDS`) into one line per BURST:
 * the burst's first entry stays in the ring and every later message of the
 * same room, direction, kind and peer raises its `count` and `spanMs`, until
 * a gap longer than `gapMs` or a span past `spanMs` opens the next line. The
 * traffic counters and the rate window still count every message; only the
 * ring's lines are folded. Anything else is never folded.
 */
export class HeartbeatFolder {
    private readonly open = new Map<string, MpLogEntry>();

    constructor(
        private readonly gapMs: number,
        private readonly spanMs: number,
    ) {}

    /**
     * True when `entry` was folded into the burst it continues (do not push
     * it); false when it is a line of its own, which then opens a burst.
     */
    fold(entry: MpLogEntry): boolean {
        if (entry.dir === 'sys' || !MP_LOG_FOLDED_KINDS.includes(entry.kind)) return false;
        const key = `${entry.room}|${entry.dir}|${entry.kind}|${entry.peer ?? ''}`;
        const burst = this.open.get(key);
        if (burst) {
            const last = burst.t + (burst.spanMs ?? 0);
            if (entry.t - last <= this.gapMs && entry.t - burst.t <= this.spanMs) {
                burst.count = (burst.count ?? 1) + 1;
                burst.spanMs = entry.t - burst.t;
                if (entry.bytes !== undefined) burst.bytes = Math.max(burst.bytes ?? 0, entry.bytes);
                return true;
            }
        }
        this.open.set(key, entry);
        return false;
    }

    /** Close every burst: the next heartbeat of each kind opens a new line. */
    reset(): void {
        this.open.clear();
    }
}

/**
 * Per-session peer aliases: the first id seen is `P1`, the next `P2`, and an
 * id keeps its alias for the life of the session (across party and world
 * rooms, and across rejoins). Our own ids are `me`.
 */
export class PeerAliases {
    private readonly byId = new Map<string, string>();
    private next = 1;

    alias(id: string): string {
        let alias = this.byId.get(id);
        if (alias === undefined) {
            alias = `P${this.next++}`;
            this.byId.set(id, alias);
        }
        return alias;
    }

    /** Mark one of our own ids. It reads `me` from here on, even if it was seen before. */
    self(id: string): void {
        if (id) this.byId.set(id, MP_LOG_SELF_ALIAS);
    }

    /**
     * `text` with every known id, and every `sid()` prefix of one, replaced
     * by its alias. Longest ids first, so no id is rewritten inside another.
     * Ids shorter than `MIN_ID_CHARS` are left alone: rewriting them would
     * rewrite ordinary words.
     */
    rewrite(text: string): string {
        const ids = [...this.byId.keys()]
            .filter(id => id.length >= MIN_ID_CHARS)
            .sort((a, b) => b.length - a.length);
        let out = text;
        for (const id of ids) out = out.split(id).join(this.byId.get(id)!);
        for (const id of ids) {
            const short = id.slice(0, SID_CHARS);
            if (short.length >= MIN_ID_CHARS) out = out.split(short).join(this.byId.get(id)!);
        }
        return out;
    }
}

/** `sid()`'s prefix length (`mp-debug.ts`). */
const SID_CHARS = 6;
const MIN_ID_CHARS = 4;

/** A share code (`share-code.ts`'s alphabet and length) standing alone. */
const SHARE_CODE_TOKEN = /\b[A-HJ-NP-Z2-9]{6}\b/g;
/** A long alphanumeric token: an id the aliases never saw (a Trystero id is 20). */
const UNKNOWN_ID_TOKEN = /\b[A-Za-z0-9]{16,}\b/g;

/** Aliases in, share codes and unaliased ids out, bounded. */
export function scrubMpDetail(text: string, aliases: PeerAliases): string {
    const scrubbed = aliases
        .rewrite(text)
        .replace(UNKNOWN_ID_TOKEN, '[id]')
        .replace(SHARE_CODE_TOKEN, '[code]');
    return scrubbed.length > MP_LOG_DETAIL_MAX_CHARS
        ? `${scrubbed.slice(0, MP_LOG_DETAIL_MAX_CHARS - 1)}…`
        : scrubbed;
}

/**
 * One `mplog(tag, ...args)` line as the log keeps it: the primitive
 * arguments joined by spaces, scrubbed. Objects are payloads and are dropped.
 */
export function mplogDetail(args: readonly unknown[], aliases: PeerAliases): string {
    const parts: string[] = [];
    for (const arg of args) {
        if (typeof arg === 'string') {
            if (arg) parts.push(arg);
        } else if (typeof arg === 'number' || typeof arg === 'boolean' || typeof arg === 'bigint') {
            parts.push(String(arg));
        }
    }
    return scrubMpDetail(parts.join(' '), aliases);
}

/** What a `send`/`recv` entry may know about its payload. */
export interface MpPayloadFacts {
    seq?: number;
    bytes?: number;
    detail?: string;
}

/**
 * Where each seq'd channel carries its sequence. Only these are read: every
 * other channel's payload is opaque to the log.
 */
const SEQ_READERS: Readonly<Record<string, (payload: Record<string, unknown>) => unknown>> = {
    intent: p => p['seq'],
    event: p => p['seq'],
    snap: p => p['seq'],
    floorHist: p => p['throughSeq'],
    tblIntent: p => p['seq'],
    tblEvent: p => p['seq'],
    tblSnap: p => (isRecord(p['state']) ? p['state']['seq'] : undefined),
};

/** The chat kinds (`ChatPayload.k`) the log may record. */
const CHAT_KINDS: readonly unknown[] = ['q', 't', 'e'];

/** `bytes` is `payloadBytes(payload)`, passed in by a caller that has measured it already. */
export function payloadFacts(kind: string, payload: unknown, bytes = payloadBytes(payload)): MpPayloadFacts {
    const facts: MpPayloadFacts = {};
    if (bytes !== undefined) facts.bytes = bytes;
    if (!isRecord(payload)) return facts;
    const seq = SEQ_READERS[kind]?.(payload);
    if (typeof seq === 'number' && Number.isSafeInteger(seq) && seq >= 0) facts.seq = seq;
    if (kind === 'chat' && CHAT_KINDS.includes(payload['k'])) facts.detail = `k=${String(payload['k'])}`;
    return facts;
}

/** A payload's JSON length (byte length for binary); undefined when it does not serialise. */
export function payloadBytes(payload: unknown): number | undefined {
    if (payload instanceof ArrayBuffer) return payload.byteLength;
    if (ArrayBuffer.isView(payload)) return payload.byteLength;
    try {
        return JSON.stringify(payload)?.length;
    } catch {
        return undefined;
    }
}

/** Round-trip figures for one peer: the median, and the mean step between consecutive samples. */
export interface MpRttStats {
    samples: number;
    medianMs: number;
    jitterMs: number;
}

export function rttStats(samples: readonly number[]): MpRttStats | null {
    if (samples.length === 0) return null;
    const sorted = [...samples].sort((a, b) => a - b);
    const mid = sorted.length >> 1;
    const median = sorted.length % 2 === 1 ? sorted[mid] : (sorted[mid - 1] + sorted[mid]) / 2;
    let steps = 0;
    for (let i = 1; i < samples.length; i++) steps += Math.abs(samples[i] - samples[i - 1]);
    const jitter = samples.length > 1 ? steps / (samples.length - 1) : 0;
    return { samples: samples.length, medianMs: Math.round(median), jitterMs: Math.round(jitter) };
}
