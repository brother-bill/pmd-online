import { vi } from 'vitest';

vi.mock('phaser', async () =>
    (await import('../../../../testing/phaser.mock')).phaserModuleMock(),
);

import { TestBed } from '@angular/core/testing';
import { floorStateHash, initialFloorState } from '../lib/floor-state';
import type { FloorSimState } from '../lib/floor-state';
import { FLOOR_SWEEP_INTERVAL_MS, INTENT_RESEND_INTERVAL_MS } from '../lib/protocol';
import type { FloorEvent, GridPos } from '../lib/protocol';
import { FloorSyncService } from './floor-sync.service';
import { PartySessionService } from './party-session.service';
import {
    FAKE_SELF_ID,
    FakeNet,
    FakeSession,
    dungeonPresence,
} from '../../../../testing/floor-sync-net.harness';

/**
 * The CLIENT half of a broken wall (Absolute Mover): `reportWallBreak` up,
 * the ordered `wallBroken` down, the snapshot's ledger for whoever was not
 * there. The reducer and the host's arbitration are floor-wall-break.spec.ts;
 * what the scene does with each callback (open the wall, dig the buried item
 * out) is the dungeon's wall-break-replay.spec.ts. Pinned here:
 *
 * - the intent goes out before the breaker's step, and is re-sent until the
 *   host has ordered it;
 * - `onWallBroken` fires once per wall on every client, the breaker's
 *   included, however many times the wall is reported;
 * - a late joiner adopts the broken walls with the floor;
 * - a snapshot that never heard of one of OUR walls gets it re-sent.
 */

const HOST = 'aaa-host';
const GUEST = 'bbb-guest';
const LATE = 'ccc-late';
const WALL: GridPos = { x: 4, y: 7 };
const OTHER_WALL: GridPos = { x: 9, y: 2 };
const SPAWNS = [
    { peerId: HOST, pos: { x: 5, y: 5 }, roomIndex: 0 },
    { peerId: GUEST, pos: { x: 6, y: 5 }, roomIndex: 0 },
    { peerId: LATE, pos: { x: 7, y: 5 }, roomIndex: 0 },
];

const shared = (sync: FloorSyncService) => (sync as unknown as { state: FloorSimState }).state;

