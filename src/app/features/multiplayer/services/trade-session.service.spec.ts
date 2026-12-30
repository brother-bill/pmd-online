import { EnvironmentInjector, createEnvironmentInjector, signal, type Signal, type WritableSignal } from '@angular/core';
import { NEVER } from 'rxjs';
import { TestBed } from '@angular/core/testing';
import type { joinRoom } from '../lib/room-transport';
import { BALANCE } from '../../../shared/config/balance.config';
import { INTENT_RESEND_INTERVAL_MS } from '../lib/protocol';
import {
    deriveReplyKey,
    tradeGrantId,
    tradeRefundGrantId,
    type TradeGrant,
    type TradeLedgerRow,
    type TradeMessage,
} from '../lib/trade-protocol';
import { isOpenEscrow, mayReclaim, type TradeEvent, type TradeView } from '../lib/trade/trade-machine';
import { ChatService } from './chat.service';
import { DungeonRunService } from '../../dungeon/services/dungeon-run.service';
import { MpEventLogService } from './mp-event-log.service';
import { JOIN_ROOM, PartySessionService } from './party-session.service';
import { TableSessionService } from './table-session.service';
import { RestaurantSessionService } from '../../restaurant/services/restaurant-session.service';
import { SaveService } from '../../../core/services/save/save.service';
import { TradeLedgerService, type TradeLedgerCommand } from './trade-ledger.service';
import { TRADE_SECRET_STORAGE_KEY, TradeSessionService } from './trade-session.service';
import { TurnCredentialsService } from './turn-credentials.service';
import { FakeAccountRestriction } from '../../../../testing/fake-account-restriction';
import { FakePartyGoods } from '../../../../testing/fake-party-goods';
import { NO_TURN } from '../../../../testing/turn-credentials.fixture';

/**
 * Player trade end to end (doc 54 §3–§4, TR-4): real `PartySessionService`s
 * and real `TradeSessionService`s, one per player, joined by an in-memory
 * party bus with a CONNECT step and a drop rule (the
 * `party-chat-roundtrip.spec.ts` shape). Each player's ledger is a small
 * in-memory stand-in for TR-2's (`FakeLedger`): the write orders are TR-2's
 * spec's subject, and what this file asks is whether the right writes
 * happen, once each, on the right side, through drops and reloads.
 *
 * A "reload" is what a real one is: the page's party session leaves, and a
 * new session and trade service start over the SAME ledger and the SAME
 * localStorage secret, with a new peer id.
 */

const ORAN = 'oran_berry';
const APPLE = 'big_apple';
const PECHA = 'pecha_berry';

const SECRETS = {
    Ann: 'AAAAAAAAAAAAAAAAAAAAAA',
    Bob: 'BBBBBBBBBBBBBBBBBBBBBB',
    Cal: 'CCCCCCCCCCCCCCCCCCCCCC',
} as const;
type Name = keyof typeof SECRETS;

// ─── the ledger stand-in ───

/**
 * TR-2's contract, kept in memory: rows by id, a bag, and grants that pay
 * once per id. `escrow`/`commit` take the whole side or none of it.
 */
class FakeLedger {
    readonly bag: Map<string, number>;
    readonly rows = new Map<string, TradeLedgerRow>();
    /** Grant ids paid, in order: a second payment of one id would show here. */
    readonly paid: string[] = [];
    private readonly open = signal<readonly TradeLedgerRow[]>([]);
    readonly pending: Signal<readonly TradeLedgerRow[]> = this.open.asReadonly();

    constructor(bag: Record<string, number>) {
        this.bag = new Map(Object.entries(bag));
    }

    async recover(): Promise<TradeLedgerRow[]> {
        this.publish();
        return [...this.rows.values()];
    }

    async get(id: string): Promise<TradeLedgerRow | null> {
        return this.rows.get(id) ?? null;
    }

