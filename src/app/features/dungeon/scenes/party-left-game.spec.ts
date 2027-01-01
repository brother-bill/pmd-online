import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

vi.mock('phaser', async () =>
    (await import('../../../../testing/phaser.mock')).phaserModuleMock(),
);

import { dungeonPresence, FakeNet } from '../../../../testing/floor-sync-net.harness';
import { BALANCE } from '../../../shared/config/balance.config';
import { FLOOR_SWEEP_INTERVAL_MS, SWEEP_STRIKES_GONE, SWEEP_STRIKES_HUB } from '../../multiplayer/lib/protocol';
import { DungeonScene } from './dungeon.scene';

/**
 * A teammate's page closes in the middle of a floor: the log says who left,
 * once, when the host's presence sweep takes them off it. Real
 * `FloorSyncService`s on one fake wire, wired by the scene's own
 * `startMultiplayerFloor` over a stand-in.
 */

const FLOOR = 3;
const DUNGEON = 'far-amp-plains';
const LEFT = 'dungeon.log.party.left-game';
const HOST = 'aaa-host';
const GUEST = 'bbb-guest';
const THIRD = 'ccc-third';
const NAMES: Record<string, string> = { [HOST]: 'Ada', [GUEST]: 'Ben', [THIRD]: 'Cy' };

type Line = [key: string, params?: Record<string, unknown>];
type Member = ReturnType<typeof member>;

function member(net: FakeNet, id: string) {
    const { session, sync } = net.client(id);
    const departed: { presence: { peerId: string; name: string }; leftAt: number }[] = [];
    Object.assign(session, { isActive: () => true, departedPeers: () => departed });
    const lines: Line[] = [];
    const scene = Object.assign(Object.create(DungeonScene.prototype) as object, {
        session,
        floorSync: sync,
        run: { consumeJoiningInProgress: () => false, sparring: () => null, describeForParty: () => ({ dungeonId: DUNGEON }) },
        exitPlace: 0,
        pendingEscortCompletions: [],
        enemies: [],
        roomIndexAt: () => 0,
        dungeonState: { getShopTiles: () => [] },
        dungeonTurnStore: { floorNumber: () => FLOOR, addMessage: (...line: Line) => void lines.push(line) },
    });
    // Getters on the scene, so defined rather than assigned
    Object.defineProperties(scene, {
        bossFloor: { value: { onSharedScene: vi.fn() } },
        floorWeather: { value: { adopt: vi.fn(), goLive: vi.fn() } },
    });
    return { id, session, sync, scene, lines, departed };
}

describe('a teammate whose page closes on a dungeon floor', () => {
    let net: FakeNet;
    let party: Member[];

    beforeEach(() => {
        vi.useFakeTimers();
        vi.spyOn(console, 'debug').mockImplementation(() => undefined);
        net = new FakeNet();
        party = [];
    });

    afterEach(() => {
        for (const { sync } of party) sync.stopFloor();
        vi.useRealTimers();
        vi.restoreAllMocks();
    });

    /** `ids` stand on one floor, in a shared round. */
    function onOneFloor(...ids: string[]): Member[] {
        party = ids.map(id => member(net, id));
        for (const { id, session, scene, sync } of party) {
            session.presence = ids.filter(other => other !== id).map(other => dungeonPresence(other, FLOOR));
            (scene as unknown as { startMultiplayerFloor(): void }).startMultiplayerFloor();
            sync.seedExpectedPeers(ids.map((peerId, i) => ({ peerId, pos: { x: 1 + i, y: 1 }, roomIndex: 0 })));
        }
        net.flush();
        return party;
    }

    /** The page of `gone` closes: nothing more from it, and every link to it drops. */
    function closePage(gone: Member, name = NAMES[gone.id]): void {
        gone.sync.stopFloor();
        for (const { id, session, departed } of party) {
            if (id === gone.id) continue;
            net.cut(gone.id, id);
            session.presence = session.presence.filter(peer => peer.peerId !== gone.id);
            departed.push({ presence: { peerId: gone.id, name }, leftAt: Date.now() });
        }
    }

    /** `count` sweeps go by, with the scene's own ask who hosts now. */
    async function sweeps(count: number): Promise<void> {
        for (let i = 0; i < count; i++) {
            for (const { sync } of party) if (sync.isSyncing()) sync.reevaluateHost();
            net.flush();
            await vi.advanceTimersByTimeAsync(FLOOR_SWEEP_INTERVAL_MS);
            net.flush();
        }
    }

    /** Long past every sweep and grace. */
    const longAfter = () => sweeps(SWEEP_STRIKES_HUB + Math.ceil(BALANCE.coopStrandedGraceMs / FLOOR_SWEEP_INTERVAL_MS) + 2);

    it('is named once when the floor host goes, by the one who hosts now', async () => {
        const [host, guest] = onOneFloor(HOST, GUEST);
        closePage(host);
        expect(guest.lines).toEqual([]);

        await longAfter();
        expect(guest.sync.isHosting()).toBe(true);
        expect(guest.sync.roundPeers().map(peer => peer.peerId)).toEqual([GUEST]);
        expect(guest.lines).toEqual([[LEFT, { name: 'Ada' }]]);
    });

    it('is named when the sweep takes them off, and not before', async () => {
        const [host, guest] = onOneFloor(HOST, GUEST);
        closePage(guest);
        await sweeps(SWEEP_STRIKES_GONE - 1);
        expect(host.lines).toEqual([]);
        await sweeps(1);
        expect(host.lines).toEqual([[LEFT, { name: 'Ben' }]]);
    });

    it.each([HOST, THIRD])('is named once on every screen left in a party of three (%s goes)', async id => {
        onOneFloor(HOST, GUEST, THIRD);
        closePage(party.find(one => one.id === id)!);
        await longAfter();
        for (const { lines } of party.filter(one => one.id !== id)) expect(lines).toEqual([[LEFT, { name: NAMES[id] }]]);
    });

    it('is "a teammate" when we never learned their name', async () => {
        const [host, guest] = onOneFloor(HOST, GUEST);
        closePage(guest, '');
        await longAfter();
        expect(host.lines).toEqual([[LEFT, { name: { key: 'dungeon.log.party.a-teammate' } }]]);
    });

    it.each([
        ['in town', { location: 'hub' as const }],
        ['on another floor', { floor: FLOOR + 1 }],
        ['on the same floor number of another dungeon', { dungeonId: 'tiny-woods' }],
    ])('says nothing of one the sweep takes off for being %s', async (_where, change) => {
        const [host, guest] = onOneFloor(HOST, GUEST);
        guest.sync.stopFloor();
        host.session.presence = [{ ...dungeonPresence(GUEST, FLOOR), ...change }];
        await sweeps(SWEEP_STRIKES_HUB + 1);
        expect(host.sync.roundPeers().map(peer => peer.peerId)).not.toContain(guest.id);
        expect(host.lines).toEqual([]);
    });

    it('leaves one who left after a request to the line that says so', async () => {
        const [host, guest] = onOneFloor(HOST, GUEST);
        guest.sync.reportLeftRun();
        net.flush();
        closePage(guest);
        await longAfter();
        expect(host.lines.map(([key]) => key)).toEqual(['dungeon.log.party.left-run']);
    });

    it('says nothing in a spar, where the seat forfeits', async () => {
        const [host, guest] = onOneFloor(HOST, GUEST);
        vi.spyOn(host.sync, 'isSparringFloor').mockReturnValue(true);
        closePage(guest);
        await longAfter();
        expect(host.lines).toEqual([]);
    });
});
