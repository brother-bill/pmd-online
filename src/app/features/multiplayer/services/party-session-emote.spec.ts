import { TestBed } from '@angular/core/testing';
import { NEVER } from 'rxjs';
import type { joinRoom } from '../lib/room-transport';
import { JOIN_ROOM, PartySessionService } from './party-session.service';
import { SaveService } from '../../../core/services/save/save.service';
import { playHubGhostMove } from '../../town/scenes/hub-world/hub-ghost-animation';
import { BALANCE } from '../../../shared/config/balance.config';

interface Action {
    send: ReturnType<typeof vi.fn>;
    onMessage?: (payload: unknown, context: { peerId: string }) => void;
}

/**
 * Same party broadcast contract as Trystero, without signaling or a host.
 *
 * Provided through `JOIN_ROOM` rather than by module-mocking `trystero`, and
 * that is load-bearing rather than tidy. A `vi.fn()` is shared across every
 * spec in the same worker (the builder runs vitest with `isolate: false`), and
 * eleven specs here call `vi.restoreAllMocks()` — which strips its
 * implementation. Which specs share a worker depends on the host's core count,
 * so the module-mocked version of this file passed alone and failed about two
 * runs in three inside the suite. Nothing about this fake is shared, so nothing
 * can clobber it.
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

/** A complete presence beat, as an older peer with no optional fields sends it. */
const HEARTBEAT = {
    name: 'Peer', species: 'Pikachu', badge: '⚪', floor: 0, hp: 20, maxHp: 20, x: 100, y: 80,
};

