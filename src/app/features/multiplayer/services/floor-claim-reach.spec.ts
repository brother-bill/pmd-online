vi.mock('phaser', async () =>
    (await import('../../../../testing/phaser.mock')).phaserModuleMock(),
);

import { BALANCE } from '../../../shared/config/balance.config';
import { FakeNet, dungeonPresence } from '../../../../testing/floor-sync-net.harness';
import { FloorHost } from '../lib/floor-host';
import { applyEvent, floorItemAt, initialFloorState, isItemClaimed, seedMissionFloorItems, upsertPeer } from '../lib/floor-state';
import type { FloorSimState } from '../lib/floor-state';
import { parseFloorEvent } from '../lib/parse';
import type { FloorEventBody, FloorIntent } from '../lib/protocol';
import type { FloorSyncService } from './floor-sync.service';

/**
 * The host gives a floor item only to somebody within reach of it (doc 100
 * §4.8), by the rule and the tolerance a drop already has. A refusal for
 * distance undoes the claimant's pickup and takes the item from nobody.
 */

const HOST = 'aaa-host';
const PEER = 'bbb-peer';
const OTHER = 'ccc-other';
const REACH = BALANCE.throwRange;
const AT = { x: 20, y: 20 };
const claim = (over: Partial<Extract<FloorIntent, { kind: 'claimItem' }>> = {}): FloorIntent =>
    ({ kind: 'claimItem', at: AT, itemKey: 'oran_berry', ...over });

function floor(peerAt: { x: number; y: number }): FloorSimState {
    const state = upsertPeer(initialFloorState(2, HOST, ['find']), HOST, { x: 60, y: 60 }, 0);
    return upsertPeer(state, PEER, peerAt, 0);
}
const verdict = (state: FloorSimState, from: string, intent = claim(), reach?: () => number): FloorEventBody =>
    new FloorHost(2, 0, reach).validate(state, from, intent)[0].body;

describe('the host and a claim', () => {
    it('grants one from the tile, and from as far as a drop may land', () => {
        expect(verdict(floor(AT), PEER)).toMatchObject({ kind: 'itemClaimed', peerId: PEER });
        expect(verdict(floor({ x: AT.x + REACH, y: AT.y }), PEER)).toMatchObject({ kind: 'itemClaimed' });
    });

    it('refuses one from farther, and the item stays unclaimed', () => {
        const state = floor({ x: AT.x + REACH + 1, y: AT.y });
        const [event] = new FloorHost(2).validate(state, PEER, claim());
        expect(event.body).toEqual({ kind: 'itemClaimRejected', peerId: PEER, at: AT, itemKey: 'oran_berry', outOfReach: true });
        expect(isItemClaimed(applyEvent(state, event), AT)).toBe(false);
        expect(parseFloorEvent(JSON.parse(JSON.stringify(event)))).toEqual(event);
    });

    it("follows the party's own throw range, as a drop does", () => {
        const state = floor({ x: AT.x + REACH + 5, y: AT.y });
        expect(verdict(state, PEER, claim(), () => REACH + 5)).toMatchObject({ kind: 'itemClaimed' });
    });

    it('refuses one from somebody the floor has no place for, and one that only destroys the item', () => {
        expect(verdict(floor(AT), OTHER)).toMatchObject({ outOfReach: true });
        expect(verdict(floor({ x: 1, y: 1 }), PEER, claim({ consumed: true }))).toMatchObject({ outOfReach: true });
    });

    it("does not measure its own simulation's claims (a wild's pickup across the floor)", () => {
        expect(verdict(floor(AT), HOST, claim({ consumed: true }))).toMatchObject({ kind: 'itemClaimed', peerId: HOST });
    });

    it('leaves a quest item on every floor, whichever job the far claim names', () => {
        const state = seedMissionFloorItems(floor({ x: 1, y: 1 }), [
            { at: AT, itemKey: 'oran_berry', missionId: 'find', ownerPeerIds: [HOST] },
        ]);
        for (const missionId of ['find', undefined]) {
            expect(verdict(state, PEER, claim({ missionId }))).toMatchObject({ outOfReach: true });
        }
        expect(floorItemAt(state, AT)?.by).toBeUndefined();
    });

    it('answers a settled tile as before, however far the asker has walked since', () => {
        const won = applyEvent(floor(AT), new FloorHost(2).validate(floor(AT), PEER, claim())[0]);
        const later = upsertPeer(won, PEER, { x: 55, y: 55 }, 0);
        expect(verdict(later, PEER)).toMatchObject({ kind: 'itemClaimed', peerId: PEER });
        expect(verdict(upsertPeer(later, OTHER, { x: 50, y: 50 }, 0), OTHER))
            .toEqual({ kind: 'itemClaimRejected', peerId: OTHER, at: AT, itemKey: 'oran_berry' });
    });
});

