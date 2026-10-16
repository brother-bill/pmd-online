import { TestBed } from '@angular/core/testing';
import { EnvironmentInjector, createEnvironmentInjector, signal } from '@angular/core';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { DojoSessionService } from './dojo-session.service';
import { SparBettingService } from './spar-betting.service';
import { PartySessionService } from './party-session.service';
import { TownRecordsService } from '../town-records/town-records.service';
import { FakeServerClock } from '../../../../testing/fake-server-clock';
import { emptyDojoRecord } from '../../../shared/lib/economy/dojo-tickets';
import type { PmdDojoRecord } from '../../../shared/lib/economy/dojo-tickets';
import {
    INTENT_RESEND_INTERVAL_MS,
    INTENT_RESEND_MAX_TRIES,
} from '../../../shared/lib/multiplayer/protocol';
import { decodeSparLobby, encodeSparLobby, parseSparAck } from './spar-lobby-link';
import type { SparAck, SparLinkStamp, SparLobbyMessage } from './spar-lobby-link';

/**
 * The Spar lobby over a fake network (audit F5 + doc 39 §2.11).
 *
 * Every client is a real `DojoSessionService` in its own injector, and every
 * message crosses a JSON round trip through the REAL wire codec
 * (`encodeSparLobby` / `decodeSparLobby`), delivered on a zero-delay timer
 * so two sends made "at once" are both on the wire before either lands —
 * which is what a race is. `drop` decides which packets never arrive.
 */

interface Packet {
    from: string;
    to: string;
    kind: 'lobby' | 'ack';
    /** The wire action for a lobby packet (`sparRdy`, `dojoStart`, `sparLobby`). */
    action?: string;
    payload: unknown;
}

class FakeNet {
    readonly clients = new Map<string, FakeSession>();
    /** Everything that was put on the wire, dropped or not. */
    readonly wire: Packet[] = [];
    drop: (packet: Packet) => boolean = () => false;

    post(packet: Packet): void {
        this.wire.push(packet);
        if (this.drop(packet)) return;
        const json = JSON.parse(JSON.stringify(packet.payload)) as unknown;
        setTimeout(() => {
            const target = this.clients.get(packet.to);
            if (!target || !target.connected.has(packet.from)) return;
            if (packet.kind === 'ack') {
                const ack = parseSparAck(json);
                if (ack) target.onSparAck?.(ack, packet.from);
                return;
            }
            const decoded = decodeSparLobby(packet.action as 'sparRdy', json);
            if (decoded) target.onSparLobby?.(decoded.message, decoded.stamp, packet.from);
        }, 0);
    }

    /** Packets of one lobby kind, from → to. */
    sent(kind: SparLobbyMessage['k'], from?: string, to?: string): Packet[] {
        return this.wire.filter(packet => {
            if (packet.kind !== 'lobby') return false;
            if (from && packet.from !== from) return false;
            if (to && packet.to !== to) return false;
            return decodeSparLobby(packet.action as 'sparRdy', packet.payload)?.message.k === kind;
        });
    }
}

class FakeSession {
    readonly connected = new Set<string>();
    onSparLobby?: (message: SparLobbyMessage, stamp: SparLinkStamp | null, from: string) => void;
    onSparAck?: (ack: SparAck, from: string) => void;
    onSparLobbyPeer?: (peerId: string, joined: boolean) => void;

    constructor(
        readonly selfId: string,
        private readonly net: FakeNet,
    ) {}

    isActive = () => true;
    peers = () => [...this.connected].map(peerId => ({ peerId, name: peerId }));

    sendSparLobby(message: SparLobbyMessage, stamp: SparLinkStamp | null, to?: string): void {
        const { action, payload } = encodeSparLobby(message, stamp);
        const targets = to ? [to] : [...this.connected];
        for (const target of targets) {
            this.net.post({ from: this.selfId, to: target, kind: 'lobby', action, payload });
        }
    }

