import { TestBed } from '@angular/core/testing';
import { NEVER } from 'rxjs';
import type { joinRoom } from '../lib/room-transport';
import type { Mock } from 'vitest';
import { JOIN_ROOM, PartySessionService } from './party-session.service';
import { SaveService } from '../../../core/services/save/save.service';
import { BALANCE } from '../../../shared/config/balance.config';
import type { ChatPayload } from '../lib/chat/chat-protocol';
import { TurnCredentialsService } from './turn-credentials.service';
import { NO_TURN } from '../../../../testing/turn-credentials.fixture';

/** The party cap, self included (8 today). */
const CAP = BALANCE.partyMaxPlayers;

/**
 * The party cap (`BALANCE.partyMaxPlayers`, `MAX_PEERS` + self), enforced at the
 * session's own join handshake (audit 2026-09-11 F7).
 *
 * Trystero lets anyone holding the code connect, so "refused" cannot mean
 * "never connected". It means: no settled member ADMITS the arrival — no
 * presence row, no join callbacks, nothing it sends reaches a handler — and
 * the arrival is told `partyFull`, leaves, and says so. The fake below has
 * the connect step real rooms have (`linkPeers`), because a refusal is a
 * reaction to a link coming up.
 */

interface Action {
    send: Mock<(payload: unknown, options?: { target: string }) => Promise<void>>;
    onMessage?: (payload: unknown, context: { peerId: string }) => void;
}

interface FakeRoom {
    peerId: string;
    actions: Map<string, Action>;
    connected: Set<string>;
    onPeerJoin?: (peerId: string) => void;
    onPeerLeave?: (peerId: string) => void;
}

function partyBus() {
    const rooms: FakeRoom[] = [];
    const fake: typeof joinRoom = (() => {
        const room: FakeRoom = {
            peerId: `peer-${rooms.length}`,
            actions: new Map(),
            connected: new Set(),
        };
        rooms.push(room);
        return {
            makeAction: (name: string) => {
                const action: Action = {
                    send: vi.fn((payload: unknown, options?: { target: string }) => {
                        for (const other of rooms) {
                            if (other === room || !room.connected.has(other.peerId)) continue;
                            if (options && options.target !== other.peerId) continue;
                            other.actions.get(name)?.onMessage?.(payload, { peerId: room.peerId });
                        }
                        return Promise.resolve();
                    }),
                };
                room.actions.set(name, action);
                return action;
            },
            getPeers: () => Object.fromEntries([...room.connected].map(id => [id, {}])),
            leave: () => {
                for (const other of rooms) {
                    if (!room.connected.delete(other.peerId)) continue;
                    other.connected.delete(room.peerId);
                    other.onPeerLeave?.(room.peerId);
                }
                return Promise.resolve();
            },
            set onPeerJoin(handler: (peerId: string) => void) {
                room.onPeerJoin = handler;
            },
            set onPeerLeave(handler: (peerId: string) => void) {
                room.onPeerLeave = handler;
            },
        } as unknown as ReturnType<typeof joinRoom>;
    }) as unknown as typeof joinRoom;
    TestBed.overrideProvider(JOIN_ROOM, { useValue: fake });

    const linkPeers = (a: FakeRoom, b: FakeRoom): void => {
        a.connected.add(b.peerId);
        b.connected.add(a.peerId);
        a.onPeerJoin?.(b.peerId);
        b.onPeerJoin?.(a.peerId);
    };
    return { rooms, linkPeers };
}

/** Let `leaveParty`'s asynchronous goodbye reach the other rooms. */
async function settle(): Promise<void> {
    for (let i = 0; i < 5; i++) await Promise.resolve();
}

const CODE = 'ABCDEF';

