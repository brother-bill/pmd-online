import { vi } from 'vitest';

vi.mock('phaser', async () =>
    (await import('../../../../testing/phaser.mock')).phaserModuleMock(),
);

import { DungeonScene } from './dungeon.scene';
import type { StrikeIntent } from './host-strike';
import type { HostStrikeOutcome } from '../../multiplayer/lib/floor-host';
import type { FloorSyncService } from '../../multiplayer/services/floor-sync.service';
import { EntityGrid } from '../lib/turn-system/entity-grid';
import type { DungeonEntity } from '../lib/turn-system/entity-types';
import { RemotePeerEntity } from '../lib/turn-system/remote-peer-entity';
import { chebyshev } from '../../../shared/lib/grid/grid-util';
import type { GridPosition } from '../../../shared/types/grid';
import { FLOOR_SEED, SHEET } from '../../../../testing/party-strike.harness';
import { FakeNet, dungeonPresence } from '../../../../testing/floor-sync-net.harness';
import { type CoopClient, FIGHT, GUEST, HOST, SPAWNS, coopClient, waitUntilRound } from '../../../../testing/coop-client.harness';

/**
 * In-game report 2026-12-28: from the moment a player came onto a party
 * floor, no move and no regular attack did anything, though each move's PP
 * was spent. What they threw still worked.
 *
 * A member who loads slowly is dropped from the floor's roster, a wild
 * Pokémon fighting the first one in takes the tile they are about to appear
 * on, and they are then seated on it all the same. The host could stand no
 * copy of them there, so it refused every strike they sent.
 */

type Call = (...args: unknown[]) => unknown;
const call = (scene: DungeonScene, method: string, ...args: unknown[]) =>
    ((DungeonScene.prototype as unknown as Record<string, Call>)[method]).call(scene, ...args);

const ENTRY = SPAWNS[1].pos;
/** The foe the arriving player swings at, beside their entry tile. */
const IN_FRONT = { ...FIGHT, enemyId: 'enemy-1', pos: { x: ENTRY.x, y: ENTRY.y + 1 } };
/** Its owner never misses, so what the strike did is the strike's reach alone. */
const SURE = { ...SHEET, moveLinks: [], statuses: ['sureShot'] };

describe('a member who comes onto a floor where a wild stands on their entry tile', () => {
    let net: FakeNet;
    let clients: CoopClient[];

    beforeEach(() => {
        vi.useFakeTimers();
        net = new FakeNet();
        clients = [];
    });

    afterEach(async () => {
        for (const client of clients) await client.stop();
        vi.useRealTimers();
    });

    async function settle(ms: number): Promise<void> {
        for (let spent = 0; spent < ms; spent += 500) {
            net.flush();
            await vi.advanceTimersByTimeAsync(500);
        }
        net.flush();
    }

    const gridOf = (client: CoopClient) => (client.engine as unknown as { entityGrid: EntityGrid }).entityGrid;

    /** The host's scene around its engine, as far as resolving a teammate's action goes. */
    function hostScene(host: CoopClient): DungeonScene {
        return Object.assign(Object.create(DungeonScene.prototype), {
            turnEngine: host.engine,
            entityGrid: gridOf(host),
            floorSync: host.sync,
            playerAdapter: host.player,
            peerMirrors: new Map(),
            run: { floorSeed: () => FLOOR_SEED, sparring: () => null },
            runLevelCap: () => undefined,
            session: { selfId: HOST, isActive: () => true, peers: () => host.session.peers() },
            dungeonTurnStore: { addMessage: host.log, floorNumber: () => 1 },
        }) as DungeonScene;
    }

    /** The host, fighting alone, with the slow loader seated on the tile the wild took meanwhile. */
    async function arrived() {
        const host = coopClient(net, HOST, GUEST, waitUntilRound(6), { spawns: SPAWNS, fight: FIGHT }, { enemy: true, others: [IN_FRONT] });
        clients.push(host);
        vi.spyOn(host.engine, 'isWalkable').mockReturnValue(true);
        vi.spyOn(host.engine, 'isWalkableFor').mockReturnValue(true);
        Object.assign(host.store, { addDamageTrace: vi.fn() });
        const wild = host.enemy!;
        wild.waitForAction = ctx =>
            Promise.resolve(ctx.canMoveTo(wild, ENTRY)
                ? { type: 'move' as const, targetPosition: { ...ENTRY }, direction: 'left' as const }
                : { type: 'wait' as const });
        host.engine.onEnemyActed = (enemy, action) => {
            if (action.type === 'move') host.sync.hostAnnounceEnemyAction(enemy.id, 'move', 'left', { ...action.targetPosition! });
        };
        // Their presence still names the floor above.
        host.session.presence = [dungeonPresence(GUEST, 0)];
        await settle(20_000);
        expect(host.sync.peerSharedPos(GUEST)).toBeNull();
        expect(gridOf(host).getAt(ENTRY)).toBe(wild);

        host.session.presence = [dungeonPresence(GUEST, 1)];
        host.session.onFloorIntent?.(
            { from: GUEST, floor: 1, seq: 1, sentAt: 0, intent: { kind: 'move', to: { ...ENTRY }, roomIndex: 0, spd: 1 } },
            GUEST,
        );
        await settle(500);
        expect(host.sync.peerSharedPos(GUEST)).toEqual(ENTRY);
        const [target] = host.others;
        target.stats.hp = target.stats.maxHp = 500;
        return { host, target, scene: hostScene(host) };
    }

    const swing = (moveName?: string): StrikeIntent => ({
        kind: 'strike', ...(moveName ? { moveName } : {}), direction: 'down', sheet: SURE, hitDelayMs: 0, animMs: 0,
    });

    it.each([['a move', 'Quick Attack'], ['the regular attack', undefined]])('%s of theirs still lands', async (_what, moveName) => {
        const { target, scene } = await arrived();
        const outcome = call(scene, 'resolveTeammateStrike', GUEST, 2, swing(moveName)) as HostStrikeOutcome | string;
        expect(typeof outcome === 'string' ? outcome : outcome.strikes[0].hits.map(hit => hit.targetEnemyId)).toEqual([target.id]);
        expect(target.stats.hp).toBeLessThan(500);
    });

    it('a throw of theirs lands, as it always did', async () => {
        const { target, scene } = await arrived();
        const outcome = call(scene, 'resolveThrow', GUEST, 2, {
            kind: 'throwItem', itemKey: 'gravelerock', direction: 'down', sheet: SURE, hitDelayMs: 0, animMs: 0,
        });
        expect(typeof outcome).toBe('object');
        expect(target.stats.hp).toBeLessThan(500);
    });

    it('a strike is made from the tile the floor has them on, not from where their mirror was last able to stand', async () => {
        const { host, target, scene } = await arrived();
        const behind = { x: ENTRY.x, y: ENTRY.y - 1 };
        const mirror = new RemotePeerEntity(GUEST, 'Pikachu', 12, { ...behind });
        gridOf(host).add(mirror);
        (scene as unknown as { peerMirrors: Map<string, RemotePeerEntity> }).peerMirrors.set(GUEST, mirror);
        call(scene, 'resolveTeammateStrike', GUEST, 2, swing());
        expect(target.stats.hp).toBeLessThan(500);
        // The mirror keeps the tile it holds, and the wild its own.
        expect(gridOf(host).getAt(behind)).toBe(mirror);
        expect(gridOf(host).getAt(ENTRY)).toBe(host.enemy);
    });
});

