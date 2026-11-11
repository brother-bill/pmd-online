import type { DataPayload, MessageAction } from 'trystero';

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