describe('party cap (MAX_PEERS)', () => {
    const sessions: PartySessionService[] = [];

    beforeEach(() => {
        vi.useFakeTimers({ toFake: ['Date'] });
        vi.setSystemTime(1_000_000);
        TestBed.configureTestingModule({
            providers: [
                { provide: TurnCredentialsService, useValue: NO_TURN },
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
        vi.useRealTimers();
        vi.clearAllMocks();
    });

    async function open(joinedBy: 'create' | 'join' = 'join'): Promise<PartySessionService> {
        const session = TestBed.runInInjectionContext(() => new PartySessionService());
        sessions.push(session);
        await session.joinParty(CODE, joinedBy);
        return session;
    }

    /**
     * A party of `players`, every pair linked. Member 0 created it; the
     * others joined and have been in long enough to be SETTLED unless
     * `arriving` says otherwise.
     */
    async function party(
        bus: ReturnType<typeof partyBus>,
        players: number,
        { arriving = false } = {},
    ): Promise<PartySessionService[]> {
        const members = [await open('create')];
        for (let i = 1; i < players; i++) members.push(await open());
        for (let i = 0; i < players; i++) {
            for (let j = i + 1; j < players; j++) bus.linkPeers(bus.rooms[i], bus.rooms[j]);
        }
        if (!arriving) vi.setSystemTime(Date.now() + BALANCE.partyFullRefusalWindowMs);
        return members;
    }

    /** A new client arrives and its links to every open room come up. */
    async function arrive(bus: ReturnType<typeof partyBus>, members: PartySessionService[]) {
        const session = await open();
        const room = bus.rooms[bus.rooms.length - 1];
        members.forEach((_, i) => bus.linkPeers(bus.rooms[i], room));
        await settle();
        return { session, room };
    }

    const peerIds = (session: PartySessionService) => session.peers().map(peer => peer.peerId);

    it('admits the player who takes the last seat, and the party is then full', async () => {
        const bus = partyBus();
        const members = await party(bus, CAP - 1);
        expect(members[0].isFull()).toBe(false);

        const { session, room } = await arrive(bus, members);

        expect(session.isActive()).toBe(true);
        expect(session.refusedFull()).toBeNull();
        for (const member of members) {
            expect(peerIds(member)).toContain(room.peerId);
            expect(member.isFull()).toBe(true);
        }
    });

    it('refuses one past the cap cleanly: told why, left the room, and admitted by nobody', async () => {
        const bus = partyBus();
        const members = await party(bus, CAP);
        const joined = vi.fn();
        for (const member of members) member.onSparLobbyPeer = joined;

        const { session, room } = await arrive(bus, members);

        // The joiner was told, and has gone.
        expect(session.refusedFull()).toBe(CODE);
        expect(session.isActive()).toBe(false);
        expect(session.maxPlayers).toBe(CAP);
        // Every member was settled and full, so each refused it on the
        // handshake: none ran a join callback for it and none lists it.
        expect(joined).not.toHaveBeenCalled();
        for (const member of members) {
            expect(peerIds(member)).not.toContain(room.peerId);
            expect(member.isFull()).toBe(true);
            expect(member.isActive()).toBe(true);
        }
        // Nobody left the room with it.
        expect(members.every(member => member.peers().length === CAP - 1)).toBe(true);
    });

    it('a leave frees the slot for the next arrival', async () => {
        const bus = partyBus();
        const members = await party(bus, CAP);
        await arrive(bus, members);
        expect(members[0].isFull()).toBe(true);

        const leaver = members.pop()!;
        await leaver.leaveParty();
        await settle();
        expect(members[0].isFull()).toBe(false);

        // The departed room is still in the bus; link the newcomer only to
        // the rooms that are still open.
        const session = await open();
        const room = bus.rooms[bus.rooms.length - 1];
        members.forEach((_, i) => bus.linkPeers(bus.rooms[i], room));
        await settle();

        expect(session.isActive()).toBe(true);
        expect(session.refusedFull()).toBeNull();
        for (const member of members) {
            expect(peerIds(member)).toContain(room.peerId);
            expect(member.isFull()).toBe(true);
        }
    });

    it('drops everything a refused peer sends while it is still connected', async () => {
        // A refused peer that does NOT leave — an older build, which has no
        // `partyFull` — must still reach no handler.
        const bus = partyBus();
        const members = await party(bus, CAP);
        const host = members[0];
        host.onChat = vi.fn();
        host.onEmote = vi.fn();
        host.onSparLobbyPeer = vi.fn();

        const holdout = TestBed.runInInjectionContext(() => new PartySessionService());
        sessions.push(holdout);
        // Settled on arrival (a creator never honours a refusal), so it stays.
        await holdout.joinParty(CODE, 'create');
        const room = bus.rooms[bus.rooms.length - 1];
        bus.linkPeers(bus.rooms[0], room);
        await settle();

        expect(holdout.isActive()).toBe(true);
        holdout.sendEmote('Tackle');
        holdout.sendChat({ k: 't', p: '', t: 'let me in', ts: 1, seq: 0 } as ChatPayload);
        expect(host.onEmote).not.toHaveBeenCalled();
        expect(host.onChat).not.toHaveBeenCalled();
        expect(peerIds(host)).not.toContain(room.peerId);
        expect(host.hasLivePeers()).toBe(true);

        // Its departure undoes nothing, because nothing was done.
        await holdout.leaveParty();
        await settle();
        expect(host.onSparLobbyPeer).not.toHaveBeenCalled();
        expect(host.isFull()).toBe(true);
    });

    it('a settled member ignores a partyFull — a teammate cannot kick it', async () => {
        const bus = partyBus();
        const members = await party(bus, 2);
        const target = members[1];
        bus.rooms[0].actions.get('partyFull')!.send({}, { target: bus.rooms[1].peerId });
        await settle();
        expect(target.isActive()).toBe(true);
        expect(target.refusedFull()).toBeNull();
    });

    it('an arriving peer refuses nobody, even once its own count is full', async () => {
        // A full party where everyone but the creator JUST joined, then one
        // more. The arrivals are full by count, but their counts cannot tell
        // one-too-many from a teammate who got in ten seconds earlier, so
        // they admit; the creator is the settled member who holds the cap.
        const bus = partyBus();
        const members = await party(bus, CAP, { arriving: true });
        const session = await open();
        const room = bus.rooms[bus.rooms.length - 1];
        for (let i = 1; i < members.length; i++) bus.linkPeers(bus.rooms[i], room);
        // The newcomer is full by its own count now, and still admits the
        // creator — whose refusal is what sends it away.
        expect(session.isFull()).toBe(true);
        bus.linkPeers(room, bus.rooms[0]);
        await settle();

        expect(session.refusedFull()).toBe(CODE);
        expect(bus.rooms[0].actions.get('partyFull')!.send).toHaveBeenCalledTimes(1);
        for (const other of bus.rooms.slice(1)) {
            expect(other.actions.get('partyFull')!.send).not.toHaveBeenCalled();
        }
        for (const member of members) {
            expect(member.isActive()).toBe(true);
            expect(peerIds(member)).not.toContain(room.peerId);
        }
    });
});
