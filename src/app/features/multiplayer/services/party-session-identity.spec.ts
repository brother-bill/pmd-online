import { TestBed } from '@angular/core/testing';
import { BehaviorSubject } from 'rxjs';
import type { joinRoom } from '../lib/room-transport';
import { JOIN_ROOM, PartySessionService } from './party-session.service';
import { signal } from '@angular/core';
import { NEVER } from 'rxjs';
import { PlayerAliasService } from '../../../core/services/alias/player-alias.service';
import { SaveService } from '../../../core/services/save/save.service';
import { RosterIdentityService } from '../../../core/services/save/roster-identity.service';
import type { PmdRosterEntry } from '../../../core/services/database/database.service';
import { RANK_TIERS } from '../../../shared/config/rank.config';

interface Action {
    send: ReturnType<typeof vi.fn>;
    onMessage?: (payload: unknown, context: { peerId: string }) => void;
}

interface FakeRoom {
    peerId: string;
    actions: Map<string, Action>;
    onPeerJoin?: (peerId: string) => void;
}

/**
 * The transport, faked the way every other party spec fakes it: provided
 * through `JOIN_ROOM` rather than by module-mocking trystero (a `vi.fn()` in
 * a module mock is shared across the worker under `isolate: false`, and any
 * spec calling `vi.restoreAllMocks()` strips it), and the sender id stays an
 * ARGUMENT the transport supplies rather than a field in the payload.
 */
function partyBus() {
    const rooms: FakeRoom[] = [];
    const fake: typeof joinRoom = (() => {
        const room: FakeRoom = {
            peerId: `peer-${rooms.length}`,
            actions: new Map<string, Action>(),
        };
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
            getPeers: () =>
                Object.fromEntries(rooms.filter(other => other !== room).map(other => [other.peerId, {}])),
            leave: vi.fn(),
            set onPeerJoin(handler: (peerId: string) => void) {
                room.onPeerJoin = handler;
                for (const other of rooms) {
                    if (other === room) continue;
                    handler(other.peerId);
                    other.onPeerJoin?.(room.peerId);
                }
            },
        } as unknown as ReturnType<typeof joinRoom>;
    }) as unknown as typeof joinRoom;
    TestBed.overrideProvider(JOIN_ROOM, { useValue: fake });
    return rooms;
}

/**
 * Presence identity: who the party thinks we are LEADING with.
 *
 * `loadLocalIdentity` runs once, at join, and is the only writer of `species`
 * — `updateLocalStatus`'s allowlist cannot carry it. So a leader change that
 * does not re-announce leaves every teammate dressing our ghost as the
 * Pokemon we joined with, which is exactly the bug this file guards.
 */
