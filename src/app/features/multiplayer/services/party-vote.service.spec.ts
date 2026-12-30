import { TestBed } from '@angular/core/testing';
import { NEVER } from 'rxjs';
import { createEnvironmentInjector, EnvironmentInjector, runInInjectionContext } from '@angular/core';
import type { joinRoom } from '../lib/room-transport';
import type { Mock } from 'vitest';
import { JOIN_ROOM, PartySessionService } from './party-session.service';
import { PartyVoteService, PartyVoteCancelledError, PartyVoteUnsupportedError } from './party-vote.service';
import { SaveService } from '../../../core/services/save/save.service';
import { BALANCE } from '../../../shared/config/balance.config';
import type { VoteResult } from '../lib/party-vote';
import { PIT_ORDER_VERSION } from '../lib/protocol';
import { TurnCredentialsService } from './turn-credentials.service';
import { NO_TURN } from '../../../../testing/turn-credentials.fixture';
import { mulberry32 } from '@singularity/pmd-contracts';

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

/** Return true to lose this one delivery (`name` is the channel, `to` one receiver). */
type Drop = (name: string, payload: unknown, from: string, to: string) => boolean;

function partyBus() {
    const rooms: FakeRoom[] = [];
    const net: { drop: Drop | null } = { drop: null };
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
                            if (net.drop?.(name, payload, room.peerId, other.peerId)) continue;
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
    return { rooms, linkPeers, net };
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
        announce(bus, peer, { partyVoteVersion: undefined });
    }
    /** `peer` announces itself as another build does; an undefined field is one it does not send. */
    function announce(bus: ReturnType<typeof partyBus>, peer: number, build: { partyVoteVersion?: number; scv?: number; pov?: number; lnv?: number }): void {
        const raw = JSON.parse(JSON.stringify({ ...sessions[peer].localPresence(), ...build })) as unknown;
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
    it('a party with one older peer in it takes no shortcuts, and still votes', async () => {
        const { bus, leave } = await mesh(3);
        const takes = () => sessions.slice(0, 2).map(session => session.supportsShortcuts());
        expect(takes(), 'this build takes them, the switch off or on').toEqual([true, true]);
        for (const scv of [undefined, 0]) {
            announce(bus, 2, { scv });
            expect(takes(), String(scv)).toEqual([false, false]);
        }
        expect(sessions[0].supportsPartyVotes()).toBe(true);
        announce(bus, 2, { scv: 2 });
        expect(takes(), 'a later version').toEqual([true, true]);
        announce(bus, 2, { scv: undefined });
        await leave(2);
        for (const peer of [0, 1]) announce(bus, peer, { scv: 1 });
        expect(takes()).toEqual([true, true]);
        await leave(1);
        await leave(0);
        expect(sessions[0].supportsShortcuts(), 'alone').toBe(true);
    });
    it('a party with one older peer in it takes no run number on the way (doc 28 §3.1.4)', async () => {
        const { bus, leave } = await mesh(3);
        const takes = () => sessions.slice(0, 2).map(session => session.supportsLateNumber());
        expect(takes()).toEqual([true, true]);
        announce(bus, 2, { lnv: undefined });
        expect(takes()).toEqual([false, false]);
        await leave(2);
        expect(takes()).toEqual([true, true]);
    });
    it('a step of agreeing on one reaches the one member it is for, whole', async () => {
        await mesh(3);
        const heard = sessions.map(() => [] as unknown[]);
        sessions.forEach((session, i) => { session.onLateNumber = (...step) => heard[i].push(step); });
        const step = { step: 'offer' as const, runId: 'r', numberKey: crypto.randomUUID(), coatSalt: 9, fromFloor: 3 };
        sessions[0].sendLateNumber(step, sessions[1].selfId);
        await vi.waitFor(() => expect(heard[1]).toEqual([[step, sessions[0].selfId]]));
        expect(heard[2]).toEqual([]);
    });
    it('a peer whose presence has not come yet takes no shortcuts', async () => {
        const { bus } = await mesh(2);
        announce(bus, 1, { scv: 1 });
        expect(sessions[0].supportsShortcuts()).toBe(true);
        bus.rooms[0].connected.add('peer-new');
        expect(sessions[0].supportsShortcuts()).toBe(false);
    });
    it('a party lays the Pit in the order of a day only while every game in it lays the same floors (doc 106 §5.3)', async () => {
        const { bus } = await mesh(3);
        const alike = () => [sessions[0].supportsPitOrder(), sessions[0].peerLaysPitOrder('peer-2')];
        expect(alike(), 'this build says so, the switch off or on').toEqual([true, true]);
        // 1 is the releases with the order and no mini bosses
        for (const pov of [undefined, 0, 1, PIT_ORDER_VERSION + 1]) {
            announce(bus, 2, { pov });
            expect(alike(), String(pov)).toEqual([false, false]);
            expect(sessions[0].namesOnOtherPitFloors(), String(pov)).toEqual([sessions[0].peers().find(peer => peer.peerId === 'peer-2')!.name]);
        }
        expect(sessions[0].peerLaysPitOrder('peer-1')).toBe(true);
        announce(bus, 2, { pov: PIT_ORDER_VERSION });
        expect(alike()).toEqual([true, true]);
        expect(sessions[0].namesOnOtherPitFloors()).toEqual([]);
        bus.rooms[0].connected.add('peer-new');
        expect(sessions[0].supportsPitOrder(), 'one whose presence has not come').toBe(false);
        expect(sessions[0].peerLaysPitOrder('peer-new')).toBe(false);
    });
    it('a run in the order of a day is told to the members who lay it alike, every other run to all', async () => {
        const { bus } = await mesh(3);
        const heard: string[] = [];
        bus.net.drop = (name, _payload, _from, to) => {
            if (name === 'runStart') heard.push(to);
            return false;
        };
        const tell = (extras?: { pitDay: string; pitRule: number }) => {
            heard.length = 0;
            sessions[0].broadcastRunStart('the-pit', 7, extras);
            return [...heard];
        };
        const day = { pitDay: '2027-01-04', pitRule: 1 };
        expect(tell(day)).toEqual(['peer-1', 'peer-2']);
        announce(bus, 2, { pov: undefined });
        expect(tell(day)).toEqual(['peer-1']);
        expect(tell()).toEqual(['peer-1', 'peer-2']);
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
        // Three ballots, then one ack to the host for its verdict. The peers
        // that settled while the third ballot was still going out replay the
        // verdict to it, and those relays are not acked (they resend nothing).
        expect(sendVote).toHaveBeenCalledTimes(4);
        expect(sendVote.mock.calls[3]).toEqual([{ kind: 'ack', voteId: 'vote-1' }, 'peer-0']);
        // Only the third ballot reached the wire, once to each of the seven
        // others, and the ack once, to the host.
        expect(sender).toHaveBeenCalledTimes(8);
        await vi.advanceTimersByTimeAsync(BALANCE.partyVoteVerdictResendMs * 2);
        expect(sendVote).toHaveBeenCalledTimes(4);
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

    describe('everybody or no (doc 105 §7)', () => {
        async function asking(count: number) {
            const party = await mesh(count);
            let voters = sessions.map(session => session.selfId);
            const ask = (i: number, choose: Promise<string | null>) => {
                const result = party.services[i].run({
                    voteId: 'tunnel-1', options: ['yes', 'no'], tieBreak: 'no', unanimous: 'yes',
                    voters: () => voters, hostId: () => voters[0], choose,
                });
                void result.catch(() => undefined);
                return result;
            };
            return { ...party, ask, leave: async (i: number) => {
                voters = voters.filter(id => id !== sessions[i].selfId);
                await party.leave(i);
            } };
        }
        const yes = () => Promise.resolve('yes');
        const silent = () => new Promise<string | null>(() => {});

        it('all yes is a yes, on every client at once', async () => {
            const { ask } = await asking(3);
            const results = await Promise.all([ask(0, yes()), ask(1, yes()), ask(2, yes())]);
            for (const result of results) expect(result).toMatchObject({ option: 'yes', reason: 'all-in', tally: { yes: 3, no: 0 } });
        });

        it.each([['the host', 0], ['a guest', 1]] as const)('one no from %s settles it without waiting for the third', async (_who, at) => {
            const { ask } = await asking(3);
            const promises = [0, 1, 2].map(i => ask(i, i === at ? Promise.resolve('no') : i === 2 ? silent() : yes()));
            await vi.advanceTimersByTimeAsync(0);
            const results = await Promise.all(promises);
            for (const result of results) expect(result).toMatchObject({ option: 'no', reason: 'refused' });
        });

        it('silence is a no, after the twenty seconds', async () => {
            const { ask } = await asking(3);
            const promises = [ask(0, yes()), ask(1, yes()), ask(2, silent())];
            let settled = 0;
            for (const promise of promises) void promise.then(() => settled++);
            await vi.advanceTimersByTimeAsync(BALANCE.partyVoteTimeoutMs - 1);
            expect(settled).toBe(0);
            await vi.advanceTimersByTimeAsync(1);
            for (const result of await Promise.all(promises)) {
                expect(result).toMatchObject({ option: 'no', reason: 'timeout', tally: { yes: 2, no: 0 } });
            }
        });

        it('a voter who leaves without an answer is not waited for', async () => {
            const { ask, leave } = await asking(3);
            const promises = [ask(0, yes()), ask(1, yes())];
            void ask(2, silent());
            await vi.advanceTimersByTimeAsync(0);
            await leave(2);
            for (const result of await Promise.all(promises)) expect(result).toMatchObject({ option: 'yes', reason: 'left' });
        });

        it.each([['yes', 'all-in'], ['no', 'refused']])('a guest that misses the host\'s one %s gets it again', async (option, reason) => {
            const { ask, bus } = await asking(3);
            let lost = 0;
            bus.net.drop = (name, payload, _from, to) => name === 'pVote' && to === 'peer-2' &&
                (payload as { kind: string }).kind === 'result' && lost++ === 0;
            const promises = [ask(0, yes()), ask(1, Promise.resolve(option)), ask(2, yes())];
            await vi.advanceTimersByTimeAsync(BALANCE.partyVoteVerdictResendMs);
            expect(lost).toBeGreaterThan(0);
            for (const result of await Promise.all(promises)) expect(result).toMatchObject({ option, reason });
        });

        it('a host that never opens the question has not said yes: the guests settle on no', async () => {
            const { ask } = await asking(3);
            const promises = [ask(1, yes()), ask(2, yes())];
            await vi.advanceTimersByTimeAsync(BALANCE.partyVoteTimeoutMs + BALANCE.partyVoteHostGraceMs);
            for (const result of await Promise.all(promises)) expect(result).toMatchObject({ option: 'no', reason: 'timeout' });
        });

        it('a peer who has not opened it hears the first choice, and goes on hearing it until it does', async () => {
            const { ask, services } = await asking(2);
            const heard: unknown[] = [];
            services[1].onQuestion = (...question) => void heard.push(question);
            const asker = ask(0, yes());
            await vi.advanceTimersByTimeAsync(0);
            expect(heard, 'not the empty ballot before it').toEqual([['tunnel-1', 'yes', 'peer-0']]);
            await vi.advanceTimersByTimeAsync(BALANCE.partyVoteRetryMs);
            expect(heard).toHaveLength(2);
            const answer = ask(1, yes());
            await vi.advanceTimersByTimeAsync(BALANCE.partyVoteRetryMs * 4);
            expect(await asker).toMatchObject({ option: 'yes' });
            expect(await answer).toMatchObject({ option: 'yes' });
            expect(heard).toHaveLength(2);
        });

        it('takes no yes that its own count denies', async () => {
            const { ask } = await asking(2);
            const guest = ask(1, yes());
            for (const [tally, reason] of [[{ yes: 1, no: 1 }, 'all-in'], [{ yes: 1, no: 0 }, 'timeout']] as const) {
                sessions[1].onVoteMessage?.({ kind: 'result', source: 'host', result: { voteId: 'tunnel-1', option: 'yes', tally, reason } }, 'peer-0');
            }
            const host = ask(0, Promise.resolve('no'));
            await vi.advanceTimersByTimeAsync(0);
            expect(await guest).toMatchObject({ option: 'no', reason: 'refused' });
            expect(await host).toEqual(await guest);
        });
    });

    // Discord #bugs 2026-12-06/07: "even when all players pick an option, for
    // some of them it might still show that only they picked an option". The
    // host sent ONE result; a guest that lost it, or whose ballots never
    // reached the peer it called host, sat on the question, and since #2435
    // settled on its own count instead, which can differ from the party's.
    describe('a lost verdict (boss choice softlock)', () => {
        const isResult = (payload: unknown) => (payload as { kind?: string }).kind === 'result';
        const isBallot = (payload: unknown) => (payload as { kind?: string }).kind === 'ballot';

        it('a guest that loses the host\'s one result still settles on the host\'s option', async () => {
            const { run, bus } = await mesh(3);
            let lost = 0;
            bus.net.drop = (name, payload, _from, to) => name === 'pVote' && isResult(payload) && to === 'peer-2' && lost++ === 0;
            const promises = [run(0, Promise.resolve('fight')), run(1, Promise.resolve('fight')), run(2, Promise.resolve('leave'))];
            await vi.advanceTimersByTimeAsync(BALANCE.partyVoteRetryMs);
            const results = await Promise.all(promises);
            expect(lost).toBeGreaterThan(0);
            expect(results[0]).toMatchObject({ option: 'fight', reason: 'all-in', tally: { fight: 2, leave: 1 } });
            expect(results[1]).toEqual(results[0]);
            expect(results[2]).toEqual(results[0]);
        });

        it('a guest whose ballots never leave takes the host\'s resent verdict, not its own count', async () => {
            const { run, bus, services } = await mesh(2);
            // Everything peer-1 sends is lost, and so is the host's first
            // broadcast of its verdict. Its own count would be a 1–1 tie,
            // which the tie break gives to 'leave'; the host counted only
            // 'fight' (peer-1 abstained, as far as anyone else can tell).
            let resultsLost = 0;
            bus.net.drop = (name, payload, from) => name === 'pVote' &&
                (from === 'peer-1' || (isResult(payload) && resultsLost++ === 0));
            const host = run(0, Promise.resolve('fight'));
            const guest = run(1, Promise.resolve('leave'));
            let guestResult: VoteResult | undefined;
            void guest.then(value => { guestResult = value; });
            await vi.advanceTimersByTimeAsync(BALANCE.partyVoteTimeoutMs);
            expect(await host).toMatchObject({ option: 'fight', reason: 'timeout', tally: { fight: 1, leave: 0 } });
            expect(guestResult).toBeUndefined();
            expect(services[1].progress()).toMatchObject({ voted: 2, expected: 2 });
            await vi.advanceTimersByTimeAsync(BALANCE.partyVoteVerdictResendMs);
            expect(guestResult).toEqual(await host);
            // Its acks never arrive either, so the host stops on its bound.
            const sendVote = vi.spyOn(sessions[0], 'sendVote');
            await vi.advanceTimersByTimeAsync(BALANCE.partyVoteVerdictResendForMs);
            const resent = sendVote.mock.calls.length;
            expect(resent).toBeGreaterThan(0);
            await vi.advanceTimersByTimeAsync(BALANCE.partyVoteVerdictResendForMs);
            expect(sendVote).toHaveBeenCalledTimes(resent);
        });

        it('stops resending to a guest once it acks', async () => {
            const { run, bus } = await mesh(3);
            let lost = 0;
            bus.net.drop = (name, payload, _from, to) => name === 'pVote' && isResult(payload) && to === 'peer-2' && lost++ === 0;
            const host = run(0, Promise.resolve('fight'));
            const others = [run(1, Promise.resolve('fight')), run(2, new Promise(() => {}))];
            // peer-2 never chooses: the host settles at the deadline and its
            // broadcast reaches peer-1 only, so the resend goes to peer-2.
            bus.net.drop = (name, payload, from, to) => name === 'pVote' &&
                ((isResult(payload) && to === 'peer-2' && lost++ === 0) || (isBallot(payload) && from === 'peer-2'));
            const sendVote = vi.spyOn(sessions[0], 'sendVote');
            await vi.advanceTimersByTimeAsync(BALANCE.partyVoteTimeoutMs + BALANCE.partyVoteVerdictResendMs);
            const results = await Promise.all([host, ...others]);
            expect(results.every(result => result.option === 'fight')).toBe(true);
            const resends = sendVote.mock.calls.filter(([, target]) => target === 'peer-2').length;
            expect(resends).toBe(1);
            await vi.advanceTimersByTimeAsync(BALANCE.partyVoteVerdictResendMs * 3);
            expect(sendVote.mock.calls.filter(([, target]) => target === 'peer-2')).toHaveLength(resends);
        });

        it('a late guest that names another host adopts the verdict a settled peer relays', async () => {
            const { run, services, bus } = await mesh(3);
            // It heard none of the party's ballots (it was reconnecting).
            bus.net.drop = (name, _payload, _from, to) => name === 'pVote' && to === 'peer-2';
            const settled = [run(0, Promise.resolve('fight')), run(1, Promise.resolve('fight'))];
            await vi.advanceTimersByTimeAsync(BALANCE.partyVoteTimeoutMs);
            const results = await Promise.all(settled);
            expect(results[0]).toMatchObject({ option: 'fight', tally: { fight: 2, leave: 0 } });
            bus.net.drop = null;
            // It has no floor state yet, so it calls itself host
            // (`floorSync.currentHostId() ?? selfId`) and would count alone.
            const late = services[2].run({
                voteId: 'vote-1', options: ['fight', 'leave'], tieBreak: 'leave',
                voters: () => sessions.map(session => session.selfId), hostId: () => 'peer-2', choose: Promise.resolve('leave'),
            });
            expect(await late).toEqual(results[0]);
        });

        it('a late guest is answered by a settled guest after the host has gone', async () => {
            const { run, services, leave } = await mesh(3);
            const settled = [run(0, Promise.resolve('fight')), run(1, Promise.resolve('fight'))];
            await vi.advanceTimersByTimeAsync(BALANCE.partyVoteTimeoutMs);
            const results = await Promise.all(settled);
            await leave(0);
            const late = services[2].run({
                voteId: 'vote-1', options: ['fight', 'leave'], tieBreak: 'leave',
                voters: () => ['peer-1', 'peer-2'], hostId: () => 'peer-0', choose: Promise.resolve('leave'),
            });
            expect(await late).toEqual(results[0]);
        });

        it('a verdict heard before the question opened settles it when it does', async () => {
            const { run, bus } = await mesh(3);
            const promises = [run(0, Promise.resolve('fight')), run(1, Promise.resolve('fight'))];
            await vi.advanceTimersByTimeAsync(BALANCE.partyVoteTimeoutMs);
            const results = await Promise.all(promises);
            // A slow reader: nothing it sends is heard, so no peer replays.
            bus.net.drop = (name, _payload, from) => name === 'pVote' && from === 'peer-2';
            expect(await run(2, Promise.resolve('leave'))).toEqual(results[0]);
        });

        it('two stand-ins whose ballots to each other are lost settle on the same verdict', async () => {
            const { run, bus } = await mesh(3);
            bus.net.drop = (name, payload, from, to) => name === 'pVote' && isBallot(payload) &&
                ((from === 'peer-1' && to === 'peer-2') || (from === 'peer-2' && to === 'peer-1'));
            // The host never opens the vote (it never got the scene).
            const promises = [run(1, Promise.resolve('fight')), run(2, Promise.resolve('leave'))];
            await vi.advanceTimersByTimeAsync(BALANCE.partyVoteTimeoutMs + BALANCE.partyVoteHostGraceMs);
            const results = await Promise.all(promises);
            expect(results[1]).toEqual(results[0]);
        });

        // The sim: 2–4 peers, every pVote delivery lost at random, peers
        // opening the question at different times (a slow reader opens it
        // after the rest have settled) and some never choosing. Whatever is
        // lost, every peer ends on the same option as the host.
        for (const count of [2, 3, 4]) {
            it(`${count} peers on a lossy link all settle on the host's option`, async () => {
                // One party, one question per seed (a boss scene asks several).
                const { run, bus } = await mesh(count);
                for (let seed = 1; seed <= 16; seed++) {
                    const rng = mulberry32(seed * 7919 + count);
                    bus.net.drop = name => name === 'pVote' && rng() < 0.4;
                    const voteId = `sim-${count}-${seed}`;
                    const settled: (VoteResult | null)[] = Array.from({ length: count }, () => null);
                    for (let i = 0; i < count; i++) {
                        // The host opens within a few seconds; a guest may open
                        // well after the deadline, as a slow reader does.
                        const openAt = Math.floor(rng() * (i === 0 ? 3_000 : 40_000));
                        const pick = rng();
                        const thinkMs = Math.floor(rng() * 15_000);
                        const choose = pick < 0.2 ? new Promise<string | null>(() => {})
                            : new Promise<string | null>(resolve => setTimeout(() => resolve(pick < 0.6 ? 'fight' : 'leave'), thinkMs));
                        setTimeout(() => void run(i, choose, voteId).then(result => { settled[i] = result; }), openAt);
                    }
                    await vi.advanceTimersByTimeAsync(40_000 + BALANCE.partyVoteTimeoutMs + BALANCE.partyVoteHostGraceMs + 5_000);
                    bus.net.drop = null;
                    expect(settled.every(result => result !== null), `seed ${seed}: everyone settled`).toBe(true);
                    for (let i = 1; i < count; i++) expect(settled[i]?.option, `seed ${seed}, peer ${i}`).toBe(settled[0]?.option);
                }
            });
        }
    });
});
