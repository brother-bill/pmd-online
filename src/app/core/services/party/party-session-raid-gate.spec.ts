import { TestBed } from '@angular/core/testing';
import type { joinRoom } from 'trystero';
import { JOIN_ROOM, PartySessionService } from './party-session.service';
import { SaveService } from '../save/save.service';
import { BALANCE } from '../../../shared/config/balance.config';
import { RAID_ID } from '../../../shared/config/raid-config';
import { DUNGEON_REGISTRY } from '../../../shared/config/dungeon-registry';

interface Action {
    send: ReturnType<typeof vi.fn>;
    onMessage?: (payload: unknown, context: { peerId: string }) => void;
}

/**
 * The same fake party bus `party-session-emote.spec.ts` uses, and for the
 * same reason: provided through `JOIN_ROOM` rather than by module-mocking
 * trystero, because a shared `vi.fn()` is one object for every spec in the
 * worker and eleven specs here call `vi.restoreAllMocks()`.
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
                            if (other !== room && (!options || options.target === other.peerId))
                                other.actions
                                    .get(name)
                                    ?.onMessage?.(payload, { peerId: room.peerId });
                        }
                        return Promise.resolve();
                    }),
                };
                room.actions.set(name, action);
                return action;
            },
            leave: vi.fn(),
        } as unknown as ReturnType<typeof joinRoom>;
    }) as unknown as typeof joinRoom;
    TestBed.overrideProvider(JOIN_ROOM, { useValue: fake });
    return rooms;
}

/**
 * The raid's level floor, on the RECEIVING side (owner decision 2026-09-21).
 *
 * `BALANCE.raidMinLevel` is checked per client against that client's own
 * party in the dungeon-select row — and a modified client can simply not run
 * that code. So the run it announces is checked again by whoever would
 * follow it: a `runStart` naming the raid is obeyed only when the peer who
 * sent it is at or above the floor, and a refusal says so in the console
 * (#521) instead of turning into a silent sit-out.
 *
 * Presence is self-reported, so this is not proof (MP-1). What it is, is the
 * same gate on both sides of the wire, which is what stops an under-levelled
 * team riding into a level-78 boss on a stock client's invite.
 */
