import {
    allocate,
    createOutbox,
    dueAt,
    giveUpAt,
    retireThrough,
    supersede,
} from '../../../shared/lib/multiplayer/intent-outbox';
import type { Outbox, OutboxEntry, OutboxTiming } from '../../../shared/lib/multiplayer/intent-outbox';
import { prune, record, seenOf } from '../../../shared/lib/multiplayer/intent-seen';
import type { AheadBook, SeenBook } from '../../../shared/lib/multiplayer/intent-seen';
import type { SparRefuseReason, SparSeal } from '../../../shared/lib/multiplayer/dojo-seal';
import {
    parseSparNonce,
    parseSparRefuse,
    parseSparSeal,
    parseSparSeals,
} from '../../../shared/lib/multiplayer/parse';
import type { DojoStartPayload } from '../../../shared/lib/multiplayer/protocol';
import {
    INTENT_RESEND_INTERVAL_MS,
    INTENT_RESEND_MAX_TRIES,
    MAX_WIRE_SEATS,
} from '../../../shared/lib/multiplayer/protocol';
import { isRecord } from '../../../shared/lib/util/is-record';

/**
 * The Spar lobby's reliable links — doc 39 §2.11 part 1, and audit F5.
 *
 * The lobby is a PRE-floor exchange: no floor, no host, no reducer, so it
 * cannot ride the floor's watermark. It uses the same two pure halves the
 * floor and the café use instead — `intent-outbox.ts` on the sending side
 * and `intent-seen.ts` on the receiving side — at the floor's 2 s × 10.
 *
 * One LINK per (sender, recipient) pair. Every lobby message to a peer is
 * sent TO that peer, stamped `{ ep, seq }`, and held in that link's outbox
 * until the peer's `sparAck` reports its contiguous watermark at or past it.
 * The receiver applies a link's messages strictly in seq order, so a ready
 * that was lost and resent can never land after the unready that followed
 * it — and `supersede` rewrites an older unacked ready / seat list to the
 * newest one, so a resend never replays a stale value either.
 *
 * `ep` (the link's epoch) exists because a give-up leaves a hole: the peer
 * never got that seq, so its watermark can never pass it and every later
 * message on the link would buffer forever. Giving up therefore RESETS the
 * link — new epoch, seq from 1 — and the receiver keys its books by
 * `from#ep`, so the fresh link starts clean.
 *
 * A message with no stamp is an older build's plain broadcast. It is applied
 * as it arrives, never acked, and marks its sender LEGACY: we stop expecting
 * acks from a peer that cannot send them (see `isLegacy`).
 *
 * `seal` and `refuse` (doc 62 §10.2) are decoded here like every other kind,
 * but an older build's decoder drops them unacked, so the CALLER sends them
 * only to peers advertising `dsv`. The one seal rule that is transport is
 * the link's: a seal carries its attestation bytes to a peer until a seal
 * that carried them has been ACKED on the current epoch (`send`).
 *
 * No Angular, no timers, no clock of its own — the caller passes `now` and
 * drives `sweep`, exactly like the outbox it wraps.
 */

/** What rides the lobby links. The wire names are in `encodeSparLobby`. */
export type SparLobbyMessage =
    /** A seat's ready toggle (the `sparRdy` channel). */
    | { k: 'rdy'; ready: boolean }
    /** Any peer → the lobby host: seat me / stand me up. Only ever the SENDER. */
    | { k: 'seat'; take: boolean }
    /**
     * The lobby host → everyone: the authoritative seat list, and the lobby
     * nonce minted with it (doc 62 §10.2b). A legacy host sends no `n`.
     */
    | { k: 'seats'; seats: string[]; n?: string }
    /** The opener → everyone: build this arena (the `dojoStart` channel). */
    | { k: 'start'; start: DojoStartPayload }
    /**
     * The opener → everyone: that start is off. `why` is absent when a seat
     * never got it, `'refused'` when a seat would not enter it (doc 62
     * §10.5); an older decoder reads only `seed`.
     */
    | { k: 'abort'; seed: number; why?: 'refused' }
    /** A seat → every dsv peer: its seal over the current nonce; null withdraws it. */
    | { k: 'seal'; seal: SparSeal | null }
    /** A seat → a dsv opener: I will not enter that start (doc 62 §10.2d). */
    | { k: 'refuse'; seed: number; reason: SparRefuseReason };

/** Why a start was called off, as the lobby says it (doc 62 §7). */
export type SparAbortCause = 'unacked' | 'refused';

export interface SparLinkStamp {
    /** The link's epoch; a give-up starts the next one. */
    ep: number;
    seq: number;
}

/** The ack reply: the receiver's contiguous watermark on that link. */
export type SparAck = SparLinkStamp;

