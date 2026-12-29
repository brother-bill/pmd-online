import { TestBed } from '@angular/core/testing';
import { NEVER, Subject } from 'rxjs';
import type { joinRoom } from '../lib/room-transport';
import { FakeWorldSocket } from '../../../../testing/fake-world-socket';
import { NO_TURN } from '../../../../testing/turn-credentials.fixture';
import { PlayerAliasService } from '../../../core/services/alias/player-alias.service';
import type { PlayerAlias } from '../../../core/services/alias/player-alias.service';
import { SaveService } from '../../../core/services/save/save.service';
import type { PresenceLocation } from '../../../shared/config/scene-registry';
import { DungeonRunService } from '../../dungeon/services/dungeon-run.service';
import { WorldRoom } from '../lib/world-room';
import { JOIN_ROOM, PartySessionService, WORLD_ROOM } from './party-session.service';
import { TurnCredentialsService } from './turn-credentials.service';

/**
 * `PartySessionService.renewWorldName` (Discord 2026-12-19): the name other
 * players see in Zosma is the world ticket's `alias`, fixed for the relay
 * session that ticket opened, so a new display name reaches them only on a
 * session opened on a ticket asked for AFTER the change.
 * `PlayerAliasService.nameChanged$` therefore has the world we are in
 * opened again beside the held room (`moveWorld`'s machinery), which takes
 * the held room's place when it welcomes. Never mid-dungeon, at home, on
 * the Stadium floor or in the café: there it waits for the next town room.
 *
 * Each room is a real `WorldRoom` over a `FakeWorldSocket`, and each asks
 * for its own ticket (`ticket-<n>`, minted at connect), so the test plays
 * the relay by hand.
 */

interface PartyAction {
    send: (payload: unknown, options?: { target?: string }) => Promise<void>;
    onMessage?: (payload: unknown, context: { peerId: string }) => void;
}

const welcome = (self: string) => ({
    t: 'welcome',
    self,
    world: { id: 'zosma', name: 'Zosma', capacity: 50 },
    resume: `r.${self}`,
});

const worldRecord = (name: string, location = 'hub') => ({
    name, species: 'Squirtle', badge: '⚪', location, x: 10, y: 20, dir: 'down', mv: 0,
});

function harness() {
    /** Each world room opened, by the world it named, with its sockets and the tickets it asked for. */
    const rooms: { world: string; sockets: FakeWorldSocket[]; tickets: number }[] = [];
    let minted = 0;
    const openWorld = (world: string): WorldRoom => {
        const entry = { world, sockets: [] as FakeWorldSocket[], tickets: 0 };
        rooms.push(entry);
        return new WorldRoom({
            url: 'wss://world.test',
            getTicket: () => {
                entry.tickets += 1;
                minted += 1;
                return Promise.resolve(`ticket-${minted}`);
            },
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

    const party = { sent: [] as { name: string; payload: unknown }[] };
    const fakeJoin: typeof joinRoom = (() => ({
        makeAction: (name: string) => ({
            send: (payload: unknown) => {
                party.sent.push({ name, payload });
                return Promise.resolve();
            },
        }) satisfies PartyAction,
        getPeers: () => ({}),
        leave: () => Promise.resolve(),
    })) as unknown as typeof joinRoom;

    const names = new Subject<PlayerAlias>();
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
                useValue: {
                    describeForParty: () => null,
                    dungeon: () => ({ id: 'tiny-woods' }),
                    notePartyPresence: () => undefined,
                },
            },
            { provide: PlayerAliasService, useValue: { nameChanged$: names.asObservable(), helper: () => false, unfitName: () => null, teamNameForOthers: (name: string) => name } },
            { provide: WORLD_ROOM, useValue: openWorld },
            { provide: JOIN_ROOM, useValue: fakeJoin },
        ],
    });
    const session = TestBed.inject(PartySessionService);
    /** The live socket of the n-th world room opened. */
    const socketOf = (n: number): FakeWorldSocket => rooms[n].sockets.at(-1)!;

    /** In Zosma's square with Eve, joined as the Zosma row joins: `'auto'`. */
    async function enterZosma() {
        session.updateLocalStatus({ location: 'hub' });
        expect(session.joinWorld()).toBe(true);
        await vi.advanceTimersByTimeAsync(0);
        socketOf(0).open();
        socketOf(0).frame(welcome('w-me'));
        socketOf(0).frame({ t: 'peers', room: 'hub', join: [{ id: 'w-eve', d: worldRecord('Calm Oddish #0007') }], leave: [] });
        await vi.advanceTimersByTimeAsync(0);
    }

    /** `PlayerAliasService.setName` stored a new byline. */
    async function rename(name = 'Blaze') {
        names.next({ name, avatar: 'Charizard' });
        await vi.advanceTimersByTimeAsync(0);
    }

    const lastPartyPresence = () =>
        party.sent.filter(s => s.name === 'presence').at(-1)?.payload as { wid?: string } | undefined;
    const transitionStates = () => session.worldTransitions().map(t => t.state);

    return { session, rooms, socketOf, enterZosma, rename, lastPartyPresence, transitionStates };
}

