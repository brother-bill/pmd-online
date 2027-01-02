import { Injector } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { BALANCE } from '../../../shared/config/balance.config';
import { electHost } from '../lib/host-election';
import { FloorEventJournal } from '../lib/floor-event-journal';
import { initialFloorState } from '../lib/floor-state';
import type { FloorSimState } from '../lib/floor-state';
import type {
    FloorEvent,
    FloorHistoryPage,
    FloorHistoryRequest,
    IntentEnvelope,
} from '../lib/protocol';
import { FloorSyncService } from './floor-sync.service';
import { PartySessionService } from './party-session.service';
import { SILENT_MP_EVENT_LOG } from '../../../../testing/mp-event-log.fake';

/**
 * Rejoining a floor the party is already on, and surviving the host leaving
 * it (owner, 2026-09-21).
 *
 * Three things are pinned here, and they are the three ways a party can lose
 * a member permanently:
 *
 * 1. **Election.** Every peer has to reach the SAME answer with no
 *    negotiation, because the first thing a new host does is speak as one.
 * 2. **Catch-up.** A client behind the host replays the journal rather than
 *    being handed a position — a snapshot is not a recording, and the events
 *    it would skip carry world ticks and combat effects.
 * 3. **Cold join.** A client that was not there at all is the one case where
 *    the snapshot IS the answer: there is no local history to preserve, and
 *    the run seed cannot reproduce a floor whose enemies have moved and
 *    whose items are gone (#462).
 *
 * The transport is faked for the reason `JOIN_ROOM` exists, and the fake
 * keeps the property every assertion rests on: the sender id is an ARGUMENT
 * the transport supplies, never a field inside the payload.
 */

const SELF = 'mmm-self';
const LOW = 'aaa-low';
/** Sorts between LOW and SELF: the survivor our own election promotes. */
const NEXT = 'bbb-next';
const HIGH = 'zzz-high';

interface FakePresence {
    peerId: string;
    floor: number;
    location: 'dungeon' | 'hub';
    hp: number;
    maxHp: number;
}

class FakeSession {
    readonly selfId = SELF;
    presence: FakePresence[] = [];
    sent: FloorEvent[] = [];
    snapshotRequests = 0;
    historyRequests: { request: FloorHistoryRequest; to: string }[] = [];
    historyPages: { page: FloorHistoryPage; to: string }[] = [];

    peers = () => this.presence;
    peersOnFloor = (floor: number) =>
        this.presence.filter(p => p.location === 'dungeon' && p.floor === floor);
    broadcastFloorEvents = (events: FloorEvent[]) => void this.sent.push(...events);
    sendFloorIntent = () => undefined;
    requestSnapshot = () => void (this.snapshotRequests += 1);
    sendSnapshot = () => undefined;
    requestFloorHistory = (request: FloorHistoryRequest, to: string) =>
        void this.historyRequests.push({ request, to });
    sendFloorHistoryPage = (page: FloorHistoryPage, to: string) =>
        void this.historyPages.push({ page, to });

    onFloorIntent?: (envelope: unknown, from: string) => void;
    onFloorEvent?: (event: FloorEvent, from: string) => void;
    onFloorHistoryRequest?: (request: FloorHistoryRequest, from: string) => void;
    onFloorHistoryPage?: (page: FloorHistoryPage, from: string) => void;
    onSnapshot?: (state: FloorSimState, from: string) => void;
    onSnapshotRequest?: (from: string) => void;
    onSparArenaState = vi.fn();
}

function dungeonPresence(peerId: string, floor: number): FakePresence {
    return { peerId, floor, location: 'dungeon', hp: 20, maxHp: 20 };
}

