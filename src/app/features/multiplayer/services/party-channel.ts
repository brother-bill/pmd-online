import type { DataPayload, MessageAction } from '../lib/room-transport';

/** A send to the one peer `target` names. */
export interface TargetedSend {
    readonly target: string;
}

/**
 * One party or world channel as `PartySessionService` holds it (audit
 * PMD-09). It is Trystero's `MessageAction` with `send` narrowed in two ways:
 *
 * - **the payload is `Out`, the channel's declared wire type.** Each channel
 *   names it once where it is made (`makeAction<TradeMessage>('trade')`), so
 *   every call site is checked: a payload of the wrong shape, or one meant
 *   for another channel, does not compile. Before this, every send was
 *   `payload as never, { target } as never`, and anything compiled.
 * - **a targeted send is `{ target: string }`**, one peer, which is the
 *   only kind this service makes. A broadcast passes no options.
 *
 * What ARRIVES stays `In`, by default Trystero's `DataPayload`: untrusted
 * JSON that goes through a `parse*` validator before it touches state (MP-1).
 * A channel names a narrower `In` only where its receive path already did
 * (`chat`, whose `ChatService` validates).
 *
 * `Out` is not constrained to `DataPayload` on purpose: a payload declared as
 * an `interface` has no index signature and so is never assignable to
 * Trystero's `JsonValue`, although it is plain JSON on the wire. That is why
 * the casts were there. `channelSend` is now the one place the two meet.
 */
export type PartyChannel<Out, In extends DataPayload = DataPayload> = Omit<MessageAction<In>, 'send'> & {
    send: (payload: Out, options?: TargetedSend) => Promise<void>;
};

/**
 * The `send` of a `PartyChannel`: hands the caller's own arguments to
 * `action.send` unchanged (no `options: undefined` added for a broadcast),
 * after `beforeSend` has seen the payload and its target.
 */
export function channelSend<Out, In extends DataPayload = DataPayload>(
    action: Pick<MessageAction<In>, 'send'>,
    beforeSend: (payload: Out, target: string | undefined) => void,
): PartyChannel<Out>['send'] {
    return (...args: [payload: Out, options?: TargetedSend]) => {
        beforeSend(args[0], args[1]?.target);
        // The one place a channel's declared `Out` meets Trystero's
        // `DataPayload` (see `PartyChannel` for why they cannot be related).
        return action.send(...(args as unknown as Parameters<MessageAction<In>['send']>));
    };
}

/**
 * Why one peer's send failed, read off Trystero's error (0.27 tags it with a
 * `kind`; see `@trystero-p2p/core`'s `action-wire`):
 *
 * - `stalled`: the peer's data channel stayed over its buffer threshold for
 *   Trystero's whole backpressure wait (10 s, "data channel stopped
 *   draining", PMD-ONLINE-1K), or a large transfer's offer was never
 *   answered (`timeout`). The link is up and nothing gets through: a
 *   stalled or half-dead peer.
 * - `gone`: the peer disconnected while the send waited, or the room is
 *   leaving. Trystero runs its own leave for that peer.
 * - `refused`: the peer turned a transfer down (too big for its bound).
 * - `error`: anything else, which is a bug on our side (an undefined
 *   payload, oversized metadata) and is reported as one.
 */
export type PeerSendFailure = 'stalled' | 'gone' | 'refused' | 'error';

export function classifySendFailure(error: unknown): PeerSendFailure {
    const kind = typeof error === 'object' && error !== null ? (error as { kind?: unknown }).kind : undefined;
    const message = error instanceof Error ? error.message : '';
    if (message.includes('stopped draining') || kind === 'timeout') return 'stalled';
    if (kind === 'disconnected' || kind === 'aborted') return 'gone';
    if (kind === 'rejected') return 'refused';
    return 'error';
}

/** What `settledPartySend` needs from the party room around the channel. */
export interface SettledSendHooks<Out> {
    /** Sees each send once, before anything leaves (the event log). */
    beforeSend: (payload: Out, target: string | undefined) => void;
    /**
     * The peers a broadcast goes to: Trystero's ACTIVE peers, the same set
     * its own broadcast uses (`room.getPeers()`). Null when the room cannot
     * list them, and then the broadcast is one Trystero call as before.
     */
    peers: () => readonly string[] | null;
    /**
     * One peer's send failed; `peerId` is null only for a broadcast the room
     * could not list. Never rethrows into the caller.
     */
    onPeerFailure: (peerId: string | null, error: unknown) => void;
}

/**
 * The `send` of a PARTY channel: like `channelSend`, but every peer's send
 * settles on its own and the returned promise never rejects.
 *
 * Trystero's broadcast is one `Promise.all` over the peers, so a peer whose
 * buffer never drains turns the whole send into a rejection ten seconds
 * later, naming nobody. Every call site fires and forgets (`void send(…)`),
 * so that rejection reached the window as an unhandled error
 * (PMD-ONLINE-1K) while the stalled peer stayed seated. Here a broadcast to
 * two or more peers is one targeted send per active peer (the same frames on
 * the wire: Trystero frames a broadcast once per peer anyway), so a failure
 * names its peer and the session can let that one go
 * (`PartySessionService.peerSendFailed`) while the others' sends finish as
 * they would have. A broadcast to nobody or to one peer already names its
 * peer, so it stays the one Trystero call it always was.
 */
export function settledPartySend<Out, In extends DataPayload = DataPayload>(
    action: Pick<MessageAction<In>, 'send'>,
    hooks: SettledSendHooks<Out>,
): PartyChannel<Out>['send'] {
    const send = action.send as unknown as (payload: Out, options?: TargetedSend) => Promise<void>;
    const settle = (peerId: string | null) => (error: unknown): void => {
        try {
            hooks.onPeerFailure(peerId, error);
        }
        catch {
            // A failing failure handler must not turn into the rejection this exists to stop.
        }
    };
    // A transport that throws instead of rejecting is settled the same way.
    const attempt = (peerId: string | null, run: () => Promise<void>): Promise<void> => {
        try {
            return run().catch(settle(peerId));
        }
        catch (error) {
            settle(peerId)(error);
            return Promise.resolve();
        }
    };
    return async (...args: [payload: Out, options?: TargetedSend]) => {
        const [payload, options] = args;
        hooks.beforeSend(payload, options?.target);
        if (options) return attempt(options.target, () => send(payload, options));
        const peers = hooks.peers();
        if (peers === null || peers.length <= 1) return attempt(peers?.[0] ?? null, () => send(payload));
        await Promise.all(peers.map(target => attempt(target, () => send(payload, { target }))));
    };
}