    sendSparAck(ack: SparAck, to: string): void {
        this.net.post({ from: this.selfId, to, kind: 'ack', payload: ack });
    }
}

function fakeRecords(tickets = 2) {
    let record: PmdDojoRecord = { ...emptyDojoRecord(), tickets };
    return {
        get balance() {
            return record.tickets;
        },
        dojo: vi.fn(async () => record),
        spendDojoTickets: vi.fn(async () => {
            if (record.tickets < 1) return { record, spent: false };
            record = { ...record, tickets: record.tickets - 1 };
            return { record, spent: true };
        }),
        refundDojoTickets: vi.fn(async () => {
            record = { ...record, tickets: record.tickets + 1 };
            return record;
        }),
    };
}

function fakeBetting() {
    const pool = signal<{ id: string; host: string; phase: string } | null>(null);
    const active = signal(false);
    return { pool, active, lock: vi.fn((): string | null => 'pool'), cancel: vi.fn() };
}

interface Client {
    id: string;
    injector: EnvironmentInjector;
    dojo: DojoSessionService;
    session: FakeSession;
    records: ReturnType<typeof fakeRecords>;
    betting: ReturnType<typeof fakeBetting>;
}

/** A party: every client connected to every other, each with its own lobby. */
function party(ids: string[]): { net: FakeNet; c: Record<string, Client>; join: (id: string) => Client } {
    const net = new FakeNet();
    const c: Record<string, Client> = {};
    const make = (id: string): Client => {
        const session = new FakeSession(id, net);
        net.clients.set(id, session);
        const records = fakeRecords();
        const betting = fakeBetting();
        const injector = createEnvironmentInjector(
            [
                { provide: PartySessionService, useValue: session },
                { provide: SparBettingService, useValue: betting },
                { provide: TownRecordsService, useValue: records },
                // The real clock arms a rollover timer and a re-sync interval,
                // which the timer-count assertions here would count.
                new FakeServerClock('2026-09-09T16:00:00Z').provider(),
                DojoSessionService,
            ],
            TestBed.inject(EnvironmentInjector),
        );
        clientInjectors.push(injector);
        const dojo = injector.get(DojoSessionService);
        dojo.listen();
        return (c[id] = { id, injector, dojo, session, records, betting });
    };
    for (const id of ids) make(id);
    for (const a of ids) for (const b of ids) if (a !== b) c[a].session.connected.add(b);
    /** Trystero's order: the connection first, presence (our `peers()`) after. */
    const join = (id: string): Client => {
        const joiner = make(id);
        for (const other of Object.keys(c)) {
            if (other === id) continue;
            c[other].session.onSparLobbyPeer?.(id, true);
            joiner.session.onSparLobbyPeer?.(other, true);
            c[other].session.connected.add(id);
            joiner.session.connected.add(other);
        }
        return joiner;
    };
    return { net, c, join };
}

/**
 * Deliver everything in flight (and whatever that provokes). One fake
 * millisecond per hop: a zero-delay timer scheduled DURING a tick is due a
 * millisecond later, so `advanceTimersByTime(0)` would stop after one hop.
 */
async function settle(ms = 0): Promise<void> {
    await vi.advanceTimersByTimeAsync(ms);
    for (let i = 0; i < 8; i++) await vi.advanceTimersByTimeAsync(1);
}

/** Past every resend and the final interval: the outbox has given up. */
const GIVE_UP_MS = INTENT_RESEND_INTERVAL_MS * (INTENT_RESEND_MAX_TRIES + 1);

async function seatAndReady(net: { c: Record<string, Client> }, seated: string[]): Promise<void> {
    for (const id of seated) {
        net.c[id].dojo.takeSeat();
        await settle();
    }
    for (const id of seated) net.c[id].dojo.setSelfReady(true);
    await settle();
    for (const id of seated) await net.c[id].dojo.refreshTickets();
}

