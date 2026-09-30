import { TestBed } from '@angular/core/testing';
import { BALANCE } from '../../../shared/config/balance.config';
import { electHost } from '../../../shared/lib/multiplayer/host-election';
import { FloorEventJournal } from '../../../shared/lib/multiplayer/floor-event-journal';
import { initialFloorState } from '../../../shared/lib/multiplayer/floor-state';
import type { FloorSimState } from '../../../shared/lib/multiplayer/floor-state';
import type {
    FloorEvent,
    FloorHistoryPage,
    FloorHistoryRequest,
} from '../../../shared/lib/multiplayer/protocol';
import { FloorSyncService } from './floor-sync.service';
import { PartySessionService } from './party-session.service';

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

        it('re-anchors a peer that is AHEAD of the new host, instead of ignoring it forever', () => {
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
            // Without the re-anchor everything below is a "duplicate" and is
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
