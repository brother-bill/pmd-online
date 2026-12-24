import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import type { MessageAction } from '../lib/room-transport';

/** Trystero's send options, as its `MessageAction` declares them. */
type SendOptions = Parameters<MessageAction['send']>[1];
import type { TradeMessage } from '../lib/trade-protocol';
import { channelSend, classifySendFailure, settledPartySend, type PartyChannel } from './party-channel';

/**
 * Typed sends (audit PMD-09). Every party and world send used to be
 * `payload as never, { target } as never`, so a payload of the wrong shape,
 * or one meant for another channel, compiled. A channel now declares what it
 * sends once, where it is made, and `channelSend` is the one place that type
 * meets Trystero's `DataPayload`.
 *
 * The `@ts-expect-error` lines are the type half of this spec:
 * `pnpm run typecheck` (the spec project) fails if any of them compiles.
 */

const offer: TradeMessage = { k: 'offer', id: 'abcdefghijklmnopqrstu_', rev: 1, rows: [['oran_berry', 2]] };

function fakeAction(): Pick<MessageAction, 'send'> & { send: ReturnType<typeof vi.fn> } {
    return { send: vi.fn(() => Promise.resolve()) };
}

describe('channelSend', () => {
    it('hands a broadcast to Trystero with no options argument at all', async () => {
        const action = fakeAction();
        const seen = vi.fn();
        await channelSend<TradeMessage>(action, seen)(offer);
        expect(action.send).toHaveBeenCalledOnce();
        expect(action.send.mock.calls[0]).toEqual([offer]);
        expect(seen).toHaveBeenCalledExactlyOnceWith(offer, undefined);
    });

    it('hands a targeted send to Trystero as the caller wrote it', async () => {
        const action = fakeAction();
        const seen = vi.fn();
        const options = { target: 'peer-2' };
        await channelSend<TradeMessage>(action, seen)(offer, options);
        expect(action.send).toHaveBeenCalledExactlyOnceWith(offer, options);
        expect(action.send.mock.calls[0][1]).toBe(options);
        expect(seen).toHaveBeenCalledExactlyOnceWith(offer, 'peer-2');
    });

    it('lets the transport reject: the send promise is Trystero’s own', async () => {
        const action = { send: vi.fn(() => Promise.reject(new Error('closed'))) };
        await expect(channelSend<TradeMessage>(action, () => undefined)(offer)).rejects.toThrow('closed');
    });
});

/** Trystero 0.27's action-wire error: an `Error` with a `kind`. */
const trysteroError = (kind: string, message: string) => Object.assign(new Error(message), { kind });

describe('classifySendFailure', () => {
    it.each([
        ['stalled', trysteroError('disconnected', 'data channel stopped draining')],
        ['stalled', trysteroError('timeout', 'action offer timed out')],
        ['gone', trysteroError('disconnected', 'peer disconnected')],
        ['gone', trysteroError('aborted', 'operation aborted')],
        ['refused', trysteroError('rejected', 'too large')],
        ['error', new Error('action data cannot be undefined')],
        ['error', 'a string'],
        ['error', null],
    ])('reads %s', (expected, error) => {
        expect(classifySendFailure(error)).toBe(expected);
    });
});

