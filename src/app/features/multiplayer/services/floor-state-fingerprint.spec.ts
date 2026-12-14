import { FLOOR_SWEEP_INTERVAL_MS, INTENT_RESEND_INTERVAL_MS } from '../lib/protocol';
import { FakeNet, dungeonPresence } from '../../../../testing/floor-sync-net.harness';

/**
 * `FloorSyncService.stateFingerprint` — what `mp-two-clients.mjs
 * --intent-loss` compares across two screens (doc 39 §4 step 9): the hash
 * the 5 s check sends, the seq it belongs to, and the intent watermarks.
 *
 * The middle test is the reason that scenario reads the OUTBOX as well as
 * the hash: a lost intent is an event never issued, so the two clients
 * still agree while it is missing (doc 39 §1.3). Only the sender's pending
 * entry, and the watermark that never reached it, show the loss.
 */

const HOST = '000-host';
const GUEST = 'bbb-guest';
const SPAWNS = [
    { peerId: HOST, pos: { x: 5, y: 5 }, roomIndex: 0 },
    { peerId: GUEST, pos: { x: 6, y: 5 }, roomIndex: 0 },
];

describe('FloorSyncService.stateFingerprint', () => {
    beforeEach(() => vi.useFakeTimers());
    afterEach(() => vi.useRealTimers());

    function pair() {
        const net = new FakeNet();
        const host = net.client(HOST);
        const guest = net.client(GUEST);
        host.session.presence = [dungeonPresence(GUEST, 1)];
        guest.session.presence = [dungeonPresence(HOST, 1)];
        for (const { sync } of [host, guest]) {
            sync.startFloor(1);
            sync.seedExpectedPeers(SPAWNS);
        }
        net.flush();
        expect(host.sync.isHosting()).toBe(true);
        expect(guest.sync.isHosting()).toBe(false);
        return { net, host: host.sync, guest: guest.sync };
    }

    it('is null off a floor', () => {
        const { host } = pair();
        host.stopFloor();
        expect(host.stateFingerprint()).toBeNull();
    });

    it('agrees across two clients at one seq, watermarks included', async () => {
        const { net, host, guest } = pair();
        guest.submitIntent({ kind: 'wait' });
        net.flush();
        await vi.advanceTimersByTimeAsync(500);
        net.flush();

        const seen = host.stateFingerprint();
        expect(seen?.intentSeen[GUEST]).toBe(1);
        expect(guest.stateFingerprint()).toEqual(seen);
        expect(guest.intentDeliveryStats().pending).toBe(0);
        host.stopFloor();
        guest.stopFloor();
    });

    it('cannot see a lost intent: the outbox can, and the resend closes it', async () => {
        const { net, host, guest } = pair();
        net.cut(HOST, GUEST);
        guest.submitIntent({ kind: 'wait' });
        net.flush();

        // Same seq, same hash: the loss is invisible to the comparison.
        expect(guest.stateFingerprint()).toEqual(host.stateFingerprint());
        expect(host.stateFingerprint()?.intentSeen[GUEST]).toBeUndefined();
        expect(guest.intentDeliveryStats().pending).toBe(1);

        net.heal(HOST, GUEST);
        // The resend rides the floor sweep, so the first one past its due time.
        await vi.advanceTimersByTimeAsync(Math.max(INTENT_RESEND_INTERVAL_MS, FLOOR_SWEEP_INTERVAL_MS) + 100);
        net.flush();
        await vi.advanceTimersByTimeAsync(500);
        net.flush();

        expect(host.stateFingerprint()?.intentSeen[GUEST]).toBe(1);
        expect(guest.stateFingerprint()).toEqual(host.stateFingerprint());
        expect(guest.intentDeliveryStats()).toMatchObject({ pending: 0, resends: 1, giveUps: 0 });
        host.stopFloor();
        guest.stopFloor();
    });
});
