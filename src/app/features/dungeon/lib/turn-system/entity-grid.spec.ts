import { describe, expect, it, vi } from 'vitest';
import { EntityGrid } from './entity-grid';
import type { DungeonEntity } from './entity-types';
import type { GridPosition } from '../../../../shared/types/grid';

function ent(id: string, x: number, y: number, over: Partial<DungeonEntity> = {}): DungeonEntity {
    return {
        id,
        speciesName: id,
        pokemonId: '0000',
        position: { x, y },
        direction: 'down',
        moves: [],
        isPlayer: false,
        isAlly: false,
        stats: { hp: 10, maxHp: 10 },
        waitForAction: () => Promise.resolve({ type: 'wait' as const }),
        executeAction: () => Promise.resolve(),
        destroy: () => undefined,
        ...over,
    } as unknown as DungeonEntity;
}

/**
 * The one-entity-per-tile invariant. Every occupancy check in the game
 * (canMoveTo, AI pathing, the leader/ally swap) trusts this index — an
 * entity silently dropped from it becomes a ghost that others walk onto.
 */
describe('EntityGrid keeps one entity per tile', () => {
    it('refuses to add onto an occupied tile instead of evicting the occupant', () => {
        vi.spyOn(console, 'error').mockImplementation(() => undefined);
        const grid = new EntityGrid();
        const first = ent('first', 3, 3);
        const second = ent('second', 3, 3);

        expect(grid.add(first)).toBe(true);
        expect(grid.add(second)).toBe(false);
        // The original occupant is still indexed — not silently replaced
        expect(grid.getAt({ x: 3, y: 3 })?.id).toBe('first');
        expect(grid.getById('second')).toBeUndefined();
        vi.restoreAllMocks();
    });

    it('refuses a step onto an occupied tile and leaves the mover put', () => {
        vi.spyOn(console, 'error').mockImplementation(() => undefined);
        const grid = new EntityGrid();
        const mover = ent('mover', 1, 1);
        const blocker = ent('blocker', 2, 1);
        grid.add(mover);
        grid.add(blocker);

        expect(grid.moveEntity(mover, { x: 1, y: 1 }, { x: 2, y: 1 })).toBe(false);
        expect(mover.position).toEqual({ x: 1, y: 1 });
        expect(grid.getAt({ x: 1, y: 1 })?.id).toBe('mover');
        expect(grid.getAt({ x: 2, y: 1 })?.id).toBe('blocker');
        vi.restoreAllMocks();
    });

    it('a normal step frees the old tile and claims the new one', () => {
        const grid = new EntityGrid();
        const mover = ent('mover', 1, 1);
        grid.add(mover);

        expect(grid.moveEntity(mover, { x: 1, y: 1 }, { x: 2, y: 2 })).toBe(true);
        expect(grid.getAt({ x: 1, y: 1 })).toBeUndefined();
        expect(grid.getAt({ x: 2, y: 2 })?.id).toBe('mover');
    });

    it('removing an entity never clears a tile someone else now holds', () => {
        const grid = new EntityGrid();
        const gone = ent('gone', 4, 4);
        grid.add(gone);
        grid.remove(gone);

        // Same tile, new owner — removing the OLD entity again must not
        // evict them (the stale-key delete that cascaded the corruption).
        const fresh = ent('fresh', 4, 4);
        expect(grid.add(fresh)).toBe(true);
        grid.remove(gone);
        expect(grid.getAt({ x: 4, y: 4 })?.id).toBe('fresh');
    });

    it('re-adding an entity at a new tile leaves no phantom occupancy behind', () => {
        const grid = new EntityGrid();
        const wanderer = ent('wanderer', 5, 5);
        grid.add(wanderer);

        wanderer.position = { x: 9, y: 9 } as GridPosition;
        expect(grid.add(wanderer)).toBe(true);
        // The old tile must be free — a lingering key is an invisible wall
        expect(grid.getAt({ x: 5, y: 5 })).toBeUndefined();
        expect(grid.getAt({ x: 9, y: 9 })?.id).toBe('wanderer');
    });

    it('swapping trades two tiles without losing either entity', () => {
        const grid = new EntityGrid();
        const leader = ent('player', 1, 1, { isPlayer: true });
        const ally = ent('ally-1', 2, 1, { isAlly: true });
        grid.add(leader);
        grid.add(ally);

        grid.swapEntities(leader, ally);

        expect(grid.getAt({ x: 2, y: 1 })?.id).toBe('player');
        expect(grid.getAt({ x: 1, y: 1 })?.id).toBe('ally-1');
        expect(leader.position).toEqual({ x: 2, y: 1 });
        expect(ally.position).toEqual({ x: 1, y: 1 });
    });
});
