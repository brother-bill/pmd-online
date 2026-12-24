import {
    joinRoom as joinTrysteroRoom,
    type DataPayload,
    type JoinRoomConfig,
    type MessageAction as TrysteroMessageAction,
    type Room as TrysteroRoom,
    type RoomError,
} from 'trystero';

/**
 * The room the game talks to, and the one file that knows how Trystero 0.27
 * spells it (docs/implementation/trystero-0-27.md).
 *
 * `PartySessionService` holds two rooms that must answer the same calls: a
 * P2P party (Trystero) and a Zosma world (`WorldRoom`, over a WebSocket).
 * This is the shape they share. It is the part of Trystero 0.26's `Room` the
 * game used: one receiver per channel, assigned to `onMessage`, and one
 * `onPeerJoin` / `onPeerLeave` that is handed a peer id. The game's own gate
 * depends on that shape (`PartySessionService.admittedOnly` wraps the one
 * receiver a channel has), so 0.27's `on*()` subscriptions stop here.
 *
 * What 0.27 changed under it, all handled in `joinRoom` below:
 *  - listeners are methods that return an unsubscribe, and get a context
 *    object instead of a peer id;
 *  - `getPeers()` lists `PeerInfo`, with the connection inside it;
 *  - a join's errors come from `room.onError` with a `code`, not from a
 *    third argument;
 *  - every room needs an identity. `identity: 'none'` keeps a page's ids
 *    made fresh per load, as `selfId` was, and stores nothing.
 */

export type { DataPayload, JoinRoomConfig };

/** Who a message came from. */
export interface MessageContext {
    readonly peerId: string;
}

/** One channel: a send, and the one receiver it has (null while nobody listens). */
export interface MessageAction<T = DataPayload> {
    send(data: T, options?: { target?: string | string[] | null }): Promise<void>;
    onMessage: ((data: T, context: MessageContext) => unknown) | null;
}

export interface Room {
    makeAction<T = DataPayload>(name: string): MessageAction<T>;
    onPeerJoin: ((peerId: string) => void) | null;
    onPeerLeave: ((peerId: string) => void) | null;
    /** The connected peers' own connections, by peer id. */
    getPeers(): Record<string, RTCPeerConnection>;
    ping(id: string): Promise<number>;
    leave(): Promise<void>;
}

/** A join that went wrong, as far as the game tells failures apart (`joinFailureCategory`). */
export interface JoinError {
    readonly code: 'peer-connect-failed' | 'decrypt-failed' | 'handshake-failed' | 'identity-failed';
}

export interface JoinRoomCallbacks {
    onJoinError?: (error: JoinError) => void;
}

/**
 * The `RoomError` codes the game hears. The rest stay Trystero's own:
 * `relay-failed` is already told from the relay sockets themselves
 * (`MpEventLogService`), `peer-error` is a link going down, which arrives as
 * a leave, and `room-full`, `banned` and `plugin-failed` belong to options
 * this game does not turn on (the cap is `MAX_PEERS`' own).
 */
function joinErrorOf(error: RoomError): JoinError | null {
    switch (error.code) {
        case 'peer-connect-failed':
        case 'decrypt-failed':
        case 'handshake-failed':
        case 'identity-failed':
            return { code: error.code };
        default:
            return null;
    }
}

/**
 * Trystero 0.27 calls `Promise.withResolvers` when it opens a relay socket,
 * leaves a room or sends a large payload. Safari has it from 17.4 and
 * Firefox from 121, and the game supports iOS 16 (`.browserslistrc`), where a
 * party would otherwise fail to open at all.
 */
export function ensurePromiseWithResolvers(target: object = Promise): void {
    if (typeof (target as { withResolvers?: unknown }).withResolvers === 'function') return;
    Object.defineProperty(target, 'withResolvers', {
        configurable: true,
        writable: true,
        value: function withResolvers<T>(this: PromiseConstructor) {
            let resolve!: (value: T | PromiseLike<T>) => void;
            let reject!: (reason?: unknown) => void;
            const promise = new this<T>((res, rej) => {
                resolve = res;
                reject = rej;
            });
            return { promise, resolve, reject };
        },
    });
}

/** One of Trystero's actions behind the assignable `onMessage`. */
function adaptAction<T>(action: TrysteroMessageAction<T>): MessageAction<T> {
    let handler: MessageAction<T>['onMessage'] = null;
    let unsubscribe: (() => void) | null = null;
    return {
        send: (data, options) => (options === undefined ? action.send(data) : action.send(data, options)),
        get onMessage() {
            return handler;
        },
        set onMessage(next) {
            unsubscribe?.();
            handler = next;
            // Subscribed only while somebody listens: what arrives before the
            // first receiver is Trystero's to hold for it.
            unsubscribe = next ? action.onMessage((data, context) => next(data, { peerId: context.peerId })) : null;
        },
    };
}

/** Trystero's room behind the shape above. */
export function adaptRoom(room: TrysteroRoom, callbacks: JoinRoomCallbacks = {}): Room {
    const adapted: Room = {
        makeAction: <T>(name: string) =>
            adaptAction<T>((room.makeAction as unknown as (namespace: string) => TrysteroMessageAction<T>)(name)),
        onPeerJoin: null,
        onPeerLeave: null,
        getPeers: () => {
            const connections: Record<string, RTCPeerConnection> = {};
            for (const [peerId, { connection }] of Object.entries(room.getPeers())) {
                // Null only for a peer reached through others (`scale()`), which this game does not use.
                if (connection) connections[peerId] = connection;
            }
            return connections;
        },
        ping: id => room.ping(id),
        leave: () => room.leave(),
    };
    room.onPeerJoin(({ peerId }) => adapted.onPeerJoin?.(peerId));
    room.onPeerLeave(({ peerId }) => adapted.onPeerLeave?.(peerId));
    room.onError(error => {
        const known = joinErrorOf(error);
        if (known) callbacks.onJoinError?.(known);
    });
    return adapted;
}

/** Open a P2P room. Throws where Trystero does (a room already joined, a bad config). */
export function joinRoom(config: JoinRoomConfig, roomId: string, callbacks?: JoinRoomCallbacks): Room {
    ensurePromiseWithResolvers();
    // Set on the caller's own object, not on a copy: Trystero reads
    // `turnConfig` off it again for every connection it builds, which is how
    // refreshed TURN credentials reach the next one (`applyTurnCredentials`).
    config.identity ??= 'none';
    return adaptRoom(joinTrysteroRoom(config, roomId), callbacks);
}

/**
 * This page's own peer id, asked of a room that signals to nobody: no relay
 * is given, so nothing is opened or announced, and it is left at once.
 * Trystero makes one key per page and app id and derives the peer id from it
 * (0.27, `identity.mjs`), so every later room has the id this one had.
 */
export async function readOwnPeerId(appId: string): Promise<string> {
    ensurePromiseWithResolvers();
    const room = joinTrysteroRoom({ appId, identity: 'none', relayConfig: { urls: [] } }, 'own-peer-id');
    try {
        return (await room.getSelf()).peerId;
    } finally {
        await room.leave();
    }
}