/**
 * Every client's injector, destroyed after each test. They hang off TestBed's
 * but are not destroyed with it, so without this a lobby's sweep interval
 * outlived its test and fired inside whatever spec file ran next in the
 * worker (it held the pointer bump on 2026-09-28).
 */
const clientInjectors: EnvironmentInjector[] = [];

beforeEach(() => vi.useFakeTimers());
afterEach(() => {
    for (const injector of clientInjectors.splice(0)) if (!injector.destroyed) injector.destroy();
    vi.useRealTimers();
    TestBed.resetTestingModule();
});

describe('a lobby torn down mid-handshake', () => {
    it('stops its sweep: nothing fires after its injector is destroyed', async () => {
        const { net, c } = party(['a', 'b']);
        await seatAndReady({ c }, ['a', 'b']);
        net.drop = packet => packet.action === 'dojoStart';
        await c['a'].dojo.start(7);
        await settle();
        for (const injector of clientInjectors.splice(0)) injector.destroy();
        await settle(GIVE_UP_MS * 2);
        expect(c['a'].betting.cancel).not.toHaveBeenCalled();
        expect(c['a'].records.refundDojoTickets).not.toHaveBeenCalled();
        expect(c['a'].dojo.abortedStart()).toBeNull();
    });
});

describe('Spar lobby seating is the lobby host’s (audit F5)', () => {
    it('two peers racing for one seat: exactly one holds it on every client, and only it spends', async () => {
        // `a` is the lobby host (lowest id). `b` and `c` both ask for the
        // empty lobby's first seat — the opener's seat — in the same beat.
        const { c } = party(['a', 'b', 'c']);
        expect(c['b'].dojo.takeSeat()).toBe(true);

        expect(c['c'].dojo.takeSeat()).toBe(true);
        // Before the host answers, NEITHER is seated: no client guesses.
        expect(c['b'].dojo.seats()).toEqual([]);
        expect(c['c'].dojo.seatRequestPending()).toBe(true);
        await settle();

        for (const id of ['a', 'b', 'c']) expect(c[id].dojo.seats()).toEqual(['b', 'c']);
        expect(c['c'].dojo.seatRequestPending()).toBe(false);

        c['b'].dojo.setSelfReady(true);
        c['c'].dojo.setSelfReady(true);
        await settle();
        await c['b'].dojo.refreshTickets();
        await c['c'].dojo.refreshTickets();

        expect(c['b'].dojo.blockReason()).toBeNull();
        expect(c['c'].dojo.blockReason()).toBe('opener');
        const [won, lost] = await Promise.all([c['b'].dojo.start(7), c['c'].dojo.start(8)]);
        expect(won).toMatchObject({ seed: 7, seats: ['b', 'c'] });
        expect(lost).toBeNull();
        expect(c['b'].records.spendDojoTickets).toHaveBeenCalledOnce();
        expect(c['c'].records.spendDojoTickets).not.toHaveBeenCalled();
        expect(c['a'].records.spendDojoTickets).not.toHaveBeenCalled();
    });

    it('refuses a take when the lobby is full, and says so to the one refused', async () => {
        const ids = ['a', 'b', 'c', 'd', 'e', 'f', 'g', 'h', 'i'];
        const { c } = party(ids);
        for (const id of ids.slice(0, 7)) {
            c[id].dojo.takeSeat();
            await settle();
        }
        // Eight seats is the most any mode has; two race for the last one.
        c['h'].dojo.takeSeat();
        c['i'].dojo.takeSeat();
        await settle();
        const expected = [...ids.slice(0, 8)];
        for (const id of ids) expect(c[id].dojo.seats()).toEqual(expected);
        expect(c['i'].dojo.isSeated('i')).toBe(false);
        expect(c['i'].dojo.seatRequestPending()).toBe(false);
    });

    it('only ever seats the SENDER — a take is a request about yourself', async () => {
        const { c } = party(['a', 'b', 'c']);
        c['b'].dojo.takeSeat();
        await settle();
        // Standing up un-readies, and the host's list is what everyone shows.
        c['b'].dojo.setSelfReady(true);
        await settle();
        c['b'].dojo.leaveSeat();
        await settle();
        for (const id of ['a', 'b', 'c']) {
            expect(c[id].dojo.seats()).toEqual([]);
            expect(c[id].dojo.isReady('b')).toBe(false);
        }
    });

    it('a departed host hands the list to the next-lowest id, pruned', async () => {
        const { net, c } = party(['a', 'b', 'c']);
        await seatAndReady({ c }, ['a', 'b', 'c']);
        expect(c['c'].dojo.seats()).toEqual(['a', 'b', 'c']);

        for (const id of ['b', 'c']) {
            c[id].session.connected.delete('a');
            c[id].session.onSparLobbyPeer?.('a', false);
        }
        net.clients.delete('a');
        await settle();
        expect(c['b'].dojo.lobbyHost()).toBe('b');
        for (const id of ['b', 'c']) expect(c[id].dojo.seats()).toEqual(['b', 'c']);
        // The new host decides the next request.
        c['c'].dojo.leaveSeat();
        await settle();
        for (const id of ['b', 'c']) expect(c[id].dojo.seats()).toEqual(['b']);
    });

    it('a joiner whose id sorts first adopts the handover instead of wiping the lobby', async () => {
        const { c, join } = party(['m', 'n']);
        await seatAndReady({ c }, ['m', 'n']);
        const joiner = join('a');
        await settle();
        expect(joiner.dojo.lobbyHost()).toBe('a');
        for (const id of ['a', 'm', 'n']) expect(c[id].dojo.seats()).toEqual(['m', 'n']);
        // The joiner is told who is ready, too.
        expect(joiner.dojo.isReady('m')).toBe(true);
        expect(joiner.dojo.isReady('n')).toBe(true);
    });
});

