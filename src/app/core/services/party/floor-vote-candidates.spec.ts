vi.mock('phaser', async () =>
    (await import('../../../../testing/phaser.mock')).phaserModuleMock(),
);
import { TestBed } from '@angular/core/testing';
import { FloorSyncService } from './floor-sync.service';
import { PartySessionService } from './party-session.service';
import { FakeSession, FAKE_SELF_ID, dungeonPresence } from '../../../../testing/floor-sync-net.harness';

/** Voting shares election eligibility, including benches and cold joins. */
describe('floor vote candidates', () => {
    let sync: FloorSyncService;
    let session: FakeSession;
    beforeEach(() => {
        vi.useFakeTimers();
        TestBed.configureTestingModule({ providers: [{ provide: PartySessionService, useClass: FakeSession }] });
        sync = TestBed.inject(FloorSyncService);
        session = TestBed.inject(PartySessionService) as unknown as FakeSession;
        session.presence = [dungeonPresence('bbb-peer', 1), dungeonPresence('ccc-other-floor', 2)];
        sync.startFloor(1);
        sync.seedExpectedPeers([
            { peerId: FAKE_SELF_ID, pos: { x: 1, y: 1 }, roomIndex: 0 },
            { peerId: 'bbb-peer', pos: { x: 2, y: 1 }, roomIndex: 0 },
        ]);
    });
    afterEach(() => { sync.stopFloor(); TestBed.resetTestingModule(); vi.useRealTimers(); });

    it('matches election, removes departures, and excludes peers on another floor', () => {
        expect(sync.floorHostCandidates(1)).toEqual([FAKE_SELF_ID, 'bbb-peer']);
        expect(sync.currentHostId()).toBe(sync.floorHostCandidates(1)[0]);
        session.presence = [dungeonPresence('ccc-other-floor', 2)];
        expect(sync.floorHostCandidates(1)).toEqual([FAKE_SELF_ID]);
    });

    it('excludes a snapshot requester until its bench expires', async () => {
        (sync as unknown as { benchSnapshotRequester(peer: string): void }).benchSnapshotRequester('bbb-peer');
        expect(sync.floorHostCandidates(1)).toEqual([FAKE_SELF_ID]);
        await vi.advanceTimersByTimeAsync(60000);
        expect(sync.floorHostCandidates(1)).toEqual([FAKE_SELF_ID, 'bbb-peer']);
    });

    it('does not seat a cold joiner while another eligible peer holds the floor', () => {
        Object.assign(sync, { coldJoin: true, streamAuthor: null, host: null });
        expect(sync.floorHostCandidates(1)).toEqual(['bbb-peer']);
    });
});