    async apply(command: TradeLedgerCommand): Promise<TradeEvent | null> {
        switch (command.c) {
            case 'escrow':
            case 'commit': {
                const ok = command.c === 'escrow' ? 'escrowed' : 'committed';
                const refused = command.c === 'escrow' ? 'escrowRefused' : 'commitRefused';
                const existing = this.rows.get(command.row.id);
                if (existing) return { e: existing.phase === 'refunded' || existing.phase === 'void' ? refused : ok };
                const row = { ...command.row, expectOut: {} } as TradeLedgerRow;
                this.rows.set(row.id, row);
                if (!row.out.every(([itemId, qty]) => (this.bag.get(itemId) ?? 0) >= qty)) {
                    row.phase = command.c === 'escrow' ? 'refunded' : 'void';
                    this.publish();
                    return { e: refused };
                }
                for (const [itemId, qty] of row.out) this.bag.set(itemId, this.bag.get(itemId)! - qty);
                if (command.c === 'commit') this.credit(command.grants);
                row.phase = ok;
                this.publish();
                return { e: ok };
            }
            case 'grant':
                this.credit(command.grants);
                return null;
            case 'mark': {
                const row = this.rows.get(command.id);
                if (row) Object.assign(row, { phase: command.phase, settledAt: command.settledAt });
                this.publish();
                return null;
            }
        }
    }

    settle(id: string, now = Date.now()): Promise<boolean> {
        return this.resolve(id, 'done', now);
    }

    refund(id: string, now = Date.now()): Promise<boolean> {
        return this.resolve(id, 'refunded', now);
    }

    reclaim(id: string, now = Date.now()): Promise<boolean> {
        return this.resolve(id, 'reclaimed', now);
    }

    private async resolve(id: string, to: 'done' | 'refunded' | 'reclaimed', now: number): Promise<boolean> {
        const row = this.rows.get(id);
        if (row?.role !== 'requester' || row.phase !== 'escrowed') return false;
        if (to === 'reclaimed' && !mayReclaim(row, now)) return false;
        this.credit(to === 'done'
            ? row.in.map(([itemId, qty]) => ({ id: tradeGrantId(id, itemId), itemId, qty }))
            : row.out.map(([itemId, qty]) => ({ id: tradeRefundGrantId(id, itemId), itemId, qty })));
        Object.assign(row, { phase: to, settledAt: now });
        this.publish();
        return true;
    }

    private credit(grants: readonly TradeGrant[]): void {
        for (const grant of grants) {
            if (this.paid.includes(grant.id)) continue;
            this.paid.push(grant.id);
            this.bag.set(grant.itemId, (this.bag.get(grant.itemId) ?? 0) + grant.qty);
        }
    }

    private publish(): void {
        this.open.set([...this.rows.values()].filter(isOpenEscrow));
    }

    /** Items this player owns, an open escrow's included: what a trade must conserve. */
    holdings(): Record<string, number> {
        const all = new Map(this.bag);
        for (const row of this.rows.values()) {
            if (!isOpenEscrow(row)) continue;
            for (const [itemId, qty] of row.out) all.set(itemId, (all.get(itemId) ?? 0) + qty);
        }
        return Object.fromEntries([...all].filter(([, qty]) => qty > 0).sort());
    }

    bagOf(): Record<string, number> {
        return Object.fromEntries([...this.bag].filter(([, qty]) => qty > 0).sort());
    }
}

// ─── the party bus ───

interface Action {
    send: (payload: unknown, options?: { target: string }) => Promise<void>;
    onMessage?: (payload: unknown, context: { peerId: string }) => void;
}

interface FakeRoom {
    peerId: string;
    actions: Map<string, Action>;
    connected: Set<string>;
    onPeerJoin?: (peerId: string) => void;
    onPeerLeave?: (peerId: string) => void;
}

/** One `trade` message on the wire, delivered or dropped. */
interface Sent {
    from: string;
    to: string;
    msg: TradeMessage;
    broadcast: boolean;
    dropped: boolean;
}