describe('deterministic floor-host election (doc 10 §2)', () => {
    it('picks the lowest peer id whatever order it is handed', () => {
        expect(electHost([HIGH, LOW, SELF])).toBe(LOW);
        expect(electHost([LOW, SELF, HIGH])).toBe(LOW);
        expect(electHost([SELF, HIGH, LOW])).toBe(LOW);
    });

    it('gives every peer the same answer, which is what makes it need no negotiation', () => {
        const party = ['ddd', 'aaa', 'ccc', 'bbb'];
        // Each client runs the election over ITS OWN view: the other three
        // from presence, plus itself. Nobody is told who won.
        const answers = party.map(me => electHost([...party.filter(p => p !== me), me]));
        expect(new Set(answers)).toEqual(new Set(['aaa']));
    });

    it('survives the winner leaving by promoting the next lowest, once', () => {
        const party = ['aaa', 'bbb', 'ccc'];
        expect(electHost(party)).toBe('aaa');
        const survivors = party.filter(p => p !== 'aaa');
        const answers = survivors.map(me => electHost([...survivors.filter(p => p !== me), me]));
        expect(new Set(answers)).toEqual(new Set(['bbb']));
    });

    it('answers an empty floor with an empty host rather than throwing', () => {
        expect(electHost([])).toBe('');
    });
});

