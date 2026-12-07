import { FakeNet, dungeonPresence } from '../../../../testing/floor-sync-net.harness';
import { FIGHT, GUEST, HOST, SPAWNS } from '../../../../testing/coop-client.harness';

/**
 * Doubled speed doubles movement, not acts (owner 2026-12-06, from the
 * Discord pass: "if you get a speed up you can still only act once, but
 * move twice"). The reducer spends the whole round on an act
 * (`RoundSpend`); this is the guest's own gate, which has to agree BEFORE
 * the host's echo, or a sped-up guest gets a second input the host then
 * refuses.
 */
describe('co-op: a sped-up guest acts once a round', () => {
    function pair() {
        const net = new FakeNet();
        const clients = [HOST, GUEST].map(id => {
            const { session, sync } = net.client(id);
            session.presence = [dungeonPresence(id === HOST ? GUEST : HOST, 1)];
            sync.startFloor(1);
            sync.seedExpectedPeers(SPAWNS);
            sync.seedFloorEnemies([FIGHT]);
            return sync;
        });
        net.flush();
        const [host, guest] = clients;
        expect(host.isHosting()).toBe(true);
        expect(guest.myTurn()).toBe(true);
        return { net, host, guest };
    }

    it('an act in flight shuts the gate at once, even as the round\'s first action', () => {
        const { net, host, guest } = pair();
        // Round 0 teaches the floor this guest's speed: an allowance is
        // learned from their own echoed spends, and until then it is 1.
        guest.reportMove({ x: 6, y: 6 }, 0, 2);
        guest.submitIntent({ kind: 'wait', spd: 2 });
        host.submitIntent({ kind: 'wait' });
        net.flush();
        expect(guest.round()).toBe(1);
        expect(guest.myTurn()).toBe(true);

        // A bag item goes out as an act wait: nothing more this round,
        // before the host has even answered (0 spent + 1 in flight is
        // under an allowance of 2, which is what let a second act through).
        guest.submitIntent({ kind: 'wait', spd: 2, act: true });
        expect(guest.myTurn()).toBe(false);
        net.flush();
        expect(guest.myTurn()).toBe(false);
    });

    it('a step leaves the second action, and that one may be an act', () => {
        const { net, guest } = pair();
        guest.reportMove({ x: 6, y: 6 }, 0, 2);
        net.flush();
        expect(guest.myTurn()).toBe(true);
        guest.submitIntent({ kind: 'wait', spd: 2, act: true });
        net.flush();
        expect(guest.myTurn()).toBe(false);
    });

    it('a plain wait in flight is one action of two, as a step is', () => {
        const { net, guest } = pair();
        guest.reportMove({ x: 6, y: 6 }, 0, 2);
        net.flush();
        guest.submitIntent({ kind: 'wait', spd: 2 });
        net.flush();
        expect(guest.myTurn()).toBe(false);

        const fresh = pair();
        fresh.guest.submitIntent({ kind: 'wait', spd: 2 });
        fresh.net.flush();
        expect(fresh.guest.myTurn()).toBe(true);
    });
});
