import { TestBed } from '@angular/core/testing';
import { NEVER } from 'rxjs';
import type { joinRoom } from '../lib/room-transport';
import { JOIN_ROOM, PartySessionService } from './party-session.service';
import { SaveService } from '../../../core/services/save/save.service';
import { EXCLUSIVE_SET_ACTION } from '../lib/protocol';
import { BALANCE } from '../../../shared/config/balance.config';

interface Action {
    send: ReturnType<typeof vi.fn>;
    onMessage?: (payload: unknown, context: { peerId: string }) => void;
}

interface FakeRoom {
    peerId: string;
    actions: Map<string, Action>;
    /** What the session set on the room it was handed. */
    handle: { onPeerJoin?: (peerId: string) => void; onPeerLeave?: (peerId: string) => void };
}

/**
 * The party broadcast contract, as `party-session-emote.spec.ts`'s bus, that
 * also keeps the room object each session was handed, so a spec can say a
 * peer joined or left (`onPeerJoin` / `onPeerLeave`).
 */
function partyBus(): FakeRoom[] {
    const rooms: FakeRoom[] = [];
    const fake: typeof joinRoom = (() => {
        const room: FakeRoom = { peerId: `peer-${rooms.length}`, actions: new Map(), handle: {} };
        rooms.push(room);
        const handle = {
            makeAction: (name: string) => {
                const action: Action = {
                    send: vi.fn((payload: unknown, options?: { target: string }) => {
                        for (const other of rooms) {
                            if (other !== room && (!options || options.target === other.peerId))
                                other.actions.get(name)?.onMessage?.(payload, { peerId: room.peerId });
                        }
                        return Promise.resolve();
                    }),
                };
                room.actions.set(name, action);
                return action;
            },
            getPeers: () => Object.fromEntries(rooms.filter(other => other !== room).map(other => [other.peerId, {}])),
            leave: vi.fn(),
        };
        room.handle = handle as FakeRoom['handle'];
        return handle as unknown as ReturnType<typeof joinRoom>;
    }) as unknown as typeof joinRoom;
    TestBed.overrideProvider(JOIN_ROOM, { useValue: fake });
    return rooms;
}

/** A complete presence beat in a dungeon. */
const IN_DUNGEON = {
    name: 'Peer', species: 'Chikorita', badge: '⚪', floor: 2, hp: 20, maxHp: 20, x: 3, y: 4,
    location: 'dungeon', dungeonId: 'tiny-woods',
};

/**
 * The exclusive set on the party channel (EX-1e, doc 88 §3 Co-op): sent on
 * change, sent to a peer as it joins, read only through the parse gate, and
 * dropped as the peer leaves. A peer counts only while its presence stands
 * in the same dungeon.
 */
