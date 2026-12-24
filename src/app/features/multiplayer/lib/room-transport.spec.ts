import { afterEach, describe, expect, it, vi } from 'vitest';
import type { Room as TrysteroRoom, RoomError } from 'trystero';
import { importInstalledTrysteroCore, importInstalledTrysteroNostr } from '../../../../testing/installed-trystero';
import { adaptRoom, ensurePromiseWithResolvers, type JoinError, type MessageAction } from './room-transport';

/**
 * The seam between the game's room and Trystero 0.27's
 * (docs/implementation/trystero-0-27.md): what the adapter turns into what,
 * and the three facts about the installed package the app leans on without a
 * type to hold them (one peer id per page, sockets back on return, a browser
 * without `Promise.withResolvers`).
 */

type Listener<A extends unknown[]> = (...args: A) => unknown;

/** A 0.27 room, played by the spec. */
function fakeRoom() {
    const subscribe = <A extends unknown[]>(listeners: Set<Listener<A>>) => (listener: Listener<A>) => {
        listeners.add(listener);
        return () => void listeners.delete(listener);
    };
    const joins = new Set<Listener<[{ peerId: string }]>>();
    const leaves = new Set<Listener<[{ peerId: string }]>>();
    const errors = new Set<Listener<[RoomError]>>();
    const messages = new Set<Listener<[unknown, { peerId: string; userId: string }]>>();
    const send = vi.fn(() => Promise.resolve());
    const direct = { getStats: () => undefined } as unknown as RTCPeerConnection;
    const room = {
        makeAction: () => ({ send, onMessage: subscribe(messages) }),
        onPeerJoin: subscribe(joins),
        onPeerLeave: subscribe(leaves),
        onError: subscribe(errors),
        getPeers: () => ({
            bob: { userId: 'u-bob', connection: direct, direct: true, hops: 1, roles: [] },
            far: { userId: 'u-far', connection: null, direct: false, hops: 2, roles: [] },
        }),
        ping: () => Promise.resolve(12),
        leave: () => Promise.resolve(),
    } as unknown as TrysteroRoom;
    return {
        room, send, direct, messages,
        join: (peerId: string) => joins.forEach(listener => listener({ peerId })),
        leave: (peerId: string) => leaves.forEach(listener => listener({ peerId })),
        fail: (code: RoomError['code']) =>
            errors.forEach(listener => listener({ code, peerId: 'secret', message: 'secret', appId: 'a', roomId: 'r' } as RoomError)),
        say: (data: unknown, peerId: string) => messages.forEach(listener => listener(data, { peerId, userId: `u-${peerId}` })),
    };
}

describe('adaptRoom', () => {
    it('hands joins and leaves over as peer ids, to whoever listens at that moment', () => {
        const fake = fakeRoom();
        const room = adaptRoom(fake.room);
        const heard: string[] = [];
        fake.join('early');
        room.onPeerJoin = id => heard.push(`+${id}`);
        room.onPeerLeave = id => heard.push(`-${id}`);
        fake.join('bob');
        fake.leave('bob');
        expect(heard).toEqual(['+bob', '-bob']);
    });

    it('lists peers as their connections, and leaves out one with none of its own', () => {
        const fake = fakeRoom();
        expect(adaptRoom(fake.room).getPeers()).toEqual({ bob: fake.direct });
    });

    it('gives a channel one receiver: assigning replaces it, null stops it', () => {
        const fake = fakeRoom();
        const action: MessageAction = adaptRoom(fake.room).makeAction('chat');
        // Nobody listens yet: Trystero must know, so it holds what arrives.
        expect(fake.messages.size).toBe(0);
        const heard: unknown[] = [];
        action.onMessage = () => heard.push('first');
        action.onMessage = (data, context) => heard.push([data, context]);
        fake.say('hi', 'bob');
        expect(heard).toEqual([['hi', { peerId: 'bob' }]]);
        action.onMessage = null;
        fake.say('again', 'bob');
        expect(heard).toHaveLength(1);
        expect(fake.messages.size).toBe(0);
    });

    it('sends with the options it was given, and with none for a broadcast', () => {
        const fake = fakeRoom();
        const action = adaptRoom(fake.room).makeAction<string>('chat');
        void action.send('all');
        void action.send('one', { target: 'bob' });
        expect(fake.send.mock.calls).toEqual([['all'], ['one', { target: 'bob' }]]);
    });

    it('reports the join failures the game tells apart, by code alone', () => {
        const fake = fakeRoom();
        const errors: JoinError[] = [];
        adaptRoom(fake.room, { onJoinError: error => errors.push(error) });
        for (const code of ['peer-connect-failed', 'decrypt-failed', 'handshake-failed', 'identity-failed', 'relay-failed', 'peer-error', 'room-full'] as const) {
            fake.fail(code);
        }
        expect(errors).toEqual([
            { code: 'peer-connect-failed' }, { code: 'decrypt-failed' }, { code: 'handshake-failed' }, { code: 'identity-failed' },
        ]);
    });
});