describe('FloorSyncService — rejoin, catch-up and host migration', () => {
    let sync: FloorSyncService;
    let session: FakeSession;

    beforeEach(() => {
        vi.useFakeTimers();
        TestBed.configureTestingModule({
            providers: [{ provide: PartySessionService, useClass: FakeSession }],
        });
        sync = TestBed.inject(FloorSyncService);
        session = TestBed.inject(PartySessionService) as unknown as FakeSession;
    });

    afterEach(() => {
        sync.stopFloor();
        vi.useRealTimers();
    });

    /** Join floor 1 as a follower of `host` (which sorts below SELF). */
    function followFloor(host = LOW, options?: { joiningInProgress?: boolean }): void {
        session.presence = [dungeonPresence(host, 1)];
        sync.startFloor(1, undefined, options);
        sync.seedExpectedPeers([
            { peerId: SELF, pos: { x: 5, y: 5 }, roomIndex: 0 },
            { peerId: host, pos: { x: 6, y: 5 }, roomIndex: 0 },
        ]);
        expect(sync.isHosting()).toBe(false);
        session.sent = [];
    }

    /** The floor the party has actually been playing, as the host sees it. */
    function partyFloor(seq: number): FloorSimState {
        return {
            ...initialFloorState(1, LOW),
            seq,
            round: 7,
            peers: { [LOW]: { peerId: LOW, pos: { x: 9, y: 9 }, roomIndex: 2, spent: 0, allowance: 1 } },
            // The claim ledger as a joiner must read it (snatch ruling,
            // 2026-09-21): one tile the party emptied, one the party
            // dropped onto and nobody has taken yet. A cold joiner has to
            // act on BOTH — the seed alone would respawn the first and
            // never know about the second.
            items: {
                '3,4': { id: 'i-1', itemKey: 'oran_berry', count: 1, by: LOW },
                '11,2': { id: 'i-2', itemKey: 'apple_red', count: 2 },
            },
            defeatedEnemies: ['enemy-1', 'enemy-2'],
            enemies: {
                'enemy-9': {
                    pos: { x: 12, y: 3 }, dir: 'left', hp: 6, species: 'Rattata', level: 5, shiny: false,
                },
            },
        };
    }

    describe('catching up through the journal', () => {
        it('replays the missed events in order instead of taking a position', () => {
            followFloor();
            const played: string[] = [];
            sync.onRoundAdvanced = round => void played.push(`round:${round}`);
            sync.onPeerStepped = (peerId, to) => void played.push(`step:${peerId}@${to.x},${to.y}`);

            // A live event three seqs ahead: everything before it is missing.
            session.onFloorEvent!(
                { seq: 3, floor: 1, body: { kind: 'roundAdvanced', round: 1 } },
                LOW,
            );
            expect(sync.recovering()).toBe(true);
            const request = session.historyRequests[0];
            expect(request.to).toBe(LOW);
            expect(request.request.afterSeq).toBe(0);

            const journal = new FloorEventJournal();
            const history: FloorEvent[] = [
                { seq: 1, floor: 1, body: { kind: 'peerMoved', peerId: LOW, to: { x: 7, y: 5 } } },
                { seq: 2, floor: 1, body: { kind: 'peerWaited', peerId: SELF } },
                { seq: 3, floor: 1, body: { kind: 'roundAdvanced', round: 1 } },
            ];
            for (const event of history) journal.record(event);
            session.onFloorHistoryPage!(journal.page(request.request, 3), LOW);

            // Every effect the skipped events carried actually ran, in order.
            expect(played).toEqual([`step:${LOW}@7,5`, 'round:1']);
            expect(sync.recovering()).toBe(false);
            expect(sync.desync()).toBeNull();
            expect(sync.round()).toBe(1);
        });

        it('does not take a snapshot as a substitute for the events it skips', () => {
            followFloor();
            const tick = vi.fn();
            sync.onRoundAdvanced = tick;
            session.onSnapshot!({ ...partyFloor(4), round: 1 }, LOW);
            // A client that is merely BEHIND asks for the history instead —
            // the snapshot cannot run the world tick seq 4 stood for.
            expect(session.historyRequests).toHaveLength(1);
            expect(tick).not.toHaveBeenCalled();
            expect(sync.round()).toBe(0);
        });
    });

    describe('cold join (a floor the party was already on)', () => {
        it('asks the host for the floor the moment it is built', () => {
            followFloor(LOW, { joiningInProgress: true });
            expect(session.snapshotRequests).toBe(1);
        });

        it('asks for nothing when the party is setting off together', () => {
            followFloor(LOW);
            expect(session.snapshotRequests).toBe(0);
        });

        it('takes the host floor whole: enemies moved, items gone, round kept', () => {
            followFloor(LOW, { joiningInProgress: true });
            const adopted = vi.fn();
            const tick = vi.fn();
            const itemsSynced = vi.fn();
            sync.onFloorAdopted = adopted;
            sync.onFloorItemsSynced = itemsSynced;
            sync.onRoundAdvanced = tick;

            session.onSnapshot!(partyFloor(412), LOW);

            expect(adopted).toHaveBeenCalledOnce();
            const state = adopted.mock.calls[0][0] as FloorSimState;
            expect(state.items['3,4']).toMatchObject({ itemKey: 'oran_berry', by: LOW });
            expect(state.defeatedEnemies).toEqual(['enemy-1', 'enemy-2']);
            // The adoption hands the ledger on, so the joiner's own floor
            // loses what was taken and gains what was dropped. Without this
            // the seed would respawn the claimed tile under its feet.
            expect(itemsSynced).toHaveBeenCalledOnce();
            expect(itemsSynced.mock.calls[0][0]).toEqual(
                expect.arrayContaining([
                    { at: { x: 3, y: 4 }, item: { id: 'i-1', itemKey: 'oran_berry', count: 1, by: LOW } },
                    { at: { x: 11, y: 2 }, item: { id: 'i-2', itemKey: 'apple_red', count: 2 } },
                ]),
            );
            expect(sync.enemyStates()['enemy-9']).toEqual({
                pos: { x: 12, y: 3 }, dir: 'left', hp: 6, species: 'Rattata', level: 5, shiny: false,
            });
            expect(sync.isEnemyDefeatedShared('enemy-1')).toBe(true);
            expect(sync.round()).toBe(7);
            expect(sync.desync()).toBeNull();
            // 412 rounds of world ticks are not replayed to get here.
            expect(tick).not.toHaveBeenCalled();
            expect(session.historyRequests).toEqual([]);
        });

        it('carries on from the host’s numbering, so the next live event just applies', () => {
            followFloor(LOW, { joiningInProgress: true });
            sync.onFloorAdopted = vi.fn();
            session.onSnapshot!(partyFloor(412), LOW);
            const stepped = vi.fn();
            sync.onPeerStepped = stepped;
            session.onFloorEvent!(
                { seq: 413, floor: 1, body: { kind: 'peerMoved', peerId: LOW, to: { x: 9, y: 8 } } },
                LOW,
            );
            expect(stepped).toHaveBeenCalledWith(LOW, { x: 9, y: 8 });
            expect(sync.recovering()).toBe(false);
            expect(sync.desync()).toBeNull();
        });

        it('falls back to the snapshot when the journal no longer reaches us', () => {
            followFloor(LOW, { joiningInProgress: true });
            session.snapshotRequests = 0;
            const error = vi.spyOn(console, 'error').mockImplementation(() => undefined);
            try {
                session.onFloorEvent!(
                    { seq: 900, floor: 1, body: { kind: 'peerWaited', peerId: LOW } },
                    LOW,
                );
                const request = session.historyRequests[0].request;
                // The host's journal is a BOUNDED suffix; seq 1 fell out of it
                // hundreds of rounds ago. That is a cold join, not a desync.
                session.onFloorHistoryPage!({ ...request, throughSeq: 900, events: null }, LOW);
                expect(sync.desync()).toBeNull();
                expect(sync.recovering()).toBe(false);
                expect(session.snapshotRequests).toBe(1);
            } finally {
                error.mockRestore();
            }
        });

        it('adopts once — a later gap is caught up to, not replaced', () => {
            followFloor(LOW, { joiningInProgress: true });
            sync.onFloorAdopted = vi.fn();
            session.onSnapshot!(partyFloor(412), LOW);
            session.historyRequests = [];
            session.onSnapshot!({ ...partyFloor(500), round: 9 }, LOW);
            expect(session.historyRequests).toHaveLength(1);
            expect(sync.round()).toBe(7);
        });

        it('refuses a floor handed over by a peer that is not the host (F3)', () => {
            session.presence = [dungeonPresence(LOW, 1), dungeonPresence(HIGH, 1)];
            sync.startFloor(1, undefined, { joiningInProgress: true });
            const adopted = vi.fn();
            sync.onFloorAdopted = adopted;
            session.onSnapshot!(partyFloor(412), HIGH);
            expect(adopted).not.toHaveBeenCalled();
            expect(sync.round()).toBe(0);
        });
    });

    describe('host migration', () => {
        it('promotes exactly the elected survivor, resuming the seq rather than restarting it', () => {
            followFloor();
            session.onFloorEvent!(
                { seq: 1, floor: 1, body: { kind: 'peerWaited', peerId: LOW } },
                LOW,
            );
            session.onFloorEvent!(
                { seq: 2, floor: 1, body: { kind: 'roundAdvanced', round: 1 } },
                LOW,
            );
            // The host's client is gone: presence drops it, and our own
            // election now names us.
            session.presence = [];
            sync.reevaluateHost();
            expect(sync.isHosting()).toBe(true);
            // Resumed, not restarted — a reused seq is worse than a gap,
            // because every peer silently drops it as a duplicate.
            expect(session.sent).toEqual([
                { seq: 3, floor: 1, body: { kind: 'hostChanged', hostId: SELF } },
            ]);
        });

        it('stands aside when the election names somebody else', () => {
            followFloor();
            session.presence = [dungeonPresence(LOW, 1), dungeonPresence(HIGH, 1)];
            sync.reevaluateHost();
            expect(sync.isHosting()).toBe(false);
            expect(session.sent).toEqual([]);
        });

        it('a peer that is AHEAD of the new host takes its floor, instead of ignoring it forever', () => {
            followFloor();
            // We applied one more of the dead host's events than the peer who
            // is about to take over did.
            for (const seq of [1, 2, 3]) {
                session.onFloorEvent!(
                    { seq, floor: 1, body: { kind: 'peerWaited', peerId: LOW } },
                    LOW,
                );
            }
            // NEXT survives and takes the floor from ITS last applied seq (2).
            session.presence = [dungeonPresence(NEXT, 1)];
            const stepped = vi.fn();
            sync.onPeerStepped = stepped;
            session.onFloorEvent!(
                { seq: 3, floor: 1, body: { kind: 'hostChanged', hostId: NEXT } },
                NEXT,
            );
            // What we hold past seq 2 is on no other floor: ask for theirs.
            expect(session.snapshotRequests).toBe(1);
            expect(sync.isCatchingUp()).toBe(true);
            session.onSnapshot!({ ...initialFloorState(1, NEXT), seq: 3 }, NEXT);
            // Without that everything below is a "duplicate" and is
            // dropped — a split-brain the state hash cannot even see, because
            // the two clients never compare at the same seq again.
            session.onFloorEvent!(
                { seq: 4, floor: 1, body: { kind: 'peerMoved', peerId: NEXT, to: { x: 2, y: 2 } } },
                NEXT,
            );
            expect(stepped).toHaveBeenCalledWith(NEXT, { x: 2, y: 2 });
            expect(sync.desync()).toBeNull();
            expect(sync.recovering()).toBe(false);
        });

        it('will not be rewound by a peer our own election does not call host', () => {
            followFloor();
            for (const seq of [1, 2, 3]) {
                session.onFloorEvent!(
                    { seq, floor: 1, body: { kind: 'peerWaited', peerId: LOW } },
                    LOW,
                );
            }
            session.presence = [dungeonPresence(LOW, 1), dungeonPresence(HIGH, 1)];
            const stepped = vi.fn();
            sync.onPeerStepped = stepped;
            // HIGH is not the lowest id on this floor and LOW is still here.
            session.onFloorEvent!(
                { seq: 2, floor: 1, body: { kind: 'hostChanged', hostId: HIGH } },
                HIGH,
            );
            session.onFloorEvent!(
                { seq: 3, floor: 1, body: { kind: 'peerMoved', peerId: HIGH, to: { x: 2, y: 2 } } },
                HIGH,
            );
            expect(stepped).not.toHaveBeenCalled();
        });

        it('re-points an in-flight history request at the host that replaced the dead one', async () => {
            followFloor();
            session.onFloorEvent!(
                { seq: 5, floor: 1, body: { kind: 'peerWaited', peerId: LOW } },
                LOW,
            );
            expect(sync.recovering()).toBe(true);
            expect(session.historyRequests[0].to).toBe(LOW);

            // LOW dies mid-request. Its answer is never coming, but NEXT
            // retained the same bounded suffix and can serve it.
            session.presence = [dungeonPresence(NEXT, 1)];
            session.onFloorEvent!(
                { seq: 1, floor: 1, body: { kind: 'hostChanged', hostId: NEXT } },
                NEXT,
            );
            expect(sync.recovering()).toBe(false);
            expect(sync.desync()).toBeNull();
            // …and the wait that would have ended in a desync is cancelled.
            await vi.advanceTimersByTimeAsync(BALANCE.floorEventReplayTimeoutMs * 2);
            expect(sync.desync()).toBeNull();
        });
    });
});