function partyBus() {
    const rooms: FakeRoom[] = [];
    const wire: Sent[] = [];
    let drop: (sent: Omit<Sent, 'dropped'>) => boolean = () => false;
    const fake: typeof joinRoom = (() => {
        const room: FakeRoom = { peerId: `peer-${rooms.length}`, actions: new Map(), connected: new Set() };
        rooms.push(room);
        return {
            makeAction: (name: string) => {
                const action: Action = {
                    send: (payload: unknown, options?: { target: string }) => {
                        for (const other of rooms) {
                            if (other === room || !room.connected.has(other.peerId)) continue;
                            if (options && options.target !== other.peerId) continue;
                            if (name === 'trade') {
                                const sent = {
                                    from: room.peerId, to: other.peerId,
                                    msg: payload as TradeMessage, broadcast: !options,
                                };
                                const dropped = drop(sent);
                                wire.push({ ...sent, dropped });
                                if (dropped) continue;
                            }
                            other.actions.get(name)?.onMessage?.(payload, { peerId: room.peerId });
                        }
                        return Promise.resolve();
                    },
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

    const link = (a: FakeRoom, b: FakeRoom): void => {
        a.connected.add(b.peerId);
        b.connected.add(a.peerId);
        a.onPeerJoin?.(b.peerId);
        b.onPeerJoin?.(a.peerId);
    };
    return {
        rooms,
        wire,
        link,
        dropWhen: (rule: typeof drop) => {
            drop = rule;
        },
    };
}

// ─── players ───

interface Player {
    name: Name;
    peerId: string;
    room: FakeRoom;
    session: PartySessionService;
    trade: TradeSessionService;
    ledger: FakeLedger;
    busy: { run: WritableSignal<boolean> };
    muted: Set<string>;
    goods: FakePartyGoods;
    restriction: FakeAccountRestriction;
    incoming: TradeView[];
    injector: ReturnType<typeof createEnvironmentInjector>;
}

describe('TradeSessionService over the party room', () => {
    let bus: ReturnType<typeof partyBus>;
    const players: Player[] = [];

    beforeEach(() => {
        vi.useFakeTimers({ toFake: ['Date', 'setTimeout', 'clearTimeout', 'setInterval', 'clearInterval'] });
        vi.setSystemTime(Date.UTC(2026, 9, 5, 12));
        TestBed.configureTestingModule({
            providers: [{ provide: TurnCredentialsService, useValue: NO_TURN }, 
                {
                    provide: SaveService,
                    useValue: {
                        profileChanges: () => NEVER,
                        getProfile: async () => ({ teamName: 'Root', rankPoints: 0 }),
                        getLeader: async () => ({ species: 'Eevee' }),
                    },
                },
            ],
        });
        bus = partyBus();
    });

    afterEach(async () => {
        await Promise.all(players.map(p => p.session.leaveParty()));
        for (const p of players.splice(0)) p.injector.destroy();
        TestBed.resetTestingModule();
        vi.useRealTimers();
    });

    /** A player's page: a party session and a trade service over `ledger`, in the party, started. */
    async function boot(name: Name, ledger: FakeLedger): Promise<Player> {
        localStorage.setItem(TRADE_SECRET_STORAGE_KEY, SECRETS[name]);
        const busy = { run: signal(false) };
        const muted = new Set<string>();
        const goods = new FakePartyGoods();
        const restriction = new FakeAccountRestriction();
        const injector = createEnvironmentInjector(
            [
                {
                    provide: SaveService,
                    useValue: {
                        profileChanges: () => NEVER,
                        getProfile: async () => ({ teamName: name, rankPoints: 0 }),
                        getLeader: async () => ({ species: 'Pikachu' }),
                    },
                },
                PartySessionService,
                { provide: TradeLedgerService, useValue: ledger },
                goods.provider(),
                restriction.provider(),
                { provide: ChatService, useValue: { isMuted: (team: string) => muted.has(team) } },
                {
                    provide: DungeonRunService,
                    useValue: { isActive: busy.run, sparring: signal(null), notePartyPresence: () => undefined },
                },
                { provide: TableSessionService, useValue: { isOpen: signal(false) } },
                { provide: RestaurantSessionService, useValue: { active: false } },
                TradeSessionService,
            ],
            TestBed.inject(EnvironmentInjector),
        );
        const session = injector.get(PartySessionService);
        const trade = injector.get(TradeSessionService);
        await trade.start();
        expect(await session.joinParty('ABCDEF')).toBe(true);
        const room = bus.rooms.at(-1)!;
        const incoming: TradeView[] = [];
        trade.onIncoming = view => incoming.push(view);
        const player: Player = {
            name, peerId: room.peerId, room, session, trade, ledger, busy, muted, goods, restriction, incoming, injector,
        };
        players.push(player);
        return player;
    }

    /** Link everyone to everyone, then let the presence that names each of them land. */
    async function party(...members: Player[]): Promise<void> {
        for (let i = 0; i < members.length; i++) {
            for (let j = i + 1; j < members.length; j++) {
                if (!members[i].room.connected.has(members[j].peerId)) bus.link(members[i].room, members[j].room);
            }
        }
        await settle();
        for (const member of members) {
            const others = members.filter(other => other !== member).map(other => other.name).sort();
            expect(member.session.peers().map(peer => peer.name).sort()).toEqual(others);
        }
    }

    /** Run every queue until nothing is left: one side's send is the other side's next job. */
    async function settle(): Promise<void> {
        for (let i = 0; i < 12; i++) {
            await vi.advanceTimersByTimeAsync(0);
            await Promise.all(players.map(p => p.trade.idle()));
        }
    }

    /** Let `ms` pass on every clock, and settle what it set off. */
    async function wait(ms: number): Promise<void> {
        await vi.advanceTimersByTimeAsync(ms);
        await settle();
    }

    /** A page reload: the old session leaves, a new page boots over the same ledger and secret. */
    async function reload(player: Player): Promise<Player> {
        await player.session.leaveParty();
        players.splice(players.indexOf(player), 1);
        player.injector.destroy();
        await settle();
        return boot(player.name, player.ledger);
    }

    const phase = (p: Player) => p.trade.live()?.phase;
    const tradeLog = () =>
        TestBed.inject(MpEventLogService)
            .snapshot()
            .filter(entry => entry.kind === 'trade' && entry.dir === 'sys')
            .map(entry => entry.detail);

    /** `requester` asks `partner`, who accepts; both offer; both press Ready. */
    async function negotiate(requester: Player, partner: Player, mine: [string, number][], theirs: [string, number][]) {
        expect(await requester.trade.request(partner.peerId)).toBe('asked');
        await settle();
        expect(partner.incoming).toHaveLength(1);
        expect(partner.incoming[0]).toMatchObject({ role: 'partner', phase: 'asked', peer: { name: requester.name } });
        expect(phase(partner)).toBe('asked');
        await partner.trade.accept();
        await settle();
        expect(phase(requester)).toBe('open');
        await requester.trade.offer(mine);
        await partner.trade.offer(theirs);
        await settle();
        await requester.trade.ready();
        await partner.trade.ready();
        await settle();
        return requester.trade.live()!.id;
    }

    it('swaps two sides exactly once, with every step in the event log', async () => {
        const ann = await boot('Ann', new FakeLedger({ [ORAN]: 5 }));
        const bob = await boot('Bob', new FakeLedger({ [APPLE]: 3 }));
        await party(ann, bob);

        const id = await negotiate(ann, bob, [[ORAN, 2]], [[APPLE, 1]]);

        expect(phase(ann)).toBe('done');
        expect(phase(bob)).toBe('done');
        expect(ann.ledger.bagOf()).toEqual({ [APPLE]: 1, [ORAN]: 3 });
        expect(bob.ledger.bagOf()).toEqual({ [APPLE]: 2, [ORAN]: 2 });
        expect(ann.ledger.rows.get(id)?.phase).toBe('done');
        expect(bob.ledger.rows.get(id)?.phase).toBe('done');
        expect(ann.ledger.paid).toEqual([tradeGrantId(id, APPLE)]);
        expect(bob.ledger.paid).toEqual([tradeGrantId(id, ORAN)]);
        // Every message but none was targeted: a negotiation never reaches the party.
        expect(bus.wire.every(sent => !sent.broadcast)).toBe(true);
        const tag = `#${id.slice(0, 4)}`;
        expect(tradeLog()).toEqual([
            `ask out ${tag}`, `ask prompt ${tag}`, `escrow ok ${tag}`, `commit ok ${tag}`, `settle ${tag}`,
        ]);
        // …and the channel refuses to broadcast anything but a `give`.
        expect(ann.session.sendTrade({ k: 'cancel', id })).toBe(false);

        await ann.trade.dismiss();
        expect(ann.trade.live()).toBeNull();
    });

    it('holds a trade to what each may still take in today, and says so on both tables first', async () => {
        const ann = await boot('Ann', new FakeLedger({ [ORAN]: 9 }));
        const bob = await boot('Bob', new FakeLedger({ [APPLE]: 3 }));
        await party(ann, bob);
        bob.goods.left = 2;

        await negotiate(ann, bob, [[ORAN, 3]], [[APPLE, 1]]);
        expect(phase(ann)).toBe('open');
        expect(ann.trade.live()).toMatchObject({ myReady: false, overLimit: { side: 'theirs', items: 3, room: 2 } });
        expect(bob.trade.live()).toMatchObject({ myReady: false, overLimit: { side: 'mine', items: 3, room: 2 } });

        await ann.trade.offer([[ORAN, 2]]);
        await settle();
        await ann.trade.ready();
        await bob.trade.ready();
        await settle();
        expect(phase(ann)).toBe('done');
        expect(bob.ledger.bagOf()).toEqual({ [APPLE]: 2, [ORAN]: 2 });
    });

    it('asks again at Ready: room used up since the table opened counts', async () => {
        const ann = await boot('Ann', new FakeLedger({ [ORAN]: 9 }));
        const bob = await boot('Bob', new FakeLedger({}));
        await party(ann, bob);
        expect(await ann.trade.request(bob.peerId)).toBe('asked');
        await settle();
        await bob.trade.accept();
        await settle();
        await ann.trade.offer([[ORAN, 3]]);
        await settle();
        expect(bob.trade.live()!.overLimit).toBeNull();
        bob.goods.left = 1;
        await bob.trade.ready();
        await settle();
        expect(bob.trade.live()).toMatchObject({ myReady: false, overLimit: { side: 'mine', items: 3, room: 1 } });
    });

    it('hands over a gift: the same flow with one side empty', async () => {
        const ann = await boot('Ann', new FakeLedger({ [ORAN]: 5 }));
        const bob = await boot('Bob', new FakeLedger({}));
        await party(ann, bob);

        await negotiate(ann, bob, [[ORAN, 4]], []);

        expect(phase(ann)).toBe('done');
        expect(ann.ledger.bagOf()).toEqual({ [ORAN]: 1 });
        expect(bob.ledger.bagOf()).toEqual({ [ORAN]: 4 });
    });

    it('answers busy in a dungeon, in a cutscene, and while another trade is live', async () => {
        const ann = await boot('Ann', new FakeLedger({ [ORAN]: 5 }));
        const bob = await boot('Bob', new FakeLedger({ [APPLE]: 3 }));
        const cal = await boot('Cal', new FakeLedger({}));
        await party(ann, bob, cal);

        bob.busy.run.set(true);
        expect(await ann.trade.request(bob.peerId)).toBe('asked');
        await settle();
        expect(phase(ann)).toBe('busy');
        bob.busy.run.set(false);

        // A cutscene counts for a trade (doc 54 §1.3), not only the invite's list.
        bob.session.updateLocalStatus({ inCutscene: 1 });
        await ann.trade.dismiss();
        await wait(BALANCE.trade.askMinGapMs);
        expect(await ann.trade.request(bob.peerId)).toBe('asked');
        await settle();
        expect(phase(ann)).toBe('busy');
        bob.session.updateLocalStatus({ inCutscene: 0 });

        // One live negotiation: Bob is talking to Ann, so Cal hears busy.
        await ann.trade.dismiss();
        await wait(BALANCE.trade.askMinGapMs);
        expect(await ann.trade.request(bob.peerId)).toBe('asked');
        await settle();
        await bob.trade.accept();
        await settle();
        expect(await cal.trade.request(bob.peerId)).toBe('asked');
        await settle();
        expect(phase(cal)).toBe('busy');
        expect(phase(bob)).toBe('open');
        expect(bob.incoming).toHaveLength(1);
        // …and Bob, mid-trade, cannot ask anyone else either.
        expect(await bob.trade.request(cal.peerId)).toBe('trading');
    });

    it('gives a muted team a silent decline: no prompt, no hint of why', async () => {
        const ann = await boot('Ann', new FakeLedger({ [ORAN]: 5 }));
        const bob = await boot('Bob', new FakeLedger({}));
        await party(ann, bob);
        bob.muted.add('Ann');

        expect(await ann.trade.request(bob.peerId)).toBe('asked');
        await settle();

        expect(phase(ann)).toBe('declined');
        expect(bob.incoming).toEqual([]);
        expect(bob.trade.live()).toBeNull();
        expect(tradeLog().at(-1)).toMatch(/^ask muted #/);
    });

    it('neither asks nor is asked while the account is restricted, and tells only its own player', async () => {
        const ann = await boot('Ann', new FakeLedger({ [ORAN]: 2 }));
        const bob = await boot('Bob', new FakeLedger({}));
        await party(ann, bob);
        const told: string[] = [];
        ann.trade.onRestrictedAsk = name => told.push(name);
        ann.restriction.on.set(true);

        expect(await ann.trade.request(bob.peerId)).toBe('restricted');
        expect(ann.trade.live()).toBeNull();

        expect(await bob.trade.request(ann.peerId)).toBe('asked');
        await settle();
        expect(ann.incoming).toEqual([]);
        expect(told).toEqual(['Bob']);
        // Bob reads an ordinary "no thanks": nothing about the account.
        expect(phase(bob)).toBe('declined');
        expect(ann.ledger.bagOf()).toEqual({ [ORAN]: 2 });
    });

    it('drops an ask inside askMinGapMs of the same peer’s last one', async () => {
        const ann = await boot('Ann', new FakeLedger({ [ORAN]: 5 }));
        const bob = await boot('Bob', new FakeLedger({}));
        await party(ann, bob);

        await ann.trade.request(bob.peerId);
        await settle();
        await bob.trade.decline();
        await settle();
        expect(phase(ann)).toBe('declined');

        await ann.trade.dismiss();
        expect(await ann.trade.request(bob.peerId)).toBe('asked');
        await settle();
        // Not answered at all, and nothing opened on Bob's side.
        expect(phase(ann)).toBe('asking');
        expect(bob.incoming).toHaveLength(1);

        await ann.trade.dismiss();
        await wait(BALANCE.trade.askMinGapMs);
        await ann.trade.request(bob.peerId);
        await settle();
        expect(bob.incoming).toHaveLength(2);
        expect(phase(bob)).toBe('asked');
    });

    it('resends give when the take is lost, and the partner answers from its row without paying twice', async () => {
        const ann = await boot('Ann', new FakeLedger({ [ORAN]: 5 }));
        const bob = await boot('Bob', new FakeLedger({ [APPLE]: 3 }));
        await party(ann, bob);
        let takesDropped = 0;
        bus.dropWhen(sent => sent.msg.k === 'take' && takesDropped++ === 0);

        const id = await negotiate(ann, bob, [[ORAN, 2]], [[APPLE, 1]]);
        expect(phase(ann)).toBe('escrowed');
        expect(phase(bob)).toBe('committed');
        expect(bob.ledger.bagOf()).toEqual({ [APPLE]: 2, [ORAN]: 2 });

        await wait(INTENT_RESEND_INTERVAL_MS);

        expect(phase(ann)).toBe('done');
        expect(ann.ledger.bagOf()).toEqual({ [APPLE]: 1, [ORAN]: 3 });
        expect(bob.ledger.bagOf()).toEqual({ [APPLE]: 2, [ORAN]: 2 });
        expect(bob.ledger.paid).toEqual([tradeGrantId(id, ORAN)]);
        const gives = bus.wire.filter(sent => sent.msg.k === 'give');
        expect(gives.length).toBe(2);
        expect(gives.every(sent => !sent.broadcast && sent.to === bob.peerId)).toBe(true);
    });

    it('refunds the escrow when the partner reloads before committing (void from a reloaded page)', async () => {
        const ann = await boot('Ann', new FakeLedger({ [ORAN]: 5 }));
        let bob = await boot('Bob', new FakeLedger({ [APPLE]: 3 }));
        await party(ann, bob);
        const oldBob = bob.peerId;
        bus.dropWhen(sent => sent.msg.k === 'give' && sent.to === oldBob);

        const id = await negotiate(ann, bob, [[ORAN, 2]], [[APPLE, 1]]);
        expect(phase(ann)).toBe('escrowed');
        expect(ann.ledger.holdings()).toEqual({ [ORAN]: 5 });

        bob = await reload(bob);
        await party(ann, bob);

        // The give went to the whole party (Bob's old id is gone), and the
        // new page, holding nothing for this id, said `void` with the key its
        // secret still derives.
        expect(bus.wire.some(sent => sent.msg.k === 'give' && sent.broadcast && sent.to === bob.peerId)).toBe(true);
        expect(phase(ann)).toBe('refunded');
        expect(ann.ledger.bagOf()).toEqual({ [ORAN]: 5 });
        expect(ann.ledger.paid).toEqual([tradeRefundGrantId(id, ORAN)]);
        expect(bob.ledger.bagOf()).toEqual({ [APPLE]: 3 });
        expect(bob.ledger.rows.size).toBe(0);
        expect(tradeLog().at(-1)).toBe(`refund #${id.slice(0, 4)}`);
    });

    it('settles after the requester reloads: the broadcast give counts only from the row holder', async () => {
        let ann = await boot('Ann', new FakeLedger({ [ORAN]: 5 }));
        const bob = await boot('Bob', new FakeLedger({ [APPLE]: 3 }));
        const cal = await boot('Cal', new FakeLedger({ [PECHA]: 1 }));
        await party(ann, bob, cal);
        const oldAnn = ann.peerId;
        bus.dropWhen(sent => sent.msg.k === 'take' && sent.to === oldAnn);

        const id = await negotiate(ann, bob, [[ORAN, 2]], [[APPLE, 1]]);
        expect(phase(ann)).toBe('escrowed');
        expect(phase(bob)).toBe('committed');

        ann = await reload(ann);
        // The new page restored the escrow from the ledger; nothing is live.
        expect(ann.trade.live()).toBeNull();
        bus.dropWhen(() => false);
        await party(ann, bob, cal);

        const answers = bus.wire.filter(sent => sent.to === ann.peerId && (sent.msg.k === 'take' || sent.msg.k === 'void'));
        // Cal, holding nothing, answers as any orphan must — and is ignored:
        // its key is not the one Bob sent in his Ready.
        expect(answers.map(sent => [sent.from, sent.msg.k])).toEqual(
            expect.arrayContaining([[bob.peerId, 'take'], [cal.peerId, 'void']]),
        );
        expect(ann.ledger.rows.get(id)?.phase).toBe('done');
        expect(ann.ledger.bagOf()).toEqual({ [APPLE]: 1, [ORAN]: 3 });
        expect(ann.ledger.paid).toEqual([tradeGrantId(id, APPLE)]);
        expect(bob.ledger.bagOf()).toEqual({ [APPLE]: 2, [ORAN]: 2 });
        expect(bob.ledger.rows.get(id)?.phase).toBe('done');
        expect(cal.ledger.bagOf()).toEqual({ [PECHA]: 1 });
        expect(tradeLog()).not.toContain(`refund #${id.slice(0, 4)}`);
    });

    it('refuses a third party’s forged take and void: wrong reply key', async () => {
        const ann = await boot('Ann', new FakeLedger({ [ORAN]: 5 }));
        const bob = await boot('Bob', new FakeLedger({ [APPLE]: 3 }));
        const cal = await boot('Cal', new FakeLedger({}));
        await party(ann, bob, cal);
        let holdGives = true;
        bus.dropWhen(sent => holdGives && sent.msg.k === 'give');

        const id = await negotiate(ann, bob, [[ORAN, 2]], [[APPLE, 1]]);
        expect(phase(ann)).toBe('escrowed');
        const give = bus.wire.find(sent => sent.msg.k === 'give')!.msg as Extract<TradeMessage, { k: 'give' }>;

        // Cal knows the id and the hash (a broadcast give would tell him),
        // but only his own secret.
        const calKey = await deriveReplyKey(SECRETS.Cal, id);
        cal.session.sendTrade({ k: 'take', id, h: give.h, rk: calKey }, ann.peerId);
        cal.session.sendTrade({ k: 'void', id, rk: calKey }, ann.peerId);
        await settle();

        expect(phase(ann)).toBe('escrowed');
        expect(ann.ledger.holdings()).toEqual({ [ORAN]: 5 });
        expect(ann.ledger.paid).toEqual([]);

        holdGives = false;
        await wait(INTENT_RESEND_INTERVAL_MS);
        expect(phase(ann)).toBe('done');
        expect(ann.ledger.bagOf()).toEqual({ [APPLE]: 1, [ORAN]: 3 });
        expect(bob.ledger.bagOf()).toEqual({ [APPLE]: 2, [ORAN]: 2 });
        expect(cal.ledger.bagOf()).toEqual({});
    });

    it('cancels a pre-escrow trade when the counterparty leaves', async () => {
        const ann = await boot('Ann', new FakeLedger({ [ORAN]: 5 }));
        const bob = await boot('Bob', new FakeLedger({ [APPLE]: 3 }));
        await party(ann, bob);
        await ann.trade.request(bob.peerId);
        await settle();
        await bob.trade.accept();
        await settle();
        await ann.trade.offer([[ORAN, 2]]);
        await settle();

        await bob.session.leaveParty();
        await settle();

        expect(phase(ann)).toBe('cancelled');
        expect(ann.ledger.rows.size).toBe(0);
        expect(ann.ledger.bagOf()).toEqual({ [ORAN]: 5 });
    });
});