describe('settledPartySend (PMD-ONLINE-1K)', () => {
    const hooks = (peers: readonly string[] | null) => ({
        beforeSend: vi.fn(),
        peers: () => peers,
        onPeerFailure: vi.fn(),
    });

    it('splits a broadcast to two or more peers into one targeted send each, and settles each on its own', async () => {
        let release!: () => void;
        const action = {
            send: vi.fn((_payload: unknown, options?: SendOptions) =>
                options?.target === 'bob'
                    ? new Promise<void>((_, reject) => { release = () => reject(trysteroError('disconnected', 'data channel stopped draining')); })
                    : Promise.resolve()),
        };
        const h = hooks(['alice', 'bob', 'carol']);
        const sending = settledPartySend<TradeMessage>(action, h)(offer);
        expect(action.send.mock.calls).toEqual([[offer, { target: 'alice' }], [offer, { target: 'bob' }], [offer, { target: 'carol' }]]);
        expect(h.beforeSend).toHaveBeenCalledExactlyOnceWith(offer, undefined);
        release();
        // Resolves, never rejects, and names the one peer that failed.
        await expect(sending).resolves.toBeUndefined();
        expect(h.onPeerFailure).toHaveBeenCalledExactlyOnceWith('bob', expect.objectContaining({ kind: 'disconnected' }));
    });

    it('keeps a broadcast to nobody or to one peer the one call it was, and names that peer', async () => {
        const action = { send: vi.fn(() => Promise.reject(trysteroError('disconnected', 'data channel stopped draining'))) };
        const one = hooks(['alice']);
        await expect(settledPartySend<TradeMessage>(action, one)(offer)).resolves.toBeUndefined();
        expect(action.send.mock.calls[0]).toEqual([offer]);
        expect(one.onPeerFailure).toHaveBeenCalledExactlyOnceWith('alice', expect.any(Error));

        const none = hooks([]);
        await settledPartySend<TradeMessage>(action, none)(offer);
        expect(none.onPeerFailure).toHaveBeenCalledExactlyOnceWith(null, expect.any(Error));

        const unlisted = hooks(null);
        await settledPartySend<TradeMessage>(action, unlisted)(offer);
        expect(unlisted.onPeerFailure).toHaveBeenCalledExactlyOnceWith(null, expect.any(Error));
    });

    it('hands a targeted send over as the caller wrote it, and settles it', async () => {
        const action = { send: vi.fn((_payload: unknown, _options?: SendOptions) => Promise.reject(trysteroError('timeout', 'action offer timed out'))) };
        const h = hooks(['alice', 'bob']);
        const options = { target: 'bob' };
        await expect(settledPartySend<TradeMessage>(action, h)(offer, options)).resolves.toBeUndefined();
        expect(action.send.mock.calls[0][1]).toBe(options);
        expect(h.onPeerFailure).toHaveBeenCalledExactlyOnceWith('bob', expect.any(Error));
    });

    it('settles a transport that throws instead of rejecting, and a failure handler that throws', async () => {
        const action = { send: vi.fn(() => { throw new Error('sync'); }) };
        const h = { ...hooks(['alice', 'bob']), onPeerFailure: vi.fn(() => { throw new Error('handler'); }) };
        await expect(settledPartySend<TradeMessage>(action, h)(offer)).resolves.toBeUndefined();
        expect(h.onPeerFailure).toHaveBeenCalledTimes(2);
    });
});

describe('PartyChannel types', () => {
    it('checks the payload and the target at the call site', () => {
        const action = fakeAction();
        const trade: Pick<PartyChannel<TradeMessage>, 'send'> = { send: channelSend<TradeMessage>(action, () => undefined) };
        const silent: Pick<PartyChannel<never>, 'send'> = { send: channelSend<never>(action, () => undefined) };

        void trade.send(offer);
        void trade.send(offer, { target: 'peer-2' });
        // @ts-expect-error a payload of another shape does not compile
        void trade.send({ k: 'offer', id: 'x' });
        // @ts-expect-error nor does another channel's payload
        void trade.send({ move: 'tackle' });
        // @ts-expect-error a targeted send names one peer
        void trade.send(offer, { target: ['peer-2', 'peer-3'] });
        // @ts-expect-error a channel that never declared what it sends sends nothing
        void silent.send({});

        // Every line above still runs: refusing them is the type checker's
        // job, not the channel's.
        expect(action.send).toHaveBeenCalledTimes(6);
    });
});

// Specs are bundled for the browser but execute in Node (vitest/jsdom), so
// reach process via globalThis (a bare `process` fails the bundle step).
const nodeProcess = (globalThis as { process?: { cwd(): string } }).process;
const SERVICE = join(nodeProcess?.cwd() ?? '', 'src/app/features/multiplayer/services/party-session.service.ts');

describe('PartySessionService sends', () => {
    const source = readFileSync(SERVICE, 'utf8');

    it('casts no payload or options to never (the cast PMD-09 removed)', () => {
        expect(source.match(/\bas never\b/g) ?? []).toEqual([]);
    });

    it('makes every channel through the typed helper, never a bare Trystero action', () => {
        // `room.makeAction` appears only inside the two `makeAction` helpers,
        // which wrap it in `admittedOnly` / `worldLogged`.
        const bare = source.match(/room\.makeAction</g) ?? [];
        expect(bare).toHaveLength(2);
        expect(source).toContain('this.admittedOnly<Out, In>(room, room.makeAction<In>(name), name)');
        expect(source).toContain('this.worldLogged<Out, In>(room.makeAction<In>(name), name)');
    });
});