/**
 * A party on one fake wire: every payload is delivered on `flush()`, in the
 * order it was sent, to every client but the sender (or only to its target),
 * and the SENDER id comes from the wire — as `FakeSession` above.
 */
class FakeWire {
    private readonly sessions = new Map<string, WiredSession>();
    private queue: (() => void)[] = [];

    client(selfId: string): { session: WiredSession; sync: FloorSyncService } {
        const session = new WiredSession(selfId, this);
        this.sessions.set(selfId, session);
        const injector = Injector.create({
            providers: [FloorSyncService, SILENT_MP_EVENT_LOG, { provide: PartySessionService, useValue: session }],
        });
        return { session, sync: injector.get(FloorSyncService) };
    }

    post(to: string | null, from: string, deliver: (session: WiredSession) => void): void {
        for (const [peerId, session] of this.sessions) {
            if (peerId === from || (to !== null && peerId !== to)) continue;
            this.queue.push(() => deliver(session));
        }
    }

    flush(): void {
        for (let delivered = 0; this.queue.length > 0; delivered++) {
            if (delivered > 10_000) throw new Error('FakeWire: delivery never settles');
            this.queue.shift()!();
        }
    }
}

class WiredSession {
    presence: FakePresence[] = [];
    sent: FloorEvent[] = [];
    snapshotRequests = 0;

