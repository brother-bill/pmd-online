import { vi } from 'vitest';

// EventBus wraps a Phaser EventEmitter and the real bundle can't boot under
// jsdom, so the package is stubbed from the ONE shared factory.
vi.mock('phaser', async () =>
    (await import('../../../../../testing/phaser.mock')).phaserModuleMock(),
);

import { describe, expect, it } from 'vitest';
import { TurnEngine } from './turn-engine';
import { EntityGrid } from './entity-grid';
import { createEntityStats } from './entity-stats-factory';
import type { DungeonEntity } from './entity-types';
import type { GridPosition } from '../../../../shared/types/grid';

/**
 * A copied enemy the host placed (doc 51 §3 C).
 *
 * `addEnemy` destroys a body whose tile is taken, which is right for a spawn
 * this client rolled and wrong for one the HOST placed: the enemy then stood
 * on every screen but this one, and nothing ever put it back. And a roster
 * repair's re-species must never leave the floor one enemy short, because
 * every removal runs the annihilation check a boss floor is won by.
 */

type Placeable = DungeonEntity & { warpTo(pos: GridPosition): void; destroyed: boolean };

function makeEngine() {
    const store = {
        syncEntities: () => undefined,
        addMessage: () => undefined,
        setEndReason: vi.fn(),
    };
    const grid = new EntityGrid();
    const playerAdapter = {
        id: 'player',
        speciesName: 'Pikachu',
        pokemonId: '0025',
        position: { x: 1, y: 1 },
        direction: 'down' as const,
        stats: createEntityStats('Pikachu', 20),
        moves: ['Tackle'],
        isPlayer: true,
        isAlly: false,
    };
    // A 20×20 open floor (tile type 2; 0 is wall, 1 the secondary liquid).
    const floor = {
        getTileAt: (x: number, y: number) =>
            x >= 0 && y >= 0 && x < 20 && y < 20 ? { type: 2 } : null,
    };
    const engine = new TurnEngine(
        store as never,
        grid,
        floor as never,
        playerAdapter as never,
        {} as never,
    );
    (engine as never as { running: boolean }).running = true;
    return { engine, grid, store };
}

function body(id: string, x: number, y: number, over: Partial<DungeonEntity> = {}): Placeable {
    const entity: Placeable = {
        id,
        speciesName: 'Rattata',
        pokemonId: '0019',
        position: { x, y },
        direction: 'down',
        stats: createEntityStats('Rattata', 5),
        moves: ['Tackle'],
        isPlayer: false,
        isAlly: false,
        destroyed: false,
        waitForAction: () => Promise.resolve({ type: 'wait' as const }),
        executeAction: () => Promise.resolve(),
        destroy: () => void (entity.destroyed = true),
        warpTo: (pos: GridPosition) => void (entity.position = { ...pos }),
        ...over,
    } as Placeable;
    return entity;
}

describe('TurnEngine.addReplicatedEnemy', () => {
    it('stands a copied enemy on the nearest free tile when a real body holds the host\'s', () => {
        const { engine, grid } = makeEngine();
        const holder = body('enemy-1', 5, 5);
        expect(engine.addEnemy(holder)).toBe(true);

        const copy = body('enemy-2', 5, 5);
        expect(engine.addReplicatedEnemy(copy)).toBe(true);

        expect(copy.destroyed).toBe(false);
        expect(copy.position).not.toEqual({ x: 5, y: 5 });
        expect(Math.max(Math.abs(copy.position.x - 5), Math.abs(copy.position.y - 5))).toBe(1);
        expect(grid.getAt(copy.position)).toBe(copy);
        expect(grid.getAt({ x: 5, y: 5 })).toBe(holder);
        expect(engine.getAllEnemies().map(e => e.id)).toEqual(['enemy-1', 'enemy-2']);
    });

    it('takes the tile itself from a teammate mirror, which always yields', () => {
        const { engine, grid } = makeEngine();
        grid.add(body('peer-x', 5, 5, { isRemotePeer: true, isAlly: true }));

        const copy = body('enemy-2', 5, 5);
        expect(engine.addReplicatedEnemy(copy)).toBe(true);
        expect(copy.position).toEqual({ x: 5, y: 5 });
        expect(grid.getAt({ x: 5, y: 5 })).toBe(copy);
    });
});

describe('TurnEngine.replaceEnemy', () => {
    it('swaps the body under the same id without ever emptying the floor', () => {
        const { engine, grid, store } = makeEngine();
        engine.setAnnihilationVictory(true);
        const won = vi.fn();
        engine.onAnnihilationVictory = won;
        const wrong = body('boss-0', 6, 6, { speciesName: 'Zubat' });
        expect(engine.addEnemy(wrong)).toBe(true);

        const right = body('boss-0', 6, 6, { speciesName: 'Pidgey' });
        expect(engine.replaceEnemy(wrong, right)).toBe(true);

        expect(wrong.destroyed).toBe(true);
        expect(engine.getAllEnemies()).toEqual([right]);
        expect(grid.getAt({ x: 6, y: 6 })).toBe(right);
        // The last enemy was never gone, so nothing was won.
        expect(won).not.toHaveBeenCalled();
        expect(store.setEndReason).not.toHaveBeenCalled();
    });
});
