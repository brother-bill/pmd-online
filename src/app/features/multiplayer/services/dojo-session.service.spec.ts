import { TestBed } from '@angular/core/testing';
import { EnvironmentInjector, createEnvironmentInjector, signal } from '@angular/core';
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { DojoSessionService } from './dojo-session.service';
import { SparBettingService } from './spar-betting.service';
import { PartySessionService } from './party-session.service';
import { TownRecordsService } from '../../../core/services/town-ledger/town-records.service';
import { RegistryService } from '../../../core/services/registry/registry.service';
import { SaveService } from '../../../core/services/save/save.service';
import {
    SealAccount,
    realTurn,
    sealLeader,
    sealServer,
    trackSubtleCrypto,
} from '../../../../testing/dojo-seal.fixture';
import type { SealServer } from '../../../../testing/dojo-seal.fixture';
import { FakeAccountRestriction } from '../../../../testing/fake-account-restriction';
import { FakeServerClock } from '../../../../testing/fake-server-clock';
import { emptyDojoRecord } from '../../../shared/lib/records/dojo-tickets';
import type { PmdDojoRecord } from '../../../shared/lib/records/dojo-tickets';
import {
    INTENT_RESEND_INTERVAL_MS,
    INTENT_RESEND_MAX_TRIES,
} from '../lib/protocol';
import { decodeSparLobby, encodeSparLobby, parseSparAck } from './spar-lobby-link';
import type { SparAck, SparLinkStamp, SparLobbyMessage } from './spar-lobby-link';
import { declDigest, mintSparNonce } from '../lib/dojo-seal';
import type { SparSeal } from '../lib/dojo-seal';
import type { DojoStartPayload } from '../lib/protocol';

/**
 * The Spar lobby over a fake network (audit F5 + doc 39 §2.11).
 *
 * Every client is a real `DojoSessionService` in its own injector, and every
 * message crosses a JSON round trip through the REAL wire codec
 * (`encodeSparLobby` / `decodeSparLobby`), delivered on a zero-delay timer
 * so two sends made "at once" are both on the wire before either lands —
 * which is what a race is. `drop` decides which packets never arrive.
 *
 * Every client also SEALS for real (doc 62 §10.5): its own device key, a
 * save leader, and an attestation signed by one ephemeral server key, so a
 * seat is eligible only when the lobby's own checks say so. A peer listed in
 * `net.legacy` is an older build: its presence carries no `dsv`.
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
    /** Peers whose presence lacks `dsv` (an older build), as every client sees them. */
    readonly legacy = new Set<string>();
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

/** A Set whose changes a signal can see, so `peers()` behaves like the real computed. */
class ReactiveSet extends Set<string> {
    readonly rev = signal(0);
    override add(value: string): this {
        super.add(value);
        this.rev?.update(n => n + 1);
        return this;
    }
    override delete(value: string): boolean {
        const had = super.delete(value);
        this.rev.update(n => n + 1);
        return had;
    }
}

class FakeSession {
    readonly connected = new ReactiveSet();
    epoch = 1;
    /** Our own presence: the fighter as teammates see it. */
    readonly localPresence = signal({ species: 'pikachu', shiny: 0, level: 12, mvs: '' });
    onSparLobby?: (message: SparLobbyMessage, stamp: SparLinkStamp | null, from: string) => void;
    onSparAck?: (ack: SparAck, from: string) => void;
    onSparLobbyPeer?: (peerId: string, joined: boolean) => void;

    constructor(
        readonly selfId: string,
        private readonly net: FakeNet,
    ) {}

    isActive = () => true;
    peers = () => {
        this.connected.rev();
        return [...this.connected].map(peerId => ({
            peerId,
            name: peerId,
            ...(!this.net.legacy.has(peerId) && { dsv: 1 }),
        }));
    };
    connectionEpoch = () => this.epoch;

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
    /** The player's save leader and signed roster. */
    account: SealAccount;
    restriction: FakeAccountRestriction;
}

/** The registry's stand-in key, made once for the file (`RegistryService.attestationPublicKey`). */
let SERVER: SealServer;
let CRYPTO: ReturnType<typeof trackSubtleCrypto>;
beforeAll(async () => {
    SERVER = await sealServer();
    CRYPTO = trackSubtleCrypto();
});
afterAll(() => CRYPTO.restore());

