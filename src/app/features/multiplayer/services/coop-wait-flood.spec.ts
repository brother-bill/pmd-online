import { TestBed } from '@angular/core/testing';
import { BALANCE } from '../../../shared/config/balance.config';
import { FloorSyncService } from './floor-sync.service';
import { PartySessionService } from './party-session.service';
import { FAKE_SELF_ID, FakeSession, dungeonPresence } from '../../../../testing/floor-sync-net.harness';

/**
 * Launch-day issue report (2026-12-02, "Super high ping… we are literally on
 * the same local network"): the last 8 s of the host's event log were
 * `intent-out #N wait (self-host)` → `host-validate wait from me →
 * REJECTED/no-op` → an `intentsSeen` event SENT, about twelve times a
 * second, and it went on after the teammate had left.
 *
 * The scene passes a downed, stairs-waiting or cutscene-watching player's
 * turn every presence tick (100 ms), and the engine's out-of-play loop
 * commits a wait every 350 ms. Each one was numbered, refused by the host
 * (allowance spent) and still acknowledged with an ordered broadcast to the
 * whole party, into the data channel every other message waits behind. One
 * wait per player per round is all the host can use.
 */

const SELF = FAKE_SELF_ID;
const PEER = 'bbb-peer';
/** In combat range of both spawns, so the round waits on both players. */
const FIGHT = { enemyId: 'enemy-0', pos: { x: 7, y: 5 }, dir: 'down', species: 'Rattata', level: 5, shiny: false };
const SPAWNS = [
    { peerId: SELF, pos: { x: 5, y: 5 }, roomIndex: 0 },
    { peerId: PEER, pos: { x: 6, y: 5 }, roomIndex: 0 },
];

describe('a held or auto-repeated wait sends one intent per round, never a flood', () => {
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

    function startFight(): void {
        session.presence = [dungeonPresence(PEER, 1)];
        sync.startFloor(1);
        sync.seedExpectedPeers(SPAWNS);
        sync.seedFloorEnemies([FIGHT]);
    }

    it('the floor host: a spent round puts nothing more on the wire, however often the wait repeats', () => {
        startFight();
        expect(sync.isHosting()).toBe(true);
        sync.submitIntent({ kind: 'wait' });
        expect(sync.roundDiagnostics()?.turn.spent).toBe(1);
        expect(sync.round()).toBe(0);
        session.sent = [];

        // Three seconds of the presence tick's auto-pass.
        for (let tick = 0; tick < 30; tick++) sync.submitIntent({ kind: 'wait' });

        expect(session.sent.map(event => event.body.kind)).toEqual([]);
        expect(sync.intentDeliveryStats()).toMatchObject({ pending: 0, waitsHeldBack: 30 });
    });

    it('the floor host: the next round takes the next wait at once', () => {
        startFight();
        sync.submitIntent({ kind: 'wait' });
        for (let tick = 0; tick < 5; tick++) sync.submitIntent({ kind: 'wait' });
        // The teammate's turn ends the round.
        session.onFloorIntent?.({ from: PEER, floor: 1, intent: { kind: 'wait' }, sentAt: Date.now(), seq: 1 }, PEER);
        expect(sync.round()).toBe(1);
        session.sent = [];

        sync.submitIntent({ kind: 'wait' });

        expect(session.sent.map(event => event.body.kind)).toContain('peerWaited');
        expect(sync.roundDiagnostics()?.turn.spent).toBe(1);
    });

    it('a guest: one wait goes to the host per round, the repeats stay home', () => {
        const host = '000-host';
        session.presence = [dungeonPresence(host, 1)];
        sync.startFloor(1);
        sync.seedExpectedPeers([
            { peerId: host, pos: { x: 6, y: 5 }, roomIndex: 0 },
            { peerId: SELF, pos: { x: 5, y: 5 }, roomIndex: 0 },
        ]);
        sync.seedFloorEnemies([FIGHT]);
        expect(sync.isHosting()).toBe(false);

        for (let tick = 0; tick < 30; tick++) sync.submitIntent({ kind: 'wait' });

        expect(session.intentsSent.map(envelope => envelope.intent.kind)).toEqual(['wait']);
        expect(sync.intentDeliveryStats().waitsHeldBack).toBe(29);
    });
});

describe('the floor host never waits forever on a teammate (launch day 2026-12-02)', () => {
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

    it('a teammate whose presence says "in a cutscene" for good is passed once the reader hold is over', async () => {
        session.presence = [{ ...dungeonPresence(PEER, 1), inCutscene: 1 }];
        sync.startFloor(1);
        sync.seedExpectedPeers(SPAWNS);
        sync.seedFloorEnemies([FIGHT]);
        sync.submitIntent({ kind: 'wait' });
        expect(sync.round()).toBe(0);

        // Inside the hold the watcher is exempt, as before.
        await vi.advanceTimersByTimeAsync(BALANCE.coopTurnTimeoutMs + 1_000);
        expect(sync.round()).toBe(0);

        await vi.advanceTimersByTimeAsync(BALANCE.partySceneWait.readerHoldMs + BALANCE.coopTurnClockRetryMs);
        expect(sync.round()).toBe(1);
        const passed = session.sent.filter(event => event.body.kind === 'peerWaited' && event.body.peerId === PEER);
        expect(passed.map(event => event.body)).toEqual([{ kind: 'peerWaited', peerId: PEER, timedOut: true }]);
    });
});