describe('Spar lobby delivery (doc 39 §2.11) — a transport that drops the first send', () => {
    it('a dropped sparRdy is resent, so Start does not grey out forever', async () => {
        const { net, c } = party(['a', 'b']);
        c['a'].dojo.takeSeat();
        c['b'].dojo.takeSeat();
        await settle();
        await c['a'].dojo.refreshTickets();
        let dropped = 0;
        net.drop = packet =>
            packet.from === 'b' && packet.action === 'sparRdy' && dropped++ === 0;
        c['b'].dojo.setSelfReady(true);
        c['a'].dojo.setSelfReady(true);
        await settle();
        expect(dropped).toBe(1);
        expect(c['a'].dojo.isReady('b')).toBe(false);
        expect(c['a'].dojo.blockReason()).toBe('not-ready');

        await settle(INTENT_RESEND_INTERVAL_MS);
        expect(c['a'].dojo.isReady('b')).toBe(true);
        expect(c['a'].dojo.blockReason()).toBeNull();
        // Retired by the ack: no further resends.
        const sends = net.sent('rdy', 'b', 'a').length;
        await settle(INTENT_RESEND_INTERVAL_MS * 3);
        expect(net.sent('rdy', 'b', 'a')).toHaveLength(sends);
    });

    it('a resent ready never lands after the unready that followed it', async () => {
        const { net, c } = party(['a', 'b']);
        c['b'].dojo.takeSeat();
        await settle();
        let dropped = 0;
        net.drop = packet => packet.action === 'sparRdy' && dropped++ === 0;
        c['b'].dojo.setSelfReady(true);
        c['b'].dojo.setSelfReady(false);
        await settle(INTENT_RESEND_INTERVAL_MS * 2);
        expect(c['a'].dojo.isReady('b')).toBe(false);
    });

    it('a dropped seat request is resent and granted', async () => {
        const { net, c } = party(['a', 'b']);
        let dropped = 0;
        net.drop = packet => packet.from === 'b' && packet.action === 'sparLobby' && dropped++ === 0;
        c['b'].dojo.takeSeat();
        await settle();
        expect(c['a'].dojo.seats()).toEqual([]);
        await settle(INTENT_RESEND_INTERVAL_MS);
        for (const id of ['a', 'b']) expect(c[id].dojo.seats()).toEqual(['b']);
    });

    it('a dropped dojoStart is resent: the seat still gets its match, nobody aborts', async () => {
        const { net, c } = party(['a', 'b']);
        await seatAndReady({ c }, ['a', 'b']);
        let dropped = 0;
        net.drop = packet => packet.action === 'dojoStart' && dropped++ === 0;
        const payload = await c['a'].dojo.start(42);
        await settle();
        expect(payload).not.toBeNull();
        expect(c['b'].dojo.pendingStart()).toBeNull();

        await settle(INTENT_RESEND_INTERVAL_MS);
        expect(c['b'].dojo.pendingStart()).toMatchObject({ seed: 42, seats: ['a', 'b'] });
        await settle(GIVE_UP_MS);
        expect(c['a'].dojo.abortedStart()).toBeNull();
        expect(c['a'].records.refundDojoTickets).not.toHaveBeenCalled();
        expect(c['a'].records.balance).toBe(1);
    });

    it('a start no seat ever acks aborts: ticket back, pool voided, no result, seats intact', async () => {
        const { net, c } = party(['a', 'b', 'c']);
        await seatAndReady({ c }, ['a', 'b']);
        c['a'].betting.pool.set({ id: 'pool', host: 'a', phase: 'open' });
        c['a'].betting.active.set(true);
        // `b` never hears the start; the spectator `c` does.
        net.drop = packet => packet.action === 'dojoStart' && packet.to === 'b';
        const payload = await c['a'].dojo.start(99);
        expect(payload).toMatchObject({ seed: 99, bettingPoolId: 'pool' });
        expect(c['a'].records.balance).toBe(1);
        await settle();
        expect(c['c'].dojo.pendingStart()).toMatchObject({ seed: 99 });
        c['c'].dojo.consumePendingStart();

        await settle(GIVE_UP_MS);

        expect(net.sent('start', 'a', 'b')).toHaveLength(INTENT_RESEND_MAX_TRIES);
        expect(c['a'].records.refundDojoTickets).toHaveBeenCalledOnce();
        expect(c['a'].records.balance).toBe(2);
        expect(c['a'].betting.cancel).toHaveBeenCalledOnce();
        expect(c['a'].dojo.abortedStart()).toEqual({ seed: 99 });
        expect(c['a'].dojo.pendingStart()).toBeNull();
        // The spectator that DID build the arena is told to stand down…
        expect(c['c'].dojo.abortedStart()).toEqual({ seed: 99 });
        // …and the seat that never got the start sees nothing unusual at all.
        expect(c['b'].dojo.abortedStart()).toBeNull();
        expect(c['b'].dojo.pendingStart()).toBeNull();
        for (const id of ['a', 'b', 'c']) expect(c[id].dojo.seats()).toEqual(['a', 'b']);

        // The give-up left a hole in the a→b link; the next epoch is clean,
        // so the lobby keeps talking to `b` afterwards.
        expect(c['b'].dojo.isReady('a')).toBe(true);
        c['a'].dojo.setSelfReady(false);
        await settle();
        expect(c['b'].dojo.isReady('a')).toBe(false);
    });

    it('a seat that leaves before its start lands aborts the match the same way', async () => {
        const { net, c } = party(['a', 'b']);
        await seatAndReady({ c }, ['a', 'b']);
        net.drop = packet => packet.action === 'dojoStart';
        await c['a'].dojo.start(5);
        c['a'].session.connected.delete('b');
        c['a'].session.onSparLobbyPeer?.('b', false);
        await settle();
        expect(c['a'].dojo.abortedStart()).toEqual({ seed: 5 });
        expect(c['a'].records.refundDojoTickets).toHaveBeenCalledOnce();
    });

    it('one start at a time: a second press while the first is unacked spends nothing', async () => {
        const { net, c } = party(['a', 'b']);
        await seatAndReady({ c }, ['a', 'b']);
        net.drop = packet => packet.action === 'dojoStart';
        await c['a'].dojo.start(1);
        c['a'].dojo.consumePendingStart();
        c['a'].dojo.setSelfReady(true);
        c['b'].dojo.setSelfReady(true);
        await settle();
        // Nothing else stands in the way — only the unacked first start.
        expect(c['a'].dojo.blockReason()).toBeNull();
        expect(await c['a'].dojo.start(2)).toBeNull();
        expect(c['a'].records.spendDojoTickets).toHaveBeenCalledOnce();
    });
});