export interface SparLobbyTransport {
    /** `stamp` null = an unsequenced send (a legacy peer). */
    send(to: string, message: SparLobbyMessage, stamp: SparLinkStamp | null): void;
    ack(to: string, ack: SparAck): void;
}

/** A sent message the link gave up on (or dropped with a departed peer). */
export interface SparUndelivered {
    to: string;
    seq: number;
    message: SparLobbyMessage;
}

export const SPAR_LOBBY_TIMING: OutboxTiming = {
    intervalMs: INTENT_RESEND_INTERVAL_MS,
    maxTries: INTENT_RESEND_MAX_TRIES,
};

/** Only the newest of these matters; an older unacked one is rewritten. */
const SUPERSEDED: ReadonlySet<SparLobbyMessage['k']> = new Set(['rdy', 'seats', 'seal']);

interface OutLink {
    ep: number;
    box: Outbox<SparLobbyMessage>;
    /** `attRef`s whose bytes the peer provably holds on THIS epoch. */
    attAcked: ReadonlySet<string>;
    /**
     * Per unacked seq: the `attRef` whose bytes EVERY version sent under it
     * carried, or null. `supersede` rewrites an entry in place and the peer
     * may hold any version of it, so only an attRef they all carried counts
     * once that seq is acked.
     */
    attCarried: ReadonlyMap<number, string | null>;
}

const newLink = (ep: number): OutLink => ({
    ep,
    box: createOutbox<SparLobbyMessage>(),
    attAcked: new Set(),
    attCarried: new Map(),
});

/** The attRef a message delivers bytes for, if any. */
const carriedAtt = (message: SparLobbyMessage): string | null =>
    message.k === 'seal' && message.seal?.att ? message.seal.attRef : null;

export class SparLobbyLinks {
    private readonly out = new Map<string, OutLink>();
    private seen: SeenBook = {};
    private ahead: AheadBook = {};
    /** Payloads that arrived past a gap, by `from#ep` then seq. */
    private readonly held = new Map<string, Map<number, SparLobbyMessage>>();
    private readonly legacy = new Set<string>();

    constructor(
        private readonly transport: SparLobbyTransport,
        private readonly timing: OutboxTiming = SPAR_LOBBY_TIMING,
    ) {}

    /** A peer that has sent us an unsequenced lobby message (an older build). */
    isLegacy(peerId: string): boolean {
        return this.legacy.has(peerId);
    }

    /** Anything still waiting for an ack — the caller's timer runs while true. */
    hasPending(): boolean {
        return [...this.out.values()].some(link => link.box.entries.length > 0);
    }

    /** Is the message sent to `to` as `seq` still unacked? */
    isPending(to: string, seq: number): boolean {
        return this.out.get(to)?.box.entries.some(entry => entry.seq === seq) ?? false;
    }

    /**
     * Send one message to one peer, reliably. Returns its seq, or null when it
     * went unsequenced to a legacy peer (fire and forget, as before doc 39).
     */
    send(to: string, message: SparLobbyMessage, now: number): number | null {
        if (this.legacy.has(to)) {
            this.transport.send(to, message, null);
            return null;
        }
        const link = this.out.get(to) ?? newLink(1);
        const outgoing = this.withoutAckedAtt(link, message);
        const carried = carriedAtt(outgoing);
        const attCarried = new Map(link.attCarried);
        let box = link.box;
        if (SUPERSEDED.has(outgoing.k)) {
            box = supersede(box, outgoing.k, outgoing);
            for (const entry of box.entries) {
                if (entry.kind === outgoing.k && attCarried.get(entry.seq) !== carried) {
                    attCarried.set(entry.seq, null);
                }
            }
        }
        const allocated = allocate(box, outgoing, now, outgoing.k);
        box = allocated.box;
        attCarried.set(allocated.entry.seq, carried);
        this.out.set(to, { ...link, box, attCarried });
        this.transport.send(to, outgoing, { ep: link.ep, seq: allocated.entry.seq });
        return allocated.entry.seq;
    }

    /**
     * Does the peer provably hold the bytes for `attRef` on our link's
     * current epoch? While false, every seal to them carries `att`.
     */
    attDelivered(to: string, attRef: string): boolean {
        return this.out.get(to)?.attAcked.has(attRef) ?? false;
    }

    /** A seal whose bytes the peer already acked rides as `attRef` alone. */
    private withoutAckedAtt(link: OutLink, message: SparLobbyMessage): SparLobbyMessage {
        if (message.k !== 'seal' || !message.seal?.att || !link.attAcked.has(message.seal.attRef)) {
            return message;
        }
        const { att: _att, ...seal } = message.seal;
        return { k: 'seal', seal };
    }

