import { TestBed } from '@angular/core/testing';
import { NEVER } from 'rxjs';
import type { JoinRoomConfig, joinRoom } from '../lib/room-transport';
import type { Mock } from 'vitest';
import { JOIN_ROOM, PartySessionService } from './party-session.service';
import { MpEventLogService } from './mp-event-log.service';
import { SaveService } from '../../../core/services/save/save.service';
import { BALANCE } from '../../../shared/config/balance.config';
import type { ChatPayload } from '../lib/chat/chat-protocol';

/**
 * Per-peer receive budgets on the party room (`BALANCE.partyReceiveBudgets`,
 * `receive-budget.ts`). `admittedOnly` charges every admitted message to its
 * sender's bucket for that channel; a message past it reaches no handler and
 * counts a strike, and `partyReceiveStrikeLimit` strikes in a minute refuse
 * the sender for the session. The fake room below delivers synchronously, so
 * a flood lands inside one instant of the (faked) clock, as a modified client
 * would put it on the wire.
 */

const CODE = 'ABCDEF';
const BUDGETS = BALANCE.partyReceiveBudgets;
const STRIKES = BALANCE.partyReceiveStrikeLimit;

interface Action {
    send: Mock<(payload: unknown, options?: { target: string }) => Promise<void>>;
    onMessage?: (payload: unknown, context: { peerId: string }) => void;
}

interface FakeRoom {
    peerId: string;
    config: JoinRoomConfig;
    actions: Map<string, Action>;
    connected: Set<string>;
    onPeerJoin?: (peerId: string) => void;
    onPeerLeave?: (peerId: string) => void;
}