    constructor(readonly selfId: string, private readonly wire: FakeWire) {}

    peers = () => this.presence;
    peersOnFloor = (floor: number) =>
        this.presence.filter(p => p.location === 'dungeon' && p.floor === floor);
    broadcastFloorEvents = (events: FloorEvent[]): void => {
        this.sent.push(...events);
        for (const event of events) {
            this.wire.post(null, this.selfId, peer => peer.onFloorEvent?.(structuredClone(event), this.selfId));
        }
    };
    sendFloorIntent = (envelope: IntentEnvelope): boolean => {
        this.wire.post(null, this.selfId, peer => peer.onFloorIntent?.(structuredClone(envelope), this.selfId));
        return true;
    };
    requestSnapshot = (): void => {
        this.snapshotRequests += 1;
        this.wire.post(null, this.selfId, peer => peer.onSnapshotRequest?.(this.selfId));
    };
    sendSnapshot = (state: FloorSimState, to: string): void =>
        this.wire.post(to, this.selfId, peer => peer.onSnapshot?.(structuredClone(state), this.selfId));
    requestFloorHistory = (request: FloorHistoryRequest, to: string): void =>
        this.wire.post(to, this.selfId, peer => peer.onFloorHistoryRequest?.(structuredClone(request), this.selfId));
    sendFloorHistoryPage = (page: FloorHistoryPage, to: string): void =>
        this.wire.post(to, this.selfId, peer => peer.onFloorHistoryPage?.(structuredClone(page), this.selfId));