describe('PartySessionService.renewWorldName — a new display name reaches Zosma without a restart', () => {
    beforeEach(() => vi.useFakeTimers());
    afterEach(async () => {
        const session = TestBed.inject(PartySessionService);
        session.leaveWorld();
        await session.leaveParty();
        vi.useRealTimers();
        TestBed.resetTestingModule();
    });

    it('opens the world we are in again on a NEW ticket, beside the held room, saying nothing', async () => {
        const h = harness();
        await h.enterZosma();
        await h.rename();
        h.socketOf(1).open();

        expect(h.rooms.map(r => r.world)).toEqual(['auto', 'zosma']);
        // A fresh ticket, never the held session's resume token: that carries the old alias.
        expect(h.socketOf(1).framesOf('hello')[0]).toMatchObject({ world: 'zosma', ticket: 'ticket-2' });
        expect(h.socketOf(1).framesOf('hello')[0]).not.toHaveProperty('resume');
        // The held room is untouched until the new one welcomes.
        expect(h.socketOf(0).closedWith).toBeNull();
        expect(h.session.worldState()).toEqual({ state: 'in' });
        expect(h.session.worldMove()).toBeNull();
        expect(h.session.townPeersIn('hub').map(p => p.peerId)).toEqual(['w-eve']);
    });

    it('takes the held room’s place on the welcome: new peer id, the party told, never an outage', async () => {
        const h = harness();
        await h.session.joinParty('ABCDEF');
        await h.enterZosma();
        expect(h.lastPartyPresence()?.wid).toBe('w-me');
        await h.rename();
        h.socketOf(1).open();
        h.socketOf(1).frame(welcome('w-me2'));
        await vi.advanceTimersByTimeAsync(0);

        expect(h.socketOf(0).closedWith).toBe(1000);
        expect(h.socketOf(1).closedWith).toBeNull();
        expect(h.session.worldSelfId()).toBe('w-me2');
        expect(h.session.worldId()).toBe('zosma');
        // The player asked for `'auto'`; a renewal is not a choice of world.
        expect(h.session.worldRequested()).toBe('auto');
        expect(h.session.worldMove()).toBeNull();
        expect(h.lastPartyPresence()?.wid).toBe('w-me2');
        // The new session stands where we stand and carries our presence.
        expect(h.socketOf(1).framesOf('room')).toEqual([{ t: 'room', key: 'hub' }]);
        expect(h.socketOf(1).framesOf('state')[0]).toMatchObject({ full: 1, d: expect.objectContaining({ location: 'hub' }) });
        expect(h.session.worldState()).toEqual({ state: 'in' });
        expect(h.transitionStates()).toEqual(['connecting', 'in']);
        // Still in the party: the renewal never touched it.
        expect(h.session.shareCode()).toBe('ABCDEF');
        // One renewal per change: nothing else opens.
        await vi.advanceTimersByTimeAsync(60_000);
        expect(h.rooms).toHaveLength(2);
    });

    it('takes the held room’s bye{moved}, heard before the welcome, as the renewal', async () => {
        const h = harness();
        await h.enterZosma();
        await h.rename();
        h.socketOf(1).open();
        h.socketOf(0).frame({ t: 'bye', reason: 'moved' });
        await vi.advanceTimersByTimeAsync(0);
        expect(h.session.worldState()).toEqual({ state: 'in' });

        h.socketOf(1).frame(welcome('w-me2'));
        await vi.advanceTimersByTimeAsync(0);
        expect(h.session.worldSelfId()).toBe('w-me2');
        expect(h.session.worldState()).toEqual({ state: 'in' });
        expect(h.transitionStates()).toEqual(['connecting', 'in']);
    });

    it('keeps the held world, says nothing and does not ask again when the renewal is refused', async () => {
        const h = harness();
        await h.enterZosma();
        await h.rename();
        h.socketOf(1).open();
        h.socketOf(1).frame({ t: 'refuse', reason: 'full' });
        await vi.advanceTimersByTimeAsync(0);

        expect(h.session.worldState()).toEqual({ state: 'in' });
        expect(h.session.worldSelfId()).toBe('w-me');
        expect(h.session.worldMove()).toBeNull();
        expect(h.socketOf(0).closedWith).toBeNull();
        h.session.updateLocalStatus({ location: 'north' });
        h.session.updateLocalStatus({ location: 'hub' });
        await vi.advanceTimersByTimeAsync(60_000);
        expect(h.rooms).toHaveLength(2);
    });

    it.each<[string, PresenceLocation]>([
        ['away in a dungeon', 'dungeon'],
        ['on the Stadium floor', 'club'],
        ['in the café', 'restaurant'],
        ['at home', 'plot'],
    ])('waits while %s, and renews on the next town room', async (_, location) => {
        const h = harness();
        await h.enterZosma();
        h.session.updateLocalStatus({ location });
        await h.rename();
        expect(h.rooms).toHaveLength(1);

        h.session.updateLocalStatus({ location: 'hub' });
        await vi.advanceTimersByTimeAsync(0);
        expect(h.rooms.map(r => r.world)).toEqual(['auto', 'zosma']);
        expect(h.rooms[1].tickets).toBe(1);
    });

    it('waits for a reconnect to land, then renews (a resume carries the old name)', async () => {
        const h = harness();
        await h.enterZosma();
        h.socketOf(0).drop();
        await vi.advanceTimersByTimeAsync(0);
        expect(h.session.worldState()).toEqual({ state: 'connecting' });
        await h.rename();
        expect(h.rooms).toHaveLength(1);

        await vi.advanceTimersByTimeAsync(10_000);
        h.socketOf(0).open();
        expect(h.socketOf(0).framesOf('hello')[0]).toHaveProperty('resume', 'r.w-me');
        h.socketOf(0).frame(welcome('w-me'));
        await vi.advanceTimersByTimeAsync(0);
        expect(h.rooms.map(r => r.world)).toEqual(['auto', 'zosma']);
    });

    it('with no world held opens nothing; the next join asks for its own ticket anyway', async () => {
        const h = harness();
        h.session.updateLocalStatus({ location: 'hub' });
        await h.rename();
        expect(h.rooms).toHaveLength(0);

        await h.enterZosma();
        await vi.advanceTimersByTimeAsync(60_000);
        expect(h.rooms).toHaveLength(1);
    });

    it('a join after the change is the renewal: nothing more opens when it lands', async () => {
        const h = harness();
        await h.enterZosma();
        h.session.updateLocalStatus({ location: 'dungeon' });
        await h.rename();
        // Left and joined again from the dungeon: that room's ticket is newer than the name.
        h.session.leaveWorld();
        h.session.updateLocalStatus({ location: 'hub' });
        expect(h.session.joinWorld()).toBe(true);
        await vi.advanceTimersByTimeAsync(0);
        h.socketOf(1).open();
        h.socketOf(1).frame(welcome('w-me2'));
        await vi.advanceTimersByTimeAsync(60_000);
        expect(h.rooms.map(r => r.world)).toEqual(['auto', 'auto']);
    });
});
