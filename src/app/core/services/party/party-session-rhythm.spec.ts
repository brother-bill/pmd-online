import { TestBed } from '@angular/core/testing';
import { NEVER } from 'rxjs';
import type { joinRoom } from 'trystero';
import { FakeWorldSocket } from '../../../../testing/fake-world-socket';
import { JOIN_ROOM, PartySessionService, WORLD_ROOM } from './party-session.service';
import { DungeonRunService } from '../dungeon-run/dungeon-run.service';
import { SaveService } from '../save/save.service';
import { BALANCE } from '../../../shared/config/balance.config';
import { RHYTHM_ACTIONS, RHYTHM_VERSION, type RhythmMessage } from '../../../shared/lib/multiplayer/rhythm-protocol';
import { encodeRhythmForWorld } from '../../../shared/lib/multiplayer/rhythm-world-codec';
import { WorldRoom } from '../../../shared/lib/multiplayer/world-room';

interface Action {
    send: ReturnType<typeof vi.fn>;
    onMessage?: (payload: unknown, context: { peerId: string }) => void;
}
interface FakeRoom {
    peerId: string;
    actions: Map<string, Action>;
    onPeerJoin?: (peerId: string) => void;
    onPeerLeave?: (peerId: string) => void;
    makeAction: (name: string) => Action;
    leave: ReturnType<typeof vi.fn>;
    /** Trystero's live peer map; the session counts connected peers from it on leave. */
    getPeers: () => Record<string, unknown>;
}

/** Injection-scoped bus: stale callbacks deliberately remain callable after leave. */
function partyBus(): FakeRoom[] {
    const rooms: FakeRoom[] = [];
    const fake = (() => {
        const room: FakeRoom = {
            peerId: `peer-${rooms.length}`, actions: new Map(), leave: vi.fn(),
            getPeers: () => Object.fromEntries(rooms.filter(other => other !== room).map(other => [other.peerId, {}])),
            makeAction: (name: string) => {
                const action: Action = {
                    send: vi.fn((payload: unknown, options?: { target: string }) => {
                        for (const other of rooms) {
                            if (other !== room && (!options || options.target === other.peerId)) {
                                other.actions.get(name)?.onMessage?.(payload, { peerId: room.peerId });
                            }
                        }
                        return Promise.resolve();
                    }),
                };
                room.actions.set(name, action);
                return action;
            },
        };
        rooms.push(room);
        return room;
    }) as unknown as typeof joinRoom;
    TestBed.overrideProvider(JOIN_ROOM, { useValue: fake });
    return rooms;
}

const hello: RhythmMessage = { version: RHYTHM_VERSION, kind: 'hello' };
const clock: RhythmMessage = { version: RHYTHM_VERSION, kind: 'clock-request', runId: 'run', requestId: 'request' };
const channel = (room: FakeRoom): Action => room.actions.get(RHYTHM_ACTIONS.message)!;