    /**
     * Receive one message. Returns the messages now safe to apply, in order:
     * none for a duplicate or an early arrival, possibly several when this one
     * filled a gap. Every sequenced arrival is acked — duplicates included,
     * because a duplicate means our last ack was the thing that got lost.
     */
    receive(from: string, message: SparLobbyMessage, stamp: SparLinkStamp | null): SparLobbyMessage[] {
        if (!stamp) {
            this.legacy.add(from);
            return [message];
        }
        this.legacy.delete(from);
        const key = `${from}#${stamp.ep}`;
        const held = this.held.get(key) ?? new Map<number, SparLobbyMessage>();
        if (stamp.seq > seenOf(this.seen, key) && !held.has(stamp.seq)) held.set(stamp.seq, message);
        const result = record(this.seen, this.ahead, key, stamp.seq);
        this.seen = result.seen;
        this.ahead = result.ahead;
        const ready: SparLobbyMessage[] = [];
        for (const seq of result.ready) {
            const next = held.get(seq);
            held.delete(seq);
            if (next) ready.push(next);
        }
        // An overflow was dropped by the book; drop its payload with it.
        if (result.verdict === 'overflow') held.delete(stamp.seq);
        if (held.size > 0) this.held.set(key, held);
        else this.held.delete(key);
        this.transport.ack(from, { ep: stamp.ep, seq: seenOf(this.seen, key) });
        return ready;
    }

    /** A peer's watermark for our link to them. An ack from an old epoch is ignored. */
    acked(from: string, ack: SparAck): void {
        const link = this.out.get(from);
        if (!link || link.ep !== ack.ep) return;
        let attAcked = link.attAcked;
        const attCarried = new Map(link.attCarried);
        for (const [seq, ref] of link.attCarried) {
            if (seq > ack.seq) continue;
            attCarried.delete(seq);
            if (ref !== null && !attAcked.has(ref)) attAcked = new Set(attAcked).add(ref);
        }
        this.out.set(from, { ...link, box: retireThrough(link.box, ack.seq), attAcked, attCarried });
    }

    /**
     * Resend what is due and give up on what has run out of tries. A give-up
     * resets that link (next epoch) and reports EVERY message it dropped —
     * the expired one and anything queued behind it, which the peer could
     * never have applied past the hole.
     */
    sweep(now: number): SparUndelivered[] {
        const undelivered: SparUndelivered[] = [];
        for (const [to, link] of this.out) {
            const retry = dueAt(link.box, now, this.timing);
            for (const entry of retry.due) {
                this.transport.send(to, entry.payload, { ep: link.ep, seq: entry.seq });
            }
            const expired = giveUpAt(retry.box, now, this.timing);
            if (expired.given.length === 0) {
                this.out.set(to, { ...link, box: retry.box });
                continue;
            }
            undelivered.push(...this.dropped(to, retry.box.entries));
            // The fresh epoch starts clean: nothing is known to be delivered on it.
            this.out.set(to, newLink(link.ep + 1));
        }
        return undelivered;
    }

    /**
     * A peer left the party: forget both directions. Returns what we were
     * still trying to tell them, so the caller can decide whether it mattered.
     */
    forget(peerId: string): SparUndelivered[] {
        const link = this.out.get(peerId);
        this.out.delete(peerId);
        this.legacy.delete(peerId);
        const prefix = `${peerId}#`;
        for (const key of [...Object.keys(this.seen), ...Object.keys(this.ahead)]) {
            if (!key.startsWith(prefix)) continue;
            const pruned = prune(this.seen, this.ahead, key);
            this.seen = pruned.seen;
            this.ahead = pruned.ahead;
        }
        for (const key of [...this.held.keys()]) if (key.startsWith(prefix)) this.held.delete(key);
        return link ? this.dropped(peerId, link.box.entries) : [];
    }

    /** Leaving the party: every link, both directions. */
    reset(): void {
        this.out.clear();
        this.seen = {};
        this.ahead = {};
        this.held.clear();
        this.legacy.clear();
    }

    private dropped(to: string, entries: readonly OutboxEntry<SparLobbyMessage>[]): SparUndelivered[] {
        return entries.map(entry => ({ to, seq: entry.seq, message: entry.payload }));
    }
}

// ─── the wire (party-session.service.ts is the only caller) ───

/** Trystero action ids — all inside its 12-byte cap. */
export type SparLobbyAction = 'sparRdy' | 'dojoStart' | 'sparLobby';

/**
 * `rdy` and `start` stay on the two channels they always used, so an older
 * peer still hears them; the stamp rides as two extra fields it ignores.
 * The new kinds share one new channel.
 */