/** A party: every client connected to every other, each with its own lobby. */
function party(ids: string[]): { net: FakeNet; c: Record<string, Client>; join: (id: string) => Client } {
    const net = new FakeNet();
    const c: Record<string, Client> = {};
    const make = (id: string): Client => {
        const session = new FakeSession(id, net);
        net.clients.set(id, session);
        const records = fakeRecords();
        const betting = fakeBetting();
        const account = new SealAccount(SERVER, Object.keys(c).length + 1, sealLeader(`${id}-leader`));
        const restriction = new FakeAccountRestriction();
        const injector = createEnvironmentInjector(
            [
                restriction.provider(),
                { provide: PartySessionService, useValue: session },
                { provide: SparBettingService, useValue: betting },
                { provide: TownRecordsService, useValue: records },
                {
                    provide: RegistryService,
                    useValue: {
                        sealMaterial: account.sealMaterial,
                        attestationPayload: account.attestationPayload,
                        attestationPublicKey: () => SERVER.publicKey,
                    },
                },
                { provide: SaveService, useValue: { getLeader: account.getLeader } },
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
        return (c[id] = { id, injector, dojo, session, records, betting, account, restriction });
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
 *
 * Seals add real WebCrypto, which lands on the real event loop: each hop
 * also waits until no crypto operation is in flight, and the walk only ends
 * after eight hops that started none. It counts operations, never time.
 */
async function settle(ms = 0): Promise<void> {
    await vi.advanceTimersByTimeAsync(ms);
    for (let hop = 0, quiet = 0; quiet < 8 && hop < 500; hop++) {
        const started = CRYPTO.started();
        await vi.advanceTimersByTimeAsync(1);
        while (CRYPTO.inFlight() > 0) {
            await realTurn();
            await vi.advanceTimersByTimeAsync(0);
        }
        quiet = CRYPTO.started() === started ? quiet + 1 : 0;
    }
}

/**
 * Hold the client's next spend open: `reached` resolves once `start()` has
 * passed its seal checks and called it, and the spend completes on `release`.
 */
function holdSpend(client: Client): { reached: Promise<void>; release: () => void } {
    const spend = client.records.spendDojoTickets.getMockImplementation()!;
    let release!: () => void;
    let arrive!: () => void;
    const gate = new Promise<void>(resolve => (release = resolve));
    const reached = new Promise<void>(resolve => (arrive = resolve));
    client.records.spendDojoTickets.mockImplementationOnce(async () => {
        arrive();
        await gate;
        return spend();
    });
    return { reached, release };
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

/** The fake wall clock every attestation's `issuedAt`/`expiresAt` is judged against. */
const NOW = Date.parse('2026-10-16T12:00:00Z');

beforeEach(() => vi.useFakeTimers({ now: NOW }));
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

describe('a restricted account at Spar (doc 100 §4.4)', () => {
    it('takes no seat: nothing is asked of the host', async () => {
        const { c } = party(['a', 'b']);
        c['b'].restriction.on.set(true);
        expect(c['b'].dojo.takeSeat()).toBe(false);
        await settle();
        expect(c['b'].dojo.seatRequestPending()).toBe(false);
        expect(c['a'].dojo.seats()).toEqual([]);
        // The other player's seat is theirs as ever.
        expect(c['a'].dojo.takeSeat()).toBe(true);
    });

    it('cannot press Ready in a seat it took before, and can stand up', async () => {
        const { c } = party(['a', 'b']);
        c['a'].dojo.takeSeat();
        await settle();
        c['b'].dojo.takeSeat();
        await settle();
        c['b'].restriction.on.set(true);
        c['b'].dojo.setSelfReady(true);
        await settle();
        expect(c['b'].dojo.isReady('b')).toBe(false);
        c['b'].dojo.leaveSeat();
        await settle();
        expect(c['a'].dojo.seats()).toEqual(['a']);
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
        const { net, c, join } = party(['m', 'n']);
        await seatAndReady({ c }, ['m', 'n']);
        const joiner = join('a');
        await settle();
        expect(joiner.dojo.lobbyHost()).toBe('a');
        for (const id of ['a', 'm', 'n']) expect(c[id].dojo.seats()).toEqual(['m', 'n']);
        // The joiner is told who is ready…
        expect(net.sent('rdy', 'm', 'a').length).toBeGreaterThan(0);
        // …but as the new host it republishes under its OWN nonce (doc 62
        // §10.2b), which voids every seal: both seats re-seal over it, and
        // ready, which means "ready under this seal", has to be said again.
        for (const id of ['a', 'm', 'n']) {
            expect(c[id].dojo.seatAttested('m')).toBe(true);
            expect(c[id].dojo.seatAttested('n')).toBe(true);
            expect(c[id].dojo.isReady('m')).toBe(false);
        }
        c['m'].dojo.setSelfReady(true);
        c['n'].dojo.setSelfReady(true);
        await settle();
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
        expect(c['a'].dojo.abortedStart()).toEqual({ seed: 99, why: 'unacked' });
        expect(c['a'].dojo.pendingStart()).toBeNull();
        // The spectator that DID build the arena is told to stand down…
        expect(c['c'].dojo.abortedStart()).toEqual({ seed: 99, why: 'unacked' });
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
        expect(c['a'].dojo.abortedStart()).toEqual({ seed: 5, why: 'unacked' });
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
        expect(c['a'].dojo.abortedStart()).toEqual({ seed: 5, why: 'unacked' });
        expect(c['a'].dojo.pendingStart()).toBeNull();
        expect(net.sent('abort')).toEqual([]);
        // The one timer left is `b`'s seal expiry: `a`'s sweep and its own
        // expiry went with the party (its book is cleared on leaving).
        expect(vi.getTimerCount()).toBe(1);
    });

    it('leaving while the spend is still awaiting refunds once it resolves, and sends nothing', async () => {
        const { net, c } = party(['a', 'b']);
        await seatAndReady({ c }, ['a', 'b']);
        const { reached, release } = holdSpend(c['a']);

        const started = c['a'].dojo.start(6);
        // Past the seal checks and into the spend: only now is a ticket at stake.
        await reached;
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
        expect(c['a'].dojo.abortedStart()).toEqual({ seed: 8, why: 'unacked' });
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

    it('refuses foreign starts while a pool is active and preserves the accepted pool identity', async () => {
        const { net, c } = party(['host', 'peer']);
        await seatAndReady({ c }, ['host', 'peer']);
        const s = c['host'];
        s.betting.pool.set({ id: 'pool', host: 'peer', phase: 'running' });
        s.betting.active.set(true);
        const payload = {
            seed: 12,
            ruleset: s.dojo.ruleset(),
            seats: ['host', 'peer'],
            bettingPoolId: 'pool',
            ...(await startSeals(net, ['host', 'peer'])),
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
        // Its sweep and its seal-expiry timer.
        expect(vi.getTimerCount()).toBe(before - 2);
        expect(session.onSparLobby).toBeUndefined();
        expect(session.onSparAck).toBeUndefined();
        expect(session.onSparLobbyPeer).toBeUndefined();

        // Past the give-up: an armed timer would have aborted and refunded.
        await settle(GIVE_UP_MS);
        dojo.sweep(Date.now() + GIVE_UP_MS);
        const sent = net.wire.length;
        dojo.setSelfReady(false);
        expect(net.wire).toHaveLength(sent);
        // Only `b`'s seal-expiry timer is left; nothing of `a`'s.
        expect(vi.getTimerCount()).toBe(1);
        expect(c['a'].betting.cancel).not.toHaveBeenCalled();
        expect(c['a'].records.refundDojoTickets).not.toHaveBeenCalled();
        expect(dojo.abortedStart()).toBeNull();
    });

    it('stops sweeping when we leave the party', async () => {
        const { net, c } = party(['a', 'b']);
        // Let the lobby's effects run first: their first flush is scheduled on a timer.
        await settle();
        net.drop = () => true;
        c['a'].dojo.setSelfReady(true);
        expect(vi.getTimerCount()).toBeGreaterThan(0);
        c['a'].session.onSparLobbyPeer?.('a', false);
        expect(vi.getTimerCount()).toBe(0);
    });
});

/** Every `seal` statement put on the wire from → to, decoded, oldest first (resends included). */
function sealsSent(net: FakeNet, from: string, to: string): (SparSeal | null)[] {
    return net.sent('seal', from, to).map(packet => {
        const message = decodeSparLobby('sparLobby', packet.payload)!.message;
        return message.k === 'seal' ? message.seal : null;
    });
}

/** The nonces a host's `seats` lists carried, oldest first. */
function noncesSent(net: FakeNet, from: string): (string | undefined)[] {
    return net.sent('seats', from).map(packet => {
        const message = decodeSparLobby('sparLobby', packet.payload)!.message;
        return message.k === 'seats' ? message.n : undefined;
    });
}

describe('the Dojo seat seal (doc 62 §10.5)', () => {
    it('every seat seals and verifies on every client; ready waits for all of them', async () => {
        const { net, c } = party(['a', 'b']);
        // `b` is signed out: it has nothing to seal with.
        c['b'].account.refusal = 'signed-out';
        c['a'].dojo.takeSeat();
        c['b'].dojo.takeSeat();
        await settle();
        await c['a'].dojo.refreshTickets();

        expect(c['a'].dojo.seatAttested('a')).toBe(true);
        expect(c['b'].dojo.seatAttested('a')).toBe(true);
        expect(c['a'].dojo.seatAttested('b')).toBe(false);
        // The seat that cannot seal says why, in its own words…
        expect(c['b'].dojo.blockReason()).toBe('seal-unavailable');
        // …and every other seat sees Chansey's ledger line.
        expect(c['a'].dojo.blockReason()).toBe('unattested');
        // Ready is refused while any seat is unsealed, so nothing goes out.
        const readies = net.sent('rdy').length;
        c['a'].dojo.setSelfReady(true);
        await settle();
        expect(c['a'].dojo.isReady('a')).toBe(false);
        expect(net.sent('rdy')).toHaveLength(readies);
        // Nothing was ever withdrawn by `b`: it never stood behind a seal.
        expect(sealsSent(net, 'b', 'a')).toEqual([]);

        // Signed in again: pressing ready retries the seal.
        c['b'].account.refusal = null;
        c['b'].dojo.setSelfReady(true);
        await settle();
        for (const id of ['a', 'b']) {
            expect(c[id].dojo.seatAttested('a')).toBe(true);
            expect(c[id].dojo.seatAttested('b')).toBe(true);
        }
        expect(c['a'].dojo.blockReason()).toBe('not-ready');
        c['a'].dojo.setSelfReady(true);
        c['b'].dojo.setSelfReady(true);
        await settle();
        expect(c['a'].dojo.blockReason()).toBeNull();
    });

    it('a seat change mints a new nonce that voids every seal; seats re-seal and must re-ready', async () => {
        const { net, c } = party(['a', 'b', 'c']);
        await seatAndReady({ c }, ['a', 'b']);
        expect(c['a'].dojo.blockReason()).toBeNull();
        const before = noncesSent(net, 'a').at(-1);

        c['c'].dojo.takeSeat();
        await settle();
        const after = noncesSent(net, 'a').at(-1);
        expect(after).toBeDefined();
        expect(after).not.toBe(before);
        for (const id of ['a', 'b', 'c']) {
            for (const seat of ['a', 'b', 'c']) expect(c[id].dojo.seatAttested(seat)).toBe(true);
            // Ready meant "ready under the old seals".
            expect(c[id].dojo.isReady('a')).toBe(false);
            expect(c[id].dojo.isReady('b')).toBe(false);
        }
        // Every re-seal is over the new nonce.
        for (const seat of ['a', 'b', 'c']) {
            for (const to of ['a', 'b', 'c'].filter(id => id !== seat)) {
                expect(sealsSent(net, seat, to).at(-1)?.n).toBe(after);
            }
        }
    });

    it('a refused seat request re-sends the CURRENT nonce, so no seal is voided', async () => {
        const { net, c } = party(['a', 'b', 'c']);
        await seatAndReady({ c }, ['a', 'b']);
        const current = noncesSent(net, 'a').at(-1);
        // The host's pool is open: it refuses the take, and answers with its list.
        c['a'].betting.active.set(true);
        c['c'].dojo.takeSeat();
        await settle();
        const refusal = net.sent('seats', 'a', 'c').at(-1)!;
        expect((decodeSparLobby('sparLobby', refusal.payload)!.message as { n?: string }).n).toBe(current);
        for (const id of ['a', 'b', 'c']) {
            expect(c[id].dojo.seatAttested('a')).toBe(true);
            expect(c[id].dojo.seatAttested('b')).toBe(true);
        }
        expect(c['a'].dojo.isReady('b')).toBe(true);
    });

    it('a departed seat takes its seal with it; a departed spectator voids nothing', async () => {
        const { net, c } = party(['a', 'b', 'c', 'd']);
        await seatAndReady({ c }, ['a', 'b', 'c']);
        const leave = (gone: string) => {
            for (const id of Object.keys(c).filter(id => id !== gone)) {
                c[id].session.connected.delete(gone);
                c[id].session.onSparLobbyPeer?.(gone, false);
            }
            net.clients.delete(gone);
        };

        leave('d');
        await settle();
        expect(c['a'].dojo.isReady('b')).toBe(true);
        expect(c['a'].dojo.seatAttested('c')).toBe(true);

        leave('c');
        await settle();
        for (const id of ['a', 'b']) {
            expect(c[id].dojo.seats()).toEqual(['a', 'b']);
            expect(c[id].dojo.seatAttested('c')).toBe(false);
            expect(c[id].dojo.seatAttested('a')).toBe(true);
            expect(c[id].dojo.seatAttested('b')).toBe(true);
        }
        // The pruned list is a new list: a new nonce, so ready is said again.
        expect(c['a'].dojo.blockReason()).toBe('not-ready');
    });

    it('standing up withdraws our seal with seal: null', async () => {
        const { net, c } = party(['a', 'b', 'c']);
        await seatAndReady({ c }, ['a', 'b', 'c']);
        c['c'].dojo.leaveSeat();
        await settle();
        expect(sealsSent(net, 'c', 'a').at(-1)).toBeNull();
        expect(sealsSent(net, 'c', 'b').at(-1)).toBeNull();
        expect(c['a'].dojo.seats()).toEqual(['a', 'b']);
        expect(c['a'].dojo.seatAttested('c')).toBe(false);
    });

    it('a leader swap re-seals for the new fighter, or refuses an unregistered one', async () => {
        const { net, c } = party(['a', 'b']);
        await seatAndReady({ c }, ['a', 'b']);
        const a = c['a'];

        // A registered, synced Pokémon made leader: the seal follows it.
        a.account.leader = sealLeader('a-eevee', { species: 'eevee', dexNo: 133 });
        a.account.sync();
        a.session.localPresence.set({ species: 'eevee', shiny: 0, level: 12, mvs: '' });
        await settle();
        expect(sealsSent(net, 'a', 'b').at(-1)?.decl.pokemonId).toBe('a-eevee');
        expect(c['b'].dojo.seatAttested('a')).toBe(true);
        // A new seal is a new statement: ready is said again under it.
        expect(c['b'].dojo.isReady('a')).toBe(false);

        // An unregistered one: no row, so Chansey's line, and the old seal is withdrawn.
        a.account.leader = sealLeader('a-wild', { species: 'oddish', dexNo: 43, registered: false });
        a.session.localPresence.set({ species: 'oddish', shiny: 0, level: 12, mvs: '' });
        await settle();
        expect(sealsSent(net, 'a', 'b').at(-1)).toBeNull();
        expect(c['b'].dojo.seatAttested('a')).toBe(false);
        expect(a.dojo.blockReason()).toBe('unattested');
        expect(c['b'].dojo.blockReason()).toBe('unattested');
    });

    it('an evolution since the last sync is a self-refusal (unsynced) until the Guild sees it again', async () => {
        const { net, c } = party(['a', 'b']);
        await seatAndReady({ c }, ['a', 'b']);
        const a = c['a'];
        a.account.leader = { ...a.account.leader, species: 'raichu', dexNo: 26 };
        a.session.localPresence.set({ species: 'raichu', shiny: 0, level: 12, mvs: '' });
        await settle();
        expect(a.dojo.blockReason()).toBe('unsynced');
        expect(a.dojo.isReady('a')).toBe(false);
        expect(sealsSent(net, 'a', 'b').at(-1)).toBeNull();
        expect(c['b'].dojo.seatAttested('a')).toBe(false);
        // It never quietly fields the old snapshot: `b` holds no seal of ours at all.
        expect(c['b'].dojo.blockReason()).toBe('unattested');

        // A save push lands; the refreshed attestation re-seals on its own.
        a.account.sync();
        await settle();
        expect(a.dojo.blockReason()).toBe('not-ready');
        expect(sealsSent(net, 'a', 'b').at(-1)?.decl.species).toBe('raichu');
        expect(c['b'].dojo.seatAttested('a')).toBe(true);
    });

    it('a mirror change with no presence change is caught when ready is pressed', async () => {
        const { net, c } = party(['a', 'b']);
        await seatAndReady({ c }, ['a', 'b']);
        const a = c['a'];
        a.dojo.setSelfReady(false);
        // A held item and some experience: combat inputs presence never shows.
        a.account.leader = { ...a.account.leader, xp: 999, heldItem: 'oran-berry' };
        a.dojo.setSelfReady(true);
        await settle();
        expect(a.dojo.blockReason()).toBe('unsynced');
        expect(a.dojo.isReady('a')).toBe(false);
        expect(sealsSent(net, 'a', 'b').at(-1)).toBeNull();
        expect(c['b'].dojo.seatAttested('a')).toBe(false);
    });

    it('an expired attestation lapses on the one timer: ready drops and our seal is withdrawn', async () => {
        const { net, c } = party(['a', 'b']);
        c['a'].account.expiresAt = new Date(NOW + 3_600_000).toISOString();
        await seatAndReady({ c }, ['a', 'b']);
        expect(c['b'].dojo.seatAttested('a')).toBe(true);
        expect(c['b'].dojo.isReady('b')).toBe(true);

        await settle(3_600_000);
        // Each client's own timer took `a`'s record out of its book.
        expect(c['b'].dojo.seatAttested('a')).toBe(false);
        expect(c['b'].dojo.isReady('b')).toBe(false);
        // `a` cannot re-seal from an expired attestation: it withdraws, and says so.
        expect(c['a'].dojo.blockReason()).toBe('seal-unavailable');
        expect(sealsSent(net, 'a', 'b').at(-1)).toBeNull();
    });

    it('a connectionEpoch move empties the book at once; the rejoined lobby seals under the new one', async () => {
        const { c } = party(['a', 'b']);
        await seatAndReady({ c }, ['a', 'b']);
        // `b` dropped out of the room: before any hook has run, the book is
        // already another room's, so nothing in it counts.
        c['b'].session.epoch = 2;
        expect(c['b'].dojo.seatAttested('a')).toBe(false);
        expect(c['b'].dojo.seatAttested('b')).toBe(false);
        expect(c['b'].dojo.isReady('b')).toBe(true);

        // The rest of the reconnect: `b` left, `a` saw it go, both see it back.
        c['b'].session.onSparLobbyPeer?.('b', false);
        c['a'].session.connected.delete('b');
        c['a'].session.onSparLobbyPeer?.('b', false);
        c['a'].session.onSparLobbyPeer?.('b', true);
        c['b'].session.onSparLobbyPeer?.('a', true);
        c['a'].session.connected.add('b');
        await settle();
        expect(c['b'].dojo.seats()).toEqual(['a']);
        expect(c['b'].dojo.isReady('b')).toBe(false);
        c['b'].dojo.takeSeat();
        await settle();
        for (const id of ['a', 'b']) {
            expect(c[id].dojo.seatAttested('a')).toBe(true);
            expect(c[id].dojo.seatAttested('b')).toBe(true);
        }
    });

    it('a verification that resolves under a stale token writes nothing', async () => {
        const { net, c } = party(['a', 'b']);
        await seatAndReady({ c }, ['a', 'b']);
        const seal = sealsSent(net, 'a', 'b').at(-1)!;
        const deliver = (message: SparLobbyMessage, seq: number) =>
            c['b'].session.onSparLobby?.(message, { ep: 99, seq }, 'a');
        // The same seal again starts a verification; the withdrawal lands before it resolves.
        deliver({ k: 'seal', seal }, 1);
        expect(c['b'].dojo.seatAttested('a')).toBe(false);
        deliver({ k: 'seal', seal: null }, 2);
        await settle();
        expect(c['b'].dojo.seatAttested('a')).toBe(false);
    });

    it('a disposed lobby lets a running verification finish without writing or sending', async () => {
        const { net, c } = party(['a', 'b']);
        await seatAndReady({ c }, ['a', 'b']);
        const seal = sealsSent(net, 'a', 'b').at(-1)!;
        c['b'].session.onSparLobby?.({ k: 'seal', seal }, { ep: 99, seq: 1 }, 'a');
        c['b'].injector.destroy();
        const sent = net.wire.filter(packet => packet.from === 'b').length;
        await settle();
        expect(c['b'].dojo.seatAttested('a')).toBe(false);
        expect(net.wire.filter(packet => packet.from === 'b')).toHaveLength(sent);
    });

    it('a legacy peer (no dsv) fails closed and is never sent a seal', async () => {
        const { net, c } = party(['a', 'b']);
        net.legacy.add('b');
        c['a'].dojo.takeSeat();
        c['b'].dojo.takeSeat();
        await settle();
        expect(c['a'].dojo.seats()).toEqual(['a', 'b']);
        // `a` sealed, but sent it to nobody: its only peer cannot decode a seal.
        expect(c['a'].dojo.seatAttested('a')).toBe(true);
        expect(sealsSent(net, 'a', 'b')).toEqual([]);
        // Whatever `b` sends, a peer without dsv never holds a seat seal.
        expect(c['a'].dojo.seatAttested('b')).toBe(false);
        expect(c['a'].dojo.blockReason()).toBe('unattested');
        c['a'].dojo.setSelfReady(true);
        expect(c['a'].dojo.isReady('a')).toBe(false);
    });

    it('a legacy host (no nonce) leaves every seat unsealed: unattested for everyone', async () => {
        const { net, c } = party(['b', 'c']);
        // `a` is an older build: lowest id, so it hosts, and it never mints a nonce.
        net.legacy.add('a');
        for (const id of ['b', 'c']) c[id].session.connected.add('a');
        c['b'].dojo.takeSeat();
        c['c'].dojo.takeSeat();
        for (const id of ['b', 'c']) {
            c[id].session.onSparLobby?.({ k: 'seats', seats: ['b', 'c'] }, { ep: 1, seq: 1 }, 'a');
        }
        await settle();
        for (const id of ['b', 'c']) {
            expect(c[id].dojo.seats()).toEqual(['b', 'c']);
            expect(c[id].dojo.seatAttested('b')).toBe(false);
            expect(c[id].dojo.seatAttested('c')).toBe(false);
            expect(c[id].dojo.blockReason()).toBe('unattested');
        }
        expect(net.sent('seal')).toEqual([]);
        c['b'].dojo.setSelfReady(true);
        expect(c['b'].dojo.isReady('b')).toBe(false);
    });

    it('a peer whose dsv first appears is sent our seal, and holds it once the list arrives', async () => {
        const { net, c, join } = party(['a', 'b']);
        await seatAndReady({ c }, ['a', 'b']);
        // The host's handover to the joiner is lost once, so the seals land
        // BEFORE the list carrying their nonce: they wait for it.
        let lost = false;
        net.drop = packet => {
            if (lost || packet.to !== 'z' || packet.kind !== 'lobby') return false;
            const message = decodeSparLobby(packet.action as 'sparRdy', packet.payload)?.message;
            return (lost = message?.k === 'seats');
        };
        const z = join('z');
        await settle();
        expect(lost).toBe(true);
        expect(sealsSent(net, 'a', 'z')[0]?.att).toBeDefined();
        expect(sealsSent(net, 'b', 'z')[0]?.att).toBeDefined();
        expect(z.dojo.seatAttested('a')).toBe(false);
        // The resend of the list arrives; the parked seals verify under it.
        await settle(INTENT_RESEND_INTERVAL_MS);
        expect(z.dojo.seats()).toEqual(['a', 'b']);
        expect(z.dojo.seatAttested('a')).toBe(true);
        expect(z.dojo.seatAttested('b')).toBe(true);
        // A spectator joining voided nothing for the seats.
        expect(c['a'].dojo.blockReason()).toBeNull();
    });
});

/** The `n` and `seals` a dsv opener puts on a start for these seats, read off the wire. */
async function startSeals(net: FakeNet, seats: string[]): Promise<{ n: string; seals: Record<string, string> }> {
    const decoded = (kind: SparLobbyMessage['k'], from?: string) =>
        net.sent(kind, from).map(packet => decodeSparLobby('sparLobby', packet.payload)!.message);
    const list = decoded('seats').at(-1);
    if (list?.k !== 'seats' || !list.n) throw new Error('no lobby nonce on the wire');
    const seals: Record<string, string> = {};
    for (const seat of seats) {
        const sent = decoded('seal', seat).at(-1);
        if (sent?.k !== 'seal' || !sent.seal) throw new Error(`no seal from ${seat}`);
        seals[seat] = await declDigest(sent.seal.decl);
    }
    return { n: list.n, seals };
}

/** Every `refuse` put on the wire from → to, decoded. */
function refusals(net: FakeNet, from: string, to: string): { seed: number; reason: string }[] {
    return net.sent('refuse', from, to).map(packet => {
        const message = decodeSparLobby('sparLobby', packet.payload)!.message;
        return message.k === 'refuse' ? { seed: message.seed, reason: message.reason } : { seed: NaN, reason: '' };
    });
}

describe('start freshness (doc 62 §10.5, lane 5)', () => {
    describe('the opener', () => {
        it('sends the nonce and every seat’s declDigest, and freezes the fighters it sent', async () => {
            const { net, c } = party(['a', 'b']);
            await seatAndReady({ c }, ['a', 'b']);
            const expected = await startSeals(net, ['a', 'b']);
            const payload = await c['a'].dojo.start(31);
            expect(payload).toMatchObject({ seed: 31, seats: ['a', 'b'], ...expected });
            const fighters = c['a'].dojo.frozenFighters(31);
            expect(fighters?.['a'].pokemonId).toBe('a-leader');
            expect(fighters?.['b'].pokemonId).toBe('b-leader');
            expect(c['a'].dojo.frozenFighters(32)).toBeNull();
        });

        it.each([
            ['a seat change mints a new nonce', (c: Record<string, Client>) => c['c'].dojo.takeSeat()],
            [
                'a seat re-seals for a new fighter',
                (c: Record<string, Client>) => {
                    const b = c['b'];
                    b.account.leader = sealLeader('b-eevee', { species: 'eevee', dexNo: 133 });
                    b.account.sync();
                    b.session.localPresence.set({ species: 'eevee', shiny: 0, level: 12, mvs: '' });
                },
            ],
            [
                'a seat withdraws its seal',
                (c: Record<string, Client>) => {
                    c['b'].account.refusal = 'signed-out';
                    c['b'].dojo.setSelfReady(true);
                },
            ],
        ])('%s across the spend: the ticket comes back and nothing is sent', async (_, move) => {
            const { net, c } = party(['a', 'b', 'c']);
            await seatAndReady({ c }, ['a', 'b']);
            const { reached, release } = holdSpend(c['a']);
            const started = c['a'].dojo.start(21);
            await reached;
            move(c);
            await settle();
            release();
            expect(await started).toBeNull();
            await settle(GIVE_UP_MS);

            expect(c['a'].records.spendDojoTickets).toHaveBeenCalledOnce();
            expect(c['a'].records.refundDojoTickets).toHaveBeenCalledOnce();
            expect(c['a'].records.balance).toBe(2);
            expect(net.sent('start')).toEqual([]);
            expect(net.sent('abort')).toEqual([]);
            expect(c['a'].dojo.pendingStart()).toBeNull();
            expect(c['a'].dojo.abortedStart()).toBeNull();
            expect(c['a'].dojo.frozenFighters(21)).toBeNull();
        });

        it('a null betting lock after the spend refunds through the same path', async () => {
            const { net, c } = party(['a', 'b']);
            await seatAndReady({ c }, ['a', 'b']);
            c['a'].betting.pool.set({ id: 'pool', host: 'a', phase: 'open' });
            c['a'].betting.active.set(true);
            c['a'].betting.lock.mockReturnValueOnce(null);
            expect(await c['a'].dojo.start(22)).toBeNull();
            await settle();
            expect(c['a'].records.refundDojoTickets).toHaveBeenCalledOnce();
            expect(c['a'].records.balance).toBe(2);
            expect(net.sent('start')).toEqual([]);
        });

        it('a fighter changed in the save is caught by the self-check before anything is spent', async () => {
            const { net, c } = party(['a', 'b']);
            await seatAndReady({ c }, ['a', 'b']);
            const a = c['a'];
            // Combat inputs presence never shows, so nothing has re-sealed yet.
            a.account.leader = { ...a.account.leader, xp: 999, heldItem: 'oran-berry' };
            expect(a.dojo.blockReason()).toBeNull();
            expect(await a.dojo.start(23)).toBeNull();
            await settle();
            expect(a.records.spendDojoTickets).not.toHaveBeenCalled();
            expect(a.dojo.blockReason()).toBe('unsynced');
            expect(net.sent('start')).toEqual([]);
        });

        it('a seat’s refuse aborts like an unacked seat: one refund, pool voided, the party told why', async () => {
            const { net, c } = party(['a', 'b', 'c']);
            await seatAndReady({ c }, ['a', 'b']);
            c['a'].betting.pool.set({ id: 'pool', host: 'a', phase: 'open' });
            c['a'].betting.active.set(true);
            // While `a`'s start is on its way, `b`'s book loses `a`'s seal: a
            // forged copy arrives first, and it fails its proof.
            const seal = sealsSent(net, 'a', 'b').at(-1)!;
            const forged = { ...seal, decl: { ...seal.decl, shiny: !seal.decl.shiny } };
            net.drop = packet => {
                if (packet.action === 'dojoStart' && packet.to === 'b') {
                    c['b'].session.onSparLobby?.({ k: 'seal', seal: forged }, { ep: 99, seq: 1 }, 'a');
                }
                return false;
            };

            expect(await c['a'].dojo.start(24)).not.toBeNull();
            await settle();
            expect(c['b'].dojo.seatAttested('a')).toBe(false);

            expect(refusals(net, 'b', 'a')).toEqual([{ seed: 24, reason: 'unattested' }]);
            expect(c['b'].dojo.pendingStart()).toBeNull();
            expect(c['b'].dojo.frozenFighters(24)).toBeNull();
            expect(c['a'].records.refundDojoTickets).toHaveBeenCalledOnce();
            expect(c['a'].records.balance).toBe(2);
            expect(c['a'].betting.cancel).toHaveBeenCalledOnce();
            expect(c['a'].dojo.pendingStart()).toBeNull();
            for (const id of ['a', 'b', 'c']) {
                expect(c[id].dojo.abortedStart()).toEqual({ seed: 24, why: 'refused' });
            }
            // The spectator had entered it; it is called off there too.
            expect(c['c'].dojo.pendingStart()).toBeNull();

            // A resent refusal and the outbox running out change nothing more.
            await settle(GIVE_UP_MS);
            expect(c['a'].records.refundDojoTickets).toHaveBeenCalledOnce();
            expect(c['a'].betting.cancel).toHaveBeenCalledOnce();
        });

        it('a refuse for a start we did not send, or from a spectator, is ignored', async () => {
            const { net, c } = party(['a', 'b', 'c']);
            await seatAndReady({ c }, ['a', 'b']);
            expect(await c['a'].dojo.start(25)).not.toBeNull();
            await settle();
            const refuse = (seed: number, from: string) =>
                c['a'].session.onSparLobby?.({ k: 'refuse', seed, reason: 'stale' }, { ep: seed, seq: 1 }, from);
            refuse(26, 'b');
            refuse(25, 'c');
            await settle();
            expect(c['a'].records.refundDojoTickets).not.toHaveBeenCalled();
            expect(c['a'].dojo.abortedStart()).toBeNull();
            expect(net.sent('abort')).toEqual([]);
        });
    });

    describe('a seat receiving a start', () => {
        /** A start delivered to `b` by hand, as `a` (the opener) would stamp it. */
        async function deliver(net: FakeNet, c: Record<string, Client>, patch: Partial<DojoStartPayload>) {
            const start: DojoStartPayload = {
                seed: 40,
                ruleset: c['b'].dojo.ruleset(),
                seats: ['a', 'b'],
                ...(await startSeals(net, ['a', 'b'])),
                ...patch,
            };
            // A fresh link epoch per start, so each one is applied on arrival.
            c['b'].session.onSparLobby?.({ k: 'start', start }, { ep: start.seed, seq: 1 }, 'a');
            await settle();
        }

        it('enters a start its own book backs, and freezes the fighters', async () => {
            const { net, c } = party(['a', 'b']);
            await seatAndReady({ c }, ['a', 'b']);
            await deliver(net, c, {});
            expect(c['b'].dojo.pendingStart()).toMatchObject({ seed: 40, seats: ['a', 'b'] });
            expect(Object.keys(c['b'].dojo.frozenFighters(40) ?? {})).toEqual(['a', 'b']);
            expect(net.sent('refuse')).toEqual([]);
        });

        it('refuses a stale nonce', async () => {
            const { net, c } = party(['a', 'b']);
            await seatAndReady({ c }, ['a', 'b']);
            await deliver(net, c, { n: mintSparNonce() });
            expect(c['b'].dojo.pendingStart()).toBeNull();
            expect(c['b'].dojo.frozenFighters(40)).toBeNull();
            expect(refusals(net, 'b', 'a')).toEqual([{ seed: 40, reason: 'stale' }]);
        });

        it('refuses a declDigest that is not the one in its book', async () => {
            const { net, c } = party(['a', 'b']);
            await seatAndReady({ c }, ['a', 'b']);
            const { seals } = await startSeals(net, ['a', 'b']);
            await deliver(net, c, { seals: { ...seals, a: 'f'.repeat(64) } });
            expect(c['b'].dojo.pendingStart()).toBeNull();
            expect(refusals(net, 'b', 'a')).toEqual([{ seed: 40, reason: 'stale' }]);
            // A seat the start leaves out of `seals` is no better.
            await deliver(net, c, { seed: 41, seals: { b: seals['b'] } });
            expect(refusals(net, 'b', 'a').at(-1)).toEqual({ seed: 41, reason: 'stale' });
        });

        it('refuses while a seat’s verification is still pending at receipt', async () => {
            const { net, c } = party(['a', 'b']);
            await seatAndReady({ c }, ['a', 'b']);
            const start: DojoStartPayload = {
                seed: 42,
                ruleset: c['b'].dojo.ruleset(),
                seats: ['a', 'b'],
                ...(await startSeals(net, ['a', 'b'])),
            };
            // `a`'s seal again: its record is re-verifying, synchronously, before the start lands.
            const seal = sealsSent(net, 'a', 'b').at(-1)!;
            c['b'].session.onSparLobby?.({ k: 'seal', seal }, { ep: 99, seq: 1 }, 'a');
            c['b'].session.onSparLobby?.({ k: 'start', start }, { ep: 99, seq: 2 }, 'a');
            await settle();
            expect(c['b'].dojo.pendingStart()).toBeNull();
            expect(refusals(net, 'b', 'a')).toEqual([{ seed: 42, reason: 'unattested' }]);
            // The verification finished afterwards; the refusal stands.
            expect(c['b'].dojo.seatAttested('a')).toBe(true);
            expect(c['b'].dojo.pendingStart()).toBeNull();
        });

        it('does not enter a legacy opener’s start, and sends it nothing it cannot decode', async () => {
            const { net, c } = party(['a', 'b', 'c']);
            await seatAndReady({ c }, ['a', 'b']);
            // `c` is an older build holding a pool: it opens with no nonce and no seals.
            net.legacy.add('c');
            const sends = net.wire.filter(packet => packet.from === 'b').length;
            c['b'].session.onSparLobby?.(
                decodeSparLobby('dojoStart', { seed: 43, ruleset: {}, seats: ['a', 'b'] })!.message,
                null,
                'c',
            );
            await settle();
            expect(c['b'].dojo.pendingStart()).toBeNull();
            expect(c['b'].dojo.frozenFighters(43)).toBeNull();
            expect(net.wire.filter(packet => packet.from === 'b')).toHaveLength(sends);
        });

        it('keeps the frozen fighters after the book moves on (a later seal: null)', async () => {
            const { net, c } = party(['a', 'b', 'c']);
            await seatAndReady({ c }, ['a', 'b']);
            expect(await c['a'].dojo.start(44)).not.toBeNull();
            await settle();
            const frozen = c['b'].dojo.frozenFighters(44)!;
            const copy = structuredClone(frozen);
            expect(frozen['a'].pokemonId).toBe('a-leader');

            c['a'].dojo.consumePendingStart();
            c['b'].dojo.consumePendingStart();
            c['a'].dojo.leaveSeat();
            await settle();
            expect(sealsSent(net, 'a', 'b').at(-1)).toBeNull();
            expect(c['b'].dojo.seatAttested('a')).toBe(false);
            for (const id of ['a', 'b', 'c']) {
                expect(c[id].dojo.frozenFighters(44)).toEqual(copy);
            }
            expect(Object.isFrozen(frozen['a'])).toBe(true);
        });
    });
});
