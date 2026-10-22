import type { BrowserContext, WebSocketRoute } from '@playwright/test';
import { PARTY_SIGNALING_RELAYS } from '@pmd-app/shared/config/signaling.config';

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
 * Chromium, host to host on this machine. That browser is launched with mDNS
 * host candidates off (`dojo-seal.spec.ts`'s `MDNS_OFF`): Chromium resolves
 * Chromium's `.local` names on some boxes (`docs/audit/1406-ios-party.md`
 * §1) and not on the e2e runner, where ICE then failed on every round.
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
 * One `LocalSignalling` per spec, shared by every context it routes, with one
 * fan-out per relay URL: six relays, each forwarding, as on the network.
 */

interface Filter {
    kinds?: number[];
    '#x'?: string[];
}

interface NostrEvent {
    id: string;
    kind: number;
    tags: string[][];
}

/** One relay URL's subscriptions, keyed by socket and then subId. */
class RelayHub {
    private readonly subs = new Map<WebSocketRoute, Map<string, Filter[]>>();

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
            socket.send(JSON.stringify(['OK', event.id, true, '']));
            for (const { socket: to, subId } of this.matching(event)) {
                to.send(JSON.stringify(['EVENT', subId, event]));
            }
        }
    }

    private *matching(event: NostrEvent): Generator<{ socket: WebSocketRoute; subId: string }> {
        const topics = event.tags.filter(tag => tag[0] === 'x').map(tag => tag[1]);
        for (const [socket, bySub] of this.subs) {
            for (const [subId, filters] of bySub) {
                if (filters.some(f => matches(f, event.kind, topics))) yield { socket, subId };
            }
        }
    }
}

function matches(filter: Filter, kind: number, topics: string[]): boolean {
    if (filter.kinds && !filter.kinds.includes(kind)) return false;
    if (filter['#x'] && !filter['#x'].some(topic => topics.includes(topic))) return false;
    return true;
}

export interface LocalSignalling {
    /** Answer this context's party signalling sockets locally. Call before the page loads. */
    route(context: BrowserContext): Promise<void>;
}

/** Normalised the way the browser reports it, so `wss://host` and `wss://host/` are one relay. */
const relayKey = (url: string | URL): string => {
    const parsed = new URL(url);
    return `${parsed.host}${parsed.pathname.replace(/\/$/, '')}`;
};

export function localSignalling(): LocalSignalling {
    const hubs = new Map(PARTY_SIGNALING_RELAYS.map(url => [relayKey(url), new RelayHub()]));
    return {
        async route(context) {
            await context.routeWebSocket(
                url => hubs.has(relayKey(url)),
                socket => hubs.get(relayKey(socket.url()))!.attach(socket),
            );
        },
    };
}
