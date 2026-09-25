import { TestBed } from '@angular/core/testing';
import type { joinRoom } from 'trystero';
import { JOIN_ROOM, PartySessionService } from './party-session.service';
import { SaveService } from '../save/save.service';
import { playHubGhostMove } from '../../scenes/hub-world/hub-ghost-animation';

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

describe('party hub move broadcast', () => {
    const sessions: PartySessionService[] = [];
    beforeEach(() => {
        TestBed.configureTestingModule({
            providers: [
                {
                    provide: SaveService,
                    useValue: {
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
        sender.updateLocalStatus({ accessories: 'gold-pendant,straw-hat' });
        expect(receiver.peers()[0].accessories).toBe('straw-hat,gold-pendant');
        sender.updateLocalStatus({ accessories: '' });
        expect(receiver.peers()[0].accessories).toBe('');
        const deliver = (accessories: unknown) => rooms[1].actions.get('presence')!.onMessage!(
            { name: 'Peer', species: 'Pikachu', accessories, peerId: 'forged' },
            { peerId: rooms[0].peerId },
        );
        for (const invalid of [undefined, {}, ['straw-hat'], 'x'.repeat(1000)]) {
            deliver(invalid);
            expect(receiver.peers()[0].accessories).toBe('');
            expect(receiver.peers()[0].peerId).toBe(rooms[0].peerId);
        }
        deliver('gold-pendant,ribbon-hat,straw-hat');
        expect(receiver.peers()[0].accessories).toBe('straw-hat,gold-pendant');
        expect(rooms[0].actions.get('intent')!.send).not.toHaveBeenCalled();
        expect(rooms[0].actions.get('event')!.send).not.toHaveBeenCalled();
    });

    it('drops malformed emotes and ignores claimed sender identities', async () => {
        const rooms = partyBus();
        const receiver = await connect();
        receiver.onEmote = vi.fn();
        const deliver = (payload: unknown) =>
            rooms[0].actions.get('emote')!.onMessage!(payload, { peerId: 'transport-peer' });
        for (const payload of [null, [], {}, { move: 42 }, { move: '' }, { move: 'x'.repeat(65) }])
            deliver(payload);
        expect(receiver.onEmote).not.toHaveBeenCalled();
        deliver({ move: 'Ember', from: 'forged-peer' });
        expect(receiver.onEmote).toHaveBeenCalledExactlyOnceWith('Ember', 'transport-peer');
    });
});
