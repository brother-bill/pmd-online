import type { RelaySignaling, RelaySocketState, SignalingFacts, SignalingHeard } from './connection-diagnostics';

/**
 * Did any signaling relay deliver anything for this room (doc 49 §6 item 5)?
 *
 * An open relay socket proves nothing: doc 49 §4's `all-dead` run had three
 * of four sockets open and paired nobody. What proves a relay works is an
 * event coming BACK from it, and a room always has one to wait for: Trystero
 * subscribes to the room's topic and then publishes its own announcement on
 * it, and a Nostr relay sends an event to every matching subscription, the
 * publisher's own included (measured on the pinned relays 2026-12-23, doc
 * 49 §6). So a room with nobody else in it still hears itself, and that is
 * what tells the three cases apart:
 *
 *  - nothing came back from any relay: signaling is not working for us
 *    (`none`), whoever is or is not in the room;
 *  - only our own announcement came back: a relay works and the room is, as
 *    far as it can say, empty (`own`);
 *  - somebody else's announcement or signal came: they are there (`peer`),
 *    and a pair that still fails is ICE's failure, not signaling's.
 *
 * Fed by `SignalingClock`, which already listens to the sockets. Kept from a
 * frame: nothing. Kept between frames, in memory only: the room's topic (a
 * hash) and our own peer id, to recognize the echo. What leaves here is
 * relay positions in `PARTY_SIGNALING_RELAYS`, a public list, and words.
 */

/** The event log's entry for what the relays did for a room; a bug report always carries the newest. */
export const SIGNALING_KIND = 'signaling';

/** A relay socket as the event log last read it. */
export interface RelaySocketReading {
    relay: number;
    state: RelaySocketState;
    /** Its messages are listened to (`SignalingClock.watches`). */
    watched: boolean;
}

/**
 * - `delivered`: at least one relay works for this room.
 * - `none`: none has delivered anything. Every socket closed counts, and so
 *   does every socket open and silent.
 * - `unknown`: it cannot be told (no sockets to read, or one we cannot hear).
 */
export type SignalingVerdict = 'delivered' | 'none' | 'unknown';

export function signalingVerdict(facts: SignalingFacts | null): SignalingVerdict {
    if (!facts || facts.relays.length === 0) return 'unknown';
    if (facts.heard !== 'none') return 'delivered';
    return facts.observed ? 'none' : 'unknown';
}

/** Relay positions as one tag: `1,3,6`, or `none`. */
export const relayPositions = (relays: readonly RelaySignaling[], which: (relay: RelaySignaling) => boolean): string =>
    relays.filter(which).map(({ relay }) => relay).sort((a, b) => a - b).join(',') || 'none';

/** The facts as searchable tags and as one event-log line: positions and words only. */
export function signalingTags(facts: SignalingFacts | null): Record<string, string> {
    const relays_open = facts?.relays.length ? relayPositions(facts.relays, ({ state }) => state === 'open') : 'unknown';
    // "none delivered" is only said of relays that could be heard.
    if (!facts || signalingVerdict(facts) === 'unknown') return { relays_open, relays_delivered: 'unknown', relays_refused: 'unknown', room_heard: 'unknown' };
    return {
        relays_open,
        relays_delivered: relayPositions(facts.relays, ({ delivered }) => delivered),
        relays_refused: relayPositions(facts.relays, ({ refused }) => refused),
        room_heard: facts.heard,
    };
}

interface NostrEvent {
    topic: string | null;
    /** The payload's `peerId`; null when it has none. */
    from: string | null;
    /** An offer, answer or candidate rather than an announcement. */
    signal: boolean;
}

/** The parts of an `EVENT` frame's event this reads, or null when it is not one of Trystero's. */
function readEvent(event: unknown): NostrEvent | null {
    if (typeof event !== 'object' || event === null) return null;
    const { tags, content } = event as { tags?: unknown; content?: unknown };
    if (typeof content !== 'string') return null;
    let payload: unknown;
    try {
        payload = JSON.parse(content);
    } catch {
        return null;
    }
    if (typeof payload !== 'object' || payload === null) return null;
    const { peerId, offerId } = payload as { peerId?: unknown; offerId?: unknown };
    const tag = Array.isArray(tags) ? tags.find((entry): entry is unknown[] => Array.isArray(entry) && entry[0] === 'x') : undefined;
    return {
        topic: typeof tag?.[1] === 'string' ? tag[1] : null,
        from: typeof peerId === 'string' ? peerId : null,
        signal: typeof offerId === 'string',
    };
}

export class SignalingDelivery {
    /** The room's topic and our own peer id, as our announcement carries them. */
    private topic: string | null = null;
    private self: string | null = null;
    private heard: SignalingHeard = 'none';
    private readonly announced = new Set<number>();
    private readonly delivered = new Set<number>();
    private readonly refused = new Set<number>();

    /** `first` runs once an attempt, when the first event for the room comes back. */
    constructor(private readonly first: (relay: number) => void) {}

    /** A new join attempt: nothing the last one heard counts. */
    reset(): void {
        this.topic = null;
        this.self = null;
        this.heard = 'none';
        this.announced.clear();
        this.delivered.clear();
        this.refused.clear();
    }

    /** One relay message, either way. */
    frame(relay: number, data: unknown, direction: 'in' | 'out'): void {
        if (typeof data !== 'string' || !/^\s*\[\s*"(?:EVENT|OK)"/.test(data)) return;
        let message: unknown;
        try {
            message = JSON.parse(data);
        } catch {
            return;
        }
        if (!Array.isArray(message)) return;
        if (message[0] === 'OK') {
            if (direction === 'in' && message[2] === false) this.refused.add(relay);
            return;
        }
        const event = readEvent(direction === 'out' ? message[1] : message[2]);
        if (!event) return;
        if (direction === 'out') {
            // An announcement goes to the room's own topic; a signal goes to one peer's.
            if (event.signal || event.topic === null) return;
            this.topic = event.topic;
            this.self = event.from;
            this.announced.add(relay);
            return;
        }
        // A signal is addressed to this page; anything else has to be on this
        // room's topic, or it is the last room's, still arriving.
        if (!event.signal && (event.topic === null || event.topic !== this.topic)) return;
        const isFirst = this.delivered.size === 0;
        this.delivered.add(relay);
        if (event.signal || event.from !== this.self) this.heard = 'peer';
        else if (this.heard === 'none') this.heard = 'own';
        if (isFirst) this.first(relay);
    }

    /** What this attempt heard, over the sockets as last read; null when they could not be read. */
    facts(sockets: readonly RelaySocketReading[] | null): SignalingFacts | null {
        if (!sockets) return null;
        return {
            relays: sockets.map(({ relay, state }) => ({
                relay,
                state,
                announced: this.announced.has(relay),
                delivered: this.delivered.has(relay),
                refused: this.refused.has(relay),
            })),
            heard: this.heard,
            observed: sockets.every(({ state, watched }) => state !== 'open' || watched),
        };
    }
}
