import { onTestFinished } from 'vitest';
import { signal } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { NEVER } from 'rxjs';
import { WORLD_PRESENCE_KEYS } from '@singularity/pmd-contracts';
import type { joinRoom } from '../lib/room-transport';
import { FakeWorldSocket, fakeCafeState } from '../../../../testing/fake-world-socket';
import { BALANCE } from '../../../shared/config/balance.config';
import { partyTag } from '../lib/party-tag';
import { partyTagMark } from '../config/party-tag.config';
import { PMD_INFO } from '../../../shared/config/ui-colours.config';
import { townGhostLabel, visibleTownPeers } from '../lib/town-peers';
import { WorldRoom, WorldTicketRefusal } from '../lib/world-room';
import { DungeonRunService } from '../../dungeon/services/dungeon-run.service';
import { SaveService } from '../../../core/services/save/save.service';
import { PartyRejoinService } from './party-rejoin.service';
import { JOIN_ROOM, PartySessionService, WORLD_ROOM } from './party-session.service';
import { rememberParty } from '../../../shared/lib/net/remembered-party';
import { recallWorld, rememberWorld } from '../../../shared/lib/net/remembered-world';
import { TurnCredentialsService } from './turn-credentials.service';
import { NO_TURN } from '../../../../testing/turn-credentials.fixture';
import { provideRouter } from '@angular/router';
import { provideFakeAuthSession } from '../../../../testing/fake-auth-session';
import { answerPmdApiAsSent } from '../../../../testing/pmd-api-testing';
import { PmdAuthService } from '../../../core/services/auth/pmd-auth.service';
import { startPmdAuth } from '../../../core/services/auth/pmd-auth.providers';
import { PlayerAliasService } from '../../../core/services/alias/player-alias.service';
import { HelperBadgeService } from './helper-badge.service';
import { WorldDirectoryService } from './world-directory.service';

/**
 * `PartySessionService` holding a Zosma world room AND a party room at once
 * (doc 50 §7, §7.1, §7.2, §7a.3, §7a.5, §7a.6).
 *
 * Both transports are fakes. The world is a real `WorldRoom` over a
 * `FakeWorldSocket`, so the test plays the relay by hand and reads back the
 * exact frames that would have left the browser; the party is a recording
 * `JOIN_ROOM` room the test can deliver messages into. Neither is shared
 * between tests (the `JOIN_ROOM` rationale).
 */

interface PartyAction {
    send: (payload: unknown, options?: { target?: string }) => Promise<void>;
    onMessage?: (payload: unknown, context: { peerId: string }) => void;
}

const WELCOME = {
    t: 'welcome',
    self: 'w-me',
    world: { id: 'zosma', name: 'Zosma', capacity: 50 },
    resume: 'r.tok',
};

/** A party heartbeat, as a party-mate's session sends it. */
const MATE = {
    name: 'Team Bolt', species: 'Pikachu', badge: '⚪', floor: 0, hp: 20, maxHp: 20,
    x: 100, y: 80, location: 'hub',
};

/** The index of the last item `match` accepts, or -1 (the spec project's lib is older than ES2023). */
function lastIndexOf<T>(items: readonly T[], match: (item: T) => boolean): number {
    for (let i = items.length - 1; i >= 0; i--) if (match(items[i])) return i;
    return -1;
}

/** A world record, as the relay hands it over: town keys only, the pseudonym stamped. */
const worldRecord = (name: string, location = 'hub') => ({
    name, species: 'Squirtle', badge: '⚪', location, x: 10, y: 20, dir: 'down', mv: 0,
});

/**
 * Who is signed in for {@link harness}, over the REAL cookie session, and
 * what their own card (`GET /pmd/players/me`) says. Null `user` is a guest.
 */
interface Account {
    user: { id: number; email: string } | null;
    /** The card's body, or `'offline'`. */
    card: Record<string, unknown> | 'offline';
}

/** My own card as api-time answers it, `extra` laid over it (`helper`, say). */
const myCard = (extra: Record<string, unknown> = {}) => ({
    userId: 7, teamName: 'Team Me', alias: 'Shy Eevee #1200', aliasAvatar: 'Eevee', leaderSpecies: 'Eevee', rankTier: 1, ...extra,
});

function harness(account?: Account, ticket: () => Promise<string> = () => Promise.resolve('ticket-1')) {
    /** Which room was opened when: `world:<id>` and `party:<code>`. */
    const opened: string[] = [];
    const sockets: FakeWorldSocket[] = [];
    const tickets: string[] = [];
    const openWorld = (world: string): WorldRoom => {
        opened.push(`world:${world}`);
        return new WorldRoom({
            url: 'wss://world.test',
            getTicket: () => {
                tickets.push(world);
                return ticket();
            },
            build: 'test-build',
            world,
            createSocket: () => {
                const socket = new FakeWorldSocket();
                sockets.push(socket);
                return socket;
            },
            random: () => 0.5,
        });
    };

    const party = {
        actions: new Map<string, PartyAction>(),
        sent: [] as { name: string; payload: unknown }[],
        linked: {} as Record<string, unknown>,
        leaves: 0,
        room: null as null | { onPeerJoin?: (peerId: string) => void },
    };
    const fakeJoin: typeof joinRoom = ((_config: unknown, roomId: string) => {
        opened.push(`party:${roomId.replace(/^party-/, '')}`);
        party.actions.clear();
        const room: {
            onPeerJoin?: (peerId: string) => void;
            makeAction: (name: string) => PartyAction;
            getPeers: () => Record<string, unknown>;
            leave: () => Promise<void>;
        } = {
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
            getPeers: () => party.linked,
            leave: () => {
                party.leaves += 1;
                return Promise.resolve();
            },
        };
        party.room = room;
        return room;
    }) as unknown as typeof joinRoom;

    /** A party-mate's link comes up and their message lands. */
    const deliver = (name: string, payload: unknown, peerId: string) => {
        if (!(peerId in party.linked)) {
            party.linked[peerId] = {};
            party.room?.onPeerJoin?.(peerId);
        }
        party.actions.get(name)?.onMessage?.(payload, { peerId });
    };

    const run = {
        describeForParty: vi.fn(() => ({ dungeonId: 'tiny-woods', runSeed: 7 })),
        dungeon: () => null,
        notePartyPresence: () => undefined,
    };

    TestBed.configureTestingModule({
        providers: [{ provide: TurnCredentialsService, useValue: NO_TURN }, 
            {
                provide: SaveService,
                useValue: {
                    profileChanges: () => NEVER,
                    getProfile: async () => ({ teamName: 'Team Me', rankPoints: 0 }),
                    getLeader: async () => ({ species: 'Eevee', shiny: true, look: 2 }),
                },
            },
            { provide: DungeonRunService, useValue: run },
            { provide: WORLD_ROOM, useValue: openWorld },
            { provide: JOIN_ROOM, useValue: fakeJoin },
            ...(account
                ? [
                    provideRouter([]),
                    ...provideFakeAuthSession({ user: account.user, refreshStatus: 401 }),
                    answerPmdApiAsSent(request =>
                        request.url === '/api/pmd/players/me'
                            ? account.card === 'offline' ? 'offline' : { body: account.card }
                            : { status: 404 }),
                ]
                : []),
        ],
    });
    if (account) {
        // The app's initializers, in app.config.ts's order.
        TestBed.runInInjectionContext(startPmdAuth);
        TestBed.inject(HelperBadgeService).start();
    }
    const session = TestBed.inject(PartySessionService);
    const socket = (): FakeWorldSocket => sockets.at(-1)!;

    /** Connect the world, get welcomed, and stand in `room` with `peers` there. */
    async function enterWorld(peers: { id: string; d: object }[] = [], room = 'hub') {
        // A region room is stood in from its map: `zone` with that `zoneId` (doc 68 §5).
        if (room.startsWith('region:')) {
            session.updateLocalStatus({ location: 'zone', zoneId: room, placeKey: room.slice('region:'.length) });
        } else {
            session.updateLocalStatus({ location: room as 'hub' });
        }
        expect(session.joinWorld('auto')).toBe(true);
        await vi.advanceTimersByTimeAsync(0);
        socket().open();
        socket().frame(WELCOME);
        socket().frame({ t: 'peers', room, join: peers, leave: [] });
        await vi.advanceTimersByTimeAsync(0);
    }

    /** Every frame the world ever carried, across reconnects. */
    const worldFrames = () => sockets.flatMap(s => s.sent);

    return { session, opened, sockets, socket, tickets, party, deliver, run, enterWorld, worldFrames };
}