describe('raid entry floor on an incoming runStart', () => {
    const sessions: PartySessionService[] = [];
    const STORY_DUNGEON = DUNGEON_REGISTRY[0].id;
    const UNDER = BALANCE.raidMinLevel - 1;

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

    /**
     * Console spies, restored one by one. NOT `vi.restoreAllMocks()`: the
     * builder runs vitest with `isolate: false`, so that call reaches every
     * other spec's mocks in this worker and strips their implementations.
     */
    const spies: { mockRestore(): void }[] = [];

    /** Silence (and capture) the refusal log this gate is supposed to write. */
    function silenceWarn(): ReturnType<typeof vi.spyOn> {
        const spy = vi.spyOn(console, 'warn').mockImplementation(() => undefined);
        spies.push(spy);
        return spy;
    }

    afterEach(() => {
        for (const session of sessions.splice(0)) session.leaveParty();
        for (const spy of spies.splice(0)) spy.mockRestore();
        TestBed.resetTestingModule();
        vi.clearAllMocks();
    });

    function connect(): PartySessionService {
        const session = TestBed.runInInjectionContext(() => new PartySessionService());
        sessions.push(session);
        session.joinParty('ABCDEF');
        return session;
    }

    /**
     * A party of two: the peer that will announce something, at `level`, and
     * the peer that decides whether to obey it.
     *
     * The order matters — presence is a broadcast to whoever is in the room
     * when it is sent, so the receiver joins BEFORE the sender states its
     * level, exactly as a real party forms before anybody sets off.
     */
    function partyOfTwo(level: number): [PartySessionService, PartySessionService] {
        const sender = connect();
        const receiver = connect();
        sender.updateLocalStatus({ level });
        return [sender, receiver];
    }

    it('refuses a raid runStart from a peer under the floor, and logs who and how low', () => {
        const rooms = partyBus();
        const warn = silenceWarn();
        const [starter, follower] = partyOfTwo(UNDER);
        follower.onRunStart = vi.fn();

        starter.broadcastRunStart(RAID_ID, 1234, { raidWeekKey: '2026-W37' });

        expect(follower.onRunStart).not.toHaveBeenCalled();
        // Discoverable (#521): the peer's TRANSPORT id and the level it
        // claimed, so a refusal in the wild can be read off the console
        // rather than guessed at from a teammate who never arrived.
        expect(warn).toHaveBeenCalledTimes(1);
        const line = String(warn.mock.calls[0][0]);
        expect(line).toContain(rooms[0].peerId);
        expect(line).toContain(`Lv${UNDER}`);
        expect(line).toContain(String(BALANCE.raidMinLevel));
    });

    it('follows a raid runStart from a peer at the floor', () => {
        partyBus();
        const warn = silenceWarn();
        const [starter, follower] = partyOfTwo(BALANCE.raidMinLevel);
        follower.onRunStart = vi.fn();

        starter.broadcastRunStart(RAID_ID, 1234, { raidWeekKey: '2026-W37' });

        expect(follower.onRunStart).toHaveBeenCalledExactlyOnceWith({
            dungeonId: RAID_ID,
            runSeed: 1234,
            raidWeekKey: '2026-W37',
        });
        expect(warn).not.toHaveBeenCalled();
    });

    /** The floor is the RAID's. Story dungeons and the pit have their own rules. */
    it('leaves an ordinary runStart from the same under-levelled peer alone', () => {
        partyBus();
        const warn = silenceWarn();
        const [starter, follower] = partyOfTwo(UNDER);
        follower.onRunStart = vi.fn();

        starter.broadcastRunStart(STORY_DUNGEON, 99);

        expect(follower.onRunStart).toHaveBeenCalledExactlyOnceWith({
            dungeonId: STORY_DUNGEON,
            runSeed: 99,
        });
        expect(warn).not.toHaveBeenCalled();
    });

    /**
     * A peer we have never heard presence from is refused rather than
     * trusted: the number the gate reads is precisely the number they have
     * not sent. (A forged sender id is in the same boat — it names nobody
     * we have presence for.)
     */
    it('refuses a raid runStart from a peer whose level we have never heard', () => {
        const rooms = partyBus();
        silenceWarn();
        connect();
        const follower = connect();
        follower.onRunStart = vi.fn();

        rooms[1].actions
            .get('runStart')!
            .onMessage!({ dungeonId: RAID_ID, runSeed: 7 }, { peerId: 'forged' });

        expect(follower.onRunStart).not.toHaveBeenCalled();
    });

    /**
     * A whereabouts answer carries a nested run and ends up in the same
     * `followPartyRun`, so it rides the same gate (parseWhereabouts' own
     * note). What a refusal costs it is the RUN, not the location — the peer
     * is still somewhere, and a rejoiner still needs to know where.
     */
    it('strips the raid from a whereabouts answer but keeps where they are', () => {
        const rooms = partyBus();
        silenceWarn();
        const [answerer, asker] = partyOfTwo(UNDER);
        asker.onWhereabouts = vi.fn();

        answerer.sendWhereabouts(
            { location: 'dungeon', run: { dungeonId: RAID_ID, runSeed: 5 } },
            rooms[1].peerId,
        );

        expect(asker.onWhereabouts).toHaveBeenCalledExactlyOnceWith(
            { location: 'dungeon' },
            rooms[0].peerId,
        );
    });

    it('passes a whereabouts raid answer through from a peer at the floor', () => {
        const rooms = partyBus();
        const [answerer, asker] = partyOfTwo(BALANCE.raidMinLevel);
        asker.onWhereabouts = vi.fn();

        const payload = {
            location: 'dungeon' as const,
            run: { dungeonId: RAID_ID, runSeed: 5 },
        };
        answerer.sendWhereabouts(payload, rooms[1].peerId);

        expect(asker.onWhereabouts).toHaveBeenCalledExactlyOnceWith(payload, rooms[0].peerId);
    });
});