describe('ensurePromiseWithResolvers', () => {
    it('gives a browser without it one that settles both ways, and leaves a native one alone', async () => {
        class OldPromise<T> extends Promise<T> {}
        void Object.defineProperty(OldPromise, 'withResolvers', { value: undefined, configurable: true, writable: true });
        ensurePromiseWithResolvers(OldPromise);
        const old = OldPromise as unknown as {
            withResolvers<T>(): { promise: Promise<T>; resolve(value: T): void; reject(reason: unknown): void };
        };
        const kept = old.withResolvers<number>();
        kept.resolve(7);
        await expect(kept.promise).resolves.toBe(7);
        const broken = old.withResolvers<number>();
        broken.reject(new Error('no'));
        await expect(broken.promise).rejects.toThrow('no');

        const native = { withResolvers: () => undefined };
        const before = native.withResolvers;
        ensurePromiseWithResolvers(native);
        expect(native.withResolvers).toBe(before);
    });
});

describe('the installed Trystero 0.27', () => {
    afterEach(() => {
        vi.unstubAllGlobals();
        vi.restoreAllMocks();
        vi.useRealTimers();
    });

    interface Installed {
        joinRoom(config: object, roomId: string): TrysteroRoom;
        getRelaySockets(): Record<string, unknown>;
    }

    it('gives a page one peer id for every room, before any relay is asked', async () => {
        const { joinRoom, getRelaySockets } = await importInstalledTrysteroNostr<Installed>();
        const idIn = async (roomId: string) => {
            const room = joinRoom({ appId: 'pmd-online', identity: 'none', relayConfig: { urls: [] } }, roomId);
            const { peerId } = await room.getSelf();
            await room.leave();
            return peerId;
        };
        const id = await idIn('own-peer-id');
        expect(id).toMatch(/^[0-9A-Za-z]{20}$/);
        expect(await idIn('party-QK7PW3')).toBe(id);
        expect(await idIn('party-QK7PW3')).toBe(id);
        expect(getRelaySockets()).toEqual({});
    });

    it('reconnects a relay the background closed as soon as the page is visible, and never closes one for being hidden', async () => {
        vi.useFakeTimers();
        const opened: { readyState: number; url: string; onopen?: () => void; onclose?: () => void; close(): void; closes: number }[] = [];
        vi.stubGlobal('WebSocket', class {
            readyState = 0;
            closes = 0;
            onopen?: () => void;
            onclose?: () => void;
            constructor(readonly url: string) {
                opened.push(this);
            }
            close() {
                this.closes += 1;
            }
        });
        let visibility: DocumentVisibilityState = 'visible';
        vi.spyOn(document, 'visibilityState', 'get').mockImplementation(() => visibility);
        const show = (next: DocumentVisibilityState) => {
            visibility = next;
            document.dispatchEvent(new Event('visibilitychange'));
        };
        const { makeSocket } = await importInstalledTrysteroCore<{
            makeSocket(url: string, onMessage: () => void): { close(): void };
        }>('relay-manager.mjs');
        const client = makeSocket('wss://relay.test', () => undefined);
        try {
            opened[0].readyState = 1;
            opened[0].onopen?.();
            show('hidden');
            expect(opened[0].closes).toBe(0);
            // The OS closes it in the background; its own retry is a backoff away.
            vi.spyOn(Math, 'random').mockReturnValue(0.99);
            opened[0].onclose?.();
            expect(opened).toHaveLength(1);
            show('visible');
            expect(opened).toHaveLength(2);
        } finally {
            client.close();
        }
    });
});
