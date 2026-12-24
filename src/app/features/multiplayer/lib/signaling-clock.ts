/**
 * How long each offer took to be answered, and which signaling relay
 * carried it (ticket 5337 follow-up, 2026-12-02: "the answer to an offer
 * took 40 s in signaling", with nothing to say where the 40 s went).
 *
 * Trystero publishes each offer, answer and candidate as a Nostr event on
 * every relay it saw the far side on, and gives no hook for either
 * direction. Its relay sockets are reachable (`RELAY_SOCKETS`), and a
 * socket's frames are plain JSON: `["EVENT", event]` out, `["EVENT", subId,
 * event]` in, the event's `content` the signaling payload, `{ peerId,
 * offerId, offer | answer | candidate }`, its SDP encrypted with the room
 * key. So this listens to each socket's messages and wraps its `send`, and
 * reads exactly two things from a payload: which kind it is and its
 * `offerId`, a random per-offer id that pairs an offer with its answer.
 * Neither is kept past the exchange, and neither leaves this file: a
 * report is durations, relay positions (in `PARTY_SIGNALING_RELAYS`, a
 * public list) and whether the tab was hidden.
 *
 * Reports, one each:
 *  - offering side, on the first answer to an offer it sent:
 *    `offer→answer 40.2s via relay 3 (offer on 1,3,6)`;
 *  - answering side, on sending its answer:
 *    `answered in 1.9s (offer via relay 3, hidden)`, where `hidden` says the
 *    tab was hidden when the offer came, which is when a browser throttles
 *    its timers;
 *  - an offer this side sent that Trystero let expire unanswered (its 57 s
 *    TTL): `offer unanswered (on 1,3)`.
 *
 * Where a long answer comes from, read from Trystero 0.27 (`signal-handler.mjs`,
 * `strategy.mjs`, `nostr`): the offer goes on a relay only after that relay
 * carried the far side's announcement, and is re-sent there twice, 2 s and
 * ~4.8 s later, and then dropped for that relay. The next try waits for the
 * next announcement, and Nostr announces every 60 s once the first ~7 s are
 * over. A side still holding an unanswered answering slot for that peer
 * (23.3 s) ignores every new offer from it. So one lost exchange costs up to
 * a minute, and that, not the answerer's own gathering (at most
 * `partyIceGatherBackstopMs`), is the 40 s. These reports tell the two apart.
 */

/** Trystero 0.27's `offerTtl` (`signal-handler.mjs`): an unanswered offer is dropped after this. */
export const TRYSTERO_OFFER_TTL_MS = 57_333;
/** Trystero 0.27's `offerPostAnswerTtlMs` / `answeringTtlMs`: an answered pairing gets this long to connect. */
export const TRYSTERO_ANSWERED_TTL_MS = 23_333;
/** Exchanges remembered at once; the oldest goes first. */
const EXCHANGE_CAP = 32;

interface Exchange {
    role: 'offerer' | 'answerer';
    startedAt: number;
    /** Relay positions (1-based) the offer went out on (offerer) or came in on (answerer). */
    relays: Set<number>;
    hiddenAtStart: boolean;
    answeredAt: number | null;
    expiredReported: boolean;
}

export interface SignalingSocket {
    /** 1-based position in `PARTY_SIGNALING_RELAYS` (or in the socket map, for a relay not on it). */
    relay: number;
    socket: unknown;
}

interface Payload {
    kind: 'offer' | 'answer' | 'candidate';
    offerId: string;
}

/** The kind and `offerId` of a signaling frame, or null for anything else (announcements, EOSE, OK). */
export function signalingPayload(frame: unknown, direction: 'in' | 'out'): Payload | null {
    if (typeof frame !== 'string' || !frame.startsWith('["EVENT"') || !/offer|answer|candidate/.test(frame)) return null;
    let event: unknown;
    try {
        const parsed: unknown = JSON.parse(frame);
        if (!Array.isArray(parsed)) return null;
        event = direction === 'out' ? parsed[1] : parsed[2];
    } catch {
        return null;
    }
    const content = typeof event === 'object' && event !== null ? (event as { content?: unknown }).content : undefined;
    if (typeof content !== 'string') return null;
    let payload: unknown;
    try {
        payload = JSON.parse(content);
    } catch {
        return null;
    }
    if (typeof payload !== 'object' || payload === null) return null;
    const record = payload as Record<string, unknown>;
    const offerId = record['offerId'];
    if (typeof offerId !== 'string' || offerId === '') return null;
    const kind = (['offer', 'answer', 'candidate'] as const).find(key => typeof record[key] === 'string' && record[key] !== '');
    return kind ? { kind, offerId } : null;
}

const seconds = (ms: number): string => `${(Math.max(0, ms) / 1000).toFixed(1)}s`;
const relayList = (relays: Set<number>): string => [...relays].sort((a, b) => a - b).join(',');

function pageHidden(): boolean {
    return typeof document !== 'undefined' && document.visibilityState === 'hidden';
}

export class SignalingClock {
    private readonly exchanges = new Map<string, Exchange>();
    private readonly sockets = new Map<object, () => void>();
    private progressAt: number | null = null;

