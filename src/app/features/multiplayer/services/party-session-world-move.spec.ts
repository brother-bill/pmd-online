import { TestBed } from '@angular/core/testing';
import { NEVER } from 'rxjs';
import type { joinRoom } from '../lib/room-transport';
import { FakeWorldSocket } from '../../../../testing/fake-world-socket';
import { NO_TURN } from '../../../../testing/turn-credentials.fixture';
import { SaveService } from '../../../core/services/save/save.service';
import { recallWorld } from '../../../shared/lib/net/remembered-world';
import { DungeonRunService } from '../../dungeon/services/dungeon-run.service';
import { WorldRoom } from '../lib/world-room';
import { JOIN_ROOM, PartySessionService, WORLD_ROOM } from './party-session.service';
import { TurnCredentialsService } from './turn-credentials.service';

/**
 * `PartySessionService.moveWorld` (doc 50 §4, "Moving between worlds";
 * #6464): the new world's room is opened BESIDE the held one, and the held
 * one is given up only once the new one welcomes. A refusal leaves the world
 * we were in exactly as it was.
 *
 * Each world is a real `WorldRoom` over its own `FakeWorldSocket`, so the
 * test plays the relay by hand, in either order its two answers can arrive:
 * the new connection's `welcome` and the old one's `bye{moved}` travel on
 * different sockets.
 */

interface PartyAction {
    send: (payload: unknown, options?: { target?: string }) => Promise<void>;
    onMessage?: (payload: unknown, context: { peerId: string }) => void;
}

const welcome = (self: string, id: string, name: string) => ({
    t: 'welcome',
    self,
    world: { id, name, capacity: 50 },
    resume: `r.${id}`,
});
const ZOSMA_WELCOME = welcome('w-me', 'zosma', 'Zosma');
const CHERTAN_WELCOME = welcome('w-me2', 'chertan', 'Chertan');

const worldRecord = (name: string, location = 'hub') => ({
    name, species: 'Squirtle', badge: '⚪', location, x: 10, y: 20, dir: 'down', mv: 0,
});
const ROSTER = {
    t: 'roster',
    full: 1,
    set: [{ id: 'w-eve', alias: 'Calm Oddish #0007', room: 'hub' }],
    drop: [],
};

function harness() {
    /** Each world room opened, by the world it named, with its sockets. */
    const rooms: { world: string; sockets: FakeWorldSocket[] }[] = [];
    const openWorld = (world: string): WorldRoom => {
        const entry = { world, sockets: [] as FakeWorldSocket[] };
        rooms.push(entry);
        return new WorldRoom({
            url: 'wss://world.test',
            getTicket: () => Promise.resolve(`ticket-${rooms.length}`),
            build: 'test-build',
            world,
            createSocket: () => {
                const socket = new FakeWorldSocket();
                entry.sockets.push(socket);
                return socket;
            },
            random: () => 0.5,
        });
    };

    const party = { actions: new Map<string, PartyAction>(), sent: [] as { name: string; payload: unknown }[] };
    const fakeJoin: typeof joinRoom = (() => {
        party.actions.clear();
        return {
            makeAction: (name: string) => {
                const action: PartyAction = {
                    send: (payload: unknown) => {
                        party.sent.push({ name, payload });
                        return Promise.resolve();
                    },
                };
                party.actions.set(name, action);
                return action;
            },
            getPeers: () => ({}),
            leave: () => Promise.resolve(),
        };
    }) as unknown as typeof joinRoom;

    TestBed.configureTestingModule({
        providers: [
            { provide: TurnCredentialsService, useValue: NO_TURN },
            {
                provide: SaveService,
                useValue: {
                    profileChanges: () => NEVER,
                    getProfile: async () => ({ teamName: 'Team Me', rankPoints: 0 }),
                    getLeader: async () => ({ species: 'Eevee', shiny: true }),
                },
            },
            {
                provide: DungeonRunService,
                useValue: { describeForParty: () => null, dungeon: () => null, notePartyPresence: () => undefined },
            },
            { provide: WORLD_ROOM, useValue: openWorld },
            { provide: JOIN_ROOM, useValue: fakeJoin },
        ],
    });
    const session = TestBed.inject(PartySessionService);
    /** The live socket of the n-th world room opened. */
    const socketOf = (n: number): FakeWorldSocket => rooms[n].sockets.at(-1)!;

    /** In Zosma's square with Eve, the way a join gets there. */
    async function enterZosma() {
        session.updateLocalStatus({ location: 'hub' });
        expect(session.joinWorld('zosma')).toBe(true);
        await vi.advanceTimersByTimeAsync(0);
        socketOf(0).open();
        socketOf(0).frame(ZOSMA_WELCOME);
        socketOf(0).frame({ t: 'peers', room: 'hub', join: [{ id: 'w-eve', d: worldRecord('Calm Oddish #0007') }], leave: [] });
        socketOf(0).frame(ROSTER);
        await vi.advanceTimersByTimeAsync(0);
    }

    /** Ask for Chertan and let its socket open and say hello. */
    async function startMove(to = 'chertan') {
        expect(session.moveWorld(to)).toBe(true);
        await vi.advanceTimersByTimeAsync(0);
        socketOf(1).open();
    }

    const lastPartyPresence = () =>
        party.sent.filter(s => s.name === 'presence').at(-1)?.payload as { wid?: string } | undefined;
    const transitionStates = () => session.worldTransitions().map(t => t.state);

    return { session, rooms, socketOf, party, enterZosma, startMove, lastPartyPresence, transitionStates };
}

