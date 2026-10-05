import { describe, expect, it, vi } from 'vitest';

import { DungeonScene } from './dungeon.scene';
import { EntityGrid } from '../../../shared/lib/dungeon/turn-system/entity-grid';
import { createEntityStats } from '../../../shared/lib/dungeon/turn-system/entity-stats-factory';
import { RemotePeerEntity } from '../../../shared/lib/dungeon/turn-system/remote-peer-entity';
import type {
    DungeonEntity,
    GridPosition,
} from '../../../shared/lib/dungeon/turn-system/entity-types';

/**
 * Co-op race: the guest has optimistically committed a local walk into a
 * tile which the host's enemy phase claimed first. The enemy event reaches
 * the guest before its moveRejected echo, so replay must use the reducer's
 * still-committed self position to free the tile synchronously. Waiting for
 * the ordinary drift loop leaves equal reducers with unequal live replicas.
 */
describe('host-ordered enemy movement versus an optimistic local player', () => {
    function entity(id: string, position: GridPosition, isPlayer = false): DungeonEntity {
        return {
            id,
            speciesName: isPlayer ? 'Pikachu' : 'Rattata',
            pokemonId: isPlayer ? '0025' : '0019',
            position: { ...position },
            direction: 'down',
            stats: createEntityStats(isPlayer ? 'Pikachu' : 'Rattata', 5),
            moves: ['Tackle'],
            isPlayer,
            isAlly: false,
            statuses: [],
            waitForAction: () => Promise.resolve({ type: 'wait' }),
            executeAction: () => Promise.resolve(),
            destroy: () => undefined,
        };
    }

    const replayMove = (
        scene: DungeonScene,
        action: { enemyId: string; to: GridPosition },
    ) =>
        (DungeonScene.prototype as unknown as Record<string, (...args: unknown[]) => unknown>)[
            'applyReplicatedEnemyAction'
        ].call(scene, { ...action, action: 'move', direction: 'down' });

    it('rolls the guest back before committing the authoritative enemy step', () => {
        const grid = new EntityGrid();
        const committed = { x: 5, y: 24 };
        const contested = { x: 4, y: 25 };
        const player = entity('player', contested, true) as DungeonEntity & {
            warpTo: ReturnType<typeof vi.fn>;
        };
        player.warpTo = vi.fn((to: GridPosition) => {
            player.position = { ...to };
        });
        const enemy = entity('enemy-0', { x: 4, y: 24 });
        grid.add(player);
        grid.add(enemy);

        const messages: unknown[] = [];
        const applyReplicatedEnemyMove = vi.fn((_id: string, to: GridPosition) => {
            grid.claimStep(enemy, { ...enemy.position }, to);
        });
        const scene = Object.assign(Object.create(DungeonScene.prototype), {
            entityGrid: grid,
            playerAdapter: player,
            floorSync: {
                isHosting: () => false,
                selfSharedPos: () => ({ ...committed }),
            },
            // No shopkeeper on this board: the rollback has nobody to trade back
            turnEngine: { applyReplicatedEnemyMove, swapBackShopkeeper: () => false },
            lastReportedPos: { ...contested },
            dungeonTurnStore: { addMessage: (message: unknown) => void messages.push(message) },
        }) as DungeonScene;

        replayMove(scene, { enemyId: enemy.id, to: contested });

        expect(player.warpTo).toHaveBeenCalledExactlyOnceWith(committed);
        expect(player.position).toEqual(committed);
        expect(enemy.position).toEqual(contested);
        expect(grid.getAt(committed)).toBe(player);
        expect(grid.getAt(contested)).toBe(enemy);
        expect(applyReplicatedEnemyMove).toHaveBeenCalledExactlyOnceWith(
            enemy.id,
            contested,
            'down',
        );
        expect(messages).toHaveLength(1);
    });

    it('does not warp when the committed rollback tile is occupied by a real body', () => {
        const grid = new EntityGrid();
        const contested = { x: 4, y: 25 };
        const committed = { x: 5, y: 24 };
        const player = entity('player', contested, true) as DungeonEntity & {
            warpTo: ReturnType<typeof vi.fn>;
        };
        player.warpTo = vi.fn();
        grid.add(player);
        grid.add(entity('enemy-1', committed));

        const scene = Object.assign(Object.create(DungeonScene.prototype), {
            entityGrid: grid,
            playerAdapter: player,
            lastReportedPos: { ...contested },
            dungeonTurnStore: { addMessage: vi.fn() },
        }) as DungeonScene;
        const rollback = (
            DungeonScene.prototype as unknown as Record<string, (...args: unknown[]) => unknown>
        )['rollbackPlayerTo'];

        expect(rollback.call(scene, committed)).toBe(false);
        expect(player.warpTo).not.toHaveBeenCalled();
        expect(player.position).toEqual(contested);
        expect(grid.getAt(contested)).toBe(player);
    });

    it('moves peer collision mirrors from ordered positions before presence catches up', () => {
        const grid = new EntityGrid();
        const mirror = new RemotePeerEntity('guest', 'Pikachu', 5, { x: 3, y: 3 });
        grid.add(mirror);
        const scene = Object.assign(Object.create(DungeonScene.prototype), {
            entityGrid: grid,
            peerMirrors: new Map([['guest', mirror]]),
        }) as DungeonScene;
        const reconcile = (
            DungeonScene.prototype as unknown as Record<string, (...args: unknown[]) => unknown>
        )['reconcileCommittedPeerPosition'];

        reconcile.call(scene, 'guest', { x: 4, y: 3 });

        expect(mirror.position).toEqual({ x: 4, y: 3 });
        expect(grid.getAt({ x: 3, y: 3 })).toBeUndefined();
        expect(grid.getAt({ x: 4, y: 3 })).toBe(mirror);
    });
});