describe('Stadium party transport', () => {
    const sessions: PartySessionService[] = [];
    beforeEach(() => {
        TestBed.configureTestingModule({
            providers: [{ provide: SaveService, useValue: {
                profileChanges: () => NEVER,
                getProfile: async () => ({ teamName: 'Team', rankPoints: 0 }),
                getLeader: async () => ({ species: 'Pikachu' }),
            } }],
        });
    });
    afterEach(async () => {
        await Promise.all(sessions.splice(0).map(session => session.leaveParty()));
        TestBed.resetTestingModule();
        vi.restoreAllMocks();
    });
    async function connect(): Promise<PartySessionService> {
        const session = TestBed.runInInjectionContext(() => new PartySessionService());
        sessions.push(session);
        expect(await session.joinParty('ABCDEF')).toBe(true);
        return session;
    }

    it('broadcasts and targets with transport identity, without starting gameplay or writing saves', async () => {
        const rooms = partyBus();
        const sender = await connect();
        const receiver = await connect();
        const bystander = await connect();
        receiver.onRhythmMessage = vi.fn();
        bystander.onRhythmMessage = vi.fn();
        sender.sendRhythm(hello);
        expect(receiver.onRhythmMessage).toHaveBeenCalledExactlyOnceWith(hello, rooms[0].peerId);
        expect(bystander.onRhythmMessage).toHaveBeenCalledExactlyOnceWith(hello, rooms[0].peerId);
        sender.sendRhythm(clock, rooms[1].peerId);
        expect(receiver.onRhythmMessage).toHaveBeenLastCalledWith(clock, rooms[0].peerId);
        expect(bystander.onRhythmMessage).toHaveBeenCalledTimes(1);
        expect(channel(rooms[0]).send).toHaveBeenLastCalledWith(clock, { target: rooms[1].peerId });
        channel(rooms[1]).onMessage?.({ ...hello, playerId: 'forged' }, { peerId: 'actual' });
        expect(receiver.onRhythmMessage).toHaveBeenLastCalledWith(hello, 'actual');
        for (const malformed of [null, {}, { ...hello, version: 1 }, { ...clock, requestId: [] }]) {
            channel(rooms[1]).onMessage?.(malformed, { peerId: 'actual' });
        }
        expect(receiver.onRhythmMessage).toHaveBeenCalledTimes(3);
        // SaveService has only read methods: any attempted save write fails this test.
        for (const room of rooms) {
            for (const action of ['runStart', 'intent', 'event']) {
                expect(room.actions.get(action)!.send).not.toHaveBeenCalled();
            }
        }
    });

    it('delivers admitted lifecycle events and excludes refused peers from callbacks and messages', async () => {
        const rooms = partyBus();
        const session = await connect();
        session.onRhythmPeerJoin = vi.fn();
        session.onRhythmPeerLeave = vi.fn();
        session.onRhythmMessage = vi.fn();
        const now = Date.now();
        vi.spyOn(Date, 'now').mockReturnValue(now + BALANCE.partyFullRefusalWindowMs + 1);
        for (let i = 0; i < session.maxPlayers - 1; i++) rooms[0].onPeerJoin?.(`admitted-${i}`);
        expect(session.isFull()).toBe(true);
        expect(session.onRhythmPeerJoin).toHaveBeenCalledTimes(session.maxPlayers - 1);
        rooms[0].onPeerJoin?.('refused');
        expect(rooms[0].actions.get('partyFull')!.send).toHaveBeenLastCalledWith({}, { target: 'refused' });
        channel(rooms[0]).onMessage?.(hello, { peerId: 'refused' });
        expect(session.onRhythmMessage).not.toHaveBeenCalled();
        rooms[0].onPeerLeave?.('refused');
        expect(session.onRhythmPeerLeave).not.toHaveBeenCalled();
        rooms[0].onPeerLeave?.('admitted-0');
        expect(session.onRhythmPeerLeave).toHaveBeenCalledExactlyOnceWith('admitted-0');
    });

    it('clears senders before teardown notification and excludes stale rooms after rejoin', async () => {
        const rooms = partyBus();
        const session = await connect();
        session.onRhythmMessage = vi.fn();
        session.onRhythmPeerJoin = vi.fn();
        session.onRhythmPeerLeave = vi.fn();
        session.onRhythmSessionLeave = vi.fn(() => session.sendRhythm(hello));
        const old = rooms[0];
        await session.leaveParty();
        expect(session.onRhythmSessionLeave).toHaveBeenCalledTimes(1);
        session.sendRhythm(hello);
        expect(channel(old).send).not.toHaveBeenCalled();
        await session.joinParty('ABCDEF');
        expect(session.onRhythmSessionLeave).toHaveBeenCalledTimes(1);
        channel(old).onMessage?.(hello, { peerId: 'stale' });
        old.onPeerJoin?.('stale');
        old.onPeerLeave?.('stale');
        expect(session.onRhythmMessage).not.toHaveBeenCalled();
        expect(session.onRhythmPeerJoin).not.toHaveBeenCalled();
        expect(session.onRhythmPeerLeave).not.toHaveBeenCalled();
        session.sendRhythm(hello);
        expect(channel(old).send).not.toHaveBeenCalled();
        expect(channel(rooms[1]).send).toHaveBeenCalledExactlyOnceWith(hello);
        channel(rooms[1]).onMessage?.(hello, { peerId: 'current' });
        rooms[1].onPeerJoin?.('current');
        rooms[1].onPeerLeave?.('current');
        expect(session.onRhythmMessage).toHaveBeenCalledExactlyOnceWith(hello, 'current');
        expect(session.onRhythmPeerJoin).toHaveBeenCalledExactlyOnceWith('current');
        expect(session.onRhythmPeerLeave).toHaveBeenCalledExactlyOnceWith('current');
        await session.leaveParty();
        expect(session.onRhythmSessionLeave).toHaveBeenCalledTimes(2);
    });
});