describe('PartySessionService.moveWorld — another world without losing the seat (doc 50 §4)', () => {
    beforeEach(() => vi.useFakeTimers());
    afterEach(async () => {
        const session = TestBed.inject(PartySessionService);
        session.leaveWorld();
        await session.leaveParty();
        vi.useRealTimers();
        TestBed.resetTestingModule();
    });

    it('opens the new world beside the held one, which stays live until the welcome', async () => {
        const h = harness();
        await h.enterZosma();
        await h.startMove();

        expect(h.rooms.map(r => r.world)).toEqual(['zosma', 'chertan']);
        expect(h.socketOf(1).framesOf('hello')[0]).toMatchObject({ world: 'chertan', ticket: 'ticket-2' });
        // Zosma is untouched: its socket open, its people and roster still here.
        expect(h.socketOf(0).closedWith).toBeNull();
        expect(h.session.worldMove()).toEqual({ to: 'chertan', state: 'moving' });
        expect(h.session.worldState()).toEqual({ state: 'in' });
        expect(h.session.worldId()).toBe('zosma');
        expect(h.session.townPeersIn('hub').map(p => p.peerId)).toEqual(['w-eve']);
        expect(h.session.worldRoster().map(e => e.id)).toEqual(['w-eve']);
        // Zosma still hears and carries our presence while the move connects.
        h.session.updateLocalStatus({ x: 321 });
        await vi.advanceTimersByTimeAsync(1000);
        expect(h.socketOf(0).framesOf('state').at(-1)).toMatchObject({ d: expect.objectContaining({ x: 321 }) });
    });

    it('swaps once on the welcome: the old room left, wid and the remembered world updated', async () => {
        const h = harness();
        await h.session.joinParty('ABCDEF');
        await h.enterZosma();
        expect(h.lastPartyPresence()?.wid).toBe('w-me');
        await h.startMove();
        h.socketOf(1).frame(CHERTAN_WELCOME);
        await vi.advanceTimersByTimeAsync(0);

        // The old connection was closed by us, normally, the moment the new one landed.
        expect(h.socketOf(0).closedWith).toBe(1000);
        expect(h.socketOf(1).closedWith).toBeNull();
        expect(h.session.worldId()).toBe('chertan');
        expect(h.session.worldSelfId()).toBe('w-me2');
        expect(h.session.worldRequested()).toBe('chertan');
        expect(h.session.worldMove()).toBeNull();
        expect(recallWorld()?.id).toBe('chertan');
        expect(h.lastPartyPresence()?.wid).toBe('w-me2');
        // Zosma's people and roster went with it; Chertan's arrive on its socket.
        expect(h.session.townPeersIn('hub')).toEqual([]);
        expect(h.session.worldRoster()).toEqual([]);
        h.socketOf(1).frame({ t: 'peers', room: 'hub', join: [{ id: 'w-bob', d: worldRecord('Brave Charizard #4821') }], leave: [] });
        expect(h.session.townPeersIn('hub').map(p => p.peerId)).toEqual(['w-bob']);
        // The new room stands where we stand, and carries our presence.
        expect(h.socketOf(1).framesOf('room')).toEqual([{ t: 'room', key: 'hub' }]);
        expect(h.socketOf(1).framesOf('state')[0]).toMatchObject({ full: 1, d: expect.objectContaining({ location: 'hub' }) });
        // One world change, never an outage on the way.
        expect(h.session.worldState()).toEqual({ state: 'in' });
        expect(h.transitionStates()).toEqual(['connecting', 'in']);

        // The old room's `bye{moved}`, arriving AFTER the welcome, is never heard.
        h.socketOf(0).frame({ t: 'bye', reason: 'moved' });
        await vi.advanceTimersByTimeAsync(0);
        expect(h.session.worldState()).toEqual({ state: 'in' });
        expect(h.session.worldId()).toBe('chertan');
        expect(h.transitionStates()).toEqual(['connecting', 'in']);
    });

    it('takes the old bye{moved} heard BEFORE the welcome as the move, never as lost', async () => {
        const h = harness();
        await h.session.joinParty('ABCDEF');
        await h.enterZosma();
        await h.startMove();
        h.socketOf(0).frame({ t: 'bye', reason: 'moved' });
        await vi.advanceTimersByTimeAsync(0);

        expect(h.session.worldState()).toEqual({ state: 'in' });
        expect(h.session.inWorld()).toBe(true);
        expect(h.session.worldMove()).toEqual({ to: 'chertan', state: 'moving' });

        h.socketOf(1).frame(CHERTAN_WELCOME);
        await vi.advanceTimersByTimeAsync(0);
        expect(h.session.worldState()).toEqual({ state: 'in' });
        expect(h.session.worldId()).toBe('chertan');
        expect(h.session.worldRequested()).toBe('chertan');
        expect(h.session.worldMove()).toBeNull();
        expect(recallWorld()?.id).toBe('chertan');
        expect(h.lastPartyPresence()?.wid).toBe('w-me2');
        expect(h.transitionStates()).toEqual(['connecting', 'in']);
        expect(h.socketOf(1).closedWith).toBeNull();
    });

    it('keeps the old world exactly as it was when the new one is full', async () => {
        const h = harness();
        await h.session.joinParty('ABCDEF');
        await h.enterZosma();
        const peersBefore = h.session.townPeersIn('hub');
        const rosterBefore = h.session.worldRoster();
        await h.startMove();
        h.socketOf(1).frame({ t: 'refuse', reason: 'full' });
        await vi.advanceTimersByTimeAsync(0);

        expect(h.session.worldMove()).toEqual({ to: 'chertan', state: 'full' });
        expect(h.session.worldState()).toEqual({ state: 'in' });
        expect(h.session.worldId()).toBe('zosma');
        expect(h.session.worldSelfId()).toBe('w-me');
        expect(h.session.worldRequested()).toBe('zosma');
        expect(h.session.townPeersIn('hub')).toEqual(peersBefore);
        expect(h.session.worldRoster()).toBe(rosterBefore);
        expect(h.socketOf(0).closedWith).toBeNull();
        expect(recallWorld()?.id).toBe('zosma');
        expect(h.lastPartyPresence()?.wid).toBe('w-me');
        expect(h.transitionStates()).toEqual(['connecting', 'in']);
        // Zosma still works: a newcomer is seen, and our next step reaches it.
        h.socketOf(0).frame({ t: 'peers', room: 'hub', join: [{ id: 'w-amy', d: worldRecord('Kind Togepi #0101') }], leave: [] });
        expect(h.session.townPeersIn('hub').map(p => p.peerId)).toEqual(['w-eve', 'w-amy']);
        // The next move, join or leave clears the outcome.
        h.session.leaveWorld();
        expect(h.session.worldMove()).toBeNull();
    });

    it.each([
        ['refused for any other reason', (s: FakeWorldSocket) => s.frame({ t: 'refuse', reason: 'version' })],
        ['lost before its welcome', (s: FakeWorldSocket) => s.drop()],
    ])('reports a failed move and keeps the old world when the new one is %s', async (_, fail) => {
        const h = harness();
        await h.enterZosma();
        await h.startMove();
        fail(h.socketOf(1));
        await vi.advanceTimersByTimeAsync(0);

        expect(h.session.worldMove()).toEqual({ to: 'chertan', state: 'failed' });
        expect(h.session.worldState()).toEqual({ state: 'in' });
        expect(h.session.worldId()).toBe('zosma');
        expect(h.session.townPeersIn('hub').map(p => p.peerId)).toEqual(['w-eve']);
        // The new room is given up for good: no retry opens another socket.
        await vi.advanceTimersByTimeAsync(60_000);
        expect(h.rooms[1].sockets).toHaveLength(1);
        expect(h.transitionStates()).toEqual(['connecting', 'in']);
    });

    it('a leave during a pending move closes both rooms and forgets the world', async () => {
        const h = harness();
        await h.enterZosma();
        await h.startMove();
        h.session.leaveWorld();

        expect(h.session.worldState()).toEqual({ state: 'off' });
        expect(h.session.worldMove()).toBeNull();
        expect(h.session.inWorld()).toBe(false);
        expect(h.socketOf(0).closedWith).toBe(1000);
        expect(h.socketOf(1).closedWith).toBe(1000);
        expect(recallWorld()).toBeNull();
        // A welcome that was already on its way changes nothing.
        h.socketOf(1).frame(CHERTAN_WELCOME);
        await vi.advanceTimersByTimeAsync(0);
        expect(h.session.worldState()).toEqual({ state: 'off' });
        expect(h.session.worldId()).toBeNull();
    });

    it('a join during a pending move drops the move and joins as asked', async () => {
        const h = harness();
        await h.enterZosma();
        await h.startMove();
        expect(h.session.joinWorld('denebola')).toBe(true);

        expect(h.session.worldMove()).toBeNull();
        expect(h.socketOf(1).closedWith).toBe(1000);
        expect(h.rooms.map(r => r.world)).toEqual(['zosma', 'chertan', 'denebola']);
        expect(h.session.worldRequested()).toBe('denebola');
    });

    it('a genuine second-tab bye{moved}, with no move pending, is lost as before', async () => {
        const h = harness();
        await h.enterZosma();
        h.socketOf(0).frame({ t: 'bye', reason: 'moved' });
        await vi.advanceTimersByTimeAsync(0);
        expect(h.session.worldState()).toEqual({ state: 'lost', reason: 'moved' });
        expect(h.session.worldMove()).toBeNull();
    });

    it('a second move replaces the first, whose room is given up', async () => {
        const h = harness();
        await h.enterZosma();
        await h.startMove('chertan');
        expect(h.session.moveWorld('denebola')).toBe(true);
        expect(h.socketOf(1).closedWith).toBe(1000);
        expect(h.session.worldMove()).toEqual({ to: 'denebola', state: 'moving' });
        await vi.advanceTimersByTimeAsync(0);
        h.socketOf(2).open();
        h.socketOf(2).frame(welcome('w-me3', 'denebola', 'Denebola'));
        await vi.advanceTimersByTimeAsync(0);
        expect(h.session.worldId()).toBe('denebola');
        expect(h.session.worldMove()).toBeNull();
    });

    it('a move to the world we are in opens nothing', async () => {
        const h = harness();
        await h.enterZosma();
        expect(h.session.moveWorld('zosma')).toBe(true);
        expect(h.rooms).toHaveLength(1);
        expect(h.session.worldMove()).toBeNull();
    });

    it('outside a world is a join', async () => {
        const h = harness();
        h.session.updateLocalStatus({ location: 'hub' });
        expect(h.session.moveWorld('chertan')).toBe(true);
        expect(h.session.worldState()).toEqual({ state: 'connecting' });
        expect(h.session.worldRequested()).toBe('chertan');
        expect(h.session.worldMove()).toBeNull();
        expect(h.rooms.map(r => r.world)).toEqual(['chertan']);
    });

    it('the old world lost for another reason takes the pending move with it', async () => {
        const h = harness();
        await h.enterZosma();
        await h.startMove();
        h.socketOf(0).frame({ t: 'bye', reason: 'abuse' });
        await vi.advanceTimersByTimeAsync(0);
        expect(h.session.worldState()).toEqual({ state: 'lost', reason: 'abuse' });
        expect(h.session.worldMove()).toEqual({ to: 'chertan', state: 'failed' });
        expect(h.socketOf(1).closedWith).toBe(1000);
    });
});