/** `party-inbound-bound.spec.ts`'s bus: broadcast, targets, and a connect step. */
function partyBus() {
    const rooms: FakeRoom[] = [];
    const fake: typeof joinRoom = ((config: JoinRoomConfig) => {
        const room: FakeRoom = { peerId: `peer-${rooms.length}`, config, actions: new Map(), connected: new Set() };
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

async function settle(): Promise<void> {
    for (let i = 0; i < 5; i++) await Promise.resolve();
}

let chatSeq = 0;
const quickChat = (): ChatPayload => ({ k: 'q', p: 'qc.hello', t: '', ts: Date.now(), seq: ++chatSeq });

describe('party receive budgets (BALANCE.partyReceiveBudgets)', () => {
    const sessions: PartySessionService[] = [];

    beforeEach(() => {
        vi.useFakeTimers({ toFake: ['Date'] });
        vi.setSystemTime(1_000_000);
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
        vi.useRealTimers();
    });

    /**
     * A settled two-player party, the host the floor host answering every
     * `snapReq` with a `snap` to its asker (what `FloorSyncService` does).
     * `beforeLink` runs with both rooms open and no link between them yet.
     */
    async function pair(beforeLink?: (host: PartySessionService, guest: PartySessionService) => void) {
        const bus = partyBus();
        const open = async (joinedBy: 'create' | 'join') => {
            const session = TestBed.runInInjectionContext(() => new PartySessionService());
            sessions.push(session);
            await session.joinParty(CODE, joinedBy);
            return session;
        };
        const host = await open('create');
        const guest = await open('join');
        host.onSnapshotRequest = peerId => host.sendSnapshot({ floor: 3 } as never, peerId);
        beforeLink?.(host, guest);
        bus.linkPeers(bus.rooms[0], bus.rooms[1]);
        vi.setSystemTime(Date.now() + BALANCE.partyFullRefusalWindowMs);
        await settle();
        const guestId = bus.rooms[1].peerId;
        const snaps = bus.rooms[0].actions.get('snap')!.send;
        return { host, guest, guestId, rooms: bus.rooms, snaps, log: TestBed.inject(MpEventLogService) };
    }

    const peerIds = (session: PartySessionService) => session.peers().map(peer => peer.peerId);

    it('names only channels the party room makes', async () => {
        const { rooms } = await pair();
        const made = [...rooms[0].actions.keys()];

        const named = Object.keys(BUDGETS).filter(name => name !== 'default');

        expect(named.filter(name => !made.includes(name))).toEqual([]);
    });

    it('answers a snapReq flood at most the budget, then refuses the flooder', async () => {
        const { host, guest, guestId, snaps, log } = await pair();
        expect(peerIds(host)).toContain(guestId);

        for (let i = 0; i < 100; i++) guest.requestSnapshot(3);

        expect(snaps).toHaveBeenCalledTimes(BUDGETS.snapReq.burst);
        expect(snaps.mock.calls.every(([, options]) => options?.target === guestId)).toBe(true);
        expect(log.snapshot()).toContainEqual(expect.objectContaining({
            room: 'party',
            dir: 'sys',
            kind: 'flood',
            peer: log.alias(guestId),
            detail: `snapReq strikes=${STRIKES}`,
        }));
        // Let go as if its link had left.
        expect(peerIds(host)).not.toContain(guestId);
        expect(host.hasLivePeers()).toBe(false);

        // Refused for the session: a refilled bucket answers nothing more.
        vi.setSystemTime(Date.now() + 60_000);
        guest.requestSnapshot(3);
        expect(snaps).toHaveBeenCalledTimes(BUDGETS.snapReq.burst);
    });

    it('answers an honest asker every time, a request a second for ten minutes', async () => {
        const { host, guest, guestId, snaps, log } = await pair();

        for (let i = 0; i < 600; i++) {
            guest.requestSnapshot(3);
            vi.setSystemTime(Date.now() + 1_000);
        }

        expect(snaps).toHaveBeenCalledTimes(600);
        expect(peerIds(host)).toContain(guestId);
        expect(log.snapshot().some(entry => entry.kind === 'flood')).toBe(false);
    });

    it('delivers a chat flood up to the budget, then refuses the flooder', async () => {
        const { host, guest, guestId, log } = await pair();
        const onChat = vi.fn();
        host.onChat = onChat;

        for (let i = 0; i < 100; i++) guest.sendChat(quickChat());

        expect(onChat).toHaveBeenCalledTimes(BUDGETS.chat.burst);
        expect(log.snapshot()).toContainEqual(expect.objectContaining({
            kind: 'flood', peer: log.alias(guestId), detail: `chat strikes=${STRIKES}`,
        }));
        expect(peerIds(host)).not.toContain(guestId);

        vi.setSystemTime(Date.now() + 60_000);
        guest.sendChat(quickChat());
        expect(onChat).toHaveBeenCalledTimes(BUDGETS.chat.burst);
    });

    it('delivers the lines held while alone whole, when a teammate arrives', async () => {
        const onChat = vi.fn();
        const { host, guestId } = await pair((hostSession, guestSession) => {
            hostSession.onChat = onChat;
            for (let i = 0; i < 10; i++) guestSession.sendChat(quickChat());
        });

        expect(onChat).toHaveBeenCalledTimes(10);
        expect(peerIds(host)).toContain(guestId);
    });

    it('keeps a teammate whose overruns stay under the strike limit, and forgets them after a minute', async () => {
        const { host, guest, guestId, snaps } = await pair();
        const burst = BUDGETS.snapReq.burst;

        for (let i = 0; i < burst + STRIKES - 1; i++) guest.requestSnapshot(3);
        expect(snaps).toHaveBeenCalledTimes(burst);
        expect(peerIds(host)).toContain(guestId);

        // A minute on, those strikes are out of the window: the same overrun again is still not twenty.
        vi.setSystemTime(Date.now() + BALANCE.partyReceiveStrikeWindowMs);
        for (let i = 0; i < burst + STRIKES - 1; i++) guest.requestSnapshot(3);
        expect(snaps).toHaveBeenCalledTimes(2 * burst);
        expect(peerIds(host)).toContain(guestId);
    });

    it('charges each sender to its own books: a flooder costs an honest teammate nothing', async () => {
        const bus = partyBus();
        const open = async (joinedBy: 'create' | 'join') => {
            const session = TestBed.runInInjectionContext(() => new PartySessionService());
            sessions.push(session);
            await session.joinParty(CODE, joinedBy);
            return session;
        };
        const host = await open('create');
        const flooder = await open('join');
        const honest = await open('join');
        const [hostRoom, flooderRoom, honestRoom] = bus.rooms;
        bus.linkPeers(hostRoom, flooderRoom);
        bus.linkPeers(hostRoom, honestRoom);
        bus.linkPeers(flooderRoom, honestRoom);
        vi.setSystemTime(Date.now() + BALANCE.partyFullRefusalWindowMs);
        await settle();
        const answered: string[] = [];
        host.onSnapshotRequest = peerId => answered.push(peerId);

        for (let i = 0; i < 100; i++) flooder.requestSnapshot(3);
        for (let i = 0; i < BUDGETS.snapReq.burst; i++) honest.requestSnapshot(3);

        expect(answered.filter(id => id === flooderRoom.peerId)).toHaveLength(BUDGETS.snapReq.burst);
        expect(answered.filter(id => id === honestRoom.peerId)).toHaveLength(BUDGETS.snapReq.burst);
        expect(peerIds(host)).not.toContain(flooderRoom.peerId);
        expect(peerIds(host)).toContain(honestRoom.peerId);
    });
});
