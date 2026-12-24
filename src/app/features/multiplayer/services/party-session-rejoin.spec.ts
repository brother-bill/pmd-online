import { TestBed } from '@angular/core/testing';
import { NEVER } from 'rxjs';
import type { joinRoom } from '../lib/room-transport';
import { JOIN_ROOM, PartySessionService } from './party-session.service';
import { SaveService } from '../../../core/services/save/save.service';
import type { PartyWhereabouts } from '../lib/protocol';
import { notePartyPeerId, recallParty, rememberParty, touchParty } from '../../../shared/lib/net/remembered-party';

interface Action {
    send: ReturnType<typeof vi.fn>;
    onMessage?: (payload: unknown, context: { peerId: string }) => void;
}

/**
 * The transport half of reload → rejoin: the code a refresh reads back, and
 * the two channels a rejoiner uses to find out where the party went.
 *
 * The fake is provided through `JOIN_ROOM` for the reason that token exists
 * (module-mocking trystero is not reliable under `isolate: false`), and it
 * keeps Trystero's identity rule: the sender id is an ARGUMENT the transport
 * supplies, never a field inside the payload.
 */
function partyBus() {
    const rooms: { peerId: string; actions: Map<string, Action> }[] = [];
    const fake: typeof joinRoom = (() => {
        const room = { peerId: `peer-${rooms.length}`, actions: new Map<string, Action>() };
        rooms.push(room);
        return {
            makeAction: (name: string) => {
                const action: Action = {
                    send: vi.fn((payload: unknown, options?: { target: string }) => {
                        for (const other of rooms) {
                            if (other !== room && (!options || options.target === other.peerId)) {
                                other.actions
                                    .get(name)
                                    ?.onMessage?.(payload, { peerId: room.peerId });
                            }
                        }
                        return Promise.resolve();
                    }),
                };
                room.actions.set(name, action);
                return action;
            },
            getPeers: () => Object.fromEntries(rooms.filter(r => r !== room).map(r => [r.peerId, {}])),
            leave: vi.fn(),
        } as unknown as ReturnType<typeof joinRoom>;
    }) as unknown as typeof joinRoom;
    TestBed.overrideProvider(JOIN_ROOM, { useValue: fake });
    return rooms;
}