    constructor(
        private readonly report: (detail: string) => void,
        private readonly now: () => number = () => Date.now(),
        private readonly hidden: () => boolean = pageHidden,
        /** Every message on a watched socket, before it is read here (`SignalingDelivery`). */
        private readonly tap?: (relay: number, data: unknown, direction: 'in' | 'out') => void,
    ) {}

    /** Whether this socket's messages are being listened to. */
    watches(socket: unknown): boolean {
        return typeof socket === 'object' && socket !== null && this.sockets.has(socket);
    }

    /**
     * Watch these sockets (idempotent), and stop watching any that are gone:
     * Trystero builds a new socket for every reconnect.
     */
    watch(sockets: readonly SignalingSocket[]): void {
        const current = new Set<object>();
        for (const { relay, socket } of sockets) {
            if (!(socket instanceof EventTarget)) continue;
            current.add(socket);
            if (this.sockets.has(socket)) continue;
            const target = socket as EventTarget & { send?: unknown };
            const original = target.send;
            if (typeof original !== 'function') continue;
            const own = Object.prototype.hasOwnProperty.call(target, 'send');
            const onMessage = (event: Event) => this.frame(relay, (event as MessageEvent).data, 'in');
            target.addEventListener('message', onMessage);
            target.send = (data: unknown) => {
                this.frame(relay, data, 'out');
                return (original as (data: unknown) => unknown).call(target, data);
            };
            this.sockets.set(socket, () => {
                target.removeEventListener('message', onMessage);
                if (own) target.send = original;
                else delete target.send;
            });
        }
        for (const [socket, stop] of [...this.sockets]) {
            if (current.has(socket)) continue;
            stop();
            this.sockets.delete(socket);
        }
    }

    /** Stop watching every socket. What was seen is kept (`reset` forgets it). */
    unwatch(): void {
        for (const stop of this.sockets.values()) stop();
        this.sockets.clear();
    }

    /** A new join attempt: nothing from the last one counts. */
    reset(): void {
        this.exchanges.clear();
        this.progressAt = null;
    }

    /**
     * Is a pairing still under way in signaling: an offer this side sent
     * that Trystero has not yet let go unanswered, or an exchange answered
     * recently enough that ICE is still being given its chance?
     */
    inProgress(): boolean {
        const now = this.now();
        this.expire(now);
        for (const exchange of this.exchanges.values()) {
            if (exchange.answeredAt === null) {
                if (exchange.role === 'offerer' && now - exchange.startedAt < TRYSTERO_OFFER_TTL_MS) return true;
                if (exchange.role === 'answerer' && now - exchange.startedAt < TRYSTERO_ANSWERED_TTL_MS) return true;
            } else if (now - exchange.answeredAt < TRYSTERO_ANSWERED_TTL_MS) {
                return true;
            }
        }
        return false;
    }

    /** The last offer, answer or candidate seen either way, or null. */
    lastProgressAt(): number | null {
        return this.progressAt;
    }

    private frame(relay: number, data: unknown, direction: 'in' | 'out'): void {
        this.tap?.(relay, data, direction);
        const payload = signalingPayload(data, direction);
        if (!payload) return;
        const now = this.now();
        this.progressAt = now;
        this.expire(now);
        const known = this.exchanges.get(payload.offerId);
        if (payload.kind === 'offer') {
            const role = direction === 'out' ? 'offerer' : 'answerer';
            if (known && known.role !== role) return;
            const exchange = known ?? this.open(payload.offerId, role, now);
            exchange.relays.add(relay);
            return;
        }
        if (payload.kind !== 'answer' || !known || known.answeredAt !== null) return;
        // An answer goes the opposite way to its offer.
        if ((known.role === 'offerer') !== (direction === 'in')) return;
        known.answeredAt = now;
        const took = seconds(now - known.startedAt);
        this.report(known.role === 'offerer'
            ? `offer→answer ${took} via relay ${relay} (offer on ${relayList(known.relays)})`
            : `answered in ${took} (offer via relay ${relayList(known.relays)}${known.hiddenAtStart ? ', hidden' : ''})`);
    }

    private open(offerId: string, role: Exchange['role'], now: number): Exchange {
        const exchange: Exchange = {
            role, startedAt: now, relays: new Set(), hiddenAtStart: this.hidden(), answeredAt: null, expiredReported: false,
        };
        this.exchanges.set(offerId, exchange);
        while (this.exchanges.size > EXCHANGE_CAP) {
            const oldest = this.exchanges.keys().next().value;
            if (oldest === undefined) break;
            this.exchanges.delete(oldest);
        }
        return exchange;
    }

    /** Say once of each offer this side sent that ran out its TTL unanswered. */
    private expire(now: number): void {
        for (const exchange of this.exchanges.values()) {
            if (exchange.role !== 'offerer' || exchange.answeredAt !== null || exchange.expiredReported) continue;
            if (now - exchange.startedAt < TRYSTERO_OFFER_TTL_MS) continue;
            exchange.expiredReported = true;
            this.report(`offer unanswered (on ${relayList(exchange.relays)})`);
        }
    }
}