describe('a spent ticket always comes back (doc 62 §10.6 lane 0)', () => {
    it('a betting lock that fails after the spend refunds exactly once and sends nothing', async () => {
        const { net, c } = party(['a', 'b']);
        await seatAndReady({ c }, ['a', 'b']);
        c['a'].betting.pool.set({ id: 'pool', host: 'a', phase: 'open' });
        c['a'].betting.active.set(true);
        c['a'].betting.lock.mockReturnValueOnce(null);

        expect(await c['a'].dojo.start(11)).toBeNull();
        await settle(GIVE_UP_MS);

        expect(c['a'].records.spendDojoTickets).toHaveBeenCalledOnce();
        expect(c['a'].records.refundDojoTickets).toHaveBeenCalledOnce();
        expect(c['a'].records.balance).toBe(2);
        expect(c['a'].dojo.ticketsLeft()).toBe(2);
        expect(net.sent('start')).toEqual([]);
        expect(net.sent('abort')).toEqual([]);
        // No pool was locked, so there is none to void; nothing was built either.
        expect(c['a'].betting.cancel).not.toHaveBeenCalled();
        expect(c['a'].dojo.abortedStart()).toBeNull();
        expect(c['a'].dojo.pendingStart()).toBeNull();
    });

    it('leaving the party with a start in flight refunds it, voids its pool and tells nobody', async () => {
        const { net, c } = party(['a', 'b']);
        await seatAndReady({ c }, ['a', 'b']);
        c['a'].betting.pool.set({ id: 'pool', host: 'a', phase: 'open' });
        c['a'].betting.active.set(true);
        net.drop = packet => packet.action === 'dojoStart';
        expect(await c['a'].dojo.start(5)).not.toBeNull();
        expect(c['a'].records.balance).toBe(1);

        c['a'].session.onSparLobbyPeer?.('a', false);
        await settle(GIVE_UP_MS);

        expect(c['a'].records.refundDojoTickets).toHaveBeenCalledOnce();
        expect(c['a'].records.balance).toBe(2);
        expect(c['a'].dojo.ticketsLeft()).toBe(2);
        expect(c['a'].betting.cancel).toHaveBeenCalledOnce();
        expect(c['a'].dojo.abortedStart()).toEqual({ seed: 5 });
        expect(c['a'].dojo.pendingStart()).toBeNull();
        expect(net.sent('abort')).toEqual([]);
        expect(vi.getTimerCount()).toBe(0);
    });

    it('leaving while the spend is still awaiting refunds once it resolves, and sends nothing', async () => {
        const { net, c } = party(['a', 'b']);
        await seatAndReady({ c }, ['a', 'b']);
        const spend = c['a'].records.spendDojoTickets.getMockImplementation()!;
        let release!: () => void;
        const gate = new Promise<void>(resolve => (release = resolve));
        c['a'].records.spendDojoTickets.mockImplementationOnce(async () => {
            await gate;
            return spend();
        });

        const started = c['a'].dojo.start(6);
        c['a'].session.onSparLobbyPeer?.('a', false);
        await settle();
        expect(c['a'].records.refundDojoTickets).not.toHaveBeenCalled();

        release();
        expect(await started).toBeNull();
        await settle(GIVE_UP_MS);

        expect(c['a'].records.spendDojoTickets).toHaveBeenCalledOnce();
        expect(c['a'].records.refundDojoTickets).toHaveBeenCalledOnce();
        expect(c['a'].records.balance).toBe(2);
        expect(c['a'].dojo.ticketsLeft()).toBe(2);
        expect(net.sent('start')).toEqual([]);
        expect(net.sent('abort')).toEqual([]);
        expect(c['a'].dojo.abortedStart()).toBeNull();
        expect(c['a'].dojo.pendingStart()).toBeNull();
    });

    it('an unacked abort refunds exactly once, even when we leave the party afterwards', async () => {
        const { net, c } = party(['a', 'b']);
        await seatAndReady({ c }, ['a', 'b']);
        net.drop = packet => packet.action === 'dojoStart';
        expect(await c['a'].dojo.start(8)).not.toBeNull();
        await settle(GIVE_UP_MS);
        expect(c['a'].dojo.abortedStart()).toEqual({ seed: 8 });
        expect(c['a'].records.refundDojoTickets).toHaveBeenCalledOnce();

        c['a'].session.onSparLobbyPeer?.('a', false);
        await settle(GIVE_UP_MS);

        expect(c['a'].records.refundDojoTickets).toHaveBeenCalledOnce();
        expect(c['a'].records.balance).toBe(2);
    });
});

