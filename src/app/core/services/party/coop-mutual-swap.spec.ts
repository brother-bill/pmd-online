import { vi } from 'vitest';

vi.mock('phaser', async () =>
    (await import('../../../../testing/phaser.mock')).phaserModuleMock(),
);

import { floorStateHash } from '../../../shared/lib/multiplayer/floor-state';
import type { FloorSimState } from '../../../shared/lib/multiplayer/floor-state';
import type { GridPos } from '../../../shared/lib/multiplayer/protocol';
import type { FloorSyncService } from './floor-sync.service';
import { FakeNet, dungeonPresence } from '../../../../testing/floor-sync-net.harness';

/**
 * The mutual teammate swap across two clients (owner 2026-11-06, doc 10
 * §3.1): a host and a guest on one wire, each its own `FloorSyncService`,
 * every intent and event delivered between them the way the data channel
 * does. Both screens must agree on every outcome — who stands where, whose
 * turn is spent — because both apply the same ordered events.
 */

const HOST = 'aaa-host';
const GUEST = 'bbb-guest';
const SPAWNS = [
    { peerId: HOST, pos: { x: 5, y: 5 }, roomIndex: 0 },
    { peerId: GUEST, pos: { x: 6, y: 5 }, roomIndex: 0 },
];
/** In range of both: rounds are live, so a step is a turn. */
const ENEMY = { enemyId: 'enemy-0', pos: { x: 6, y: 7 }, dir: 'down', species: 'Rattata', level: 5, shiny: false };

describe('co-op: a teammate swap is mutual, and both clients agree on it', () => {
    let net: FakeNet;
    let clients: { sync: FloorSyncService; swapped: ReturnType<typeof vi.fn> }[];

    beforeEach(() => {
        vi.useFakeTimers();
        net = new FakeNet();
        clients = [];
    });

    afterEach(() => {
        for (const { sync } of clients) sync.stopFloor();
        vi.useRealTimers();
    });

    function join(id: string, partner: string) {
        const { session, sync } = net.client(id);
        session.presence = [dungeonPresence(partner, 1)];
        sync.startFloor(1);
        sync.seedExpectedPeers(SPAWNS);
        sync.seedFloorEnemies([ENEMY]);
        const swapped = vi.fn();
        sync.onSwapped = swapped;
        const client = { sync, swapped };
        clients.push(client);
        return client;
    }

    function pair() {
        const host = join(HOST, GUEST);
        const guest = join(GUEST, HOST);
        net.flush();
        expect(host.sync.isHosting()).toBe(true);
        expect(guest.sync.isHosting()).toBe(false);
        return { host, guest };
    }

    /** Where each client thinks each player stands. */
    const seats = (sync: FloorSyncService): Record<string, GridPos | null> => ({
        [HOST]: sync.peerSharedPos(HOST),
        [GUEST]: sync.peerSharedPos(GUEST),
    });

    function expectAgreement(host: FloorSyncService, guest: FloorSyncService): void {
        expect(seats(guest)).toEqual(seats(host));
        expect(guest.round()).toBe(host.round());
        const shared = (sync: FloorSyncService) => (sync as unknown as { state: FloorSimState }).state;
        expect(floorStateHash(shared(guest))).toBe(floorStateHash(shared(host)));
    }

    it('a one-sided walk is a bump on both screens: nobody moves and no turn is spent', () => {
        const { host, guest } = pair();

        guest.sync.offerSwap({ x: 5, y: 5 }, 0, 1);
        net.flush();

        for (const { sync, swapped } of [host, guest]) {
            expect(seats(sync)).toEqual({ [HOST]: { x: 5, y: 5 }, [GUEST]: { x: 6, y: 5 } });
            expect(sync.myTurn()).toBe(true);
            expect(swapped).not.toHaveBeenCalled();
        }
        expectAgreement(host.sync, guest.sync);
    });

    it('walking into each other swaps both on both screens, and spends both turns', () => {
        const { host, guest } = pair();

        guest.sync.offerSwap({ x: 5, y: 5 }, 0, 1);
        net.flush();
        host.sync.offerSwap({ x: 6, y: 5 }, 0, 1);
        net.flush();

        // Each client walks its own player, once, as the swap it is
        expect(host.swapped).toHaveBeenCalledExactlyOnceWith({ x: 6, y: 5 }, true);
        expect(guest.swapped).toHaveBeenCalledExactlyOnceWith({ x: 5, y: 5 }, true);
        for (const { sync } of [host, guest]) {
            expect(seats(sync)).toEqual({ [HOST]: { x: 6, y: 5 }, [GUEST]: { x: 5, y: 5 } });
        }
        // Both turns went into it, so the round turned over for both
        expect(host.sync.round()).toBe(1);
        expectAgreement(host.sync, guest.sync);
    });

    it('a walk into a player who already locked another action is a wall on both screens', () => {
        const { host, guest } = pair();

        host.sync.submitIntent({ kind: 'wait' });
        net.flush();
        guest.sync.offerSwap({ x: 5, y: 5 }, 0, 1);
        net.flush();

        for (const { sync, swapped } of [host, guest]) {
            expect(seats(sync)).toEqual({ [HOST]: { x: 5, y: 5 }, [GUEST]: { x: 6, y: 5 } });
            expect(swapped).not.toHaveBeenCalled();
        }
        // The guest's bump cost nothing: their turn is still theirs
        expect(guest.sync.myTurn()).toBe(true);
        expectAgreement(host.sync, guest.sync);
    });
});
