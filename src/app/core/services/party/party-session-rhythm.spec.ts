import { TestBed } from '@angular/core/testing';
import type { joinRoom } from 'trystero';
import { JOIN_ROOM, PartySessionService } from './party-session.service';
import { SaveService } from '../save/save.service';
import { BALANCE } from '../../../shared/config/balance.config';
import { RHYTHM_ACTIONS, RHYTHM_VERSION, type RhythmMessage } from '../../../shared/lib/multiplayer/rhythm-protocol';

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
