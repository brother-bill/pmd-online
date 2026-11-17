import { TestBed } from '@angular/core/testing';
import { RHYTHM_VERSION, type RhythmMessage } from '../../multiplayer/lib/rhythm-protocol';
import { ChatService } from '../../multiplayer/services/chat.service';
import { PartySessionService } from '../../multiplayer/services/party-session.service';
import {
    RHYTHM_TRANSPORT,
    provideRhythmParty,
    createRhythmTransport,
    type RhythmRooms,
    type RhythmTransport,
    type RhythmTransportHandlers,
} from './rhythm-transport';

/**
 * `RHYTHM_TRANSPORT` over BOTH rooms (doc 26 §10.6, doc 50 §7.1): a fake
 * party and a fake world behind the `RhythmRooms` slice of
 * `PartySessionService`, so each case sets exactly who is where. The wire
 * halves (encoding, the world's `club` fan-out) are `party-session-rhythm`'s.
 */

interface Sent {
    message: RhythmMessage;
    target?: string;
}

class FakeRooms implements RhythmRooms {
    readonly selfId = 'p-me';
    party = true;
    /** Our world seat and the Stadium floor there, by world id → pseudonym. Null: no world. */
    world: { self: string; club: Map<string, string> } | null = null;
    mates: { peerId: string; name: string; wid?: string }[] = [];
    readonly partySent: Sent[] = [];
    readonly worldSent: Sent[] = [];

    onRhythmMessage?: RhythmRooms['onRhythmMessage'];
    onRhythmPeerJoin?: RhythmRooms['onRhythmPeerJoin'];
    onRhythmPeerLeave?: RhythmRooms['onRhythmPeerLeave'];
    onRhythmSessionLeave?: RhythmRooms['onRhythmSessionLeave'];
    onWorldRhythmMessage?: RhythmRooms['onWorldRhythmMessage'];
    onWorldRhythmPeerJoin?: RhythmRooms['onWorldRhythmPeerJoin'];
    onWorldRhythmPeerLeave?: RhythmRooms['onWorldRhythmPeerLeave'];
    onWorldRhythmSessionLeave?: RhythmRooms['onWorldRhythmSessionLeave'];

    hasCompany = () => this.party || this.world !== null;
    isActive = () => this.party;
    inWorld = () => this.world !== null;
    worldSelfId = () => this.world?.self ?? null;
    peers = () => (this.party ? this.mates : []);
    worldRhythmPeers = () => (this.world ? [...this.world.club.keys()] : null);
    worldPeerName = (id: string) => this.world?.club.get(id) ?? null;
    sendRhythm = (message: RhythmMessage, target?: string) => {
        if (this.party) this.partySent.push(target === undefined ? { message } : { message, target });
    };
    sendWorldRhythm = (message: RhythmMessage, target?: string) => {
        if (this.world) this.worldSent.push(target === undefined ? { message } : { message, target });
    };
}

const hello: RhythmMessage = { version: RHYTHM_VERSION, kind: 'hello' };
const clock: RhythmMessage = { version: RHYTHM_VERSION, kind: 'clock-request', runId: 'run', requestId: 'r1' };
const state = (coordinatorId: string): RhythmMessage => ({
    version: RHYTHM_VERSION,
    kind: 'state',
    run: { runId: 'run', chartId: 'c', gameplayFingerprint: 'f', rulesVersion: 1, durationMs: 60_000 },
    authority: { coordinatorId, generation: 0, stateSeq: 1 },
    phase: 'playing',
    coordinatorTimeMs: 10,
    songPositionMs: 5,
});

/** Bob: a party-mate standing on the Stadium floor in our world too. */
const BOB = { peerId: 'p-bob', name: 'Team Bolt', wid: 'w-bob' };
/** Cat: a party-mate with no world. */
const CAT = { peerId: 'p-cat', name: 'Team Cat' };
const EVE = ['w-eve', 'Calm Oddish #0007'] as const;

function setup(muted: readonly string[] = []) {
    const rooms = new FakeRooms();
    const transport = createRhythmTransport(() => rooms, name => muted.includes(name));
    const log: string[] = [];
    const messages: [RhythmMessage, string][] = [];
    const handlers: RhythmTransportHandlers = {
        message: (message, from) => messages.push([message, from]),
        peerJoin: id => log.push(`join ${id}`),
        peerLeave: id => log.push(`leave ${id}`),
        sessionLeave: () => log.push('sessionLeave'),
    };
    return { rooms, transport, log, messages, attach: () => transport.attach(handlers) };
}

/** Bob and Cat in the party; Bob and Eve on the floor with us in the world. */
function inTheStadium(rooms: FakeRooms): void {
    rooms.mates = [{ ...BOB }, { ...CAT }];
    rooms.world = { self: 'w-me', club: new Map([['w-bob', 'Brave Charizard #4821'], [...EVE]]) };
}

const sorted = (ids: readonly string[]) => [...ids].sort();

