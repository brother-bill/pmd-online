import type { BrowserContext, WebSocketRoute } from '@playwright/test';
import { PARTY_SIGNALING_RELAYS } from '@pmd-app/features/multiplayer/config/signaling.config';
import { olderRoomTopic, olderTopicKind } from '@pmd-app/features/multiplayer/lib/older-page-watch';

/**
 * A stand-in for the party's Nostr signalling relays, so two pages in the
 * ORDINARY suite can form a real P2P party without touching the public
 * relays (operator's call on doc 62 §9 lane 7, 2026-10-16).
 *
 * The party room signals only through the six relays pinned in
 * `PARTY_SIGNALING_RELAYS`. `localSignalling().route` catches exactly those
 * sockets with Playwright's `context.routeWebSocket` and answers them here,
 * in the spec's own Node process: no port, no second process, no app seam and
 * no second config. The app opens the same six URLs a player's would; only
 * what answers them differs. Every other socket the page opens is untouched.
 * What pairs the pages afterwards is real WebRTC between two contexts of one
 * Chromium, through the worker's loopback TURN relay
 * (`helpers/turn-relay.ts`), so the pair never depends on the host's
 * network.
 *
 * It is NIP-01 reduced to what Trystero's Nostr strategy sends
 * (`@trystero-p2p/nostr`): `REQ <subId> <filter>` with `kinds` and `#x`,
 * `EVENT <event>` and `CLOSE <subId>`. A published event is fanned out to
 * every subscription on the same relay URL whose filter names its kind and
 * its `x` tag, the publisher's own included (a real relay does that too, and
 * Trystero ignores its own offers), and acknowledged with
 * `OK <id> true ""`. Nothing is stored: Trystero's events are ephemeral
 * kinds that a relay only forwards, so a subscriber sees what is published
 * after it subscribes and nothing before, as it would on the network.
 * Signatures are not checked; nothing here authenticates anybody, and the
 * relay is no part of what the seal binds (doc 62 §10.4).
 *
 * Time is checked, as the strictest of the pinned relays check it (strfry,
 * measured by `docs/audit/probe-signaling-skew.mjs` on 2026-12-04, doc 52
 * §8), against THIS process's clock: an ephemeral event whose `created_at`
 * is more than `EPHEMERAL_MAX_AGE_S` old is refused with `OK <id> false
 * "invalid: ephemeral event expired"`, one more than `FUTURE_MAX_S` ahead
 * with "invalid: created_at too late", and a subscription's `since` and
 * `until` filter what it is sent, as NIP-01 says. A page whose clock is off
 * therefore fails to pair here as it fails on the network, which is what
 * `party-clock-skew.spec.ts` needs. `refusals()` lists what was refused.
 *
 * One `LocalSignalling` per spec, shared by every context it routes, with one
 * fan-out per relay URL: six relays, each forwarding, as on the network.
 */

interface Filter {
    kinds?: number[];
    '#x'?: string[];
    since?: number;
    until?: number;
}

interface NostrEvent {
    id: string;
    kind: number;
    tags: string[][];
    created_at: number;
}

/** strfry's `rejectEphemeralEventsOlderThanSeconds` default. */
export const EPHEMERAL_MAX_AGE_S = 60;
/** strfry's `rejectEventsNewerThanSeconds` default. */
export const FUTURE_MAX_S = 900;

/** An event a relay refused, and why. */
export interface Refusal {
    reason: string;
    /** `created_at` minus this process's clock when it arrived, seconds. */
    skewS: number;
}

const isEphemeral = (kind: number) => kind >= 20_000 && kind < 30_000;

/** Why a relay like strfry would refuse this event now, or null when it takes it. */
function refusal(event: NostrEvent, nowS: number): string | null {
    if (typeof event.created_at !== 'number') return 'invalid: no created_at';
    if (event.created_at > nowS + FUTURE_MAX_S) return 'invalid: created_at too late';
    if (isEphemeral(event.kind) && event.created_at < nowS - EPHEMERAL_MAX_AGE_S) return 'invalid: ephemeral event expired';
    return null;
}

