import { vi } from 'vitest';

// EventBus wraps a Phaser EventEmitter and the real bundle can't boot under
// jsdom, so the package is stubbed — from the ONE shared factory, which has
// real emitter semantics (see `src/testing/phaser.mock.ts`).
vi.mock('phaser', async () =>
    (await import('../../../../../testing/phaser.mock')).phaserModuleMock(),
);

import { describe, expect, it } from 'vitest';
import { DungeonStateManager } from '../dungeon-state';
import { TurnEngine } from './turn-engine';
import { EntityGrid } from './entity-grid';
import { createEntityStats } from './entity-stats-factory';
import type { DungeonEntity } from './entity-types';
import type { GridPosition } from '../../../../shared/types/grid';

/**
 * `debugPlaceStairs`, the `__pmdTestApi.placeStairs` hook (#5511 part 4).
 *
 * `boss-scene-party.spec.ts` lays a staircase one tile beside each leader
 * and steps onto it for the real stairs prompt on two clients. So the hook
 * has to lay the floor's ORDINARY way down (the one `stairsOffer` reads as
 * plain, never the hidden or sealed one), and has to refuse a tile the
 * step could not land on, or the spec's press is a turn to face somebody.
 */

const LEADER: GridPosition = { x: 3, y: 3 };
const WALL: GridPosition = { x: 3, y: 2 };

function makeEngine() {
    const state = new DungeonStateManager();
    const grid = new EntityGrid();
    const playerAdapter = {
        id: 'player',
        speciesName: 'Pikachu',
        pokemonId: '0025',
        position: { ...LEADER },
        direction: 'down' as const,
        stats: createEntityStats('Pikachu', 5),
        moves: ['Tackle'],
        isPlayer: true,
        isAlly: false,
        statuses: [],
    };
    const engine = new TurnEngine(
        { inventory: () => [], addMessage: () => undefined, syncEntities: () => undefined } as never,
        grid,
        // Open floor (type 2) everywhere but one wall above the leader.
        { getTileAt: (x: number, y: number) => ({ type: x === WALL.x && y === WALL.y ? 0 : 2 }) } as never,
        playerAdapter as never,
        state,
    );
    return { engine, state, grid, playerAdapter };
}

function body(id: string, at: GridPosition): DungeonEntity {
    return { id, position: { ...at }, stats: createEntityStats('Rattata', 5) } as unknown as DungeonEntity;
}

describe('debugPlaceStairs (the placeStairs debug hook, #5511 part 4)', () => {
    it('lays the ordinary staircase beside the leader and reports the tile', () => {
        const { engine, state } = makeEngine();

        expect(engine.debugPlaceStairs(1, 0)).toEqual({ x: 4, y: 3 });
        expect(state.getTileStateAt(4, 3)?.hasStairs).toEqual({ direction: 'down', hidden: false, seen: true, sealed: false });
    });

    it('is the floor’s plain exit to the stairs offer once the leader stands on it', () => {
        const { engine, playerAdapter } = makeEngine();
        const at = engine.debugPlaceStairs(0, 1)!;

        playerAdapter.position = { ...at };
        expect(engine.stairsOffer()).toEqual({ kind: 'plain', at, beside: false });
    });

    it('refuses the leader’s own tile, a wall and an occupied tile, and lays nothing', () => {
        const { engine, state, grid } = makeEngine();
        grid.add(body('enemy-0', { x: 2, y: 3 }));

        expect(engine.debugPlaceStairs(0, 0)).toBeNull();
        expect(engine.debugPlaceStairs(0, -1)).toBeNull();
        expect(engine.debugPlaceStairs(-1, 0)).toBeNull();
        for (const at of [LEADER, WALL, { x: 2, y: 3 }]) {
            expect(state.getTileStateAt(at.x, at.y)?.hasStairs, `${at.x},${at.y}`).toBeUndefined();
        }
    });
});