describe('Spar lobby — an older peer in the same session', () => {
    it('applies an unsequenced ready or start, never acks it, and never waits on it', async () => {
        const { net, c } = party(['a', 'b']);
        c['a'].dojo.takeSeat();
        await settle();
        // `b` runs an older build: its messages carry no stamp.
        c['a'].session.onSparLobby?.(
            decodeSparLobby('sparLobby', { k: 'seat', take: 1 })!.message,
            null,
            'b',
        );
        c['a'].session.onSparLobby?.(decodeSparLobby('sparRdy', { ready: 1 })!.message, null, 'b');
        await settle();
        expect(c['a'].dojo.seats()).toEqual(['a', 'b']);
        expect(c['a'].dojo.isReady('b')).toBe(true);
        expect(net.wire.filter(packet => packet.kind === 'ack' && packet.from === 'a')).toEqual([]);

        // A start to that seat goes unsequenced and is not awaited: the old
        // build cannot ack, and that must not abort every match it joins.
        net.drop = packet => packet.to === 'b';
        c['a'].dojo.setSelfReady(true);
        await c['a'].dojo.refreshTickets();
        expect(await c['a'].dojo.start(3)).not.toBeNull();
        await settle(GIVE_UP_MS);
        expect(c['a'].dojo.abortedStart()).toBeNull();
        expect(net.sent('start', 'a', 'b')).toHaveLength(1);
    });

    it('decodes an old dojoStart payload (no seq) without crashing', () => {
        const legacy = { seed: 12, ruleset: {}, seats: ['a', 'b'] };
        expect(decodeSparLobby('dojoStart', legacy)).toEqual({
            message: { k: 'start', start: legacy },
            stamp: null,
        });
        expect(decodeSparLobby('sparRdy', { ready: 0 })).toEqual({
            message: { k: 'rdy', ready: false },
            stamp: null,
        });
        expect(decodeSparLobby('sparLobby', null)).toBeNull();
        expect(decodeSparLobby('sparLobby', { k: 'seats', seats: [1, 2] })).toBeNull();
        expect(parseSparAck({ ep: 1 })).toBeNull();
    });
});