/**
 * The world half (doc 50 §7.1): the Stadium's `rhythm` on a real `WorldRoom`
 * over a `FakeWorldSocket`, so the test plays the relay and reads back the
 * exact frames that would leave the browser. The party room is a recording
 * fake that nobody links to.
 */
describe('Stadium world transport', () => {
    const WELCOME = { t: 'welcome', self: 'w-me', world: { id: 'zosma', name: 'Zosma', capacity: 50 }, resume: 'r.tok' };
    const record = (name: string, location = 'club') => ({
        name, species: 'Squirtle', badge: '⚪', location, x: 10, y: 20, dir: 'down', mv: 0,
    });
    const state: RhythmMessage = {
        version: RHYTHM_VERSION,
        kind: 'state',
        run: { runId: 'run-1', chartId: 'chart', gameplayFingerprint: 'fp', rulesVersion: 1, durationMs: 90_000 },
        authority: { coordinatorId: 'w-me', generation: 0, stateSeq: 3 },
        phase: 'playing',
        coordinatorTimeMs: 1200,
        songPositionMs: 400,
    };

    let sockets: FakeWorldSocket[];
    let session: PartySessionService;
    const socket = () => sockets.at(-1)!;
    const rhythmFrames = () => sockets.flatMap(s => s.sent).filter(f => f['a'] === RHYTHM_ACTIONS.message);

    beforeEach(() => {
        vi.useFakeTimers();
        sockets = [];
        const openWorld = (world: string): WorldRoom =>
            new WorldRoom({
                url: 'wss://world.test',
                getTicket: () => Promise.resolve('ticket-1'),
                build: 'test-build',
                world,
                createSocket: () => {
                    const next = new FakeWorldSocket();
                    sockets.push(next);
                    return next;
                },
                random: () => 0.5,
            });
        TestBed.configureTestingModule({
            providers: [
                { provide: SaveService, useValue: {
                    profileChanges: () => NEVER,
                    getProfile: async () => ({ teamName: 'Team Me', rankPoints: 0 }),
                    getLeader: async () => ({ species: 'Eevee' }),
                } },
                { provide: DungeonRunService, useValue: { describeForParty: () => null, dungeon: () => null, notePartyPresence: () => undefined } },
                { provide: WORLD_ROOM, useValue: openWorld },
            ],
        });
        partyBus();
        session = TestBed.inject(PartySessionService);
    });
    afterEach(async () => {
        session.leaveWorld();
        await session.leaveParty();
        vi.useRealTimers();
        TestBed.resetTestingModule();
    });

    /** Welcomed into the world, standing in `room` with `peers` there. */
    async function enterWorld(peers: { id: string; d: object }[], room = 'club') {
        session.updateLocalStatus({ location: room as 'club' });
        expect(session.joinWorld('auto')).toBe(true);
        await vi.advanceTimersByTimeAsync(0);
        socket().open();
        socket().frame(WELCOME);
        socket().frame({ t: 'peers', room, join: peers, leave: [] });
        await vi.advanceTimersByTimeAsync(0);
    }

    it('sends flat on the world: a broadcast to the room, a reply to one peer', async () => {
        await enterWorld([{ id: 'w-eve', d: record('Calm Oddish #0007') }]);
        session.sendWorldRhythm(state);
        session.sendWorldRhythm(hello, 'w-eve');
        expect(rhythmFrames()).toEqual([
            { t: 'msg', a: 'rhythm', d: encodeRhythmForWorld(state) },
            { t: 'msg', a: 'rhythm', d: { version: RHYTHM_VERSION, kind: 'hello' }, to: 'w-eve' },
        ]);
        expect(rhythmFrames()[0]['d']).toMatchObject({ 'run.runId': 'run-1', 'authority.coordinatorId': 'w-me' });
    });

    it('decodes and parses what it hears, with the relay’s sender, and drops the malformed', async () => {
        await enterWorld([{ id: 'w-eve', d: record('Calm Oddish #0007') }]);
        session.onWorldRhythmMessage = vi.fn();
        socket().frame({ t: 'msg', a: 'rhythm', d: { ...encodeRhythmForWorld(state), playerId: 'forged' }, from: 'w-eve' });
        expect(session.onWorldRhythmMessage).toHaveBeenCalledExactlyOnceWith(state, 'w-eve');
        for (const d of [{}, { ...encodeRhythmForWorld(state), 'run.runId': 7 }, { version: 1, kind: 'hello' }]) {
            socket().frame({ t: 'msg', a: 'rhythm', d, from: 'w-eve' });
        }
        // Not a member of our room: the room drops it before the session sees it.
        socket().frame({ t: 'msg', a: 'rhythm', d: { version: RHYTHM_VERSION, kind: 'hello' }, from: 'w-stranger' });
        expect(session.onWorldRhythmMessage).toHaveBeenCalledTimes(1);
        // …and the party room never heard any of it.
        expect(session.onRhythmMessage).toBeUndefined();
    });

    it('fans out who stands on the Stadium floor, and names them by pseudonym', async () => {
        const joined: string[] = [];
        const left: string[] = [];
        session.onWorldRhythmPeerJoin = id => joined.push(id);
        session.onWorldRhythmPeerLeave = id => left.push(id);
        await enterWorld([{ id: 'w-eve', d: record('Calm Oddish #0007') }]);
        expect(joined).toEqual(['w-eve']);
        expect(session.worldRhythmPeers()).toEqual(['w-eve']);
        expect(session.worldPeerName('w-eve')).toBe('Calm Oddish #0007');

        // A presence tick is not a second join.
        socket().frame({ t: 'tick', s: { 'w-eve': { x: 40 } } });
        socket().frame({ t: 'peers', room: 'club', join: [{ id: 'w-fay', d: record('Shy Eevee #1200') }], leave: ['w-eve'] });
        expect(joined).toEqual(['w-eve', 'w-fay']);
        expect(left).toEqual(['w-eve']);
        expect(session.worldRhythmPeers()).toEqual(['w-fay']);

        // We walk out: no floor any more, and the relay's room change takes Fay away.
        session.updateLocalStatus({ location: 'north' });
        expect(session.worldRhythmPeers()).toBeNull();
        socket().frame({ t: 'peers', room: 'north', join: [{ id: 'w-gus', d: record('Bold Gible #0001', 'north') }], leave: ['w-fay'] });
        expect(left).toEqual(['w-eve', 'w-fay']);
        expect(joined).toEqual(['w-eve', 'w-fay']);
    });

    it('has no floor in the square, even with company', async () => {
        await enterWorld([{ id: 'w-eve', d: record('Calm Oddish #0007', 'hub') }], 'hub');
        expect(session.worldRhythmPeers()).toBeNull();
    });

    it('clears the sender before the world-leave notification, once per room', async () => {
        await enterWorld([]);
        session.onWorldRhythmSessionLeave = vi.fn(() => session.sendWorldRhythm(hello));
        session.leaveWorld();
        expect(session.onWorldRhythmSessionLeave).toHaveBeenCalledTimes(1);
        expect(rhythmFrames()).toEqual([]);
        expect(session.inWorld()).toBe(false);
        session.leaveWorld();
        expect(session.onWorldRhythmSessionLeave).toHaveBeenCalledTimes(1);
    });
});
