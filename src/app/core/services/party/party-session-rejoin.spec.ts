import { TestBed } from '@angular/core/testing';
import type { joinRoom } from 'trystero';
import { JOIN_ROOM, PartySessionService } from './party-session.service';
import { SaveService } from '../save/save.service';
import type { PartyWhereabouts } from '../../../shared/lib/multiplayer/protocol';
import { recallParty, rememberParty, touchParty } from './remembered-party';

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
                        getProfile: async () => ({ teamName: 'Team', rankPoints: 0 }),
                        getLeader: async () => ({ species: 'Pikachu' }),
                    },
                },
            ],
        });
    });

    afterEach(() => {
        for (const session of sessions.splice(0)) session.leaveParty();
        TestBed.resetTestingModule();
        vi.clearAllMocks();
    });

    function connect(code = 'ABCDEF'): PartySessionService {
        const session = TestBed.runInInjectionContext(() => new PartySessionService());
        sessions.push(session);
        session.joinParty(code);
        return session;
    }

    it('remembers the code on every join, however the player got into the party', () => {
        partyBus();
        connect('QK7PW3');
        expect(recallParty()?.code).toBe('QK7PW3');
    });

    it('forgets it on leaving, so a party you walked out of is not re-entered', () => {
        partyBus();
        const session = connect('QK7PW3');
        session.leaveParty();
        expect(recallParty()).toBeNull();
    });

    it('keeps the tile a dungeon rejoin aims for when the SAME party is re-joined', () => {
        partyBus();
        rememberParty('QK7PW3');
        touchParty({ floor: 3, x: 12, y: 7 });
        connect('QK7PW3');
        // `joinParty` leaves first, and leaving forgets — the aim has to
        // survive that or it is gone exactly when it is wanted.
        expect(recallParty()?.spot).toEqual({ floor: 3, x: 12, y: 7 });
    });

    it('drops the aim when the player joins a DIFFERENT party', () => {
        partyBus();
        rememberParty('QK7PW3');
        touchParty({ floor: 3, x: 12, y: 7 });
        connect('AB2CD3');
        expect(recallParty()).toMatchObject({ code: 'AB2CD3' });
        expect(recallParty()?.spot).toBeUndefined();
    });

    it('carries "where is the party?" both ways, with the transport’s sender id', () => {
        partyBus();
        const asker = connect();
        const answerer = connect();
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

    it('refuses a whereabouts answer that is not one (MP-1)', () => {
        partyBus();
        const asker = connect();
        const answerer = connect();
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

    it('reports whether anybody is actually reachable, which `isActive` cannot', () => {
        partyBus();
        const alone = connect();
        // Joining an empty room SUCCEEDS on this transport. That is the whole
        // reason a rejoin cannot believe `isActive()`.
        expect(alone.isActive()).toBe(true);
        expect(alone.hasLivePeers()).toBe(false);
        connect();
        expect(alone.hasLivePeers()).toBe(true);
    });

    it('reports where WE are, as presence already says it', () => {
        partyBus();
        const session = connect();
        expect(session.localWhereabouts()).toEqual({ location: 'hub', floor: 0 });
        session.updateLocalStatus({ location: 'dungeon', floor: 4 });
        expect(session.localWhereabouts()).toEqual({ location: 'dungeon', floor: 4 });
    });
});