describe('party session — what survives a reload', () => {
    const sessions: PartySessionService[] = [];

    beforeEach(() => {
        TestBed.configureTestingModule({
            providers: [
                {
                    provide: SaveService,
                    useValue: {
                        profileChanges: () => NEVER,
                        getProfile: async () => ({ teamName: 'Team', rankPoints: 0 }),
                        getLeader: async () => ({ species: 'Pikachu' }),
                    },
                },
            ],
        });
    });

    afterEach(async () => {
        await Promise.all(sessions.splice(0).map(session => session.leaveParty()));
        TestBed.resetTestingModule();
        vi.clearAllMocks();
    });

    async function connect(code = 'ABCDEF'): Promise<PartySessionService> {
        const session = TestBed.runInInjectionContext(() => new PartySessionService());
        sessions.push(session);
        await session.joinParty(code);
        return session;
    }

    it('remembers the code on every join, however the player got into the party', async () => {
        partyBus();
        await connect('QK7PW3');
        expect(recallParty()?.code).toBe('QK7PW3');
    });

    it('forgets it on leaving, so a party you walked out of is not re-entered', async () => {
        partyBus();
        const session = await connect('QK7PW3');
        await session.leaveParty();
        expect(recallParty()).toBeNull();
    });

    it('keeps the tile a dungeon rejoin aims for when the SAME party is re-joined', async () => {
        partyBus();
        rememberParty('QK7PW3');
        touchParty({ floor: 3, x: 12, y: 7 });
        await connect('QK7PW3');
        // `joinParty` leaves first, and leaving forgets — the aim has to
        // survive that or it is gone exactly when it is wanted.
        expect(recallParty()?.spot).toEqual({ floor: 3, x: 12, y: 7 });
    });

    it('keeps the id the party knew us by before the reload, beside our new one', async () => {
        partyBus();
        rememberParty('QK7PW3');
        notePartyPeerId('before-the-reload');
        const session = await connect('QK7PW3');
        expect(recallParty()?.peerIds).toEqual(['before-the-reload', session.selfId]);
        await connect('AB2CD3');
        expect(recallParty()?.peerIds).not.toContain('before-the-reload');
    });

    it('drops the aim when the player joins a DIFFERENT party', async () => {
        partyBus();
        rememberParty('QK7PW3');
        touchParty({ floor: 3, x: 12, y: 7 });
        await connect('AB2CD3');
        expect(recallParty()).toMatchObject({ code: 'AB2CD3' });
        expect(recallParty()?.spot).toBeUndefined();
    });

    it('carries "where is the party?" both ways, with the transport’s sender id', async () => {
        partyBus();
        const asker = await connect();
        const answerer = await connect();
        const asked: string[] = [];
        const heard: { payload: PartyWhereabouts; from: string }[] = [];
        answerer.onWhereRequest = from => void asked.push(from);
        asker.onWhereabouts = (payload, from) => void heard.push({ payload, from });

        asker.requestWhereabouts();
        expect(asked).toEqual(['peer-0']);

        const answer: PartyWhereabouts = {
            location: 'dungeon',
            run: { dungeonId: 'tiny-woods', runSeed: 5, floor: 2 },
        };
        answerer.sendWhereabouts(answer, asked[0]);
        expect(heard).toEqual([{ payload: answer, from: 'peer-1' }]);
    });

    it('refuses a whereabouts answer that is not one (MP-1)', async () => {
        partyBus();
        const asker = await connect();
        const answerer = await connect();
        const heard: PartyWhereabouts[] = [];
        asker.onWhereabouts = payload => void heard.push(payload);
        // A place no peer could be standing in, and a run with no seed.
        answerer.sendWhereabouts({ location: 'atlantis' } as never, 'peer-0');
        answerer.sendWhereabouts(
            { location: 'dungeon', run: { dungeonId: 'tiny-woods' } } as never,
            'peer-0',
        );
        expect(heard).toEqual([]);
    });

    it('reports whether anybody is actually reachable, which `isActive` cannot', async () => {
        partyBus();
        const alone = await connect();
        // Joining an empty room SUCCEEDS on this transport. That is the whole
        // reason a rejoin cannot believe `isActive()`.
        expect(alone.isActive()).toBe(true);
        expect(alone.hasLivePeers()).toBe(false);
        await connect();
        expect(alone.hasLivePeers()).toBe(true);
    });

    it('reports where WE are, as presence already says it', async () => {
        partyBus();
        const session = await connect();
        expect(session.localWhereabouts()).toEqual({ location: 'hub', floor: 0 });
        session.updateLocalStatus({ location: 'dungeon', floor: 4 });
        expect(session.localWhereabouts()).toEqual({ location: 'dungeon', floor: 4 });
    });

    it.each(['AB2CD3', 'QK7PW3'])('waits for teardown when a newer join to %s supersedes an older join', async code => {
        let finishFirstLeave!: () => void;
        const firstLeave = new Promise<void>(resolve => void (finishFirstLeave = resolve));
        const joinedRooms: string[] = [];
        const fake: typeof joinRoom = ((_config: unknown, roomName: string) => {
            const index = joinedRooms.push(roomName) - 1;
            return {
                makeAction: () => ({ send: vi.fn(() => Promise.resolve()) }),
                getPeers: () => ({}),
                leave: () => (index === 0 ? firstLeave : Promise.resolve()),
            } as unknown as ReturnType<typeof joinRoom>;
        }) as unknown as typeof joinRoom;
        TestBed.overrideProvider(JOIN_ROOM, { useValue: fake });
        const session = await connect('QK7PW3');

        const staleJoin = session.joinParty('QK7PW3');
        expect(joinedRooms).toEqual(['party-QK7PW3']);
        const newerJoin = session.joinParty(code);
        await Promise.resolve();
        expect(joinedRooms).toEqual(['party-QK7PW3']);
        expect(session.shareCode()).toBeNull();

        finishFirstLeave();
        await expect(newerJoin).resolves.toBe(true);
        await expect(staleJoin).resolves.toBe(false);
        expect(joinedRooms).toEqual(['party-QK7PW3', `party-${code}`]);
        expect(session.shareCode()).toBe(code);
    });
});
