import { TestBed } from '@angular/core/testing';
import { NEVER } from 'rxjs';
import type { joinRoom } from '../lib/room-transport';
import { ACCESSORY_FIT_FACINGS, isWorldPresenceValue } from '@singularity/pmd-contracts';
import type { AccessoryFit } from '@singularity/pmd-contracts';
import { FakeWorldSocket } from '../../../../testing/fake-world-socket';
import { NO_TURN } from '../../../../testing/turn-credentials.fixture';
import { SaveService } from '../../../core/services/save/save.service';
import { BALANCE } from '../../../shared/config/balance.config';
import { formatAccessoryLook, parseAccessoryLook } from '../../../shared/config/accessories.config';
import { DungeonRunService } from '../../dungeon/services/dungeon-run.service';
import { WorldRoom } from '../lib/world-room';
import { JOIN_ROOM, PartySessionService, WORLD_ROOM } from './party-session.service';
import { TurnCredentialsService } from './turn-credentials.service';

/**
 * Other players see each other's nudges (parent #7316): presence's
 * `accessories` keeps the fit tokens (pmd-contracts `accessory-fit.ts`)
 * beside the catalog ids, on the party link and in Zosma alike. Both ends
 * normalize the string (`normalizeAccessoryLook`): known ids, valid tokens
 * clamped into the rules, a token only for a worn slot, junk dropped. A bad
 * token never costs the heartbeat, and a legacy string reads as before.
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

/** A straw hat nudged right, up, behind and turned; a pendant nudged down. */
const NUDGED = 'straw-hat,gold-pendant,hat_2_-1_b_r15,neck_0_3';

/** Every slot with a different nudge of its own for each of the 8 facings (owner 2026-12-23). */
const FACED_IDS = ['straw-hat', 'gold-pendant', 'sunglasses'];
const eightFacings = (slot: number) => Object.fromEntries(ACCESSORY_FIT_FACINGS.map((facing, i) => [
    facing,
    { x: i - 3, y: slot - i, rotation: 5 * (i - 3), layer: (['auto', 'front', 'behind'] as const)[(i + slot) % 3] },
]));
const FACED_FIT: AccessoryFit = {
    hat: { x: 1, y: -2, rotation: 0, layer: 'auto', facings: eightFacings(0) },
    face: { x: 0, y: 0, rotation: 0, layer: 'auto', facings: eightFacings(1) },
    neck: { x: -1, y: 3, rotation: -5, layer: 'front', facings: eightFacings(2) },
};