describe('party presence — a leader change re-announces the identity', () => {
    const sessions: PartySessionService[] = [];
    let leader: {
        species: string;
        level: number;
        registered?: boolean;
        shiny?: boolean;
        gender?: 'M' | 'F';
        heldItem?: string | null;
        id?: string;
        spotSeed?: number;
    } | null;
    let rankPoints: number;
    let teamName: string;
    /** The profile's settings bag, where the Town look's roster id lives. */
    let settings: Record<string, string>;
    /** The roster row that id names (Chansey's Town look, owner 2026-12-06). */
    let townLook: { id: string; species: string; level: number; shiny?: boolean } | null;
    /** `SaveService.profileChanges`: the doc now, then after every write. */
    let profile$: BehaviorSubject<{ teamName: string; rankPoints: number; money?: number }>;

    beforeEach(() => {
        leader = { species: 'Pikachu', level: 12 };
        rankPoints = 0;
        teamName = 'Team';
        settings = {};
        townLook = null;
        profile$ = new BehaviorSubject({ teamName, rankPoints });
        TestBed.configureTestingModule({
            providers: [
                {
                    provide: SaveService,
                    useValue: {
                        profileChanges: () => profile$,
                        getProfile: async () => ({ teamName, rankPoints, settings }),
                        // Read live: the roster is what a leader switch moves.
                        getLeader: async () => leader,
                        getTownLook: async () => ({ leader, look: townLook ?? leader }),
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

    /** Let the two awaited save reads inside `loadLocalIdentity` settle. */
    const settle = () => new Promise(resolve => setTimeout(resolve, 0));

    const rosterEntry = (
        species: string,
        partySlot: number,
        level = 12,
    ): PmdRosterEntry => ({
        id: 'starter',
        species,
        dexNo: species === 'Wartortle' ? 8 : 7,
        level,
        xp: 0,
        moves: [],
        partySlot,
        isBossRecruit: false,
        recruitedAt: '2026-09-25T00:00:00.000Z',
    });

    it('moves the species a teammate sees, and carries the level and seal with it', async () => {
        const rooms = partyBus();
        const sender = await connect();
        const receiver = await connect();
        await settle();

        const seen = () => receiver.peers().find(p => p.peerId === rooms[0].peerId);
        expect(seen()?.species).toBe('Pikachu');
        expect(seen()?.level).toBe(12);
        expect(seen()?.vf).toBe(0);

        // The switch itself: the roster moves (SaveService.setLeader), then
        // the party is told. Only the second half is under test here.
        leader = { species: 'Charizard', level: 40, registered: true };
        await sender.reannounceIdentity();
        await settle();

        // The receiver rebuilds a ghost on a species change — it can only do
        // that if the change reaches it.
        expect(seen()?.species).toBe('Charizard');
        expect(seen()?.level).toBe(40);
        expect(seen()?.vf).toBe(1);
        // …and it travelled as presence, not as some new channel.
        expect(rooms[0].actions.get('presence')!.send).toHaveBeenCalledWith(
            expect.objectContaining({ species: 'Charizard', level: 40, vf: 1 }),
        );
    });

    it('sends the default team name once the card says others are not to see ours', async () => {
        const unfit = signal<string | null>(null);
        TestBed.overrideProvider(PlayerAliasService, {
            useValue: {
                nameChanged$: NEVER,
                helper: () => false,
                unfitName: () => unfit(),
                teamNameForOthers: (name: string) => (unfit() === name ? 'Rescue Team' : name),
            },
        });
        const rooms = partyBus();
        await connect();
        const receiver = await connect();
        await settle();
        const seen = () => receiver.peers().find(p => p.peerId === rooms[0].peerId)?.name;
        expect(seen()).toBe('Team');

        unfit.set('Team');
        TestBed.tick();
        await settle();
        expect(seen()).toBe('Rescue Team');
    });

    it('carries the leader coat, so a shiny made leader re-dresses our ghost', async () => {
        const rooms = partyBus();
        const sender = await connect();
        const receiver = await connect();
        await settle();

        const seen = () => receiver.peers().find(p => p.peerId === rooms[0].peerId);
        expect(seen()?.shiny).toBe(0);

        leader = { species: 'Pikachu', level: 12, shiny: true };
        await sender.reannounceIdentity();
        await settle();

        // Same species: only the coat changed, and it still reached the
        // receiver through presence — `peerSpriteIdentity` rebuilds on it.
        expect(seen()?.species).toBe('Pikachu');
        expect(seen()?.shiny).toBe(1);
        expect(rooms[0].actions.get('presence')!.send).toHaveBeenCalledWith(
            expect.objectContaining({ species: 'Pikachu', shiny: 1 }),
        );
    });

    it("carries the forme the leader's own held stone shows in town", async () => {
        const rooms = partyBus();
        const sender = await connect();
        const receiver = await connect();
        await settle();

        const seen = () => receiver.peers().find(p => p.peerId === rooms[0].peerId);
        expect(seen()?.tm ?? '').toBe('');

        leader = { species: 'Lucario', level: 30, heldItem: 'lucarionite' };
        await sender.reannounceIdentity();
        await settle();
        expect(seen()?.tm).toBe('Mega');

        // Another species' stone shows nothing, and taking it off clears it.
        leader = { species: 'Lucario', level: 30, heldItem: 'charizardite_x' };
        await sender.reannounceIdentity();
        await settle();
        expect(seen()?.tm).toBe('');
    });

    it("carries the leader's gender, so teammates draw a female as one", async () => {
        const rooms = partyBus();
        const sender = await connect();
        const receiver = await connect();
        await settle();

        const seen = () => receiver.peers().find(p => p.peerId === rooms[0].peerId);
        // No gender on the row (a save from before it was kept) says nothing.
        expect(seen()?.gd).toBe(0);

        leader = { species: 'Pikachu', level: 12, gender: 'F' };
        await sender.reannounceIdentity();
        await settle();
        expect(seen()).toMatchObject({ species: 'Pikachu', gd: 2 });

        leader = { species: 'Pikachu', level: 12, gender: 'M' };
        await sender.reannounceIdentity();
        await settle();
        expect(seen()).toMatchObject({ species: 'Pikachu', gd: 1 });
    });

    it("carries a Spinda leader's spot seed, so teammates see its own pattern; any other leader sends 0", async () => {
        const rooms = partyBus();
        const sender = await connect();
        const receiver = await connect();
        await settle();

        const seen = () => receiver.peers().find(p => p.peerId === rooms[0].peerId);
        // A Pikachu leader has no spots to send.
        expect(seen()?.sp).toBe(0);
        expect(sender.localPresence().sp).toBe(0);

        leader = { species: 'Spinda', level: 20, id: 'spinda-1', spotSeed: 0x9e3779b9 };
        await sender.reannounceIdentity();
        await settle();
        expect(seen()).toMatchObject({ species: 'Spinda', sp: 0x9e3779b9 });
        expect(rooms[0].actions.get('presence')!.send).toHaveBeenCalledWith(
            expect.objectContaining({ species: 'Spinda', sp: 0x9e3779b9 }),
        );

        // A non-Spinda carrying a stray seed still sends 0: only a Spinda wears spots.
        leader = { species: 'Pikachu', level: 12, id: 'pika', spotSeed: 42 };
        await sender.reannounceIdentity();
        await settle();
        expect(seen()).toMatchObject({ species: 'Pikachu', sp: 0 });
    });

    it('draws the Town look in town and the leader in a dungeon; level and seal stay the leader\'s', async () => {
        leader = { species: 'Charizard', level: 40, registered: true };
        settings = { townLook: 'eevee' };
        townLook = { id: 'eevee', species: 'Eevee', level: 3, shiny: true };
        const rooms = partyBus();
        const sender = await connect();
        const receiver = await connect();
        await settle();

        // In town: the look's body and coat, the leader's numbers.
        const seen = () => receiver.peers().find(p => p.peerId === rooms[0].peerId);
        expect(seen()).toMatchObject({ species: 'Eevee', shiny: 1, level: 40, vf: 1 });
        expect(sender.localPresence()).toMatchObject({ species: 'Eevee', shiny: 1 });

        // Through the dungeon door: the leader that fights.
        sender.updateLocalStatus({ location: 'dungeon', floor: 1 });
        expect(sender.localPresence()).toMatchObject({ species: 'Charizard', shiny: 0, level: 40 });
        // A leader switch re-announced mid-run keeps the dungeon's body.
        await sender.reannounceIdentity();
        expect(sender.localPresence().species).toBe('Charizard');

        // And back into town: the look again.
        sender.updateLocalStatus({ location: 'hub', floor: 0 });
        expect(sender.localPresence()).toMatchObject({ species: 'Eevee', shiny: 1 });

        // Ending the look (Chansey clears the setting) re-dresses us as the leader.
        settings = {};
        townLook = null;
        await sender.reannounceIdentity();
        await settle();
        expect(seen()).toMatchObject({ species: 'Charizard', shiny: 0 });
    });

    it('shows a run\'s own leader underground when the town\'s is another, and the town\'s again after', async () => {
        leader = { species: 'Bulbasaur', level: 12 };
        partyBus();
        const sender = await connect();
        await settle();

        // A resumed Pit run plays its paused team (`DungeonScene.onPreload`).
        sender.setRunLeader({ ...rosterEntry('Frosmoth', 0), shiny: true });
        expect(sender.localPresence()).toMatchObject({ species: 'Bulbasaur', shiny: 0 });
        sender.updateLocalStatus({ location: 'dungeon', floor: 8 });
        expect(sender.localPresence()).toMatchObject({ species: 'Frosmoth', shiny: 1 });
        // A re-read of the save mid-run does not bring the town's leader in.
        await sender.reannounceIdentity();
        expect(sender.localPresence()).toMatchObject({ species: 'Frosmoth', shiny: 1 });

        sender.updateLocalStatus({ location: 'hub', floor: 0 });
        expect(sender.localPresence()).toMatchObject({ species: 'Bulbasaur', shiny: 0 });
        // The next run is led by the town's leader.
        sender.setRunLeader(null);
        sender.updateLocalStatus({ location: 'dungeon', floor: 1 });
        expect(sender.localPresence()).toMatchObject({ species: 'Bulbasaur', shiny: 0 });
    });

    it('re-announces immediately rather than waiting out the heartbeat', async () => {
        const rooms = partyBus();
        const sender = await connect();
        await connect();
        await settle();

        const presence = rooms[0].actions.get('presence')!.send;
        const before = presence.mock.calls.length;
        leader = { species: 'Charizard', level: 40 };
        await sender.reannounceIdentity();
        await settle();
        expect(presence.mock.calls.length).toBe(before + 1);
    });

    it('pushes a leader evolution now, ignores a nonleader evolution, and serves late joiners', async () => {
        const rooms = partyBus();
        await connect();
        const receiver = await connect();
        await settle();
        const identity = TestBed.inject(RosterIdentityService);
        const presence = rooms[0].actions.get('presence')!.send;
        const before = presence.mock.calls.length;

        // A party ally changing form is not our advertised identity.
        identity.publish({
            before: rosterEntry('Squirtle', 1),
            after: rosterEntry('Wartortle', 1),
        });
        await settle();
        expect(presence.mock.calls.length).toBe(before);

        leader = { species: 'Wartortle', level: 16 };
        identity.publish({
            before: rosterEntry('Squirtle', 0, 16),
            after: rosterEntry('Wartortle', 0, 16),
        });
        await settle();
        expect(receiver.peers().find(p => p.peerId === rooms[0].peerId)?.species).toBe(
            'Wartortle',
        );

        const late = await connect();
        await settle();
        // Trystero's peer-join callback makes the existing peer respond with
        // its already-evolved identity rather than a join-time snapshot.
        expect(late.peers().find(p => p.peerId === rooms[0].peerId)?.species).toBe('Wartortle');
    });

    /**
     * The name and rank re-announce themselves: the join read them, and a
     * cloud save imported after that (owner, 2026-10-20), a rename or a
     * rank-up changes the profile under a live session. Nobody calls
     * `reannounceIdentity` for those — the profile document is followed.
     */
    it('re-announces a name or rank the profile changed under the session, and nothing else', async () => {
        const rooms = partyBus();
        await connect();
        const receiver = await connect();
        await settle();
        const seen = () => receiver.peers().find(p => p.peerId === rooms[0].peerId);
        const presence = rooms[0].actions.get('presence')!.send;
        expect(seen()?.name).toBe('Team');

        // Money and story flags are profile writes too, and push nothing.
        const before = presence.mock.calls.length;
        profile$.next({ teamName, rankPoints, money: 500 });
        await settle();
        expect(presence.mock.calls.length).toBe(before);

        teamName = 'Team Late Import';
        profile$.next({ teamName, rankPoints });
        await settle();
        expect(seen()?.name).toBe('Team Late Import');

        rankPoints = RANK_TIERS[2].rpNeeded;
        profile$.next({ teamName, rankPoints });
        await settle();
        expect(seen()?.rankTier).toBe(RANK_TIERS[2].tier);
        expect(seen()?.badge).toBe(RANK_TIERS[2].badge.glyph);
    });

    it('is a no-op outside a session, and after leaving one', async () => {
        const rooms = partyBus();
        const sender = await connect();
        await connect();
        await settle();

        const presence = rooms[0].actions.get('presence')!.send;
        await sender.leaveParty();
        const before = presence.mock.calls.length;
        await sender.reannounceIdentity();
        await settle();
        expect(presence.mock.calls.length).toBe(before);

        // A session that never joined has no room at all — the team desk
        // calls this on every Make leader, solo or not.
        const solo = TestBed.runInInjectionContext(() => new PartySessionService());
        await expect(solo.reannounceIdentity()).resolves.toBeUndefined();
    });

    it('survives a leader the save cannot name', async () => {
        const rooms = partyBus();
        const sender = await connect();
        const receiver = await connect();
        await settle();

        leader = null;
        await sender.reannounceIdentity();
        await settle();
        // 'Unknown' is the default identity, not a crash and not the stale
        // species: an empty roster is a real state (every member fainted out
        // of the roster mid-session is not, but a fresh save is).
        expect(receiver.peers().find(p => p.peerId === rooms[0].peerId)?.species).toBe('Unknown');
    });
});