describe('a broken wall reaches every client, exactly once', () => {
    let net: FakeNet;
    let clients: { id: string; sync: FloorSyncService; broken: GridPos[]; synced: GridPos[][] }[];

    beforeEach(() => {
        vi.useFakeTimers();
        net = new FakeNet();
        clients = [];
    });

    afterEach(() => {
        for (const { sync } of clients) sync.stopFloor();
        vi.useRealTimers();
    });

    function join(id: string, others: string[], options?: { joiningInProgress?: boolean }) {
        const { session, sync } = net.client(id);
        session.presence = others.map(peer => dungeonPresence(peer, 1));
        const client = { id, sync, broken: [] as GridPos[], synced: [] as GridPos[][] };
        // After `startFloor`, which clears every scene callback.
        sync.startFloor(1, undefined, options);
        sync.onWallBroken = at => void client.broken.push(at);
        sync.onFloorWallsSynced = walls => void client.synced.push(walls);
        sync.seedExpectedPeers(SPAWNS.filter(spawn => spawn.peerId === id || others.includes(spawn.peerId)));
        clients.push(client);
        return { ...client, session };
    }

    function pair() {
        const host = join(HOST, [GUEST]);
        const guest = join(GUEST, [HOST]);
        net.flush();
        expect(host.sync.isHosting()).toBe(true);
        expect(guest.sync.isHosting()).toBe(false);
        return { host, guest };
    }

    it('goes out before the step onto it, and the host orders it before that step', () => {
        const { host, guest } = pair();
        guest.session.intentsSent = [];
        host.session.sent = [];

        // The scene's order: the engine breaks the wall inside the step's
        // commit (`onWallBroken` → `reportWallBreak`), and the step itself is
        // mirrored after it.
        guest.sync.reportWallBreak(WALL);
        guest.sync.reportMove(WALL, undefined, 1);
        net.flush();

        expect(guest.session.intentsSent.map(e => e.intent.kind)).toEqual(['breakWall', 'move']);
        const kinds = host.session.sent.map(e => e.body.kind);
        expect(kinds.indexOf('wallBroken')).toBeGreaterThanOrEqual(0);
        expect(kinds.indexOf('wallBroken')).toBeLessThan(kinds.indexOf('peerMoved'));
    });

    it('opens the wall on every client, the breaker included, once', () => {
        const { host, guest } = pair();

        guest.sync.reportWallBreak(WALL);
        net.flush();

        expect(host.broken).toEqual([WALL]);
        expect(guest.broken).toEqual([WALL]);
        expect(guest.sync.wallBreakPending(WALL)).toBe(false);
        expect(shared(guest.sync).brokenWalls).toEqual(['4,7']);
        expect(floorStateHash(shared(guest.sync))).toBe(floorStateHash(shared(host.sync)));
    });

    it('two players breaking one wall, and a repeat of it, open it once', () => {
        const { host, guest } = pair();

        // Both reach the same rock before either hears of the other's break.
        guest.sync.reportWallBreak(WALL);
        host.sync.reportWallBreak(WALL);
        net.flush();
        // …and a repeat after it is open is not even sent.
        guest.session.intentsSent = [];
        guest.sync.reportWallBreak(WALL);
        net.flush();

        expect(guest.session.intentsSent).toEqual([]);
        expect(host.broken).toEqual([WALL]);
        expect(guest.broken).toEqual([WALL]);
        expect(host.session.sent.filter(e => e.body.kind === 'wallBroken')).toHaveLength(1);
        expect(floorStateHash(shared(guest.sync))).toBe(floorStateHash(shared(host.sync)));
    });

    it('the host’s own break goes round its own queue like anybody’s', () => {
        const { host, guest } = pair();

        host.sync.reportWallBreak(OTHER_WALL);
        net.flush();

        expect(host.broken).toEqual([OTHER_WALL]);
        expect(guest.broken).toEqual([OTHER_WALL]);
        expect(host.session.sent.find(e => e.body.kind === 'wallBroken')?.body).toEqual({
            kind: 'wallBroken', at: OTHER_WALL, by: HOST,
        });
    });

    it('a late joiner adopts the walls the party broke before it came', () => {
        const { host, guest } = pair();
        guest.sync.reportWallBreak(WALL);
        host.sync.reportWallBreak(OTHER_WALL);
        net.flush();

        host.session.presence = [dungeonPresence(GUEST, 1), dungeonPresence(LATE, 1)];
        guest.session.presence = [dungeonPresence(HOST, 1), dungeonPresence(LATE, 1)];
        const late = join(LATE, [HOST, GUEST], { joiningInProgress: true });
        net.flush();

        // The joiner generated these walls standing from the seed, and the
        // snapshot is how it learns they are open: the whole list, sorted
        // by tile key ("4,7" before "9,2"), through the one wholesale callback.
        expect(late.synced.at(-1)).toEqual([WALL, OTHER_WALL]);
        // Nothing was ordered while it watched, so nothing fires one by one.
        expect(late.broken).toEqual([]);
        expect(shared(late.sync).brokenWalls).toEqual(['4,7', '9,2']);
        expect(floorStateHash(shared(late.sync))).toBe(floorStateHash(shared(host.sync)));
    });
});