function harness() {
    const sockets: FakeWorldSocket[] = [];
    const openWorld = (world: string): WorldRoom =>
        new WorldRoom({
            url: 'wss://world.test',
            getTicket: () => Promise.resolve('ticket-1'),
            build: 'test-build',
            world,
            createSocket: () => {
                const socket = new FakeWorldSocket();
                sockets.push(socket);
                return socket;
            },
            random: () => 0.5,
        });

    const party = {
        actions: new Map<string, PartyAction>(),
        sent: [] as { name: string; payload: unknown }[],
        linked: {} as Record<string, unknown>,
        room: null as null | { onPeerJoin?: (peerId: string) => void },
    };
    const fakeJoin: typeof joinRoom = (() => {
        party.actions.clear();
        const room = {
            onPeerJoin: undefined as undefined | ((peerId: string) => void),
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
            leave: () => Promise.resolve(),
        };
        party.room = room;
        return room;
    }) as unknown as typeof joinRoom;

    /** A party-mate's link comes up and their presence lands. */
    const deliver = (payload: unknown, peerId = 'p-bob') => {
        if (!(peerId in party.linked)) {
            party.linked[peerId] = {};
            party.room?.onPeerJoin?.(peerId);
        }
        party.actions.get('presence')?.onMessage?.(payload, { peerId });
    };

    TestBed.configureTestingModule({
        providers: [
            { provide: TurnCredentialsService, useValue: NO_TURN },
            {
                provide: SaveService,
                useValue: {
                    profileChanges: () => NEVER,
                    getProfile: async () => ({ teamName: 'Team Me', rankPoints: 0 }),
                    getLeader: async () => ({ species: 'Eevee' }),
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
    const socket = (): FakeWorldSocket => sockets.at(-1)!;

    /** Connect the world, get welcomed, and stand in the square with `peers` there. */
    async function enterWorld(peers: { id: string; d: object }[] = []) {
        session.updateLocalStatus({ location: 'hub' });
        expect(session.joinWorld('auto')).toBe(true);
        await vi.advanceTimersByTimeAsync(0);
        socket().open();
        socket().frame(WELCOME);
        socket().frame({ t: 'peers', room: 'hub', join: peers, leave: [] });
        await vi.advanceTimersByTimeAsync(0);
    }

    /** The `accessories` of the last party presence this client sent. */
    const sentLook = () =>
        (party.sent.filter(s => s.name === 'presence').at(-1)?.payload as { accessories?: string } | undefined)
            ?.accessories;
    /** The last full world state frame's `accessories`. */
    const worldLook = () =>
        (sockets.flatMap(s => s.sent).filter(f => f['t'] === 'state').at(-1)?.['d'] as { accessories?: string } | undefined)
            ?.accessories;
    /** Bob's `accessories`, as this client keeps them. */
    const bobLook = () => session.peers().find(p => p.peerId === 'p-bob')?.accessories;

    return { session, deliver, enterWorld, sentLook, worldLook, bobLook };
}

describe('PartySessionService — presence carries the accessory nudges (parent #7316)', () => {
    beforeEach(() => vi.useFakeTimers());
    afterEach(async () => {
        const session = TestBed.inject(PartySessionService);
        session.leaveWorld();
        await session.leaveParty();
        vi.useRealTimers();
        TestBed.resetTestingModule();
    });

    /** A presence gap later, so the next change goes out at once (`partyPresenceMinGapMs`). */
    const gapLater = () => vi.advanceTimersByTime(BALANCE.partyPresenceMinGapMs);

    it('sends the worn ids and their nudge tokens, and drops junk, unknown ids and an unworn slot\'s nudge', async () => {
        const h = harness();
        await h.session.joinParty('ABCDEF');
        gapLater();
        h.session.updateLocalStatus({ accessories: NUDGED });
        expect(h.sentLook()).toBe(NUDGED);
        gapLater();
        // Out of order, an unknown piece, a malformed token, a face nudge with
        // no face piece, and a hat nudge past the rules (clamped to ±6, ±8, ±30).
        h.session.updateLocalStatus({
            accessories: 'hat_99_-99_f_r90,ribbon-hat,gold-pendant,face_1_1,hat_x_y,straw-hat',
        });
        expect(h.sentLook()).toBe('straw-hat,gold-pendant,hat_6_-8_f_r30');
    });

    it('keeps a peer\'s tokens on receive, normalized, and a bad token never costs the heartbeat', async () => {
        const h = harness();
        await h.session.joinParty('ABCDEF');
        h.deliver({ ...MATE, accessories: NUDGED });
        expect(h.bobLook()).toBe(NUDGED);
        expect(parseAccessoryLook(h.bobLook()).fit).toEqual({
            hat: { x: 2, y: -1, rotation: 15, layer: 'behind' },
            neck: { x: 0, y: 3, rotation: 0, layer: 'auto' },
        });
        // Junk tokens and a nudge past the rules: the beat lands, the look is cleaned.
        h.deliver({ ...MATE, x: 140, accessories: 'gold-pendant,neck_1_2_z,neck_-40_0,hat_3_3,wat' });
        expect(h.session.peers().find(p => p.peerId === 'p-bob')).toMatchObject({ x: 140, accessories: 'gold-pendant,neck_-6_0' });
        // Only tokens and nothing worn: bare, and still there.
        h.deliver({ ...MATE, x: 150, accessories: 'hat_2_2,neck_1_1' });
        expect(h.session.peers().find(p => p.peerId === 'p-bob')).toMatchObject({ x: 150, accessories: '' });
    });

    it('reads and sends a legacy string (ids only) as before', async () => {
        const h = harness();
        await h.session.joinParty('ABCDEF');
        gapLater();
        h.session.updateLocalStatus({ accessories: 'gold-pendant,straw-hat' });
        expect(h.sentLook()).toBe('straw-hat,gold-pendant');
        h.deliver({ ...MATE, accessories: 'gold-pendant,straw-hat' });
        expect(h.bobLook()).toBe('straw-hat,gold-pendant');
        expect(parseAccessoryLook(h.bobLook()).fit).toEqual({});
    });

    it('projects the tokens into Zosma, which the relay\'s pattern accepts, and keeps a stranger\'s', async () => {
        const h = harness();
        await h.enterWorld([
            {
                id: 'w-eve',
                d: {
                    name: 'Calm Oddish #0007', species: 'Oddish', badge: '⚪', location: 'hub',
                    x: 10, y: 20, dir: 'down', mv: 0, accessories: 'sunglasses,face_-2_1_f,face_9_9',
                },
            },
        ]);
        h.session.updateLocalStatus({ accessories: NUDGED });
        await vi.advanceTimersByTimeAsync(BALANCE.partyPresenceIntervalMs);
        expect(h.worldLook()).toBe(NUDGED);
        expect(isWorldPresenceValue('accessories', h.worldLook())).toBe(true);
        // The first face token wins; it reaches the ghost as sent.
        const eve = h.session.townPeersIn('hub').find(p => p.name === 'Calm Oddish #0007');
        expect(eve?.accessories).toBe('sunglasses,face_-2_1_f');
    });

    it('round-trips all 8 facings of every slot: party send and receive, and Zosma both ways', async () => {
        const wire = formatAccessoryLook(FACED_IDS, FACED_FIT);
        const look = { ids: FACED_IDS, fit: FACED_FIT };
        const h = harness();
        await h.session.joinParty('ABCDEF');
        gapLater();
        h.session.updateLocalStatus({ accessories: wire });
        expect(parseAccessoryLook(h.sentLook())).toEqual(look);
        // What this client sent, arriving as a mate's heartbeat.
        h.deliver({ ...MATE, accessories: h.sentLook() });
        expect(parseAccessoryLook(h.bobLook())).toEqual(look);
        // One facing of a peer's changes: the next beat carries it.
        const edited: AccessoryFit = {
            ...FACED_FIT,
            hat: { ...FACED_FIT.hat!, facings: { ...FACED_FIT.hat!.facings, 'down-left': { x: 6, y: -8, rotation: 30, layer: 'behind' } } },
        };
        h.deliver({ ...MATE, accessories: formatAccessoryLook(FACED_IDS, edited) });
        expect(parseAccessoryLook(h.bobLook())).toEqual({ ids: FACED_IDS, fit: edited });

        await h.enterWorld([{
            id: 'w-eve',
            d: {
                name: 'Calm Oddish #0007', species: 'Oddish', badge: '⚪', location: 'hub',
                x: 10, y: 20, dir: 'down', mv: 0, accessories: wire,
            },
        }]);
        await vi.advanceTimersByTimeAsync(BALANCE.partyPresenceIntervalMs);
        expect(isWorldPresenceValue('accessories', h.worldLook())).toBe(true);
        expect(parseAccessoryLook(h.worldLook())).toEqual(look);
        const eve = h.session.townPeersIn('hub').find(p => p.name === 'Calm Oddish #0007');
        expect(parseAccessoryLook(eve?.accessories)).toEqual(look);
    });
});