    onFloorIntent?: (envelope: IntentEnvelope, from: string) => void;
    onFloorEvent?: (event: FloorEvent, from: string) => void;
    onFloorHistoryRequest?: (request: FloorHistoryRequest, from: string) => void;
    onFloorHistoryPage?: (page: FloorHistoryPage, from: string) => void;
    onSnapshot?: (state: FloorSimState, from: string) => void;
    onSnapshotRequest?: (from: string) => void;
    onSparArenaState = vi.fn();
}

/**
 * Doc 52 §3.3 cause 3: the joiner's fresh id sorts LOWEST. Every case above
 * uses a host below the joiner, which is the half of the coin flip that
 * always worked. On the other half the joiner used to win the election
 * before it had asked for anything, host the floor the seed built, and the
 * teammate holding the live floor handed over TO it — the party moved to a
 * fresh copy: enemies back, items back.
 */
describe('FloorSyncService — a cold joiner whose id sorts lowest (doc 52 §3.3)', () => {
    /** Reloaded, so a fresh random id — and this one sorts first. */
    const JOINER = 'aaa-joiner';
    /** Has been playing the floor for a while. */
    const INCUMBENT = 'mmm-incumbent';
    const SPAWNS = [
        { peerId: JOINER, pos: { x: 5, y: 5 }, roomIndex: 0 },
        { peerId: INCUMBENT, pos: { x: 6, y: 5 }, roomIndex: 0 },
    ];
    /** Both clients build the same opening roster from the run seed. */
    const ROSTER = [
        { enemyId: 'enemy-0', pos: { x: 20, y: 20 }, dir: 'down', species: 'Rattata', level: 5, shiny: false },
        { enemyId: 'enemy-1', pos: { x: 30, y: 20 }, dir: 'down', species: 'Rattata', level: 5, shiny: false },
    ];

    let clients: FloorSyncService[] = [];

    beforeEach(() => {
        vi.useFakeTimers();
        clients = [];
    });

    afterEach(() => {
        for (const sync of clients) sync.stopFloor();
        vi.useRealTimers();
    });

    function join(wire: FakeWire, id: string) {
        const client = wire.client(id);
        clients.push(client.sync);
        return client;
    }

    /** The incumbent has had the floor to itself, and the world has moved. */
    function incumbentPlaysAlone(wire: FakeWire) {
        const incumbent = join(wire, INCUMBENT);
        incumbent.sync.startFloor(1);
        incumbent.sync.seedExpectedPeers(SPAWNS.filter(spawn => spawn.peerId === INCUMBENT));
        incumbent.sync.seedFloorEnemies(ROSTER);
        expect(incumbent.sync.isHosting()).toBe(true);
        incumbent.sync.reportMove({ x: 7, y: 5 }, 0);
        for (let step = 0; step < 4; step++) {
            incumbent.sync.hostAnnounceEnemyAction('enemy-0', 'move', 'right', { x: 21 + step, y: 20 });
        }
        incumbent.sync.hostSetEnemyHp('enemy-1', 3);
        wire.flush();
        return incumbent;
    }

    /** The joiner builds floor 1 from the seed, having followed the party down. */
    function joinerArrives(wire: FakeWire) {
        const joiner = join(wire, JOINER);
        joiner.session.presence = [dungeonPresence(INCUMBENT, 1)];
        joiner.sync.startFloor(1, undefined, { joiningInProgress: true });
        joiner.sync.seedExpectedPeers(SPAWNS);
        joiner.sync.seedFloorEnemies(ROSTER);
        return joiner;
    }

    it('takes the incumbent’s floor, and the incumbent keeps hosting it', () => {
        const wire = new FakeWire();
        const incumbent = incumbentPlaysAlone(wire);
        const played = incumbent.sync.appliedSeq();
        const world = incumbent.sync.enemyStates();
        const incumbentAdopted = vi.fn();
        incumbent.sync.onFloorAdopted = incumbentAdopted;

        const joiner = joinerArrives(wire);
        const adopted = vi.fn();
        joiner.sync.onFloorAdopted = adopted;
        // The lowest id on the floor, and still not its host: it holds only
        // the seed's floor, so it asks for the party's and waits for it.
        expect(joiner.sync.isHosting()).toBe(false);
        expect(joiner.sync.hostId()).toBe(INCUMBENT);
        expect(joiner.session.snapshotRequests).toBe(1);
        expect(joiner.sync.myTurn()).toBe(false);

        incumbent.session.presence = [dungeonPresence(JOINER, 1)];
        wire.flush();
        for (const client of [incumbent, joiner]) client.sync.reevaluateHost();
        wire.flush();

        expect(adopted).toHaveBeenCalledOnce();
        expect(adopted).toHaveBeenCalledWith(expect.objectContaining({ seq: played }), 'cold-join');
        expect(joiner.sync.appliedSeq()).toBe(played);
        expect(joiner.sync.enemyStates()).toEqual(world);
        expect(joiner.sync.myTurn()).toBe(true);
        // The incumbent never stood aside, never asked for anybody's floor
        // and never replaced its own.
        expect(incumbent.sync.isHosting()).toBe(true);
        expect(incumbent.sync.hostId()).toBe(INCUMBENT);
        expect(joiner.sync.hostId()).toBe(INCUMBENT);
        expect(incumbent.session.snapshotRequests).toBe(0);
        expect(incumbentAdopted).not.toHaveBeenCalled();
        expect(incumbent.sync.enemyStates()).toEqual(world);
        expect(incumbent.sync.desync()).toBeNull();
        expect(joiner.sync.desync()).toBeNull();
    });

    it('keeps the floor with the incumbent when the joiner’s presence beats its request', () => {
        const wire = new FakeWire();
        const incumbent = incumbentPlaysAlone(wire);
        const world = incumbent.sync.enemyStates();
        const incumbentAdopted = vi.fn();
        incumbent.sync.onFloorAdopted = incumbentAdopted;

        // The joiner's scene publishes where it is while it is still loading
        // enemies, seconds before it builds floor sync and asks: the
        // incumbent has only presence to go on. It stood aside on that until
        // 2027-01-01; now it waits for word of a floor that went further.
        const joinerLink = join(wire, JOINER);
        incumbent.session.presence = [dungeonPresence(JOINER, 1)];
        incumbent.sync.reevaluateHost();
        expect(incumbent.sync.hostId()).toBe(INCUMBENT);

        joinerLink.session.presence = [dungeonPresence(INCUMBENT, 1)];
        joinerLink.sync.startFloor(1, undefined, { joiningInProgress: true });
        joinerLink.sync.seedExpectedPeers(SPAWNS);
        joinerLink.sync.seedFloorEnemies(ROSTER);
        wire.flush();

        // The request is what says the joiner has no floor to give.
        expect(incumbent.sync.isHosting()).toBe(true);
        expect(incumbent.sync.hostId()).toBe(INCUMBENT);
        expect(incumbentAdopted).not.toHaveBeenCalled();
        expect(incumbent.sync.enemyStates()).toEqual(world);
        expect(joinerLink.sync.isHosting()).toBe(false);
        expect(joinerLink.sync.hostId()).toBe(INCUMBENT);
        expect(joinerLink.sync.appliedSeq()).toBe(incumbent.sync.appliedSeq());
        expect(joinerLink.sync.enemyStates()).toEqual(world);

        vi.advanceTimersByTime(BALANCE.floorHostHandoverTimeoutMs);
        wire.flush();
        expect(incumbent.sync.desync()).toBeNull();
        expect(joinerLink.sync.desync()).toBeNull();
    });

    it('claims the floor from the adopted seq when the incumbent leaves', () => {
        const wire = new FakeWire();
        const incumbent = incumbentPlaysAlone(wire);
        const joiner = joinerArrives(wire);
        joiner.sync.onFloorAdopted = vi.fn();
        incumbent.session.presence = [dungeonPresence(JOINER, 1)];
        wire.flush();
        const adoptedSeq = joiner.sync.appliedSeq();
        expect(adoptedSeq).toBeGreaterThan(0);

        // The incumbent's client is gone before the joiner has done a thing.
        joiner.session.presence = [];
        joiner.sync.reevaluateHost();
        expect(joiner.sync.isHosting()).toBe(true);
        // Numbered on from the party's stream, not restarted from the seed's
        // floor — and the floor it hosts is the party's.
        expect(joiner.session.sent).toEqual([
            { seq: adoptedSeq + 1, floor: 1, body: { kind: 'hostChanged', hostId: JOINER } },
        ]);
        expect(joiner.sync.enemyStates()).toEqual(incumbent.sync.enemyStates());
    });

    it('rejoins the election once the host has ordered its first intent, and the floor goes with it', () => {
        const wire = new FakeWire();
        const incumbent = incumbentPlaysAlone(wire);
        const world = incumbent.sync.enemyStates();
        const joiner = joinerArrives(wire);
        joiner.sync.onFloorAdopted = vi.fn();
        incumbent.session.presence = [dungeonPresence(JOINER, 1)];
        wire.flush();

        // The re-announce the scene sends on adopting is the joiner's first
        // intent. Until the host orders it, the joiner stays benched…
        joiner.sync.reportMove({ x: 5, y: 5 }, 0);
        joiner.sync.reevaluateHost();
        expect(joiner.sync.isHosting()).toBe(false);
        wire.flush();
        const synced = incumbent.sync.appliedSeq();
        expect(joiner.sync.appliedSeq()).toBe(synced);

        // …and after it, the election is the ordinary one again. The lowest
        // id takes the floor at the seq the party reached, so the hand-off
        // carries the party's world rather than a fresh one.
        joiner.sync.reevaluateHost();
        incumbent.sync.reevaluateHost();
        wire.flush();
        expect(joiner.sync.isHosting()).toBe(true);
        expect(incumbent.sync.isHosting()).toBe(false);
        expect(incumbent.sync.hostId()).toBe(JOINER);
        expect(joiner.session.sent[0]).toEqual(
            { seq: synced + 1, floor: 1, body: { kind: 'hostChanged', hostId: JOINER } },
        );
        expect(incumbent.sync.appliedSeq()).toBe(joiner.sync.appliedSeq());
        expect(incumbent.sync.enemyStates()).toEqual(world);
        expect(joiner.sync.enemyStates()).toEqual(world);
        expect(incumbent.sync.desync()).toBeNull();
        expect(joiner.sync.desync()).toBeNull();
    });

    it('hosts the floor it built when nobody else is on it', () => {
        const wire = new FakeWire();
        const joiner = join(wire, JOINER);
        joiner.sync.startFloor(1, undefined, { joiningInProgress: true });
        expect(joiner.sync.isHosting()).toBe(true);
        expect(joiner.session.snapshotRequests).toBe(0);
    });

    it('claims the floor it built if the party leaves it while it waits', () => {
        const wire = new FakeWire();
        const joiner = join(wire, JOINER);
        joiner.session.presence = [dungeonPresence(INCUMBENT, 1)];
        joiner.sync.startFloor(1, undefined, { joiningInProgress: true });
        expect(joiner.sync.isHosting()).toBe(false);
        // Nobody answers, and the incumbent leaves. The scene stops calling
        // `reevaluateHost` while input is closed, so the sweep is what sees it.
        joiner.session.presence = [];
        vi.advanceTimersByTime(BALANCE.floorSnapshotRequestHoldMs);
        expect(joiner.sync.isHosting()).toBe(true);
        expect(joiner.sync.myTurn()).toBe(true);
    });
});
