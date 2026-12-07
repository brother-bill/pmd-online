import { TestBed } from '@angular/core/testing';
import { NEVER } from 'rxjs';
import { createEnvironmentInjector, EnvironmentInjector, runInInjectionContext } from '@angular/core';
import type { joinRoom } from 'trystero';
import type { Mock } from 'vitest';
import { JOIN_ROOM, PartySessionService } from './party-session.service';
import { PartyVoteService, PartyVoteCancelledError, PartyVoteUnsupportedError } from './party-vote.service';
import { SaveService } from '../../../core/services/save/save.service';
import { BALANCE } from '../../../shared/config/balance.config';
import type { VoteResult } from '../lib/party-vote';
import { TurnCredentialsService } from './turn-credentials.service';
import { NO_TURN } from '../../../../testing/turn-credentials.fixture';

// Same broadcast mesh as party-session-full.spec.ts; real session channel registration and parsers.
interface Action {
    send: Mock<(payload: unknown, options?: { target: string }) => Promise<void>>;
    onMessage?: (payload: unknown, context: { peerId: string }) => void;
}

interface FakeRoom {
    peerId: string;
    actions: Map<string, Action>;
    connected: Set<string>;
    onPeerJoin?: (peerId: string) => void;
    onPeerLeave?: (peerId: string) => void;
}

function partyBus() {
    const rooms: FakeRoom[] = [];
    const fake: typeof joinRoom = (() => {
        const room: FakeRoom = {
            peerId: `peer-${rooms.length}`,
            actions: new Map(),
            connected: new Set(),
        };
        rooms.push(room);
        return {
            makeAction: (name: string) => {
                const action: Action = {
                    send: vi.fn((payload: unknown, options?: { target: string }) => {
                        for (const other of rooms) {
                            if (other === room || !room.connected.has(other.peerId)) continue;
                            if (options && options.target !== other.peerId) continue;
                            other.actions.get(name)?.onMessage?.(payload, { peerId: room.peerId });
                        }
                        return Promise.resolve();
                    }),
                };
                room.actions.set(name, action);
                return action;
            },
            getPeers: () => Object.fromEntries([...room.connected].map(id => [id, {}])),
            leave: () => {
                for (const other of rooms) {
                    if (!room.connected.delete(other.peerId)) continue;
                    other.connected.delete(room.peerId);
                    other.onPeerLeave?.(room.peerId);
                }
                return Promise.resolve();
            },
            set onPeerJoin(handler: (peerId: string) => void) {
                room.onPeerJoin = handler;
            },
            set onPeerLeave(handler: (peerId: string) => void) {
                room.onPeerLeave = handler;
            },
        } as unknown as ReturnType<typeof joinRoom>;
    }) as unknown as typeof joinRoom;
    TestBed.overrideProvider(JOIN_ROOM, { useValue: fake });

    const linkPeers = (a: FakeRoom, b: FakeRoom): void => {
        a.connected.add(b.peerId);
        b.connected.add(a.peerId);
        a.onPeerJoin?.(b.peerId);
        b.onPeerJoin?.(a.peerId);
    };
    return { rooms, linkPeers };
}