describe('the party\'s exclusive sets (EX-1e)', () => {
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
    async function connect(): Promise<PartySessionService> {
        const session = TestBed.runInInjectionContext(() => new PartySessionService());
        sessions.push(session);
        await session.joinParty('ABCDEF');
        return session;
    }
    const presence = (rooms: FakeRoom[], to: number, from: number, beat: Record<string, unknown> = IN_DUNGEON) =>
        rooms[to].actions.get('presence')!.onMessage!({ ...beat, peerId: 'forged' }, { peerId: rooms[from].peerId });

    it('broadcasts a set when it changes, and nothing for a recompute that finds the same one', async () => {
        const rooms = partyBus();
        const guest = await connect();
        const host = await connect();
        presence(rooms, 1, 0);
        guest.publishExclusiveSet([{ item: 'grass_silk' }], 'chiko-1');
        guest.publishExclusiveSet([{ item: 'grass_silk' }], 'chiko-1');
        const sent = rooms[0].actions.get(EXCLUSIVE_SET_ACTION)!.send;
        expect(sent).toHaveBeenCalledExactlyOnceWith({ set: [{ item: 'grass_silk' }], leader: 'chiko-1' });
        expect(host.runExclusiveSets()).toEqual([
            { peerId: rooms[0].peerId, set: [{ item: 'grass_silk' }], leader: 'chiko-1' },
        ]);
        guest.publishExclusiveSet([], null);
        expect(sent).toHaveBeenLastCalledWith({ set: [] });
        expect(host.runExclusiveSets()).toEqual([]);
        // Never on the floor stream.
        expect(rooms[0].actions.get('intent')!.send).not.toHaveBeenCalled();
        expect(rooms[0].actions.get('event')!.send).not.toHaveBeenCalled();
    });

    it('sends the set, targeted, to a peer as it joins or rejoins, and forgets a peer that leaves', async () => {
        const rooms = partyBus();
        const guest = await connect();
        guest.publishExclusiveSet([{ item: 'grass_silk' }], null);
        const host = await connect();
        const sent = rooms[0].actions.get(EXCLUSIVE_SET_ACTION)!.send;
        presence(rooms, 1, 0);
        // Published before the room had an ear: nothing reached the host yet.
        expect(host.runExclusiveSets()).toEqual([]);
        rooms[0].handle.onPeerJoin!(rooms[1].peerId);
        expect(sent).toHaveBeenLastCalledWith({ set: [{ item: 'grass_silk' }] }, { target: rooms[1].peerId });
        // (The join re-sent the guest's own presence, which is in town here.)
        presence(rooms, 1, 0);
        expect(host.runExclusiveSets().map(peer => peer.set)).toEqual([[{ item: 'grass_silk' }]]);
        // The guest drops: its set goes with it…
        rooms[1].handle.onPeerLeave!(rooms[0].peerId);
        expect(host.runExclusiveSets()).toEqual([]);
        // …and comes back with it.
        rooms[1].handle.onPeerJoin!(rooms[0].peerId);
        rooms[0].handle.onPeerJoin!(rooms[1].peerId);
        presence(rooms, 1, 0);
        expect(host.runExclusiveSets().map(peer => peer.set)).toEqual([[{ item: 'grass_silk' }]]);
    });

    it('sends nothing to a joiner while the set is empty', async () => {
        const rooms = partyBus();
        await connect();
        await connect();
        rooms[0].handle.onPeerJoin!(rooms[1].peerId);
        expect(rooms[0].actions.get(EXCLUSIVE_SET_ACTION)!.send).not.toHaveBeenCalled();
    });

    it('refuses a malformed set whole, and keeps the last good one', async () => {
        const rooms = partyBus();
        const host = await connect();
        const deliver = (payload: unknown) =>
            rooms[0].actions.get(EXCLUSIVE_SET_ACTION)!.onMessage!(payload, { peerId: 'guest' });
        rooms[0].actions.get('presence')!.onMessage!({ ...IN_DUNGEON, peerId: 'forged' }, { peerId: 'guest' });
        deliver({ set: [{ item: 'grass_silk' }] });
        expect(host.runExclusiveSets()).toEqual([{ peerId: 'guest', set: [{ item: 'grass_silk' }], leader: null }]);
        for (const bad of [
            { set: [{ item: 'white_silk' }, { item: '' }] },
            { set: [{ item: 'white_silk' }], leader: 9 },
            [{ item: 'white_silk' }],
            null,
        ]) {
            expect(() => deliver(bad)).not.toThrow();
        }
        expect(host.runExclusiveSets()).toEqual([{ peerId: 'guest', set: [{ item: 'grass_silk' }], leader: null }]);
    });

    it('counts a peer only while its presence stands in a dungeon, the same one as ours when both say', async () => {
        const rooms = partyBus();
        const guest = await connect();
        const host = await connect();
        guest.publishExclusiveSet([{ item: 'grass_silk' }], null);
        rooms[0].handle.onPeerJoin!(rooms[1].peerId);
        // No presence yet: not a teammate on the run.
        expect(host.runExclusiveSets()).toEqual([]);
        presence(rooms, 1, 0, { ...IN_DUNGEON, location: 'hub', dungeonId: '' });
        expect(host.runExclusiveSets()).toEqual([]);
        presence(rooms, 1, 0);
        expect(host.runExclusiveSets()).toHaveLength(1);
        host.updateLocalStatus({ location: 'dungeon', dungeonId: 'tiny-woods', floor: 2 });
        expect(host.runExclusiveSets()).toHaveLength(1);
        host.updateLocalStatus({ location: 'dungeon', dungeonId: 'thunderwave-cave', floor: 2 });
        expect(host.runExclusiveSets()).toEqual([]);
    });

    it('lengthens a throw for the whole party while anybody\'s bag has a Long Toss (EX-6f)', async () => {
        const rooms = partyBus();
        const guest = await connect();
        const host = await connect();
        presence(rooms, 1, 0);
        expect(host.throwReach()).toBe(BALANCE.throwRange);
        guest.publishExclusiveSet([{ item: 'grass_silk' }, { item: 'cubone_scarf' }], null);
        expect(host.throwReach()).toBe(BALANCE.exclusiveItems.longTossRange);
        guest.publishExclusiveSet([{ item: 'grass_silk' }], null);
        expect(host.throwReach()).toBe(BALANCE.throwRange);
        host.publishExclusiveSet([{ item: 'reach_bow' }], null);
        expect(host.throwReach()).toBe(BALANCE.exclusiveItems.longTossRange);
    });

    it('forgets every peer\'s set on leaving the room, and keeps its own for the next', async () => {
        const rooms = partyBus();
        const guest = await connect();
        const host = await connect();
        presence(rooms, 1, 0);
        guest.publishExclusiveSet([{ item: 'grass_silk' }], null);
        expect(host.runExclusiveSets()).toHaveLength(1);
        await host.leaveParty();
        expect(host.runExclusiveSets()).toEqual([]);
        await guest.leaveParty();
        await guest.joinParty('ABCDEF');
        const again = rooms[rooms.length - 1];
        again.handle.onPeerJoin!('someone');
        expect(again.actions.get(EXCLUSIVE_SET_ACTION)!.send).toHaveBeenCalledWith(
            { set: [{ item: 'grass_silk' }] },
            { target: 'someone' },
        );
    });
});
