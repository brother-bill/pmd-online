import { TestBed } from '@angular/core/testing';
import { NEVER } from 'rxjs';
import type { joinRoom } from '../lib/room-transport';
import { JOIN_ROOM, PartySessionService } from './party-session.service';
import { SaveService } from '../../../core/services/save/save.service';
import { TRADE_ACTIONS, type TradeMessage } from '../lib/trade-protocol';

/**
 * The `trade` party action (doc 54 §1.1, §3.4): parsed on receive, tagged
 * with the transport sender, targeted on send — and a broadcast only for a
 * `give`, the one message a reloaded partner has to be found by.
 */

interface Action {
    send: ReturnType<typeof vi.fn>;
    onMessage?: (payload: unknown, context: { peerId: string }) => void;
}
interface FakeRoom {
    peerId: string;
    actions: Map<string, Action>;
    onPeerJoin?: (peerId: string) => void;
    onPeerLeave?: (peerId: string) => void;
    makeAction: (name: string) => Action;
    leave: ReturnType<typeof vi.fn>;
    getPeers: () => Record<string, unknown>;
}

function partyBus(): FakeRoom[] {
    const rooms: FakeRoom[] = [];
    const fake = (() => {
        const room: FakeRoom = {
            peerId: `peer-${rooms.length}`, actions: new Map(), leave: vi.fn(),
            getPeers: () => Object.fromEntries(rooms.filter(other => other !== room).map(other => [other.peerId, {}])),
            makeAction: (name: string) => {
                const action: Action = {
                    send: vi.fn((payload: unknown, options?: { target: string }) => {
                        for (const other of rooms) {
                            if (other !== room && (!options || options.target === other.peerId)) {
                                other.actions.get(name)?.onMessage?.(payload, { peerId: room.peerId });
                            }
                        }
                        return Promise.resolve();
                    }),
                };
                room.actions.set(name, action);
                return action;
            },
        };
        rooms.push(room);
        return room;
    }) as unknown as typeof joinRoom;
    TestBed.overrideProvider(JOIN_ROOM, { useValue: fake });
    return rooms;
}

const ID = 'abcdefghijklmnopqrstu_';
const give: TradeMessage = { k: 'give', id: ID, h: 7 };
const offer: TradeMessage = { k: 'offer', id: ID, rev: 1, rows: [['oran_berry', 2]] };
const channel = (room: FakeRoom): Action => room.actions.get(TRADE_ACTIONS.message)!;

describe('trade party transport', () => {
    const sessions: PartySessionService[] = [];
    beforeEach(() => {
        TestBed.configureTestingModule({
            providers: [{ provide: SaveService, useValue: {
                profileChanges: () => NEVER,
                getProfile: async () => ({ teamName: 'Team', rankPoints: 0 }),
                getLeader: async () => ({ species: 'Pikachu' }),
            } }],
        });
    });
    afterEach(async () => {
        await Promise.all(sessions.splice(0).map(session => session.leaveParty()));
        TestBed.resetTestingModule();
        vi.restoreAllMocks();
    });
    async function connect(): Promise<PartySessionService> {
        const session = TestBed.runInInjectionContext(() => new PartySessionService());
        sessions.push(session);
        expect(await session.joinParty('ABCDEF')).toBe(true);
        return session;
    }

    it('targets every message, broadcasts only a give, and parses what arrives', async () => {
        const rooms = partyBus();
        const sender = await connect();
        const partner = await connect();
        const bystander = await connect();
        partner.onTradeMessage = vi.fn();
        bystander.onTradeMessage = vi.fn();

        expect(sender.sendTrade(offer, rooms[1].peerId)).toBe(true);
        expect(partner.onTradeMessage).toHaveBeenCalledExactlyOnceWith(offer, rooms[0].peerId);
        expect(bystander.onTradeMessage).not.toHaveBeenCalled();

        // A negotiation never goes to the whole party.
        expect(sender.sendTrade(offer)).toBe(false);
        expect(channel(rooms[0]).send).toHaveBeenCalledTimes(1);

        expect(sender.sendTrade(give)).toBe(true);
        expect(partner.onTradeMessage).toHaveBeenLastCalledWith(give, rooms[0].peerId);
        expect(bystander.onTradeMessage).toHaveBeenCalledExactlyOnceWith(give, rooms[0].peerId);

        for (const malformed of [null, {}, { ...give, id: 'short' }, { ...offer, rows: [['key', 1]] }]) {
            channel(rooms[1]).onMessage?.(malformed, { peerId: 'actual' });
        }
        expect(partner.onTradeMessage).toHaveBeenCalledTimes(2);
    });

    it('reports peers joining and leaving, and the session ending, then sends nothing', async () => {
        const rooms = partyBus();
        const session = await connect();
        session.onTradePeerJoin = vi.fn();
        session.onTradePeerLeave = vi.fn();
        session.onTradeSessionLeave = vi.fn(() => expect(session.sendTrade(give)).toBe(false));
        rooms[0].onPeerJoin?.('peer-x');
        rooms[0].onPeerLeave?.('peer-x');
        expect(session.onTradePeerJoin).toHaveBeenCalledExactlyOnceWith('peer-x');
        expect(session.onTradePeerLeave).toHaveBeenCalledExactlyOnceWith('peer-x');

        await session.leaveParty();
        expect(session.onTradeSessionLeave).toHaveBeenCalledTimes(1);
        expect(session.sendTrade(give, 'peer-x')).toBe(false);
    });
});
