import { vi } from 'vitest';

// EventBus wraps a Phaser EventEmitter and the real bundle can't boot under
// jsdom, so the package is stubbed — from the ONE shared factory, which has
// real emitter semantics. Never re-inline a stub emitter here; see
// `src/testing/phaser.mock.ts` for why an inert one is dangerous.
vi.mock('phaser', async () =>
    (await import('../../../../../testing/phaser.mock')).phaserModuleMock(),
);

import { TurnEngine } from './turn-engine';
import { EntityGrid } from './entity-grid';
import { createEntityStats } from './entity-stats-factory';
import type { DungeonEntity } from './entity-types';

/**
 * `debugClearEnemies` — the `__pmdTestApi.clearEnemies` hook (doc 11).
 *
 * Small, but worth locking: the point of the hook is that it is the KILL
 * path, not a second teardown. A version that only emptied `this.enemies`
 * would look identical from the store and leave every cleared Pokemon in the
 * spatial index — still blocking tiles, still answering `entityAtScan`, and
 * still holding a sprite — which is precisely the kind of ghost the probes
 * that use this hook would then blame on the ally AI.
 */

function makeEnemy(id: string, x: number): DungeonEntity {
    const stats = createEntityStats('Rattata', 5);
    return {
        id,
        speciesName: 'Rattata',
        pokemonId: '0019',
        position: { x, y: 3 },
        direction: 'down',
        stats,
        moves: ['Tackle'],
        isPlayer: false,
        isAlly: false,
        waitForAction: () => Promise.resolve({ type: 'wait' as const }),
        executeAction: () => Promise.resolve(),
        destroy: vi.fn(),
    } as unknown as DungeonEntity;
}

function makeEngine(enemies: DungeonEntity[]) {
    const store = {
        inventory: () => [],
        addMessage: () => undefined,
        setEndReason: vi.fn(),
        endDungeon: vi.fn(),
        syncEntities: vi.fn(),
    };
    const grid = new EntityGrid();
    for (const enemy of enemies) grid.add(enemy);

    const playerAdapter = {
        id: 'player',
        speciesName: 'Pikachu',
        pokemonId: '0025',
        position: { x: 1, y: 3 },
        direction: 'down' as const,
        stats: createEntityStats('Pikachu', 5),
        moves: ['Tackle'],
        isPlayer: true,
        isAlly: false,
        statuses: [],
        lockInput: vi.fn(),
    };

    const engine = new TurnEngine(
        store as never,
        grid,
        { getTileAt: () => null } as never,
        playerAdapter as never,
        {} as never,
    );
    engine.setEnemies(enemies);
    return { engine, grid, store };
}

describe('debugClearEnemies (the clearEnemies debug hook, doc 11)', () => {
    it('takes every wild Pokemon off the floor and says how many', () => {
        const enemies = [makeEnemy('enemy-0', 4), makeEnemy('enemy-1', 6)];
        const { engine } = makeEngine(enemies);

        expect(engine.getAllEnemies()).toHaveLength(2);
        expect(engine.debugClearEnemies()).toBe(2);
        expect(engine.getAllEnemies()).toEqual([]);
    });

    it('goes through the kill path — grid, sprite and all', () => {
        const enemy = makeEnemy('enemy-0', 4);
        const { engine, grid } = makeEngine([enemy]);

        expect(grid.getAt({ x: 4, y: 3 })).toBe(enemy);
        engine.debugClearEnemies();

        // The tile is free again, not merely unlisted.
        expect(grid.getAt({ x: 4, y: 3 })).toBeUndefined();
        expect(enemy.destroy).toHaveBeenCalled();
    });

    it('is a no-op on a floor that already has nothing on it', () => {
        const { engine } = makeEngine([]);
        expect(engine.debugClearEnemies()).toBe(0);
    });
});