describe('party hub move broadcast', () => {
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
        vi.useRealTimers();
    });
    /**
     * One message a second from the transport peer: every hostile payload
     * still spends a token of its channel's receive budget
     * (`BALANCE.partyReceiveBudgets`), so a parse test keeps to an honest pace.
     */
    const pace = () => {
        vi.useFakeTimers({ toFake: ['Date'] });
        return () => vi.setSystemTime(Date.now() + 1_000);
    };
    async function connect(): Promise<PartySessionService> {
        const session = TestBed.runInInjectionContext(() => new PartySessionService());
        sessions.push(session);
        await session.joinParty('ABCDEF');
        return session;
    }

    it('broadcasts once to every peer, identifies the sender by transport, and never submits a floor intent/event', async () => {
        const rooms = partyBus();
        const sender = await connect();
        const receiver = await connect();
        const spectator = await connect();
        const ghost = {
            driver: {
                resolveAttackAnim: vi.fn(() => 'Attack'),
                playAttack: vi.fn(),
                playNamed: vi.fn(),
                playWalk: vi.fn(),
                setIdle: vi.fn(),
            },
            direction: 'down' as const,
            walking: true,
            flourishUntil: 0,
        };
        receiver.onEmote = vi.fn((move, peerId) => {
            if (peerId === rooms[0].peerId) playHubGhostMove(ghost, move, 100);
        });
        spectator.onEmote = vi.fn();
        sender.onEmote = vi.fn();
        sender.sendEmote('Tackle');
        expect(receiver.onEmote).toHaveBeenCalledExactlyOnceWith('Tackle', rooms[0].peerId);
        expect(spectator.onEmote).toHaveBeenCalledExactlyOnceWith('Tackle', rooms[0].peerId);
        expect(sender.onEmote).not.toHaveBeenCalled();
        expect(ghost.driver.playAttack).toHaveBeenCalledExactlyOnceWith('down');
        expect(rooms[0].actions.get('emote')!.send).toHaveBeenCalledExactlyOnceWith({
            move: 'Tackle',
        });
        for (const room of rooms) {
            expect(room.actions.get('intent')!.send).not.toHaveBeenCalled();
            expect(room.actions.get('event')!.send).not.toHaveBeenCalled();
        }
        await sender.leaveParty();
        sender.sendEmote('Ember');
        expect(spectator.onEmote).toHaveBeenCalledTimes(1);
    });

    it('targets floor history to one peer, validates payloads, and preserves transport identity', async () => {
        const rooms = partyBus();
        const requester = await connect();
        const host = await connect();
        const bystander = await connect();
        host.onFloorHistoryRequest = vi.fn();
        requester.onFloorHistoryPage = vi.fn();
        bystander.onFloorHistoryRequest = vi.fn();
        bystander.onFloorHistoryPage = vi.fn();
        const request = { floor: 1, requestId: 1, afterSeq: 0 };
        requester.requestFloorHistory(request, rooms[1].peerId);
        expect(host.onFloorHistoryRequest).toHaveBeenCalledExactlyOnceWith(request, rooms[0].peerId);
        const page = { ...request, throughSeq: 0, events: [] };
        host.sendFloorHistoryPage(page, rooms[0].peerId);
        expect(requester.onFloorHistoryPage).toHaveBeenCalledExactlyOnceWith(page, rooms[1].peerId);
        expect(bystander.onFloorHistoryRequest).not.toHaveBeenCalled();
        expect(bystander.onFloorHistoryPage).not.toHaveBeenCalled();
        rooms[1].actions.get('floorHistReq')!.onMessage!({ ...request, afterSeq: -1 }, { peerId: 'forged' });
        rooms[0].actions.get('floorHist')!.onMessage!({ ...page, throughSeq: 1 }, { peerId: 'forged' });
        expect(host.onFloorHistoryRequest).toHaveBeenCalledTimes(1);
        expect(requester.onFloorHistoryPage).toHaveBeenCalledTimes(1);
        await requester.leaveParty();
        await host.leaveParty();
        requester.requestFloorHistory(request, rooms[1].peerId);
        host.sendFloorHistoryPage(page, rooms[0].peerId);
        expect(host.onFloorHistoryRequest).toHaveBeenCalledTimes(1);
        expect(requester.onFloorHistoryPage).toHaveBeenCalledTimes(1);
    });

    it('validates betting messages and preserves transport identity without floor traffic', async () => {
        const rooms = partyBus();
        const sender = await connect();
        const receiver = await connect();
        receiver.onSparBetMessage = vi.fn();
        const message = {
            kind: 'bet' as const,
            poolId: 'pool',
            wager: { id: 'wager', amount: 100, team: 'a' as const },
        };
        sender.sendSparBet(message);
        expect(receiver.onSparBetMessage).toHaveBeenCalledExactlyOnceWith(message, rooms[0].peerId);
        rooms[1].actions.get('sparBets')!.onMessage!(
            { ...message, wager: { ...message.wager, amount: -100 } },
            { peerId: 'forged' },
        );
        expect(receiver.onSparBetMessage).toHaveBeenCalledTimes(1);
        expect(rooms[0].actions.get('intent')!.send).not.toHaveBeenCalled();
        receiver.onSparDisconnect = vi.fn();
        await receiver.leaveParty();
        expect(receiver.onSparDisconnect).toHaveBeenCalledExactlyOnceWith(receiver.selfId);
        await sender.leaveParty();
        sender.sendSparBet(message);
        expect(receiver.onSparBetMessage).toHaveBeenCalledTimes(1);
    });

    it('validates appearance updates at the presence boundary, including clear and old peers', async () => {
        const rooms = partyBus();
        const sender = await connect();
        const receiver = await connect();
        // Presence is paced (`partyPresenceMinGapMs`): each change here comes
        // a gap after the last send, so it goes out at once.
        vi.useFakeTimers({ toFake: ['Date'] });
        const gapLater = () => vi.setSystemTime(Date.now() + BALANCE.partyPresenceMinGapMs);
        gapLater();
        sender.updateLocalStatus({ accessories: 'gold-pendant,straw-hat' });
        expect(receiver.peers()[0].accessories).toBe('straw-hat,gold-pendant');
        gapLater();
        sender.updateLocalStatus({ accessories: '' });
        expect(receiver.peers()[0].accessories).toBe('');
        const deliver = (accessories: unknown) => rooms[1].actions.get('presence')!.onMessage!(
            { ...HEARTBEAT, accessories, peerId: 'forged' },
            { peerId: rooms[0].peerId },
        );
        // Absent (an older peer), a wrong type (refused whole by `parsePresence`)
        // and a string of nothing we know (filtered to bare) all read as bare.
        for (const invalid of [undefined, {}, ['straw-hat'], 'x'.repeat(1000)]) {
            deliver(invalid);
            expect(receiver.peers()[0].accessories).toBe('');
            expect(receiver.peers()[0].peerId).toBe(rooms[0].peerId);
        }
        deliver('gold-pendant,ribbon-hat,straw-hat');
        expect(receiver.peers()[0].accessories).toBe('straw-hat,gold-pendant');
        // The nudge tokens are kept, normalized (parent #7316): an unworn
        // slot's token and a malformed one go, an out-of-range one is clamped.
        deliver('gold-pendant,hat_9_0_b,face_1_1,hat_x,straw-hat');
        expect(receiver.peers()[0].accessories).toBe('straw-hat,gold-pendant,hat_6_0_b');
        gapLater();
        sender.updateLocalStatus({ accessories: 'straw-hat,neck_1_1,hat_1_2' });
        expect(receiver.peers()[0].accessories).toBe('straw-hat,hat_1_2');
        expect(rooms[0].actions.get('intent')!.send).not.toHaveBeenCalled();
        expect(rooms[0].actions.get('event')!.send).not.toHaveBeenCalled();
    });

    it('drops a malformed presence whole, and keeps the last good one', async () => {
        const rooms = partyBus();
        const receiver = await connect();
        const deliver = (payload: unknown) =>
            rooms[0].actions.get('presence')!.onMessage!(payload, { peerId: 'transport-peer' });
        deliver({ ...HEARTBEAT, name: 'Good', peerId: 'forged', isHost: 1 });
        const kept = receiver.peers().find(peer => peer.peerId === 'transport-peer');
        expect(kept?.name).toBe('Good');
        expect(kept && 'isHost' in kept).toBe(false);
        for (const payload of [
            null,
            [],
            { ...HEARTBEAT, name: 'x'.repeat(10_000) },
            { ...HEARTBEAT, hp: Number.NaN },
            { ...HEARTBEAT, location: 'atlantis' },
            { ...HEARTBEAT, species: undefined },
        ]) {
            expect(() => deliver(payload)).not.toThrow();
        }
        expect(receiver.peers().find(peer => peer.peerId === 'transport-peer')?.name).toBe('Good');
    });

    it('parses stair votes and table hello/bye/snapshot requests before any handler sees them', async () => {
        const rooms = partyBus();
        const receiver = await connect();
        receiver.onStairsVote = vi.fn();
        receiver.onStairsReady = vi.fn();
        receiver.onTableHello = vi.fn();
        receiver.onTableBye = vi.fn();
        receiver.onTableSnapshotRequest = vi.fn();
        const tick = pace();
        const deliver = (action: string, payload: unknown) => {
            tick();
            rooms[0].actions.get(action)!.onMessage!(payload, { peerId: 'transport-peer' });
        };
        const hostile = [null, undefined, [], 'tblHello', { tableId: 7 }, { floor: '3' }];
        for (const action of ['stairsVote', 'stairsRdy', 'tblHello', 'tblBye', 'tblSnapReq']) {
            for (const payload of hostile) expect(() => deliver(action, payload)).not.toThrow();
        }
        deliver('stairsVote', { floor: 3, secret: 99 });
        deliver('tblHello', { tableId: 'yard:chess', gameId: 'chess', hostId: 'a', seq: '9' });
        expect(receiver.onStairsVote).not.toHaveBeenCalled();
        expect(receiver.onStairsReady).not.toHaveBeenCalled();
        expect(receiver.onTableHello).not.toHaveBeenCalled();
        expect(receiver.onTableBye).not.toHaveBeenCalled();
        expect(receiver.onTableSnapshotRequest).not.toHaveBeenCalled();

        deliver('stairsVote', { floor: 3, secret: 1, extra: 'x' });
        deliver('stairsRdy', { floor: 3, secret: 0 });
        deliver('tblHello', { tableId: 'yard:chess', gameId: 'chess', hostId: 'a', seq: 9, x: 1 });
        deliver('tblBye', { tableId: 'yard:chess' });
        deliver('tblSnapReq', { tableId: 'yard:chess' });
        expect(receiver.onStairsVote).toHaveBeenCalledExactlyOnceWith({ floor: 3, secret: 1 }, 'transport-peer');
        expect(receiver.onStairsReady).toHaveBeenCalledExactlyOnceWith({ floor: 3, secret: 0 }, 'transport-peer');
        expect(receiver.onTableHello).toHaveBeenCalledExactlyOnceWith(
            { tableId: 'yard:chess', gameId: 'chess', hostId: 'a', seq: 9 },
            'transport-peer',
        );
        expect(receiver.onTableBye).toHaveBeenCalledExactlyOnceWith({ tableId: 'yard:chess' }, 'transport-peer');
        expect(receiver.onTableSnapshotRequest).toHaveBeenCalledExactlyOnceWith('yard:chess', 'transport-peer');
    });

    it('drops malformed emotes and ignores claimed sender identities', async () => {
        const rooms = partyBus();
        const receiver = await connect();
        receiver.onEmote = vi.fn();
        const tick = pace();
        const deliver = (payload: unknown) => {
            tick();
            rooms[0].actions.get('emote')!.onMessage!(payload, { peerId: 'transport-peer' });
        };
        for (const payload of [null, [], {}, { move: 42 }, { move: '' }, { move: 'x'.repeat(65) }])
            deliver(payload);
        expect(receiver.onEmote).not.toHaveBeenCalled();
        deliver({ move: 'Ember', from: 'forged-peer' });
        expect(receiver.onEmote).toHaveBeenCalledExactlyOnceWith('Ember', 'transport-peer');
    });
});