describe('two games and a claim', () => {
    let syncs: FloorSyncService[] = [];
    afterEach(() => {
        for (const sync of syncs) sync.stopFloor();
        syncs = [];
        vi.useRealTimers();
    });

    function pair() {
        vi.useFakeTimers();
        const net = new FakeNet();
        const ids = [HOST, PEER, OTHER];
        const made = ids.map(id => net.client(id));
        made.forEach(({ session, sync }, i) => {
            session.presence = ids.filter(id => id !== ids[i]).map(id => dungeonPresence(id, 1));
            sync.startFloor(1);
            sync.seedExpectedPeers(ids.map((peerId, at) => ({ peerId, pos: { x: 1 + at, y: 1 }, roomIndex: 0 })));
        });
        syncs = made.map(({ sync }) => sync);
        net.flush();
        const seen = syncs.map(sync => {
            const log = { back: [] as unknown[], lost: [] as unknown[], gone: [] as unknown[] };
            sync.onClaimOutOfReach = (...args) => void log.back.push(args);
            sync.onClaimRejected = (...args) => void log.lost.push(args);
            sync.onPeerClaimedItem = at => void log.gone.push(at);
            return log;
        });
        return { net, host: syncs[0], peer: syncs[1], other: syncs[2], seen };
    }

    it('a far claim is undone for the claimant and nobody else loses the item', () => {
        const { net, peer, other, seen } = pair();
        peer.claimItem(AT, 'oran_berry', 3, undefined, { kept: true });
        net.flush();
        expect(seen[1]).toEqual({ back: [[AT, 'oran_berry', 3, true, undefined]], lost: [], gone: [] });
        expect(seen[0].gone).toEqual([]);
        expect(seen[2].gone).toEqual([]);

        // It is still there for the player who walks to it.
        other.reportMove({ x: 19, y: 20 }, 0, 1);
        other.claimItem(AT, 'oran_berry', 3, undefined, { kept: true });
        net.flush();
        expect(seen[2]).toEqual({ back: [], lost: [], gone: [] });
        expect(seen[0].gone).toEqual([AT]);
        expect(seen[1].gone).toEqual([AT]);
    });

    it('a lagging player whose steps arrive just ahead of the claim keeps the pickup', () => {
        const { net, peer, seen } = pair();
        for (let x = 3; x <= 20; x++) peer.reportMove({ x, y: 20 }, 0, 1);
        peer.claimItem(AT, 'oran_berry', 1, undefined, { kept: true });
        net.flush();
        expect(seen[1]).toEqual({ back: [], lost: [], gone: [] });
        expect(seen[2].gone).toEqual([AT]);
    });

    it('the rule holds under a host that took the floor over', () => {
        const { net, host, peer, other, seen } = pair();
        host.stopFloor();
        const gone = (sync: FloorSyncService) =>
            (sync as unknown as { session: { presence: { peerId: string }[] } }).session;
        for (const sync of [peer, other]) {
            gone(sync).presence = gone(sync).presence.filter(p => p.peerId !== HOST);
            sync.reevaluateHost();
            net.flush();
        }
        expect(peer.isHosting()).toBe(true);
        other.claimItem(AT, 'oran_berry', 1, undefined, { kept: true });
        net.flush();
        expect(seen[2].back).toEqual([[AT, 'oran_berry', 1, true, undefined]]);
        expect(seen[1].gone).toEqual([]);
    });
});
