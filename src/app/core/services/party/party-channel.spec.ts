import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import type { MessageAction } from 'trystero';
import type { TradeMessage } from '../../../shared/lib/multiplayer/trade-protocol';
import { channelSend, type PartyChannel } from './party-channel';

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
const SERVICE = join(nodeProcess?.cwd() ?? '', 'src/app/core/services/party/party-session.service.ts');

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
        expect(source).toContain('this.admittedOnly<Out, In>(room.makeAction<In>(name), name)');
        expect(source).toContain('this.worldLogged<Out, In>(room.makeAction<In>(name), name)');
    });
});