/** One relay URL's subscriptions, keyed by socket and then subId. */
class RelayHub {
    private readonly subs = new Map<WebSocketRoute, Map<string, Filter[]>>();

    constructor(private readonly refused: Refusal[]) {}

    attach(socket: WebSocketRoute): void {
        this.subs.set(socket, new Map());
        socket.onMessage(message => this.receive(socket, typeof message === 'string' ? message : message.toString()));
        socket.onClose(() => this.subs.delete(socket));
    }

    private receive(socket: WebSocketRoute, raw: string): void {
        let frame: unknown;
        try {
            frame = JSON.parse(raw);
        } catch {
            return;
        }
        if (!Array.isArray(frame)) return;
        const [type, ...rest] = frame as [unknown, ...unknown[]];
        if (type === 'REQ' && typeof rest[0] === 'string') {
            this.subs.get(socket)?.set(rest[0], rest.slice(1) as Filter[]);
        } else if (type === 'CLOSE' && typeof rest[0] === 'string') {
            this.subs.get(socket)?.delete(rest[0]);
        } else if (type === 'EVENT' && rest[0] && typeof rest[0] === 'object') {
            const event = rest[0] as NostrEvent;
            const nowS = Math.floor(Date.now() / 1000);
            const refused = refusal(event, nowS);
            if (refused) {
                this.refused.push({ reason: refused, skewS: event.created_at - nowS });
                socket.send(JSON.stringify(['OK', event.id, false, refused]));
                return;
            }
            socket.send(JSON.stringify(['OK', event.id, true, '']));
            this.forward(event);
        }
    }

    /** To every subscription that asked for it. */
    forward(event: NostrEvent): void {
        for (const { socket, subId } of this.matching(event)) socket.send(JSON.stringify(['EVENT', subId, event]));
    }

    private *matching(event: NostrEvent): Generator<{ socket: WebSocketRoute; subId: string }> {
        const topics = event.tags.filter(tag => tag[0] === 'x').map(tag => tag[1]);
        for (const [socket, bySub] of this.subs) {
            for (const [subId, filters] of bySub) {
                if (filters.some(f => matches(f, event, topics))) yield { socket, subId };
            }
        }
    }
}

function matches(filter: Filter, event: NostrEvent, topics: string[]): boolean {
    if (filter.kinds && !filter.kinds.includes(event.kind)) return false;
    if (filter['#x'] && !filter['#x'].some(topic => topics.includes(topic))) return false;
    if (typeof filter.since === 'number' && event.created_at < filter.since) return false;
    if (typeof filter.until === 'number' && event.created_at > filter.until) return false;
    return true;
}

export interface LocalSignalling {
    /** Answer this context's party signalling sockets locally. Call before the page loads. */
    route(context: BrowserContext): Promise<void>;
    /** Every event a relay refused so far, oldest first. */
    refusals(): readonly Refusal[];
    /** What a page of Trystero 0.26 puts on every relay as it tries party `code`: its announcement, and no more. */
    announceOlderPage(code: string): Promise<void>;
}

/** Normalised the way the browser reports it, so `wss://host` and `wss://host/` are one relay. */
const relayKey = (url: string | URL): string => {
    const parsed = new URL(url);
    return `${parsed.host}${parsed.pathname.replace(/\/$/, '')}`;
};

export function localSignalling(): LocalSignalling {
    const refused: Refusal[] = [];
    const hubs = new Map(PARTY_SIGNALING_RELAYS.map(url => [relayKey(url), new RelayHub(refused)]));
    return {
        refusals: () => refused,
        async announceOlderPage(code) {
            const topic = await olderRoomTopic('pmd-online', `party-${code}`);
            const event = {
                id: 'older-page',
                kind: olderTopicKind(topic),
                tags: [['x', topic]],
                created_at: Math.floor(Date.now() / 1000),
                content: JSON.stringify({ peerId: 'OlderPage00000000000' }),
            };
            for (const hub of hubs.values()) hub.forward(event);
        },
        async route(context) {
            await context.routeWebSocket(
                url => hubs.has(relayKey(url)),
                socket => hubs.get(relayKey(socket.url()))!.attach(socket),
            );
        },
    };
}
