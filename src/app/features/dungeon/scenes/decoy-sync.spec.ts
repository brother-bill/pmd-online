import { vi } from 'vitest';

vi.mock('phaser', async () =>
    (await import('../../../../testing/phaser.mock')).phaserModuleMock(),
);

import { BALANCE } from '../../../shared/config/balance.config';
import type { DecoyState } from '../../multiplayer/lib/protocol';
import { DecoyEntity } from '../lib/turn-system/decoy-entity';
import { EntityGrid } from '../lib/turn-system/entity-grid';
import type { DungeonEntity } from '../lib/turn-system/entity-types';
import { reconcileDecoys, standingDecoys } from './decoy-sync';

/**
 * Decoys on a co-op floor (doc 55 §4.12): the host's board is the source,
 * every other board follows the host's list. Before this, a teammate never
 * saw a decoy at all, so they walked into a body only the host had and
 * aimed past the one the host's enemies were hitting.
 */
describe('co-op decoys — every board matches the host', () => {
    const decoyState = (over: Partial<DecoyState> = {}): DecoyState => ({
        id: 'decoy-peer-bbb-12',
        at: { x: 4, y: 5 },
        ally: true,
        hp: BALANCE.decoyHp,
        level: 9,
        ...over,
    });

    it('the host sends the decoys standing on its board, and never a fallen one', () => {
        const grid = new EntityGrid();
        const standing = new DecoyEntity('decoy-player-3', true, { x: 2, y: 2 }, 7);
        const fallen = new DecoyEntity('decoy-enemy-0-4', false, { x: 3, y: 2 }, 5);
        fallen.stats.hp = 0;
        grid.add(standing);
        grid.add(fallen);

        expect(standingDecoys(grid)).toEqual([
            { id: 'decoy-player-3', at: { x: 2, y: 2 }, ally: true, hp: BALANCE.decoyHp, level: 7 },
        ]);
        expect(standingDecoys(undefined)).toEqual([]);
    });

    it('a teammate stands the same decoy on the same tile, and it blocks the tile', () => {
        const grid = new EntityGrid();
        const { spawned, removed } = reconcileDecoys(grid, [decoyState({ hp: 12 })]);

        expect(removed).toEqual([]);
        expect(spawned).toHaveLength(1);
        const decoy = grid.getById('decoy-peer-bbb-12')!;
        expect(decoy.isDecoy).toBe(true);
        expect(decoy.isAlly).toBe(true);
        expect(decoy.stats.hp).toBe(12);
        expect(grid.getAt({ x: 4, y: 5 })).toBe(decoy);
        // Off both rosters, as the engine's own decoys are.
        expect(grid.getAllAllies()).toEqual([]);
        expect(grid.getAllEnemies()).toEqual([]);
    });

    it('a foe’s decoy stands on the foes’ side', () => {
        const grid = new EntityGrid();
        reconcileDecoys(grid, [decoyState({ id: 'decoy-enemy-2-8', ally: false })]);
        expect(grid.getById('decoy-enemy-2-8')?.isAlly).toBe(false);
    });

    it('a later list updates the HP in place and spawns nothing twice', () => {
        const grid = new EntityGrid();
        reconcileDecoys(grid, [decoyState()]);
        const first = grid.getById('decoy-peer-bbb-12');
        const again = reconcileDecoys(grid, [decoyState({ hp: 3 })]);

        expect(again.spawned).toEqual([]);
        expect(grid.getById('decoy-peer-bbb-12')).toBe(first);
        expect(first?.stats.hp).toBe(3);
    });

    it('a decoy the list no longer names has fallen: off the grid and destroyed', () => {
        const grid = new EntityGrid();
        const [decoy] = reconcileDecoys(grid, [decoyState()]).spawned;
        const destroy = vi.spyOn(decoy, 'destroy');

        const { removed } = reconcileDecoys(grid, []);

        expect(removed).toEqual([decoy]);
        expect(destroy).toHaveBeenCalled();
        expect(grid.getById(decoy.id)).toBeUndefined();
        expect(grid.getAt({ x: 4, y: 5 })).toBeUndefined();
    });

    it('a tile held here waits for the next list instead of stacking two bodies', () => {
        const grid = new EntityGrid();
        const ghost = { id: 'peer-ccc', position: { x: 4, y: 5 }, stats: { hp: 10 } } as unknown as DungeonEntity;
        grid.add(ghost);

        expect(reconcileDecoys(grid, [decoyState()]).spawned).toEqual([]);
        expect(grid.getAt({ x: 4, y: 5 })).toBe(ghost);

        grid.remove(ghost);
        expect(reconcileDecoys(grid, [decoyState()]).spawned).toHaveLength(1);
    });
});