describe('PartyVoteService broadcast mesh', () => {
    const sessions: PartySessionService[] = [];
    const injectors: EnvironmentInjector[] = [];
    beforeEach(() => {
        vi.useFakeTimers();
        TestBed.configureTestingModule({ providers: [{ provide: TurnCredentialsService, useValue: NO_TURN }, { provide: SaveService, useValue: {
            profileChanges: () => NEVER,
            getProfile: async () => ({ teamName: 'Team', rankPoints: 0 }),
            getLeader: async () => ({ species: 'Pikachu' }),
        } }] });
    });
    afterEach(async () => {
        injectors.splice(0).forEach(injector => injector.destroy());
        await Promise.all(sessions.splice(0).map(session => session.leaveParty()));
        TestBed.resetTestingModule();
        vi.restoreAllMocks();
        vi.useRealTimers();
    });
    async function mesh(count = 8) {
        const bus = partyBus();
        const services: PartyVoteService[] = [];
        for (let i = 0; i < count; i++) {
            const session = TestBed.runInInjectionContext(() => new PartySessionService());
            Object.defineProperty(session, 'selfId', { value: `peer-${i}` });
            sessions.push(session);
            await session.joinParty('ABCDEF', i === 0 ? 'create' : 'join');
            const injector = createEnvironmentInjector([{ provide: PartySessionService, useValue: session }], TestBed.inject(EnvironmentInjector));
            injectors.push(injector);
            services.push(runInInjectionContext(injector, () => new PartyVoteService()));
        }
        for (let i = 0; i < count; i++) for (let j = i + 1; j < count; j++) bus.linkPeers(bus.rooms[i], bus.rooms[j]);
        let voters = sessions.map(session => session.selfId);
        const run = (i: number, choose: Promise<string | null>, voteId = 'vote-1', signal?: AbortSignal) => {
            const result = services[i].run({
            voteId, options: ['fight', 'leave'], tieBreak: 'leave', voters: () => voters,
            hostId: () => voters[0], choose, signal,
            });
            void result.catch(() => undefined); // Departed sessions now cancel their pending vote.
            return result;
        };
        return { services, bus, run, leave: async (i: number) => {
            voters = voters.filter(id => id !== sessions[i].selfId);
            await sessions[i].leaveParty();
        } };
    }
    function legacyPresence(bus: ReturnType<typeof partyBus>, peer: number): void {
        const raw = { ...sessions[peer].localPresence() };
        delete raw.partyVoteVersion;
        for (const room of bus.rooms) if (room.peerId !== sessions[peer].selfId) {
            room.actions.get('presence')?.onMessage?.(raw, { peerId: sessions[peer].selfId });
        }
    }
    it('refuses an old host or mixed unsupported voter before opening a timed vote', async () => {
        const { bus, run } = await mesh(3);
        expect(sessions.every(session => session.supportsPartyVotes())).toBe(true);
        legacyPresence(bus, 0);
        expect(sessions[1].supportsPartyVotes()).toBe(false);
        await expect(run(1, new Promise(() => {}))).rejects.toBeInstanceOf(PartyVoteUnsupportedError);
        legacyPresence(bus, 2);
        await expect(run(0, new Promise(() => {}))).rejects.toBeInstanceOf(PartyVoteUnsupportedError);
    });
    it('cancels an active choice on capability loss, then allows a real vote after that peer departs', async () => {
        const { bus, run, leave } = await mesh(3);
        const first = run(0, new Promise(() => {}));
        const second = run(1, new Promise(() => {}));
        const rejected = Promise.all([
            expect(first).rejects.toBeInstanceOf(PartyVoteUnsupportedError),
            expect(second).rejects.toBeInstanceOf(PartyVoteUnsupportedError),
        ]);
        legacyPresence(bus, 2);
        await vi.advanceTimersByTimeAsync(BALANCE.partyVoteRetryMs);
        await rejected;
        await leave(2);
        expect(sessions[0].supportsPartyVotes()).toBe(true);
        const a = run(0, Promise.resolve('fight'), 'after-departure');
        const b = run(1, Promise.resolve('fight'), 'after-departure');
        expect(await a).toMatchObject({ option: 'fight', reason: 'all-in' });
        expect(await b).toEqual(await a);
    });

    it('resolves seven choices plus one AFK abstention at the deadline', async () => {
        const { services, run } = await mesh();
        const interval = vi.spyOn(globalThis, 'setInterval');
        const clear = vi.spyOn(globalThis, 'clearInterval');
        const promises = services.map((_, i) => run(i, i === 7 ? new Promise(() => {}) : Promise.resolve('fight')));
        let result: VoteResult | undefined;
        void promises[0].then(value => { result = value; });
        await vi.advanceTimersByTimeAsync(BALANCE.partyVoteTimeoutMs - 1);
        expect(result).toBeUndefined();
        expect(services[0].progress()).toMatchObject({ voted: 7, expected: 8 });
        await vi.advanceTimersByTimeAsync(1);
        const results = await Promise.all(promises);
        expect(results.every(value => value.option === 'fight' && value.reason === 'timeout' && value.tally['fight'] === 7)).toBe(true);
        const voteTimers = interval.mock.calls.flatMap((call, i) => call[1] === BALANCE.partyVoteRetryMs ? [interval.mock.results[i].value] : []);
        expect(voteTimers).toHaveLength(8);
        for (const timer of voteTimers) expect(clear).toHaveBeenCalledWith(timer);
    });
    it('keeps the first arrival deadline when the host opens the vote late', async () => {
        const { run, services } = await mesh();
        const firstArrival = Date.now();
        const promises = Array.from({ length: 7 }, (_, i) => run(i + 1, Promise.resolve('fight')));
        await vi.advanceTimersByTimeAsync(BALANCE.partyVoteTimeoutMs);
        const host = await run(0, new Promise(() => {}));
        expect(host).toMatchObject({ option: 'fight', reason: 'timeout', tally: { fight: 7, leave: 0 } });
        expect(services[0].progress().deadlineAt).toBe(firstArrival + BALANCE.partyVoteTimeoutMs);
        expect(await Promise.all(promises)).toEqual(Array.from({ length: 7 }, () => host));
    });
    it('keeps a buffered choice when its voter leaves before the host opens the vote', async () => {
        const { run, leave, services } = await mesh(3);
        const departed = run(2, Promise.resolve('fight'));
        // This peer's promise belongs to a departed session, not the verdict mesh.
        void departed;
        await vi.advanceTimersByTimeAsync(0);
        await leave(2);
        const other = run(1, Promise.resolve('leave'));
        const host = await run(0, Promise.resolve('fight'));
        expect(host).toMatchObject({ option: 'fight', tally: { fight: 2, leave: 1 } });
        expect(await other).toEqual(host);
        expect(services[0].progress().deadlineAt).not.toBeNull();
    });
    it('retries a dropped arrival and choice until the host acknowledges with a result', async () => {
        const { run, bus } = await mesh();
        // The first two votes peer 7 sends are lost whole: a broadcast to
        // seven peers is seven targeted transport sends (`settledPartySend`),
        // so the drop is made where the vote leaves the session.
        const sendVote = vi.spyOn(sessions[7], 'sendVote');
        sendVote.mockImplementationOnce(() => undefined).mockImplementationOnce(() => undefined);
        const sender = bus.rooms[7].actions.get('pVote')!.send;
        const promises = Array.from({ length: 8 }, (_, i) => run(i, Promise.resolve('fight')));
        await vi.advanceTimersByTimeAsync(BALANCE.partyVoteRetryMs);
        const results = await Promise.all(promises);
        expect(results.every(result => result.reason === 'all-in' && result.tally['fight'] === 8)).toBe(true);
        expect(sendVote).toHaveBeenCalledTimes(3);
        // Only the third reached the wire, once to each of the seven others.
        expect(sender).toHaveBeenCalledTimes(7);
        await vi.advanceTimersByTimeAsync(BALANCE.partyVoteRetryMs);
        expect(sendVote).toHaveBeenCalledTimes(3);
    });
    it('hands broadcast ballots to the new host when the old host leaves', async () => {
        const { run, leave } = await mesh();
        const promises = Array.from({ length: 8 }, (_, i) => run(i, i === 0 ? new Promise(() => {}) : Promise.resolve('fight')));
        await vi.advanceTimersByTimeAsync(0);
        await leave(0);
        const results = await Promise.all(promises.slice(1));
        expect(results.every(result => result.option === 'fight' && result.reason === 'left' && result.tally['fight'] === 7)).toBe(true);
    });
    // Player reports 2026-12-06/07: the floor host never opened the vote
    // (it never got the scene), so nobody settled it and every guest sat on
    // the question until a reload.
    it('settles on each guest when the host never opens the vote and one voter never answers', async () => {
        const { run, services } = await mesh(3);
        const promises = [run(1, Promise.resolve('leave')), run(2, new Promise(() => {}))];
        let settled = 0;
        for (const promise of promises) void promise.then(() => settled++);
        await vi.advanceTimersByTimeAsync(BALANCE.partyVoteTimeoutMs + BALANCE.partyVoteHostGraceMs - BALANCE.partyVoteRetryMs);
        expect(settled).toBe(0);
        await vi.advanceTimersByTimeAsync(BALANCE.partyVoteRetryMs);
        const results = await Promise.all(promises);
        expect(results[0]).toMatchObject({ option: 'leave', reason: 'timeout', tally: { fight: 0, leave: 1 } });
        expect(results[1]).toEqual(results[0]);
        // A host that opens it late reaches the same verdict from the same ballots.
        expect(await run(0, new Promise(() => {}))).toEqual(results[0]);
        expect(services[1].progress().deadlineAt).not.toBeNull();
    });
    it('a host that counts only itself still sends the party its verdict', async () => {
        const { services } = await mesh(2);
        const guest = services[1].run({
            voteId: 'vote-1', options: ['fight', 'leave'], tieBreak: 'fight',
            voters: () => ['peer-0', 'peer-1'], hostId: () => 'peer-0', choose: new Promise(() => {}),
        });
        const host = await services[0].run({
            voteId: 'vote-1', options: ['fight', 'leave'], tieBreak: 'fight',
            voters: () => ['peer-0'], hostId: () => 'peer-0', choose: Promise.resolve('leave'),
        });
        expect(host).toMatchObject({ option: 'leave', reason: 'all-in' });
        expect(await guest).toEqual(host);
    });
    it('a guest that counts only itself still waits on the host, not on its own pick alone', async () => {
        const { services } = await mesh(2);
        const guest = services[1].run({
            voteId: 'vote-1', options: ['fight', 'leave'], tieBreak: 'fight',
            voters: () => ['peer-1'], hostId: () => 'peer-0', choose: new Promise(() => {}),
        });
        expect(services[1].progress().deadlineAt).not.toBeNull();
        const host = services[0].run({
            voteId: 'vote-1', options: ['fight', 'leave'], tieBreak: 'fight',
            voters: () => ['peer-0', 'peer-1'], hostId: () => 'peer-0', choose: Promise.resolve('leave'),
        });
        await vi.advanceTimersByTimeAsync(BALANCE.partyVoteTimeoutMs);
        expect(await host).toMatchObject({ option: 'leave', reason: 'timeout' });
        expect(await guest).toEqual(await host);
    });
    it('re-broadcasts a cached host result to a late arrival', async () => {
        const { run } = await mesh();
        const initial = Array.from({ length: 7 }, (_, i) => run(i, Promise.resolve('fight')));
        await vi.advanceTimersByTimeAsync(BALANCE.partyVoteTimeoutMs);
        const results = await Promise.all(initial);
        expect(await run(7, new Promise(() => {}))).toEqual(results[0]);
        expect(await run(7, Promise.resolve('leave'))).toEqual(results[0]);
    });
    it('ignores a result from a non-host and keeps retrying ballots', async () => {
        const { run } = await mesh();
        const pending = run(0, Promise.resolve('fight'));
        sessions[0].onVoteMessage?.({ kind: 'result', result: { voteId: 'vote-1', option: 'leave', tally: { fight: 0, leave: 8 }, reason: 'all-in' } }, 'peer-1');
        await vi.advanceTimersByTimeAsync(BALANCE.partyVoteTimeoutMs);
        expect((await pending).option).toBe('fight');
    });
    it('settles a departed session and removes its vote retry timer', async () => {
        const { run, leave } = await mesh(2);
        const pending = run(0, new Promise(() => {}));
        const rejected = expect(pending).rejects.toBeInstanceOf(PartyVoteCancelledError);
        await leave(0);
        await rejected;
    });

    it('cancels on abort and clears cached results when leaving a room', async () => {
        const { run, leave } = await mesh(1);
        expect((await run(0, Promise.resolve('fight'))).option).toBe('fight');
        await leave(0);
        expect((await run(0, Promise.resolve('leave'))).option).toBe('leave');
        const controller = new AbortController();
        const pending = run(0, new Promise(() => {}), 'solo-cancel', controller.signal);
        const rejected = expect(pending).rejects.toBeInstanceOf(PartyVoteCancelledError);
        controller.abort();
        await rejected;
    });

    it('resolves without an active session, including an explicit solo abstention', async () => {
        const { run, services } = await mesh();
        await sessions[0].leaveParty();
        const interval = vi.spyOn(globalThis, 'setInterval');
        const result = await run(0, Promise.resolve(null));
        expect(result).toMatchObject({ option: 'leave', reason: 'all-in', tally: { fight: 0, leave: 0 } });
        expect(services[0].progress().deadlineAt).toBeNull();
        expect(interval).not.toHaveBeenCalled();
    });
    it('solo waits for a choice without creating a timer or deadline', async () => {
        const { services, run } = await mesh(1);
        const interval = vi.spyOn(globalThis, 'setInterval');
        let choose!: (option: string) => void;
        const promise = run(0, new Promise(resolve => { choose = resolve; }));
        expect(services[0].progress().deadlineAt).toBeNull();
        expect(interval).not.toHaveBeenCalled();
        await vi.advanceTimersByTimeAsync(BALANCE.partyVoteTimeoutMs * 2);
        choose('fight');
        expect((await promise).option).toBe('fight');
        expect(interval).not.toHaveBeenCalled();
    });
});