export function encodeSparLobby(
    message: SparLobbyMessage,
    stamp: SparLinkStamp | null,
): { action: SparLobbyAction; payload: Record<string, unknown> } {
    const stamped = stamp ? { ep: stamp.ep, seq: stamp.seq } : {};
    switch (message.k) {
        case 'rdy':
            return { action: 'sparRdy', payload: { ready: message.ready ? 1 : 0, ...stamped } };
        case 'start':
            return { action: 'dojoStart', payload: { ...message.start, ...stamped } };
        case 'seat':
            return { action: 'sparLobby', payload: { k: 'seat', take: message.take ? 1 : 0, ...stamped } };
        case 'seats':
            return {
                action: 'sparLobby',
                payload: {
                    k: 'seats',
                    seats: [...message.seats],
                    ...(message.n !== undefined && { n: message.n }),
                    ...stamped,
                },
            };
        case 'abort':
            return {
                action: 'sparLobby',
                payload: { k: 'abort', seed: message.seed, ...(message.why && { why: message.why }), ...stamped },
            };
        case 'seal':
            return { action: 'sparLobby', payload: { k: 'seal', seal: message.seal, ...stamped } };
        case 'refuse':
            return {
                action: 'sparLobby',
                payload: { k: 'refuse', seed: message.seed, reason: message.reason, ...stamped },
            };
    }
}

function positiveInt(value: unknown): number | null {
    return typeof value === 'number' && Number.isSafeInteger(value) && value > 0 ? value : null;
}

/** A stamp only when BOTH halves are sane; anything else reads as unsequenced. */
export function parseSparStamp(payload: unknown): SparLinkStamp | null {
    if (!isRecord(payload)) return null;
    const ep = positiveInt(payload['ep']);
    const seq = positiveInt(payload['seq']);
    return ep !== null && seq !== null ? { ep, seq } : null;
}

/**
 * UNTRUSTED JSON → a lobby message, or null. The start payload's legacy
 * fields are only shape-checked here: `DojoSessionService` normalizes its
 * ruleset and filters its seats against the peers it can see, as it always
 * has. Its `n` and `seals` are parsed strictly, and either one present but
 * malformed drops the whole start, as a malformed `n` drops a seat list.
 */
export function decodeSparLobby(
    action: SparLobbyAction,
    payload: unknown,
): { message: SparLobbyMessage; stamp: SparLinkStamp | null } | null {
    if (!isRecord(payload)) return null;
    const stamp = parseSparStamp(payload);
    if (action === 'sparRdy') return { message: { k: 'rdy', ready: payload['ready'] === 1 }, stamp };
    if (action === 'dojoStart') {
        const { ep: _ep, seq: _seq, n: rawN, seals: rawSeals, ...legacy } = payload;
        const n = rawN === undefined ? undefined : parseSparNonce(rawN);
        const seals = rawSeals === undefined ? undefined : parseSparSeals(rawSeals);
        if (n === null || seals === null) return null;
        const start = {
            ...(legacy as unknown as DojoStartPayload),
            ...(n !== undefined && { n }),
            ...(seals !== undefined && { seals }),
        };
        return { message: { k: 'start', start }, stamp };
    }
    switch (payload['k']) {
        case 'seat':
            return { message: { k: 'seat', take: payload['take'] === 1 }, stamp };
        case 'seats': {
            const raw = payload['seats'];
            if (!Array.isArray(raw) || raw.length > MAX_WIRE_SEATS) return null;
            if (!raw.every(id => typeof id === 'string' && id.length > 0)) return null;
            const n = payload['n'] === undefined ? undefined : parseSparNonce(payload['n']);
            if (n === null) return null;
            const seats = [...new Set(raw as string[])];
            return { message: { k: 'seats', seats, ...(n !== undefined && { n }) }, stamp };
        }
        case 'abort': {
            const seed = payload['seed'];
            if (typeof seed !== 'number' || !Number.isFinite(seed)) return null;
            const why = payload['why'] === 'refused' ? { why: 'refused' as const } : {};
            return { message: { k: 'abort', seed, ...why }, stamp };
        }
        case 'seal': {
            if (!('seal' in payload)) return null;
            if (payload['seal'] === null) return { message: { k: 'seal', seal: null }, stamp };
            const seal = parseSparSeal(payload['seal']);
            return seal ? { message: { k: 'seal', seal }, stamp } : null;
        }
        case 'refuse': {
            const refuse = parseSparRefuse(payload);
            return refuse ? { message: { k: 'refuse', ...refuse }, stamp } : null;
        }
        default:
            return null;
    }
}

/** The ack reply, or null. */
export function parseSparAck(payload: unknown): SparAck | null {
    if (!isRecord(payload)) return null;
    const ep = positiveInt(payload['ep']);
    const seq = payload['seq'];
    if (ep === null || typeof seq !== 'number' || !Number.isSafeInteger(seq) || seq < 0) return null;
    return { ep, seq };
}