describe('a wall break is re-sent until the host has ordered it', () => {
    let sync: FloorSyncService;
    let session: FakeSession;

    beforeEach(() => {
        vi.useFakeTimers();
        TestBed.configureTestingModule({
            providers: [{ provide: PartySessionService, useClass: FakeSession }],
        });
        sync = TestBed.inject(FloorSyncService);
        session = TestBed.inject(PartySessionService) as unknown as FakeSession;
        session.presence = [dungeonPresence(HOST, 1)];
        sync.startFloor(1);
        sync.seedExpectedPeers([
            { peerId: FAKE_SELF_ID, pos: { x: 5, y: 5 }, roomIndex: 0 },
            { peerId: HOST, pos: { x: 6, y: 5 }, roomIndex: 0 },
        ]);
        expect(sync.isHosting()).toBe(false);
        session.intentsSent = [];
    });

    afterEach(() => {
        sync.stopFloor();
        vi.useRealTimers();
    });

    const fromHost = (seq: number, body: FloorEvent['body']) =>
        session.onFloorEvent!({ seq, floor: 1, body }, HOST);

    it('repeats the same intent while nothing comes back, and stops once it is ordered', async () => {
        sync.reportWallBreak(WALL);
        expect(sync.wallBreakPending(WALL)).toBe(true);

        await vi.advanceTimersByTimeAsync(INTENT_RESEND_INTERVAL_MS + FLOOR_SWEEP_INTERVAL_MS);
        expect(session.intentsSent.length).toBeGreaterThan(1);
        // The same seq every time: a resend, never a second report.
        for (const sent of session.intentsSent) {
            expect(sent.intent).toEqual({ kind: 'breakWall', at: WALL });
            expect(sent.seq).toBe(session.intentsSent[0].seq);
        }

        const broken: GridPos[] = [];
        sync.onWallBroken = at => void broken.push(at);
        fromHost(1, { kind: 'wallBroken', at: WALL, by: FAKE_SELF_ID });
        fromHost(2, { kind: 'intentsSeen', through: { [FAKE_SELF_ID]: session.intentsSent[0].seq! } });
        expect(broken).toEqual([WALL]);
        expect(sync.wallBreakPending(WALL)).toBe(false);

        session.intentsSent = [];
        await vi.advanceTimersByTimeAsync((INTENT_RESEND_INTERVAL_MS + FLOOR_SWEEP_INTERVAL_MS) * 2);
        expect(session.intentsSent).toEqual([]);
    });

    it('a teammate’s break of the same wall settles ours too', () => {
        sync.reportWallBreak(WALL);
        fromHost(1, { kind: 'wallBroken', at: WALL, by: GUEST });
        expect(sync.wallBreakPending(WALL)).toBe(false);
    });

    it('a repeat of an ordered wall is ordered again and fires nothing', () => {
        const broken: GridPos[] = [];
        sync.onWallBroken = at => void broken.push(at);
        fromHost(1, { kind: 'wallBroken', at: WALL, by: GUEST });
        fromHost(2, { kind: 'wallBroken', at: WALL, by: HOST });
        expect(broken).toEqual([WALL]);
        expect(shared(sync).seq).toBe(2);
    });

    it('a snapshot without one of our walls gets it again; one still queued is not sent twice', () => {
        // Ordered and acknowledged: the outbox has let it go.
        sync.reportWallBreak(WALL);
        const seq = session.intentsSent[0].seq!;
        fromHost(1, { kind: 'wallBroken', at: WALL, by: FAKE_SELF_ID });
        fromHost(2, { kind: 'intentsSeen', through: { [FAKE_SELF_ID]: seq } });
        // Still in flight: the outbox holds it.
        sync.reportWallBreak(OTHER_WALL);
        session.intentsSent = [];

        // A host whose floor never heard of either (it took over from a
        // stream it never saw), at our seq and round, whose snapshot we
        // take as the floor.
        const synced: GridPos[][] = [];
        sync.onFloorWallsSynced = walls => void synced.push(walls);
        const state = shared(sync);
        session.onSnapshot!(
            {
                ...initialFloorState(1, HOST),
                seq: state.seq,
                round: state.round,
                peers: state.peers,
                intentSeen: { [FAKE_SELF_ID]: seq },
            },
            HOST,
        );
        vi.advanceTimersByTime(0);

        expect(synced).toEqual([[]]);
        expect(session.intentsSent.map(e => e.intent)).toEqual([{ kind: 'breakWall', at: WALL }]);
        expect(sync.wallBreakPending(WALL)).toBe(true);
        expect(sync.wallBreakPending(OTHER_WALL)).toBe(true);
    });

    it('forgets its walls with the floor', () => {
        sync.reportWallBreak(WALL);
        sync.stopFloor();
        session.presence = [dungeonPresence(HOST, 2)];
        sync.startFloor(2);
        expect(sync.wallBreakPending(WALL)).toBe(false);
    });
});