describe('RHYTHM_TRANSPORT — the party room and the world’s Stadium floor as one', () => {
    describe('one canonical id per person', () => {
        it('names everyone on the floor by world id, ourselves included, and a party-only mate by party id', () => {
            const { rooms, transport } = setup();
            inTheStadium(rooms);
            expect(transport.selfId).toBe('w-me');
            expect(sorted(transport.peers())).toEqual(['p-cat', 'w-bob', 'w-eve']);
        });

        it('is the party room alone outside a world, as it always was', () => {
            const { rooms, transport } = setup();
            rooms.mates = [{ ...BOB }, { ...CAT }];
            expect(transport.selfId).toBe('p-me');
            expect(sorted(transport.peers())).toEqual(['p-bob', 'p-cat']);
            expect(transport.active()).toBe(true);
        });

        it('keeps a mate whose world seat is elsewhere (not on our floor) by their party id', () => {
            const { rooms, transport } = setup();
            rooms.mates = [{ ...BOB }];
            rooms.world = { self: 'w-me', club: new Map() };
            expect(sorted(transport.peers())).toEqual(['p-bob']);
        });

        it('is active with only a world, and shares no run with nobody at all', () => {
            const { rooms, transport } = setup();
            rooms.party = false;
            rooms.world = { self: 'w-me', club: new Map([EVE]) };
            expect(transport.active()).toBe(true);
            expect(transport.peers()).toEqual(['w-eve']);
            rooms.world = null;
            expect(transport.active()).toBe(false);
        });

        it('names a mate by their team name and a stranger by their pseudonym', () => {
            const { rooms, transport } = setup();
            inTheStadium(rooms);
            expect(transport.displayName('w-bob')).toBe('Team Bolt');
            expect(transport.displayName('p-cat')).toBe('Team Cat');
            expect(transport.displayName('w-eve')).toBe('Calm Oddish #0007');
            expect(transport.displayName('w-nobody')).toBeNull();
        });
    });

    describe('a mate heard in both rooms', () => {
        it('drops their party copy and delivers the world copy, once, under their world id', () => {
            const { rooms, messages, attach } = setup();
            inTheStadium(rooms);
            attach();
            rooms.onRhythmMessage?.(hello, 'p-bob');
            rooms.onWorldRhythmMessage?.(hello, 'w-bob');
            rooms.onRhythmMessage?.(hello, 'p-cat');
            expect(messages).toEqual([
                [hello, 'w-bob'],
                [hello, 'p-cat'],
            ]);
        });

        it('converges when their presence `wid` lands: the party id leaves, nobody joins twice', () => {
            const { rooms, transport, log, attach } = setup();
            inTheStadium(rooms);
            rooms.mates = [{ peerId: 'p-bob', name: 'Team Bolt' }];
            attach();
            // Until the wid lands, the same person shows under both ids.
            expect(sorted(transport.peers())).toEqual(['p-bob', 'w-bob', 'w-eve']);
            rooms.mates = [{ ...BOB }];
            rooms.onRhythmPeerJoin?.('p-bob');
            expect(log).toEqual(['leave p-bob']);
            expect(sorted(transport.peers())).toEqual(['w-bob', 'w-eve']);
        });

        it('still hears a party peer whose presence has not landed yet', () => {
            const { rooms, messages, attach } = setup();
            inTheStadium(rooms);
            attach();
            rooms.onRhythmMessage?.(hello, 'p-new');
            expect(messages).toEqual([[hello, 'p-new']]);
        });
    });

    describe('sending', () => {
        it('broadcasts on both rooms, naming the coordinator in each room’s own ids', () => {
            const { rooms, transport } = setup();
            inTheStadium(rooms);
            transport.send(state(transport.selfId));
            expect(rooms.worldSent).toEqual([{ message: state('w-me') }]);
            expect(rooms.partySent).toEqual([{ message: state('p-me') }]);
        });

        it('broadcasts on the party room only while we are not on a world’s floor', () => {
            const { rooms, transport } = setup();
            rooms.mates = [{ ...CAT }];
            transport.send(hello);
            expect(rooms.partySent).toEqual([{ message: hello }]);
            expect(rooms.worldSent).toEqual([]);
        });

        it('routes a targeted message by the id space its target is in', () => {
            const { rooms, transport } = setup();
            inTheStadium(rooms);
            transport.send(clock, 'w-bob');
            transport.send(clock, 'w-eve');
            transport.send(clock, 'p-cat');
            transport.send(clock, 'p-unseen');
            expect(rooms.worldSent).toEqual([
                { message: clock, target: 'w-bob' },
                { message: clock, target: 'w-eve' },
            ]);
            expect(rooms.partySent).toEqual([
                { message: clock, target: 'p-cat' },
                { message: clock, target: 'p-unseen' },
            ]);
        });

        it('reads a party-only mate’s coordinator claim back into canonical ids', () => {
            const { rooms, transport, messages, attach } = setup();
            inTheStadium(rooms);
            attach();
            // Cat's copy of OUR state names us by our party id; Cat's own by hers.
            rooms.onRhythmMessage?.(state('p-me'), 'p-cat');
            rooms.onRhythmMessage?.(state('p-cat'), 'p-cat');
            expect(messages.map(([m]) => (m.kind === 'state' ? m.authority.coordinatorId : null))).toEqual([
                transport.selfId,
                'p-cat',
            ]);
        });
    });

    describe('muted strangers (doc 50 §10.3)', () => {
        it('are no peer, never join and are not heard; a muted name on a mate is not a mute', () => {
            const { rooms, transport, log, messages, attach } = setup([EVE[1], 'Team Bolt']);
            rooms.mates = [{ ...BOB }];
            rooms.world = { self: 'w-me', club: new Map([['w-bob', 'Brave Charizard #4821']]) };
            attach();
            rooms.world.club.set(...EVE);
            rooms.onWorldRhythmPeerJoin?.('w-eve');
            rooms.onWorldRhythmMessage?.(hello, 'w-eve');
            rooms.onWorldRhythmMessage?.(hello, 'w-bob');
            expect(transport.peers()).toEqual(['w-bob']);
            expect(log).toEqual([]);
            expect(messages).toEqual([[hello, 'w-bob']]);
        });

        it('is not heard from a world peer who is not on the floor with us', () => {
            const { rooms, messages, attach } = setup();
            inTheStadium(rooms);
            attach();
            rooms.onWorldRhythmMessage?.(hello, 'w-elsewhere');
            expect(messages).toEqual([]);
        });
    });

    describe('rooms coming and going', () => {
        it('a world leave keeps a party mate: the floor leaves, the mate returns under their party id', () => {
            const { rooms, transport, log, attach } = setup();
            inTheStadium(rooms);
            attach();
            rooms.world = null;
            rooms.onWorldRhythmSessionLeave?.();
            expect(sorted(log)).toEqual(['join p-bob', 'leave w-bob', 'leave w-eve']);
            expect(log.indexOf('join p-bob')).toBe(2);
            expect(transport.selfId).toBe('p-me');
            expect(sorted(transport.peers())).toEqual(['p-bob', 'p-cat']);
            // The party is the last room: its leaving is the session's.
            log.length = 0;
            rooms.onRhythmSessionLeave?.();
            expect(log).toEqual(['sessionLeave']);
        });

        it('a party leave keeps the world: only the party-only mate leaves, and a mate there stays one id', () => {
            const { rooms, log, attach } = setup();
            inTheStadium(rooms);
            attach();
            // The party service notifies before it clears its peers.
            rooms.onRhythmSessionLeave?.();
            expect(log).toEqual(['leave p-cat']);
        });

        it('a world peer walking onto and off the floor joins and leaves', () => {
            const { rooms, log, attach } = setup();
            inTheStadium(rooms);
            attach();
            rooms.world!.club.set('w-fay', 'Shy Eevee #1200');
            rooms.onWorldRhythmPeerJoin?.('w-fay');
            rooms.world!.club.delete('w-eve');
            rooms.onWorldRhythmPeerLeave?.('w-eve');
            expect(log).toEqual(['join w-fay', 'leave w-eve']);
        });

        it('the release frees only its own slots', () => {
            const { rooms, transport, attach } = setup();
            const release = attach();
            const newer: RhythmTransportHandlers = {
                message: vi.fn(),
                peerJoin: vi.fn(),
                peerLeave: vi.fn(),
                sessionLeave: vi.fn(),
            };
            const releaseNewer = transport.attach(newer);
            release();
            expect(rooms.onRhythmMessage).toBeDefined();
            expect(rooms.onWorldRhythmMessage).toBeDefined();
            releaseNewer();
            expect(rooms.onRhythmMessage).toBeUndefined();
            expect(rooms.onWorldRhythmSessionLeave).toBeUndefined();
        });
    });

    describe('the token', () => {
        afterEach(() => TestBed.resetTestingModule());

        it('plays over the rooms and mute list the app provides, the mute list only for a stranger', () => {
            const rooms = new FakeRooms();
            const isMuted = vi.fn(() => false);
            TestBed.configureTestingModule({
                providers: [
                    { provide: PartySessionService, useValue: rooms },
                    { provide: ChatService, useValue: { isMuted } },
                    provideRhythmParty(),
                ],
            });
            const transport: RhythmTransport = TestBed.inject(RHYTHM_TRANSPORT);
            rooms.mates = [{ ...CAT }];
            expect(transport.peers()).toEqual(['p-cat']);
            expect(isMuted).not.toHaveBeenCalled();
            rooms.world = { self: 'w-me', club: new Map([EVE]) };
            expect(sorted(transport.peers())).toEqual(['p-cat', 'w-eve']);
            expect(isMuted).toHaveBeenCalledWith(EVE[1]);
        });

        it('is a solo run when the app provides no rooms', () => {
            TestBed.configureTestingModule({});
            expect(TestBed.inject(RHYTHM_TRANSPORT).peers()).toEqual([]);
        });
    });
});