describe('betting freezes the spar lobby', () => {
    it('locks seats and rules and permits only the pool host to start once', async () => {
        const { c } = party(['host', 'peer', 'spectator']);
        await seatAndReady({ c }, ['host', 'peer']);
        const s = c['host'];
        const rules = s.dojo.ruleset();
        s.betting.pool.set({ id: 'pool', host: 'host', phase: 'open' });
        s.betting.active.set(true);
        s.dojo.leaveSeat();
        s.dojo.setRuleset({ mode: 'ffa' });
        expect(c['spectator'].dojo.takeSeat()).toBe(true);
        await settle();
        // The host refuses while its pool is open, whatever the asker thinks.
        expect(s.dojo.seats()).toEqual(['host', 'peer']);
        expect(s.dojo.ruleset()).toEqual(rules);
        const [first, duplicate] = await Promise.all([s.dojo.start(123), s.dojo.start(456)]);
        expect(first).toMatchObject({ seed: 123, bettingPoolId: 'pool', seats: ['host', 'peer'] });
        expect(duplicate).toBeNull();
        expect(s.betting.lock).toHaveBeenCalledOnce();
        expect(s.records.spendDojoTickets).toHaveBeenCalledTimes(1);
        s.betting.pool.set({ id: 'pool', host: 'peer', phase: 'open' });
        expect(await s.dojo.start(789)).toBeNull();
    });

    it('refuses foreign starts while a pool is active and preserves the accepted pool identity', () => {
        const { c } = party(['host', 'peer']);
        const s = c['host'];
        s.betting.pool.set({ id: 'pool', host: 'peer', phase: 'running' });
        s.betting.active.set(true);
        const payload = {
            seed: 12,
            ruleset: s.dojo.ruleset(),
            seats: ['host', 'peer'],
            bettingPoolId: 'pool',
        };
        const receive = (start: typeof payload, from: string) =>
            s.session.onSparLobby!({ k: 'start', start }, null, from);
        receive(payload, 'impostor');
        expect(s.dojo.pendingStart()).toBeNull();
        receive({ ...payload, bettingPoolId: 'old' }, 'peer');
        expect(s.dojo.pendingStart()).toBeNull();
        receive(payload, 'peer');
        expect(s.dojo.consumePendingStart()).toEqual(payload);
    });
});