describe('the member seated on a wild’s tile steps off it', () => {
    const ground = { getTileAt: (x: number, y: number) => (x >= 0 && y >= 0 && x < 12 && y < 12 ? { type: 2 } : undefined) };

    /** Our own game as a guest, standing on `at`, with the party's floor as `sync` has it. */
    function guestScene(sync: FloorSyncService, at: GridPosition) {
        const grid = new EntityGrid();
        const leader = {
            id: 'player', isPlayer: true, isAlly: false, position: { ...at }, stats: { hp: 20 },
            warpTo: (to: GridPosition) => void (leader.position = { ...to }),
        } as unknown as DungeonEntity;
        grid.add(leader);
        const scene = Object.assign(Object.create(DungeonScene.prototype), {
            entityGrid: grid, playerAdapter: leader, floorSync: sync, lastMoveCommitAt: 0, selfDriftStrikes: 0,
            session: { selfId: GUEST, isActive: () => true },
            dungeonRenderer: { getDataManager: () => ground },
            dungeonState: { getStairLocations: () => [] },
            floorWidth: () => 12, roomIndexAt: () => 0,
        }) as DungeonScene;
        return { scene, leader };
    }

    /** A guest's floor, following a host that has a wild at `wild`. */
    function guestFloor(wild: GridPosition) {
        const { session, sync } = new FakeNet().client(GUEST);
        session.presence = [dungeonPresence(HOST, 1)];
        sync.startFloor(1);
        sync.seedExpectedPeers(SPAWNS);
        sync.seedFloorEnemies([{ ...FIGHT, pos: wild }]);
        return { session, sync };
    }

    it('to free ground, and tells the host where', () => {
        const { session, sync } = guestFloor(ENTRY);
        const { scene, leader } = guestScene(sync, ENTRY);
        call(scene, 'reconcileSelfPosition');
        const to = leader.position;
        expect(chebyshev(to, ENTRY)).toBe(1);
        expect(to).not.toEqual(SPAWNS[0].pos);
        expect(session.intentsSent.map(({ intent }) => intent)).toEqual([expect.objectContaining({ kind: 'move', to })]);
        sync.stopFloor();
    });

    it('and stays where it is when the wild stands beside it', () => {
        const { session, sync } = guestFloor(FIGHT.pos);
        const { scene, leader } = guestScene(sync, ENTRY);
        call(scene, 'reconcileSelfPosition');
        expect(leader.position).toEqual(ENTRY);
        expect(session.intentsSent).toEqual([]);
        sync.stopFloor();
    });

    it('a late joiner whose entry tile a wild holds in the party’s floor steps off it as it takes that floor', () => {
        const { sync } = guestFloor(FIGHT.pos);
        const { scene, leader } = guestScene(sync, ENTRY);
        call(scene, 'stepOffOccupiedSpawn', {
            peers: { [HOST]: { peerId: HOST, pos: SPAWNS[0].pos } },
            enemies: { 'enemy-0': { pos: { ...ENTRY }, hp: 30, dir: 'down' } },
        });
        expect(chebyshev(leader.position, ENTRY)).toBe(1);
        sync.stopFloor();
    });
});
