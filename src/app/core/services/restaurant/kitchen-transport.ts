import type {
    CkByePayload,
    CkFramePayload,
    CkHelloPayload,
    CkHistPayload,
    CkHistReqPayload,
    CkIntentPayload,
    CkSnapPayload,
    CkSnapReqPayload,
} from '../../../shared/lib/kitchen/kitchen-protocol';
import { KITCHEN_ACTIONS } from '../../../shared/lib/kitchen/kitchen-protocol';
import {
    parseCkBye,
    parseCkFrame,
    parseCkHello,
    parseCkHist,
    parseCkHistReq,
    parseCkIntent,
    parseCkSnap,
    parseCkSnapReq,
} from '../../../shared/lib/kitchen/kitchen-parse';

/**
 * The café's transport seam (doc 45 §3.3, §3.6).
 *
 * `KitchenSession` speaks to exactly this and nothing else, so the same
 * session runs over three very different wires:
 *
 * - the party room (`PartyKitchenTransport` over `PartySessionService`'s
 *   eight `ck*` actions),
 * - solo and offline (`LoopbackKitchenTransport`: a room of one — this
 *   client is the host and hears nobody, which is the Play Yard's offline
 *   rule, and why solo is not a separate code path),
 * - the sync spec's lossy fake room (`src/testing/restaurant-sync.harness.ts`).
 *
 * Messages cross it TYPED: whatever carried them has already put them through
 * `kitchen-parse.ts` (`parseKitchenMessage` below), so a session never sees
 * a peer's raw bytes. `from` is always the transport's own idea of the
 * sender — the only honest answer to "who sent this".
 */

export type KitchenMessage =
    | { a: 'ckIntent'; p: CkIntentPayload }
    | { a: 'ckFrame'; p: CkFramePayload }
    | { a: 'ckHello'; p: CkHelloPayload }
    | { a: 'ckBye'; p: CkByePayload }
    | { a: 'ckSnapReq'; p: CkSnapReqPayload }
    | { a: 'ckSnap'; p: CkSnapPayload }
    | { a: 'ckHistReq'; p: CkHistReqPayload }
    | { a: 'ckHist'; p: CkHistPayload };

export interface KitchenTransport {
    readonly selfId: string;
    /** Broadcast when `to` is absent; targeted otherwise. Fire-and-forget: it may be lost. */
    send(message: KitchenMessage, to?: string): void;
    /** Every parsed `ck*` message from another peer. Returns an unsubscribe. */
    onMessage(handler: (message: KitchenMessage, from: string) => void): () => void;
    /** The transport saw a peer go (Trystero's `onPeerLeave`). Returns an unsubscribe. */
    onPeerLeave(handler: (peer: string) => void): () => void;
    /**
     * A peer connected (or reconnected). The session says hello to it, which
     * is how a chef who dropped and came back inside the grace is unparked.
     */
    onPeerJoin(handler: (peer: string) => void): () => void;
}

/** Raw bytes on action `action` → a typed message, or null (dropped). Never throws. */
export function parseKitchenMessage(action: string, raw: unknown): KitchenMessage | null {
    switch (action) {
        case KITCHEN_ACTIONS.intent: {
            const p = parseCkIntent(raw);
            return p ? { a: 'ckIntent', p } : null;
        }
        case KITCHEN_ACTIONS.frame: {
            const p = parseCkFrame(raw);
            return p ? { a: 'ckFrame', p } : null;
        }
        case KITCHEN_ACTIONS.hello: {
            const p = parseCkHello(raw);
            return p ? { a: 'ckHello', p } : null;
        }
        case KITCHEN_ACTIONS.bye: {
            const p = parseCkBye(raw);
            return p ? { a: 'ckBye', p } : null;
        }
        case KITCHEN_ACTIONS.snapReq: {
            const p = parseCkSnapReq(raw);
            return p ? { a: 'ckSnapReq', p } : null;
        }
        case KITCHEN_ACTIONS.snap: {
            const p = parseCkSnap(raw);
            return p ? { a: 'ckSnap', p } : null;
        }
        case KITCHEN_ACTIONS.histReq: {
            const p = parseCkHistReq(raw);
            return p ? { a: 'ckHistReq', p } : null;
        }
        case KITCHEN_ACTIONS.hist: {
            const p = parseCkHist(raw);
            return p ? { a: 'ckHist', p } : null;
        }
        default:
            return null;
    }
}

/**
 * Solo and offline: a room of one. Nothing is sent anywhere — the session
 * that owns it is the host, and a host delivers its own intents to itself
 * without the wire — and nothing ever arrives.
 */
export class LoopbackKitchenTransport implements KitchenTransport {
    constructor(readonly selfId = 'solo') {}

    send(): void {
        // A room of one: the host's own frames are applied where they are made.
    }

    onMessage(): () => void {
        return () => undefined;
    }

    onPeerLeave(): () => void {
        return () => undefined;
    }

    onPeerJoin(): () => void {
        return () => undefined;
    }
}

/**
 * The narrow slice of `PartySessionService` the café rides — declared here so
 * this file does not import the service (and a spec can hand it a stub).
 */
export interface KitchenPartyPort {
    readonly selfId: string;
    sendKitchen(message: KitchenMessage, to?: string): void;
    onKitchenMessage?: (message: KitchenMessage, fromPeerId: string) => void;
    onKitchenPeerLeave?: (peerId: string) => void;
    onKitchenPeerJoin?: (peerId: string) => void;
}

/**
 * The party room as a kitchen transport. The party service holds ONE handler
 * slot per channel (its house style); this adapter fans it out and clears
 * it again on the last unsubscribe, so a finished service leaves no hook
 * behind.
 */
export class PartyKitchenTransport implements KitchenTransport {
    private readonly messageHandlers = new Set<(message: KitchenMessage, from: string) => void>();
    private readonly leaveHandlers = new Set<(peer: string) => void>();
    private readonly joinHandlers = new Set<(peer: string) => void>();

    constructor(private readonly party: KitchenPartyPort) {}

    get selfId(): string {
        return this.party.selfId;
    }

    send(message: KitchenMessage, to?: string): void {
        this.party.sendKitchen(message, to);
    }

    onMessage(handler: (message: KitchenMessage, from: string) => void): () => void {
        this.messageHandlers.add(handler);
        this.party.onKitchenMessage = (message, from) => {
            for (const h of [...this.messageHandlers]) h(message, from);
        };
        return () => {
            this.messageHandlers.delete(handler);
            if (this.messageHandlers.size === 0) this.party.onKitchenMessage = undefined;
        };
    }

    onPeerLeave(handler: (peer: string) => void): () => void {
        this.leaveHandlers.add(handler);
        this.party.onKitchenPeerLeave = peer => {
            for (const h of [...this.leaveHandlers]) h(peer);
        };
        return () => {
            this.leaveHandlers.delete(handler);
            if (this.leaveHandlers.size === 0) this.party.onKitchenPeerLeave = undefined;
        };
    }

    onPeerJoin(handler: (peer: string) => void): () => void {
        this.joinHandlers.add(handler);
        this.party.onKitchenPeerJoin = peer => {
            for (const h of [...this.joinHandlers]) h(peer);
        };
        return () => {
            this.joinHandlers.delete(handler);
            if (this.joinHandlers.size === 0) this.party.onKitchenPeerJoin = undefined;
        };
    }
}