describe('a destroyed lobby lets go of its timer', () => {
    it('clears the sweep on destroy, and nothing it still holds can fire or re-arm it', async () => {
        const { net, c } = party(['a', 'b']);
        await seatAndReady({ c }, ['a', 'b']);
        c['a'].betting.pool.set({ id: 'pool', host: 'a', phase: 'open' });
        c['a'].betting.active.set(true);
        // `b` never acks: the start stays in flight and the sweep stays armed.
        net.drop = packet => packet.action === 'dojoStart';
        expect(await c['a'].dojo.start(77)).not.toBeNull();
        const before = vi.getTimerCount();
        const { dojo, session, injector } = c['a'];

        injector.destroy();
        expect(vi.getTimerCount()).toBe(before - 1);
        expect(session.onSparLobby).toBeUndefined();
        expect(session.onSparAck).toBeUndefined();
        expect(session.onSparLobbyPeer).toBeUndefined();

        // Past the give-up: an armed timer would have aborted and refunded.
        await settle(GIVE_UP_MS);
        dojo.sweep(Date.now() + GIVE_UP_MS);
        const sent = net.wire.length;
        dojo.setSelfReady(false);
        expect(net.wire).toHaveLength(sent);
        expect(vi.getTimerCount()).toBe(0);
        expect(c['a'].betting.cancel).not.toHaveBeenCalled();
        expect(c['a'].records.refundDojoTickets).not.toHaveBeenCalled();
        expect(dojo.abortedStart()).toBeNull();
    });

    it('stops sweeping when we leave the party', async () => {
        const { net, c } = party(['a', 'b']);
        net.drop = () => true;
        c['a'].dojo.setSelfReady(true);
        expect(vi.getTimerCount()).toBeGreaterThan(0);
        c['a'].session.onSparLobbyPeer?.('a', false);
        expect(vi.getTimerCount()).toBe(0);
    });
});