describe('PartySessionService — world and party held at once (doc 50 §7)', () => {
    beforeEach(() => vi.useFakeTimers());
    afterEach(async () => {
        const session = TestBed.inject(PartySessionService);
        session.leaveWorld();
        await session.leaveParty();
        vi.useRealTimers();
        TestBed.resetTestingModule();
    });

    describe('the dedupe (§7.2)', () => {
        it('shows a party-mate once, as the party copy, and strangers as the world sees them', async () => {
            const h = harness();
            await h.session.joinParty('ABCDEF');
            await h.enterWorld([
                { id: 'w-bob', d: worldRecord('Brave Charizard #4821') },
                { id: 'w-eve', d: worldRecord('Calm Oddish #0007') },
            ]);
            // Before Bob's party presence says which world peer he is, he
            // shows twice: accepted, for up to one heartbeat.
            h.deliver('presence', { ...MATE, wid: '' }, 'p-bob');
            expect(h.session.townPeersIn('hub').map(p => p.peerId).sort()).toEqual(['p-bob', 'w-bob', 'w-eve']);

            h.deliver('presence', { ...MATE, wid: 'w-bob' }, 'p-bob');
            const town = h.session.townPeersIn('hub');
            expect(town.map(p => p.peerId)).toEqual(['p-bob', 'w-eve']);
            // The party copy wins: the team name, not the pseudonym.
            expect(town[0].name).toBe('Team Bolt');
            expect(town[1].name).toBe('Calm Oddish #0007');
            expect(h.session.partyPeerForWorldId('w-bob')).toBe('p-bob');
        });

        it('names a world peer as this player sees them: a party-mate by team name, a stranger by pseudonym', async () => {
            const h = harness();
            await h.session.joinParty('ABCDEF');
            await h.enterWorld([
                { id: 'w-bob', d: worldRecord('Brave Charizard #4821') },
                { id: 'w-eve', d: worldRecord('Calm Oddish #0007') },
            ]);
            // Until Bob's party presence names his world id, he is a stranger here.
            h.deliver('presence', { ...MATE, wid: '' }, 'p-bob');
            expect(h.session.worldPeerName('w-bob')).toBe('Brave Charizard #4821');

            // Owner, 2026-12-04: party members see team names.
            h.deliver('presence', { ...MATE, wid: 'w-bob' }, 'p-bob');
            expect(h.session.worldPeerName('w-bob')).toBe('Team Bolt');
            expect(h.session.worldPeerName('w-eve')).toBe('Calm Oddish #0007');
            expect(h.session.worldPeerName('w-nobody')).toBeNull();
        });

        it('filters world peers by location like party peers', async () => {
            const h = harness();
            await h.enterWorld([{ id: 'w-eve', d: worldRecord('Calm Oddish #0007', 'north') }]);
            expect(h.session.townPeersIn('hub')).toEqual([]);
            expect(h.session.townPeersIn('north').map(p => p.peerId)).toEqual(['w-eve']);
        });

        it('never includes our own world id', async () => {
            const h = harness();
            await h.enterWorld([
                { id: 'w-me', d: worldRecord('Shy Eevee #1200') },
                { id: 'w-eve', d: worldRecord('Calm Oddish #0007') },
            ]);
            h.socket().frame({ t: 'tick', s: { 'w-me': { x: 99 } } });
            expect(h.session.worldSelfId()).toBe('w-me');
            expect(h.session.townPeersIn('hub').map(p => p.peerId)).toEqual(['w-eve']);
        });

        it('lists everybody else in our room by the relay’s record, a party-mate included', async () => {
            const h = harness();
            expect(h.session.worldPeersHere()).toEqual([]);
            await h.session.joinParty('ABCDEF');
            await h.enterWorld([
                { id: 'w-me', d: worldRecord('Shy Eevee #1200') },
                { id: 'w-bob', d: worldRecord('Brave Charizard #4821') },
                { id: 'w-eve', d: worldRecord('Calm Oddish #0007') },
            ]);
            h.deliver('presence', { ...MATE, wid: 'w-bob' }, 'p-bob');
            expect(h.session.worldPeersHere().map(p => [p.peerId, p.name])).toEqual([
                ['w-bob', 'Brave Charizard #4821'],
                ['w-eve', 'Calm Oddish #0007'],
            ]);
            h.session.leaveWorld();
            expect(h.session.worldPeersHere()).toEqual([]);
        });

        it('tells the party our world id at once, and takes it back on leaving the world', async () => {
            const h = harness();
            await h.session.joinParty('ABCDEF');
            await h.enterWorld();
            const lastPartyPresence = () =>
                h.party.sent.filter(s => s.name === 'presence').at(-1)?.payload as { wid?: string };
            expect(lastPartyPresence().wid).toBe('w-me');
            h.session.leaveWorld();
            expect(lastPartyPresence().wid).toBe('');
        });

        it('tells the party which world we are in on welcome, and takes it back on leaving (§7a.2 `wld`)', async () => {
            const h = harness();
            await h.session.joinParty('ABCDEF');
            const partyPresences = () =>
                h.party.sent.filter(s => s.name === 'presence').map(s => s.payload as { wid?: string; wld?: string });
            await h.enterWorld();
            // Sent at once with the welcome, beside `wid`, not on the next heartbeat.
            expect(partyPresences().at(-1)).toMatchObject({ wid: 'w-me', wld: 'zosma' });
            h.session.leaveWorld();
            expect(partyPresences().at(-1)).toMatchObject({ wid: '', wld: '' });
        });

        it('keeps a stranger from claiming a world through the world room (`wld` is party-only)', async () => {
            const h = harness();
            await h.enterWorld([{ id: 'w-eve', d: { ...worldRecord('Calm Oddish #0007'), wld: 'chertan' } }]);
            const [eve] = h.session.townPeersIn('hub');
            expect(eve.wld).toBeUndefined();
        });

        it('keeps a stranger from claiming party-only fields through the world', async () => {
            const h = harness();
            await h.enterWorld([
                { id: 'w-eve', d: { ...worldRecord('Calm Oddish #0007'), wid: 'p-x', floor: 9, homeOwner: 'me' } },
            ]);
            const [eve] = h.session.townPeersIn('hub');
            expect(eve).toMatchObject({ floor: 0, hp: 0 });
            expect(eve.wid).toBeUndefined();
            expect(eve.homeOwner).toBeUndefined();
        });
    });

    describe('the party\'s world (§7a.2, #6464)', () => {
        it('follows the party\'s presence: majority, ourselves counted, ties by fill order', async () => {
            const h = harness();
            await h.session.joinParty('ABCDEF');
            // Nobody in a world.
            h.deliver('presence', { ...MATE, wld: '' }, 'p-bob');
            expect(h.session.partyWorld()).toBeNull();
            // Only a mate in a world: theirs, and we are not in it.
            h.deliver('presence', { ...MATE, wld: 'chertan' }, 'p-bob');
            expect(h.session.partyWorld()).toEqual({ worldId: 'chertan', members: 1 });
            // We land in Zosma: a 1–1 split, which fill order gives to Zosma…
            await h.enterWorld();
            expect(h.session.partyWorld()).toEqual({ worldId: 'zosma', members: 1 });
            // …until a second mate seated in Chertan, away in a dungeon, tips it (§5.1: away keeps the seat).
            h.deliver('presence', { ...MATE, location: 'dungeon', floor: 3, wld: 'chertan' }, 'p-cat');
            expect(h.session.partyWorld()).toEqual({ worldId: 'chertan', members: 2 });
            // A mate who leaves their world stops counting.
            h.deliver('presence', { ...MATE, wld: '' }, 'p-bob');
            expect(h.session.partyWorld()).toEqual({ worldId: 'zosma', members: 1 });
            h.deliver('presence', { ...MATE, wld: 'zosma' }, 'p-bob');
            expect(h.session.partyWorld()).toEqual({ worldId: 'zosma', members: 2 });
            // We leave the world: the mates still have one, split 1–1 and given to Zosma by fill order.
            h.session.leaveWorld();
            expect(h.session.partyWorld()).toEqual({ worldId: 'zosma', members: 1 });
            h.deliver('presence', { ...MATE, wld: 'chertan' }, 'p-bob');
            expect(h.session.partyWorld()).toEqual({ worldId: 'chertan', members: 2 });
        });

        it('breaks a tie by the directory\'s fill order when one has loaded', async () => {
            TestBed.overrideProvider(WorldDirectoryService, {
                useValue: { worlds: signal([
                    { id: 'chertan', name: 'Chertan', population: 3, capacity: 50, open: true },
                    { id: 'zosma', name: 'Zosma', population: 50, capacity: 50, open: true },
                ]) },
            });
            const h = harness();
            await h.session.joinParty('ABCDEF');
            await h.enterWorld();
            h.deliver('presence', { ...MATE, wld: 'chertan' }, 'p-bob');
            expect(h.session.partyWorld()).toEqual({ worldId: 'chertan', members: 1 });
        });
    });

    describe('what reaches the world (§6)', () => {
        it.each([
            [false, ['q']],
            [true, ['t', 'q']],
        ])('never carries a party channel — and Team Talk only with world talk on (%s)', async (on, kinds) => {
            const flags = BALANCE as { worldTeamTalk: boolean };
            const before = flags.worldTeamTalk;
            flags.worldTeamTalk = on;
            onTestFinished(() => void (flags.worldTeamTalk = before));
            const h = harness();
            await h.session.joinParty('ABCDEF');
            await h.enterWorld([{ id: 'w-eve', d: worldRecord('Calm Oddish #0007') }]);
            h.deliver('presence', MATE, 'p-bob');

            h.session.broadcastRunStart('tiny-woods', 42);
            h.session.sendFloorIntent({ seq: 1, from: 'me', intent: { kind: 'wait' } } as never);
            h.session.announceTable('t1', 'chess', 'me', 0);
            h.session.requestWhereabouts();
            h.session.sendKitchen({ a: 'ckHello', p: {} } as never);
            h.session.sendChat({ k: 't', p: '', t: 'secret plan', ts: 1, seq: 1 });
            h.session.sendChat({ k: 'q', p: 'greet.hello', t: '', ts: 2, seq: 2 });
            h.session.sendEmote('Tackle');

            const frames = h.worldFrames();
            const actions = new Set(frames.filter(f => f['t'] === 'msg' || f['t'] === 'state').map(f => f['a']));
            for (const action of actions) expect(['presence', 'chat', 'emote', 'pInvite', 'pInviteRe']).toContain(action);
            const chats = frames.filter(f => f['a'] === 'chat').map(f => f['d'] as { k: string });
            expect(chats.map(c => c.k)).toEqual(kinds);
            expect(frames.filter(f => f['a'] === 'emote')).toEqual([{ t: 'msg', a: 'emote', d: { move: 'Tackle' } }]);
            // …while the party room still had every one of them.
            expect(h.party.sent.filter(s => s.name === 'chat')).toHaveLength(2);
            expect(h.party.sent.some(s => s.name === 'runStart')).toBe(true);
        });

        it('keeps a Team-channel line (c: p) off the world room, and the party still gets it (doc 84 §3)', async () => {
            const flags = BALANCE as { worldTeamTalk: boolean };
            const before = flags.worldTeamTalk;
            flags.worldTeamTalk = true;
            onTestFinished(() => void (flags.worldTeamTalk = before));
            const h = harness();
            await h.session.joinParty('ABCDEF');
            await h.enterWorld([{ id: 'w-eve', d: worldRecord('Calm Oddish #0007') }]);
            h.deliver('presence', MATE, 'p-bob');

            h.session.sendChat({ k: 't', p: '', t: 'just us', ts: 1, seq: 1, c: 'p' });
            h.session.sendChat({ k: 'q', p: 'greet.hello', t: '', ts: 2, seq: 2, c: 'p' });
            h.session.sendChat({ k: 't', p: '', t: 'hello all', ts: 3, seq: 3 });

            const chats = h.worldFrames().filter(f => f['a'] === 'chat').map(f => f['d'] as { t: string; c?: string });
            expect(chats.map(c => c.t)).toEqual(['hello all']);
            expect(chats.some(c => 'c' in c), 'the relay never sees the marker').toBe(false);
            expect(h.party.sent.filter(s => s.name === 'chat')).toHaveLength(3);
        });

        it('projects presence onto the town keys and strips every party-only field', async () => {
            const h = harness();
            await h.session.joinParty('ABCDEF');
            await h.enterWorld();
            // The relay's own word, whatever got into ours.
            h.session.updateLocalStatus({ gm: '7:LAMP:shield:beacon:navy:gold' } as object);
            h.session.updateLocalStatus({
                location: 'north', x: 5, y: 6, floor: 3, hp: 4, maxHp: 9, st: 'burn', stg: 'atk:1',
                atk: 11, def: 12, spa: 13, spd: 14, rc: 1, homeOwner: 'someone', homeRoom: 'den',
                level: 30, mega: 'x', atStairs: 1, mvs: 'Ember,Tackle', placeKey: 'the-sealed-coast',
            });
            await vi.advanceTimersByTimeAsync(BALANCE.partyPresenceIntervalMs);
            const states = h.worldFrames().filter(f => f['t'] === 'state');
            expect(states.length).toBeGreaterThan(0);
            const allowed: readonly string[] = WORLD_PRESENCE_KEYS;
            for (const frame of states) {
                const keys = Object.keys(frame['d'] as object);
                for (const key of keys) expect(allowed, key).toContain(key);
                for (const partyOnly of ['floor', 'hp', 'maxHp', 'st', 'stg', 'atk', 'def', 'spa', 'spd', 'rc', 'homeOwner', 'homeRoom', 'wid', 'wld', 'mvs', 'dsv', 'ssv', 'hsv', 'scv', 'pov', 'lnv', 'dungeonId', 'gm']) {
                    expect(keys).not.toContain(partyOnly);
                }
            }
            const full = states.filter(f => f['full'] === 1).at(-1)!['d'] as Record<string, unknown>;
            // A place key is the world's only on a region map (doc 68 §5): '' in town.
            expect(full).toMatchObject({ zoneId: '', placeKey: '' });
            // The coat and the look are town-public like the species (a
            // stranger's shiny and alternate color show in Zosma); the mega
            // forme is not a town key at all.
            expect(full).toMatchObject({ location: 'north', x: 5, y: 6, name: 'Team Me', species: 'Eevee', shiny: 1, lk: 2 });
            expect(full).not.toHaveProperty('mega');
        });

        describe('the owner-granted Helper badge (#5812), as the account\'s own card says', () => {
            const ME = { id: 7, email: 'me@example.com' };

            /** Joined to a party and standing in the world, the card read answered. */
            async function joined(account: Account) {
                const h = harness(account);
                await TestBed.inject(PmdAuthService).sessionReady;
                await TestBed.inject(PlayerAliasService).load();
                await h.session.joinParty('ABCDEF');
                await h.enterWorld();
                await vi.advanceTimersByTimeAsync(BALANCE.partyPresenceIntervalMs);
                return h;
            }

            /** The `helper` of every state frame the world carried, and of every party presence. */
            function announced(h: ReturnType<typeof harness>) {
                const world = h.worldFrames().filter(f => f['t'] === 'state').map(f => (f['d'] as Record<string, unknown>)['helper']);
                const party = h.party.sent.filter(s => s.name === 'presence').map(s => (s.payload as Record<string, unknown>)['helper']);
                expect(world.length).toBeGreaterThan(0);
                expect(party.length).toBeGreaterThan(0);
                return { world, party };
            }

            const off = (values: unknown[]) => values.every(v => v === undefined || v === 0);

            it('announces helper: 1 to the world and the party for a Helper account', async () => {
                const h = await joined({ user: ME, card: myCard({ helper: true }) });
                const { world, party } = announced(h);
                expect(world.at(-1)).toBe(1);
                expect(party.at(-1)).toBe(1);
                const full = h.worldFrames().filter(f => f['t'] === 'state' && f['full'] === 1).at(-1)!['d'] as Record<string, unknown>;
                expect(full['helper']).toBe(1);
            });

            for (const [what, account] of [
                ['an account that is not a Helper', { user: ME, card: myCard({ helper: false }) }],
                ['a guest', { user: null, card: myCard({ helper: true }) }],
                ['an api-time that sends no helper field', { user: ME, card: myCard() }],
                ['a card that cannot be read', { user: ME, card: 'offline' }],
            ] as const) {
                it(`announces 0 for ${what}`, async () => {
                    const h = await joined(account);
                    const { world, party } = announced(h);
                    expect(off(world)).toBe(true);
                    expect(off(party)).toBe(true);
                });
            }

            it('drops to 0 on the world and the party at once when a Helper signs out', async () => {
                const h = await joined({ user: ME, card: myCard({ helper: true }) });
                expect(announced(h).party.at(-1)).toBe(1);
                const auth = TestBed.inject(PmdAuthService);

                auth.signOut();
                await vi.waitFor(() => expect(auth.isSignedIn()).toBe(false));
                // Effects flush with the next tick, not the next heartbeat.
                await vi.advanceTimersByTimeAsync(0);

                const { world, party } = announced(h);
                expect(world.at(-1)).toBe(0);
                expect(party.at(-1)).toBe(0);
            });
        });

        it('sends the doc 73 pose to the world, with hd and dir always naming one facing', async () => {
            const h = harness();
            await h.session.joinParty('ABCDEF');
            await h.enterWorld();
            const lastFull = () =>
                h.worldFrames().filter(f => f['t'] === 'state' && f['full'] === 1).at(-1)!['d'] as Record<string, unknown>;

            h.session.updateLocalStatus({ location: 'north', x: 412.25, y: 96.75, hd: 225, dir: 'up-right' });
            await vi.advanceTimersByTimeAsync(BALANCE.partyPresenceIntervalMs);
            expect(lastFull()).toMatchObject({ x: 412.25, y: 96.75, hd: 225, dir: 'up-right' });

            // A dir-only patch (the dungeon's, a spawn facing) moves hd with it:
            // the relay never deletes a key, so a stale hd would outrank it.
            h.session.updateLocalStatus({ dir: 'left' });
            await vi.advanceTimersByTimeAsync(BALANCE.partyPresenceIntervalMs);
            expect(lastFull()).toMatchObject({ hd: 90, dir: 'left' });

            // An hd-only patch is quantized and derives dir.
            h.session.updateLocalStatus({ hd: 314.6 });
            await vi.advanceTimersByTimeAsync(BALANCE.partyPresenceIntervalMs);
            expect(lastFull()).toMatchObject({ hd: 315, dir: 'down-right' });
        });

        it('tells the party which dungeon or place it is in, and the world neither off a region map (doc 69 §8.1, doc 68 §5)', async () => {
            const h = harness();
            await h.session.joinParty('ABCDEF');
            await h.enterWorld();
            const lastParty = () =>
                h.party.sent.filter(s => s.name === 'presence').at(-1)?.payload as Record<string, unknown>;
            h.session.updateLocalStatus({ location: 'north', x: 1, y: 2, placeKey: 'the-sealed-coast', dungeonId: 'tiny-woods' });
            await vi.advanceTimersByTimeAsync(BALANCE.partyPresenceIntervalMs);
            // Above ground: the place, and no dungeon.
            expect(lastParty()).toMatchObject({ placeKey: 'the-sealed-coast', dungeonId: '' });
            h.session.updateLocalStatus({ location: 'dungeon', floor: 2, dungeonId: 'tiny-woods' });
            await vi.advanceTimersByTimeAsync(BALANCE.partyPresenceIntervalMs);
            // Underground: the dungeon, and no place.
            expect(lastParty()).toMatchObject({ dungeonId: 'tiny-woods', placeKey: '' });
            // A value the parser would refuse is never sent (it would drop the whole beat).
            h.session.updateLocalStatus({ location: 'dungeon', dungeonId: 'Not A Slug' });
            await vi.advanceTimersByTimeAsync(BALANCE.partyPresenceIntervalMs);
            expect(lastParty()).toMatchObject({ dungeonId: '' });
            for (const frame of h.worldFrames()) {
                const d = frame['d'];
                if (d && typeof d === 'object') {
                    expect(d).not.toHaveProperty('dungeonId');
                    // Sent, but empty: only a region map's room hears a place.
                    if ('placeKey' in d) expect((d as Record<string, unknown>)['placeKey']).toBe('');
                }
            }
        });

        it('tells the party at once what it lands at the lake, in one record, and rests at 0 before (doc 108 §5)', async () => {
            const h = harness();
            await h.session.joinParty('ABCDEF');
            const last = () => h.party.sent.filter(s => s.name === 'presence').at(-1)?.payload;
            await vi.advanceTimersByTimeAsync(BALANCE.partyPresenceIntervalMs);
            expect(last()).toMatchObject({ fl: 0, fc: '', fcs: 0 });
            h.session.updateLocalStatus({ location: 'south', fs: 2, fl: 5, fc: 'Feebas', fcs: 1 });
            await vi.advanceTimersByTimeAsync(BALANCE.partyPresenceMinGapMs);
            expect(last()).toMatchObject({ location: 'south', fs: 2, fl: 5, fc: 'Feebas', fcs: 1 });
        });

        it('wears a stable three-hex-digit party tag in a party, and none outside one', async () => {
            expect(partyTag('ABCDEF')).toMatch(/^[0-9a-f]{3}$/);
            expect(partyTag('ABCDEF')).toBe(partyTag('ABCDEF'));
            expect(partyTag('ABCDEF')).not.toBe(partyTag('ZZZZZZ'));

            const h = harness();
            await h.enterWorld();
            const lastFull = () =>
                h.worldFrames().filter(f => f['t'] === 'state' && f['full'] === 1).at(-1)!['d'] as Record<string, unknown>;
            expect(lastFull()).not.toHaveProperty('pt');
            await h.session.joinParty('ABCDEF');
            await vi.advanceTimersByTimeAsync(BALANCE.partyPresenceIntervalMs);
            expect(lastFull()['pt']).toBe(partyTag('ABCDEF'));
            await h.session.leaveParty();
            await vi.advanceTimersByTimeAsync(BALANCE.partyPresenceIntervalMs);
            expect(lastFull()).not.toHaveProperty('pt');
        });

        it('sends the invite wire only to one peer, with our current code', async () => {
            const h = harness();
            await h.enterWorld([{ id: 'w-eve', d: worldRecord('Calm Oddish #0007') }]);
            expect(h.session.sendPartyInvite('w-eve')).toBe(false);
            await h.session.joinParty('ABCDEF');
            expect(h.session.sendPartyInvite('w-eve')).toBe(true);
            h.session.sendPartyInviteReply('w-eve', 'busy');
            expect(h.worldFrames().filter(f => f['a'] === 'pInvite' || f['a'] === 'pInviteRe')).toEqual([
                { t: 'msg', a: 'pInvite', d: { c: 'ABCDEF', v: 1 }, to: 'w-eve' },
                { t: 'msg', a: 'pInviteRe', d: { r: 'busy' }, to: 'w-eve' },
            ]);
            expect(h.party.sent.some(s => s.name === 'pInvite')).toBe(false);
        });
    });

    describe('pacing: the world at its relay tick, the party at its own gap (owner 2026-12-03)', () => {
        it('walking for 5 s: about ten world states a second, the party link still at most five', async () => {
            const h = harness();
            await h.session.joinParty('ABCDEF');
            await h.enterWorld();
            await vi.advanceTimersByTimeAsync(BALANCE.partyPresenceMinGapMs);
            const worldBefore = h.worldFrames().filter(f => f['t'] === 'state').length;
            const partyBefore = h.party.sent.filter(s => s.name === 'presence').length;
            // The square pushes every 50 ms while walking. Both pacers and
            // the sends behind them are timers and plain calls, so the walk
            // steps the fake clock synchronously (the same 52 world and 27
            // party sends as awaited steps). An awaited step yields a REAL
            // macrotask turn per step and per timer it fires, ~180 here,
            // and anything else queued in the shared worker ran inside the
            // test's 5 s in those turns: a loaded CI run timed it out
            // (2026-12-06) on a fake 5 s that takes ~10 ms alone.
            for (let i = 0; i < 100; i++) {
                h.session.updateLocalStatus({ location: 'hub', x: 100 + i, y: 50, hd: 90, mv: 1 });
                vi.advanceTimersByTime(50);
            }
            const world = h.worldFrames().filter(f => f['t'] === 'state').length - worldBefore;
            const party = h.party.sent.filter(s => s.name === 'presence').length - partyBefore;
            const heartbeats = Math.ceil(5_000 / BALANCE.partyPresenceIntervalMs);
            expect(world).toBeGreaterThanOrEqual((5_000 / BALANCE.worldPresenceMinGapMs) * 0.9);
            expect(world).toBeLessThanOrEqual(5_000 / BALANCE.worldPresenceMinGapMs + heartbeats + 1);
            expect(party).toBeLessThanOrEqual(5_000 / BALANCE.partyPresenceMinGapMs + heartbeats + 1);
            // The last world state carries where we stopped.
            await vi.advanceTimersByTimeAsync(BALANCE.worldPresenceMinGapMs);
            const last = h.worldFrames().filter(f => f['t'] === 'state').at(-1)!['d'] as { x?: number };
            expect(last.x).toBe(199);
        });

        it('hands the square a tick of 30 strangers in ONE peer-map write, stamped on the tick grid', async () => {
            const h = harness();
            const crowd = Array.from({ length: 30 }, (_, i) => ({ id: `w-${i}`, d: worldRecord(`Calm Oddish #${String(i).padStart(4, '0')}`) }));
            await h.enterWorld(crowd);
            const maps = new Set<unknown>();
            const writes = () => {
                const key = h.session.townPeersKey()[1];
                maps.add(key);
                return maps.size;
            };
            const before = writes();
            const start = Date.now();
            h.socket().frame({ t: 'tick', s: Object.fromEntries(crowd.map(({ id }) => [id, { x: 7, mv: 1 }])) });
            expect(writes()).toBe(before + 1);
            const town = h.session.townPeersIn('hub');
            expect(town).toHaveLength(30);
            expect(town.every(peer => peer.x === 7)).toBe(true);
            // One stamp for the lot.
            expect(new Set(town.map(peer => peer.lastSeen)).size).toBe(1);
            // The next tick lands 40 ms late: its stamp stays near a tick on.
            await vi.advanceTimersByTimeAsync(140);
            h.socket().frame({ t: 'tick', s: { 'w-0': { x: 8 } } });
            const stamped = h.session.townPeersIn('hub').find(peer => peer.peerId === 'w-0')!.lastSeen;
            expect(stamped - town[0].lastSeen).toBeLessThan(110);
            expect(stamped - start).toBeLessThanOrEqual(140);
        });
    });

    describe('what the world delivers', () => {
        it.each([false, true])('tags chat and emotes with the room they came by — Team Talk from strangers only with world talk on (%s)', async on => {
            const flags = BALANCE as { worldTeamTalk: boolean };
            const before = flags.worldTeamTalk;
            flags.worldTeamTalk = on;
            onTestFinished(() => void (flags.worldTeamTalk = before));
            const h = harness();
            await h.session.joinParty('ABCDEF');
            await h.enterWorld([{ id: 'w-eve', d: worldRecord('Calm Oddish #0007') }]);
            const chat = vi.fn();
            const emote = vi.fn();
            h.session.onChat = chat;
            h.session.onEmote = emote;
            const quick = { k: 'q', p: 'greet.hello', t: '', ts: 1, seq: 1 };
            h.socket().frame({ t: 'msg', a: 'chat', d: quick, from: 'w-eve' });
            h.socket().frame({ t: 'msg', a: 'chat', d: { k: 't', p: '', t: 'hi', ts: 2, seq: 2 }, from: 'w-eve' });
            h.socket().frame({ t: 'msg', a: 'emote', d: { move: 'Growl' }, from: 'w-eve' });
            h.deliver('chat', quick, 'p-bob');
            const talk = { k: 't', p: '', t: 'hi', ts: 2, seq: 2 };
            expect(chat.mock.calls).toEqual([
                [quick, 'w-eve', 'world'],
                ...(on ? [[talk, 'w-eve', 'world']] : []),
                [quick, 'p-bob'],
            ]);
            expect(emote.mock.calls).toEqual([['Growl', 'w-eve', 'world']]);
        });

        it('parses invites and their answers before anyone hears them', async () => {
            const h = harness();
            await h.enterWorld([{ id: 'w-eve', d: worldRecord('Calm Oddish #0007') }]);
            const invites = vi.fn();
            const replies = vi.fn();
            h.session.onPartyInvite = invites;
            h.session.onPartyInviteReply = replies;
            h.socket().frame({ t: 'msg', a: 'pInvite', d: { c: 'abcdef', v: 1 }, from: 'w-eve' });
            h.socket().frame({ t: 'msg', a: 'pInvite', d: { c: 'ABCDEF', v: 1 }, from: 'w-eve' });
            h.socket().frame({ t: 'msg', a: 'pInviteRe', d: { r: 'later' }, from: 'w-eve' });
            h.socket().frame({ t: 'msg', a: 'pInviteRe', d: { r: 'accept' }, from: 'w-eve' });
            expect(invites.mock.calls).toEqual([[{ c: 'ABCDEF', v: 1 }, 'w-eve']]);
            expect(replies.mock.calls).toEqual([[{ r: 'accept' }, 'w-eve']]);
        });

        it('hands on the relay’s restart notice, with the world’s name, only while in town', async () => {
            const h = harness();
            const heard = vi.fn();
            h.session.onWorldRestartNotice = heard;
            await h.enterWorld([], 'north');
            h.socket().frame({ t: 'notice', kind: 'restart', ms: 30_000 });
            expect(heard.mock.calls).toEqual([[{ ms: 30_000, world: 'Zosma' }]]);

            // Away in a dungeon or at home: the socket is parked, nothing is said.
            h.session.updateLocalStatus({ location: 'dungeon', floor: 1 });
            h.socket().frame({ t: 'notice', kind: 'restart', ms: 20_000 });
            h.session.updateLocalStatus({ location: 'plot', homeOwner: 'me' });
            h.socket().frame({ t: 'notice', kind: 'restart', ms: 10_000 });
            expect(heard).toHaveBeenCalledTimes(1);

            h.session.updateLocalStatus({ location: 'hub' });
            h.socket().frame({ t: 'notice', kind: 'restart', ms: 5_000 });
            expect(heard.mock.calls.at(-1)).toEqual([{ ms: 5_000, world: 'Zosma' }]);

            // Gone with the world.
            const room = h.socket();
            h.session.leaveWorld();
            room.frame({ t: 'notice', kind: 'restart', ms: 1_000 });
            expect(heard).toHaveBeenCalledTimes(2);
        });

        it('keeps the world roster', async () => {
            const h = harness();
            await h.enterWorld();
            const entry = { id: 'w-eve', alias: 'Calm Oddish #0007', room: null, away: 'tiny-woods', pt: '3fa' };
            h.socket().frame({ t: 'roster', full: 1, set: [entry], drop: [] });
            expect(h.session.worldRoster()).toEqual([entry]);
        });
    });

    describe('away (§5.1, §7a.5)', () => {
        it('goes away into the run’s dungeon, home to no room, and back into a public room', async () => {
            const h = harness();
            await h.enterWorld();
            h.session.updateLocalStatus({ location: 'dungeon', floor: 1 });
            h.session.updateLocalStatus({ location: 'dungeon', floor: 2 });
            h.session.updateLocalStatus({ location: 'plot', homeOwner: 'me' });
            h.session.updateLocalStatus({ location: 'south' });
            expect(h.socket().framesOf('room')).toEqual([
                { t: 'room', key: 'hub' },
                { t: 'room', key: null, away: 'tiny-woods' },
                { t: 'room', key: null },
                { t: 'room', key: 'south' },
            ]);
        });

        it('walks the square into a region map\'s room and back, one room frame each way (doc 68 §5)', async () => {
            const h = harness();
            await h.enterWorld();
            const region = 'region:the-sealed-coast';
            h.session.updateLocalStatus({ location: 'zone', zoneId: region, placeKey: 'the-sealed-coast', x: 3, y: 4 });
            expect(h.session.inTownRoom()).toBe(true);
            // The scene pushes every tick; standing there sends nothing more.
            h.session.updateLocalStatus({ location: 'zone', zoneId: region, placeKey: 'the-sealed-coast', x: 5, y: 4 });
            h.session.updateLocalStatus({ location: 'hub', placeKey: '', x: 1, y: 1 });
            expect(h.socket().framesOf('room')).toEqual([
                { t: 'room', key: 'hub' },
                { t: 'room', key: region },
                { t: 'room', key: 'hub' },
            ]);
            expect(h.session.inTownRoom()).toBe(true);
        });

        it('tells strangers in a region room which region, and nobody which friend area or hall (doc 68 §5)', async () => {
            const h = harness();
            await h.enterWorld();
            /** Our record as the relay holds it in `key`: the room's full record, then each delta merged. */
            const recordIn = (key: string | null): Record<string, unknown> => {
                const frames = h.worldFrames();
                const at = lastIndexOf(frames, f => f['t'] === 'room' && f['key'] === key);
                const record: Record<string, unknown> = {};
                for (const f of frames.slice(at)) if (f['t'] === 'state') Object.assign(record, f['d']);
                return record;
            };
            h.session.updateLocalStatus({ location: 'zone', zoneId: 'region:the-riven-hours', placeKey: 'the-riven-hours' });
            await vi.advanceTimersByTimeAsync(BALANCE.partyPresenceIntervalMs);
            expect(recordIn('region:the-riven-hours')).toMatchObject({
                location: 'zone', zoneId: 'region:the-riven-hours', placeKey: 'the-riven-hours',
            });

            // The guild hall is a zone in no room. The region room hears our
            // last step out of it (a zone with no region: off its map), and
            // after the room frame nothing leaves; no frame ever names the hall.
            h.session.updateLocalStatus({ location: 'zone', zoneId: 'guild-hall', placeKey: 'guild-hall' });
            expect(h.session.inTownRoom()).toBe(false);
            expect(h.socket().framesOf('room').at(-1)).toEqual({ t: 'room', key: null });
            await vi.advanceTimersByTimeAsync(BALANCE.partyPresenceIntervalMs * 2);
            const frames = h.worldFrames();
            const left = lastIndexOf(frames, f => f['t'] === 'room' && f['key'] === null);
            expect(frames.slice(left).filter(f => f['t'] === 'state')).toEqual([]);
            expect(recordIn('region:the-riven-hours')).toMatchObject({ location: 'zone', zoneId: '', placeKey: '' });
            expect(JSON.stringify(frames)).not.toContain('guild-hall');

            // Back on the square, the region is cleared rather than left to the relay's merge.
            h.session.updateLocalStatus({ location: 'hub', placeKey: '' });
            await vi.advanceTimersByTimeAsync(BALANCE.partyPresenceIntervalMs);
            expect(recordIn('hub')).toMatchObject({ location: 'hub', zoneId: '', placeKey: '' });
        });

        it('does not reconnect a socket lost while away until the player is back in town', async () => {
            const h = harness();
            await h.enterWorld();
            h.session.updateLocalStatus({ location: 'dungeon', floor: 1 });
            h.socket().drop();
            await vi.advanceTimersByTimeAsync(BALANCE.worldReconnectMaxMs * 10);
            expect(h.sockets).toHaveLength(1);
            // No "Lost connection to Zosma" mid-fight: the seat is being kept.
            expect(h.session.worldState()).toEqual({ state: 'connecting' });
            expect(h.session.inWorld()).toBe(true);
            h.session.updateLocalStatus({ location: 'dungeon', floor: 2 });
            await vi.advanceTimersByTimeAsync(BALANCE.worldReconnectMaxMs);
            expect(h.sockets).toHaveLength(1);

            h.session.updateLocalStatus({ location: 'hub' });
            await vi.advanceTimersByTimeAsync(0);
            expect(h.sockets).toHaveLength(2);
            h.socket().open();
            expect(h.socket().framesOf('hello')[0]).toMatchObject({ resume: 'r.tok' });
            h.socket().frame(WELCOME);
            expect(h.session.worldState()).toEqual({ state: 'in' });
            expect(h.socket().framesOf('room')).toEqual([{ t: 'room', key: 'hub' }]);
        });

        it('comes back from a long run with a fresh ticket instead of a stale resume', async () => {
            const h = harness();
            await h.enterWorld();
            expect(h.tickets).toHaveLength(1);
            h.session.updateLocalStatus({ location: 'dungeon', floor: 1 });
            h.socket().drop();
            await vi.advanceTimersByTimeAsync(BALANCE.worldResumeTtlMs + 1);
            h.session.updateLocalStatus({ location: 'hub' });
            await vi.advanceTimersByTimeAsync(0);
            h.socket().open();
            expect(h.tickets).toHaveLength(2);
            expect(h.socket().framesOf('hello')[0]).toMatchObject({ ticket: 'ticket-1' });
        });
    });

    /**
     * What a town scene draws (#1114 ticket 1b-6): `DistrictScene.peersHere`,
     * the square's reconcile, the Stadium and the café sign all read
     * `visibleTownPeers` over this session, with `ChatService.isMuted`.
     */
    describe('what a town scene draws (§7.1, §7a.3, §10.3)', () => {
        const nobodyMuted = () => false;

        it('draws the union with no duplicate party-mate, and never ourselves', async () => {
            const h = harness();
            await h.session.joinParty('ABCDEF');
            await h.enterWorld([
                { id: 'w-me', d: worldRecord('Shy Eevee #1200') },
                { id: 'w-bob', d: worldRecord('Brave Charizard #4821') },
                { id: 'w-eve', d: { ...worldRecord('Calm Oddish #0007'), pt: '3a7' } },
            ]);
            h.deliver('presence', { ...MATE, wid: 'w-bob' }, 'p-bob');

            const here = visibleTownPeers(h.session, 'hub', nobodyMuted);
            expect(here.map(p => p.peerId)).toEqual(['p-bob', 'w-eve']);
            expect(here.map(p => p.name)).toEqual(['Team Bolt', 'Calm Oddish #0007']);
            // Somewhere else in town, nobody.
            expect(visibleTownPeers(h.session, 'north', nobodyMuted)).toEqual([]);
        });

        it('draws a stranger on a region map, with the zone id the region scene filters on', async () => {
            const h = harness();
            const region = 'region:the-sealed-coast';
            await h.enterWorld([
                { id: 'w-eve', d: { ...worldRecord('Calm Oddish #0007', 'zone'), zoneId: region, placeKey: 'the-sealed-coast' } },
            ], region);
            const [eve] = visibleTownPeers(h.session, 'zone', nobodyMuted);
            expect(eve).toMatchObject({ peerId: 'w-eve', location: 'zone', zoneId: region, placeKey: 'the-sealed-coast' });
            expect(visibleTownPeers(h.session, 'hub', nobodyMuted)).toEqual([]);
        });

        it('hides a muted stranger, and never a party-mate', async () => {
            const h = harness();
            await h.session.joinParty('ABCDEF');
            await h.enterWorld([
                { id: 'w-bob', d: worldRecord('Brave Charizard #4821') },
                { id: 'w-eve', d: worldRecord('Calm Oddish #0007') },
                { id: 'w-sam', d: worldRecord('Quick Pidgey #3310') },
            ]);
            h.deliver('presence', { ...MATE, wid: 'w-bob' }, 'p-bob');

            // Eve is muted; so is Bob, under BOTH the names we could know him by.
            const muted = new Set(['Calm Oddish #0007', 'Brave Charizard #4821', 'Team Bolt']);
            const here = visibleTownPeers(h.session, 'hub', name => muted.has(name));
            expect(here.map(p => p.peerId)).toEqual(['p-bob', 'w-sam']);
        });

        it('hides a muted party-mate’s world copy only while the dedupe has not caught up', async () => {
            const h = harness();
            await h.session.joinParty('ABCDEF');
            await h.enterWorld([{ id: 'w-bob', d: worldRecord('Brave Charizard #4821') }]);
            // His party presence has not said which world peer he is yet.
            h.deliver('presence', { ...MATE, wid: '' }, 'p-bob');
            const isMuted = (name: string) => name === 'Brave Charizard #4821';
            expect(visibleTownPeers(h.session, 'hub', isMuted).map(p => p.peerId)).toEqual(['p-bob']);
        });

        it('marks a stranger by their tag, and our own party by `wid`, never by `pt`', async () => {
            const h = harness();
            await h.session.joinParty('ABCDEF');
            const ours = partyTag('ABCDEF');
            await h.enterWorld([
                { id: 'w-bob', d: worldRecord('Brave Charizard #4821') },
                // A stranger whose tag collides with ours: still a stranger.
                { id: 'w-eve', d: { ...worldRecord('Calm Oddish #0007'), pt: ours } },
                { id: 'w-sam', d: worldRecord('Quick Pidgey #3310') },
            ]);
            h.deliver('presence', { ...MATE, wid: 'w-bob' }, 'p-bob');
            const mark = partyTagMark(ours)!;
            const [bob, eve, sam] = visibleTownPeers(h.session, 'hub', nobodyMuted);

            expect(townGhostLabel(h.session, bob, 'your party')).toEqual({
                text: `${mark.glyph} Team Bolt · your party`,
                colour: mark.colour,
            });
            expect(townGhostLabel(h.session, eve, 'your party')).toEqual({
                text: `${mark.glyph} Calm Oddish #0007`,
                colour: mark.colour,
            });
            // No party, no tag: the name as party ghosts have always shown it.
            expect(townGhostLabel(h.session, sam, 'your party')).toEqual({
                text: 'Quick Pidgey #3310',
                colour: PMD_INFO,
            });
        });

        it('puts a Guild by a name only on the relay’s word, a party-mate’s off their world copy (doc 102 §4 idea 5)', async () => {
            const h = harness();
            await h.session.joinParty('ABCDEF');
            const gm = '7:LAMP:shield:beacon:navy:gold';
            await h.enterWorld([
                { id: 'w-bob', d: { ...worldRecord('Brave Charizard #4821'), gm } },
                { id: 'w-eve', d: { ...worldRecord('Calm Oddish #0007'), gm } },
                { id: 'w-sam', d: { ...worldRecord('Quick Pidgey #3310'), gm: '' } },
            ]);
            h.deliver('presence', { ...MATE, wid: 'w-bob' }, 'p-bob');
            // A party-mate who names a Guild themselves, with no world copy to back it.
            h.deliver('presence', { ...MATE, name: 'Team Cinder', gm, guildMark: { id: 7 } }, 'p-ann');
            const marks = Object.fromEntries(
                visibleTownPeers(h.session, 'hub', nobodyMuted).map(peer => [peer.peerId, h.session.guildMarkOf(peer)?.tag ?? null]),
            );
            expect(marks).toEqual({ 'p-bob': 'LAMP', 'p-ann': null, 'w-eve': 'LAMP', 'w-sam': null });

            const eve = visibleTownPeers(h.session, 'hub', nobodyMuted).find(peer => peer.peerId === 'w-eve')!;
            const { tag, emblem } = h.session.guildMarkOf(eve)!;
            expect(townGhostLabel(h.session, eve, 'your party', { tag, emblem, note: 'Guildmate' })).toEqual({
                text: 'Calm Oddish #0007 [LAMP] · Guildmate',
                colour: PMD_INFO,
                emblem: { shape: 'shield', symbol: 'beacon', primary: 'navy', secondary: 'gold' },
            });
        });

        it('leaves a party-only session’s labels exactly as they were', async () => {
            const h = harness();
            await h.session.joinParty('ABCDEF');
            h.deliver('presence', MATE, 'p-bob');
            const [bob] = visibleTownPeers(h.session, 'hub', nobodyMuted);
            expect(townGhostLabel(h.session, bob, 'your party')).toEqual({ text: 'Team Bolt', colour: PMD_INFO });
        });
    });

    describe('two rooms, two lifetimes', () => {
        it('leaving the party leaves the world alone', async () => {
            const h = harness();
            await h.session.joinParty('ABCDEF');
            await h.enterWorld([{ id: 'w-eve', d: worldRecord('Calm Oddish #0007') }]);
            const epoch = h.session.connectionEpoch();
            await h.session.leaveParty();
            expect(h.session.connectionEpoch()).toBe(epoch + 1);
            expect(h.session.inWorld()).toBe(true);
            expect(h.session.worldState()).toEqual({ state: 'in' });
            expect(h.socket().closedWith).toBeNull();
            expect(h.session.townPeersIn('hub').map(p => p.peerId)).toEqual(['w-eve']);
            expect(recallWorld()?.id).toBe('zosma');
        });

        it('leaving the world leaves the party alone', async () => {
            const h = harness();
            await h.session.joinParty('ABCDEF');
            await h.enterWorld();
            h.deliver('presence', MATE, 'p-bob');
            const epoch = h.session.connectionEpoch();
            h.session.leaveWorld();
            expect(h.socket().closedWith).toBe(1000);
            expect(h.session.inWorld()).toBe(false);
            expect(h.session.worldState()).toEqual({ state: 'off' });
            expect(recallWorld()).toBeNull();
            expect(h.session.connectionEpoch()).toBe(epoch);
            expect(h.session.shareCode()).toBe('ABCDEF');
            expect(h.party.leaves).toBe(0);
            expect(h.session.peers().map(p => p.peerId)).toEqual(['p-bob']);
            expect(h.session.hasCompany()).toBe(true);
        });

        it('switches world in one joinWorld: the old socket closes, the new world opens, the party is untouched', async () => {
            const h = harness();
            await h.session.joinParty('ABCDEF');
            await h.enterWorld([{ id: 'w-eve', d: worldRecord('Calm Oddish #0007') }]);
            h.deliver('presence', MATE, 'p-bob');
            const epoch = h.session.connectionEpoch();
            const zosmaSocket = h.socket();
            expect(h.session.worldId()).toBe('zosma');

            // The lobby's Switch (owner 2026-12-06).
            expect(h.session.joinWorld('chertan')).toBe(true);
            expect(zosmaSocket.closedWith).toBe(1000);
            expect(h.session.worldState()).toEqual({ state: 'connecting' });
            expect(h.session.worldId()).toBeNull();
            expect(h.session.townPeersIn('hub').map(p => p.peerId)).toEqual(['p-bob']);
            await vi.advanceTimersByTimeAsync(0);
            const chertanSocket = h.socket();
            expect(chertanSocket).not.toBe(zosmaSocket);
            chertanSocket.open();
            chertanSocket.frame({ ...WELCOME, self: 'w-me2', world: { id: 'chertan', name: 'Chertan', capacity: 50 } });
            await vi.advanceTimersByTimeAsync(0);

            expect(h.opened).toEqual(['party:ABCDEF', 'world:auto', 'world:chertan']);
            expect(h.session.worldState()).toEqual({ state: 'in' });
            expect(h.session.worldId()).toBe('chertan');
            expect(h.session.worldSelfId()).toBe('w-me2');
            expect(recallWorld()?.id).toBe('chertan');
            // The party: same room, same epoch, same code, same mate, never left.
            expect(h.session.connectionEpoch()).toBe(epoch);
            expect(h.session.shareCode()).toBe('ABCDEF');
            expect(h.party.leaves).toBe(0);
            expect(h.session.peers().map(p => p.peerId)).toEqual(['p-bob']);
            // And the party hears our new world id (§7.2 `wid`).
            const lastPresence = h.party.sent.filter(m => m.name === 'presence').at(-1)?.payload as { wid?: string };
            expect(lastPresence.wid).toBe('w-me2');
        });

        it('leaves and forgets the world, with nothing to report, when the online-play notice is declined', async () => {
            const h = harness(undefined, () => Promise.reject(new WorldTicketRefusal('declined')));
            h.session.joinWorld('zosma');
            expect(recallWorld()?.id).toBe('zosma');
            await vi.advanceTimersByTimeAsync(0);
            expect(h.session.worldState()).toEqual({ state: 'off' });
            expect(h.session.inWorld()).toBe(false);
            // Not rejoined on the next reload: the player chose to stay offline.
            expect(recallWorld()).toBeNull();
        });

        it('reports a ban the ticket was refused for as the relay\'s own banned refusal', async () => {
            const h = harness(undefined, () => Promise.reject(new WorldTicketRefusal('banned')));
            h.session.joinWorld('zosma');
            await vi.advanceTimersByTimeAsync(0);
            expect(h.session.worldState()).toEqual({ state: 'refused', reason: 'banned' });
        });

        it('has company in a world alone, and reports a refusal without touching the party', async () => {
            const h = harness();
            expect(h.session.hasCompany()).toBe(false);
            h.session.joinWorld('zosma');
            expect(h.session.hasCompany()).toBe(true);
            expect(h.session.isActive()).toBe(false);
            await vi.advanceTimersByTimeAsync(0);
            h.socket().open();
            h.socket().frame({ t: 'refuse', reason: 'full' });
            expect(h.session.worldState()).toEqual({ state: 'refused', reason: 'full' });
            expect(h.session.inWorld()).toBe(false);
        });
    });

    describe('what a "Town world unavailable" report reads (owner 2026-12-02)', () => {
        it('keeps the last five world state changes, with no repeats, and the room’s socket facts', async () => {
            const h = harness();
            expect(h.session.worldTransitions()).toEqual([]);
            await h.enterWorld();
            expect(h.session.worldTransitions().map(t => t.state)).toEqual(['connecting', 'in']);
            expect(h.session.worldRequested()).toBe('auto');

            h.socket().drop(1011);
            for (let attempt = 1; attempt <= BALANCE.worldReconnectMaxTries; attempt++) {
                await vi.advanceTimersByTimeAsync(BALANCE.worldReconnectMaxMs);
                h.socket().drop();
            }
            expect(h.session.worldState()).toEqual({ state: 'lost', reason: 'lost' });
            // Each reconnect is `connecting` again, which is not a new transition.
            expect(h.session.worldTransitions().map(t => [t.state, t.reason])).toEqual([
                ['connecting', null], ['in', null], ['connecting', null], ['lost', 'lost'],
            ]);
            expect(h.session.worldLinkFacts()).toEqual({ attempts: 1 + BALANCE.worldReconnectMaxTries, lastCloseCode: 1006 });
            expect(h.session.worldTransitions().every(t => typeof t.at === 'number' && t.at > 0)).toBe(true);

            h.session.joinWorld('chertan');
            expect(h.session.worldRequested()).toBe('chertan');
            await vi.advanceTimersByTimeAsync(0);
            h.socket().open();
            h.socket().frame({ t: 'refuse', reason: 'banned' });
            expect(h.session.worldTransitions().map(t => [t.state, t.reason])).toEqual([
                ['in', null], ['connecting', null], ['lost', 'lost'], ['connecting', null], ['refused', 'banned'],
            ]);
            // A new room's attempts; the last close code heard is kept.
            expect(h.session.worldLinkFacts()).toEqual({ attempts: 1, lastCloseCode: 1006 });
        });

        it('reads a relay restart as connecting-and-restarting, then lost(relay-restart) after its window', async () => {
            const h = harness();
            await h.enterWorld();
            h.socket().drop(1012);
            expect(h.session.worldState()).toEqual({ state: 'connecting', restarting: true });
            expect(h.session.worldTransitions().at(-1)).toMatchObject({ state: 'connecting', reason: 'restarting' });
            const { restartRetryMs, restartJitterMs } = BALANCE.worldAvailability;
            while (h.session.worldState().state === 'connecting') {
                await vi.advanceTimersByTimeAsync(restartRetryMs + restartJitterMs);
                h.socket().drop();
            }
            expect(h.session.worldState()).toEqual({ state: 'lost', reason: 'relay-restart' });
            expect(h.session.worldLinkFacts().lastCloseCode).toBe(1006);
        });
    });

    describe('player cards (#4541)', () => {
        it('asks the world room for a peer’s card token, and has none without a world', async () => {
            const h = harness();
            await expect(h.session.requestWorldCard('p-ann')).resolves.toBeNull();
            await h.enterWorld([{ id: 'p-ann', d: worldRecord('Brave Charizard #4821') }]);
            const token = h.session.requestWorldCard('p-ann');
            expect(h.socket().framesOf('card')).toEqual([{ t: 'card', peer: 'p-ann' }]);
            h.socket().frame({ t: 'card', peer: 'p-ann', token: 'h.c.s' });
            await expect(token).resolves.toBe('h.c.s');

            const pending = h.session.requestWorldCard('p-ann');
            h.session.leaveWorld();
            await expect(pending).resolves.toBeNull();
        });
    });

    describe('the Guild channel (doc 102 §4, idea 3)', () => {
        it('passes lines and who is around through, and forgets them with the world', async () => {
            const h = harness();
            const quick = { k: 'q' as const, p: 'greet.hello', t: '', ts: 1, seq: 1 };
            const heard: string[] = [];
            let unheard = 0;
            h.session.onWorldGuild = from => heard.push(from);
            h.session.onWorldGuildUnheard = () => unheard++;
            expect(h.session.sendWorldGuild(quick)).toBe(false);
            await h.enterWorld();
            expect(h.session.sendWorldGuild(quick), 'before the relay has answered').toBe(false);
            h.socket().frame({ t: 'guildAround', mates: [{ id: '42', at: 'square' }] });
            expect(h.session.worldGuildAround()).toEqual([{ id: '42', at: 'square' }]);
            expect(h.session.sendWorldGuild(quick)).toBe(true);
            h.socket().frame({ t: 'guild', from: '42', d: quick });
            h.socket().frame({ t: 'guildRe', r: 'unheard' });
            expect([heard, unheard]).toEqual([['42'], 1]);
            expect(h.party.sent.map(sent => sent.name), 'never party traffic').not.toContain('guild');
            h.session.leaveWorld();
            expect(h.session.worldGuildAround()).toBeNull();
        });
    });

    describe('Friends chat (doc 84 §4)', () => {
        it('passes the friends token, direct messages and a DM report through to the world room, and nothing without one', async () => {
            const h = harness();
            const quick = { k: 'q' as const, p: 'greet.hello', t: '', ts: 1, seq: 1 };
            expect(h.session.sendWorldFriends('f.tok.en', true, false)).toBe(false);
            expect(h.session.sendWorldDm('42', quick)).toBe(false);
            expect(h.session.reportWorldAccount('42', 'mean words')).toBe(false);

            await h.enterWorld();
            expect(h.session.sendWorldFriends('f.tok.en', true, false)).toBe(true);
            expect(h.session.sendWorldDm('42', quick)).toBe(true);
            expect(h.session.reportWorldAccount('42', 'mean words')).toBe(true);
            expect(h.socket().framesOf('friends')).toEqual([{ t: 'friends', token: 'f.tok.en', open: 1, guild: 0 }]);
            expect(h.socket().framesOf('dm')).toEqual([{ t: 'dm', to: '42', d: quick }]);
            expect(h.socket().framesOf('report')).toEqual([{ t: 'report', from: '42', line: 'mean words' }]);
            // A direct message is never party traffic.
            expect(h.party.sent.map(sent => sent.name)).not.toContain('dm');
        });

        it('hands on dm, dmRe and friendsOnline, and drops all three with the world', async () => {
            const h = harness();
            const dms: [string, unknown][] = [];
            const unreachable: string[] = [];
            h.session.onWorldDm = (from, payload) => dms.push([from, payload]);
            h.session.onWorldDmUnreachable = to => unreachable.push(to);
            await h.enterWorld();
            const d = { k: 't', p: '', t: 'hi', ts: 1, seq: 1 };
            h.socket().frame({ t: 'dm', from: '42', d });
            h.socket().frame({ t: 'dmRe', to: '43', r: 'unreachable' });
            h.socket().frame({ t: 'friendsOnline', ids: ['42'] });
            expect(dms).toEqual([['42', d]]);
            expect(unreachable).toEqual(['43']);
            expect(h.session.worldFriendsOnline()).toEqual(['42']);

            // The socket drops: the relay forgot our friends frame, and so do we.
            h.socket().drop();
            expect(h.session.worldFriendsOnline()).toEqual([]);
            await vi.advanceTimersByTimeAsync(BALANCE.worldReconnectMaxMs);
            h.socket().open();
            h.socket().frame(WELCOME);
            h.socket().frame({ t: 'friendsOnline', ids: ['44'] });
            expect(h.session.worldFriendsOnline()).toEqual(['44']);

            const old = h.socket();
            h.session.leaveWorld();
            expect(h.session.worldFriendsOnline()).toEqual([]);
            old.frame({ t: 'dm', from: '42', d });
            expect(dms).toHaveLength(1);
        });

        it('raises onWorldWelcome once per welcome: the join and every reconnect, never a drop', async () => {
            const h = harness();
            let welcomes = 0;
            h.session.onWorldWelcome = () => welcomes++;
            await h.enterWorld();
            expect(welcomes).toBe(1);
            expect(h.session.worldState()).toEqual({ state: 'in' });
            h.socket().drop();
            expect(welcomes).toBe(1);
            await vi.advanceTimersByTimeAsync(BALANCE.worldReconnectMaxMs);
            h.socket().open();
            h.socket().frame(WELCOME);
            expect(welcomes).toBe(2);
            // A welcome repeated on the same socket is not a new session.
            h.socket().frame(WELCOME);
            expect(welcomes).toBe(2);
        });

        it('raises onWorldWelcome when a move lands, the new session holding no friends frame', async () => {
            const h = harness();
            let welcomes = 0;
            h.session.onWorldWelcome = () => welcomes++;
            await h.enterWorld();
            h.socket().frame({ t: 'friendsOnline', ids: ['42'] });
            expect(h.session.moveWorld('denebola')).toBe(true);
            await vi.advanceTimersByTimeAsync(0);
            h.socket().open();
            h.socket().frame({ ...WELCOME, self: 'w-me-2', world: { id: 'denebola', name: 'Denebola', capacity: 50 } });
            expect(welcomes).toBe(2);
            expect(h.session.worldId()).toBe('denebola');
            expect(h.session.worldFriendsOnline()).toEqual([]);
        });
    });

    describe('the café (#4189, doc 75 §6.1)', () => {
        function cafeFlag(on: boolean): void {
            const flags = BALANCE as { worldCafe: boolean };
            const before = flags.worldCafe;
            flags.worldCafe = on;
            onTestFinished(() => void (flags.worldCafe = before));
        }

        it('forwards the world room’s café state and requests, and drops both with the world', async () => {
            cafeFlag(true);
            const h = harness();
            const heard: unknown[] = [];
            h.session.onWorldCafe = cafe => heard.push(cafe);
            await h.enterWorld([], 'restaurant');
            const state = { ...fakeCafeState(), full: 1 as const };
            h.socket().frame(state);
            expect(h.session.worldCafe()).toEqual(state);
            expect(h.session.sendWorldCafe({ t: 'cafe', op: 'volunteer' })).toBe(true);
            expect(h.socket().framesOf('cafe')).toEqual([{ t: 'cafe', op: 'volunteer' }]);

            h.session.leaveWorld();
            expect(h.session.worldCafe()).toBeNull();
            expect(heard).toEqual([state, null]);
            expect(h.session.sendWorldCafe({ t: 'cafe', op: 'volunteer' })).toBe(false);
        });

        it('has no café in a party-only session, even in the restaurant', async () => {
            cafeFlag(true);
            const h = harness();
            await h.session.joinParty('ABCDEF');
            h.session.updateLocalStatus({ location: 'restaurant' });
            await vi.advanceTimersByTimeAsync(0);
            expect(h.session.worldCafe()).toBeNull();
            expect(h.session.sendWorldCafe({ t: 'cafe', op: 'volunteer' })).toBe(false);
            expect(h.party.sent.map(s => s.name)).not.toContain('cafe');
        });
    });

    describe('rejoin (§7a.6)', () => {
        it('reopens the world first, then the party', async () => {
            rememberWorld('zosma');
            rememberParty('ABCDEF');
            const h = harness();
            TestBed.inject(PartyRejoinService).start();
            TestBed.inject(PartyRejoinService).attemptRejoin();
            await vi.advanceTimersByTimeAsync(0);
            expect(h.opened).toEqual(['world:zosma', 'party:ABCDEF']);
        });

        it('falls back to the party alone when the world refuses', async () => {
            rememberWorld('zosma');
            rememberParty('ABCDEF');
            const h = harness();
            const rejoin = TestBed.inject(PartyRejoinService);
            rejoin.start();
            rejoin.attemptRejoin();
            await vi.advanceTimersByTimeAsync(0);
            h.socket().open();
            h.socket().frame({ t: 'refuse', reason: 'closed' });
            h.deliver('presence', MATE, 'p-bob');
            TestBed.tick();
            expect(h.session.worldState()).toEqual({ state: 'refused', reason: 'closed' });
            expect(rejoin.status()).toBe('rejoined');
            expect(h.session.shareCode()).toBe('ABCDEF');
        });

        it('follows a dungeon answer with the world already away', async () => {
            rememberWorld('zosma');
            rememberParty('ABCDEF');
            const h = harness();
            const rejoin = TestBed.inject(PartyRejoinService);
            rejoin.start();
            h.session.updateLocalStatus({ location: 'hub' });
            rejoin.attemptRejoin();
            await vi.advanceTimersByTimeAsync(0);
            h.socket().open();
            h.socket().frame(WELCOME);
            h.deliver('presence', MATE, 'p-bob');
            TestBed.tick();
            expect(rejoin.status()).toBe('rejoined');

            const followed = vi.fn();
            rejoin.followRejoinedParty(followed);
            const run = { dungeonId: 'mt-steel', runSeed: 9, floor: 3 };
            h.deliver('whereAt', { location: 'dungeon', run }, 'p-bob');
            expect(followed).toHaveBeenCalledWith(run);
            expect(h.socket().framesOf('room').at(-1)).toEqual({ t: 'room', key: null, away: 'mt-steel' });
            // The square's own presence beat does not undo it while the follow starts…
            h.session.updateLocalStatus({ location: 'hub', x: 3 });
            expect(h.socket().framesOf('room').at(-1)).toEqual({ t: 'room', key: null, away: 'mt-steel' });
            // …and once the dungeon's does, the run governs the away.
            h.session.updateLocalStatus({ location: 'dungeon', floor: 3 });
            expect(h.socket().framesOf('room').at(-1)).toEqual({ t: 'room', key: null, away: 'tiny-woods' });
        });

        it('lets a pinned away lapse if the follow never reaches the dungeon', async () => {
            const h = harness();
            await h.enterWorld();
            h.session.holdWorldAway('mt-steel');
            expect(h.socket().framesOf('room').at(-1)).toEqual({ t: 'room', key: null, away: 'mt-steel' });
            await vi.advanceTimersByTimeAsync(BALANCE.worldAwayPinMs);
            expect(h.socket().framesOf('room').at(-1)).toEqual({ t: 'room', key: 'hub' });
        });
    });
});
