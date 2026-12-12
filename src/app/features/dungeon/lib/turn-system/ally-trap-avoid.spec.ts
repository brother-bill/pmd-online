import { vi } from 'vitest';

// The engine half below builds a real TurnEngine, whose EventBus wraps a
// Phaser EventEmitter; the shared factory stands in for the package.
vi.mock('phaser', async () =>
    (await import('../../../../../testing/phaser.mock')).phaserModuleMock(),
);

import { Tile, TerrainType } from '../../../../shared/lib/floor-generator';
import { TrapType, trapIsHazard } from '../../../../shared/config/trap-table';
import { DungeonStateManager } from '../dungeon-state';
import { EnemyAI } from './enemy-ai';
import { EntityGrid } from './entity-grid';
import { createEntityStats } from './entity-stats-factory';
import { TurnEngine } from './turn-engine';
import type { DungeonEntity, TurnEngineContext } from './entity-types';
import type { GridPosition } from '../../../../shared/types/grid';
import { NEUTRAL_LOOT_KEY } from '../../../../shared/lib/items/floor-loot-pool';

/**
 * Partners route around a trap they can SEE (#5608).
 *
 * Before, only the Trap Avoider IQ skill steered a partner's pathing, and a
 * partner without it walked onto an armed, revealed trap exactly as the
 * leader would. Now a partner keeps off a revealed trap by default; Trap
 * Avoider still keeps it off every trap, hidden ones included; and when the
 * only way on to the leader is the trap, the partner still takes it rather
 * than stand stuck. Enemies path as before.
 *
 * A Wonder Tile is not a hazard (Discord report, 2026-12-08): it sits in the
 * trap records and is revealed from floor build, but a partner walks over it,
 * Trap Avoider or not (`trapIsHazard`).
 */

interface Trap {
    at: GridPosition;
    revealed: boolean;
    /** The row it is laid as; a plain hazard when absent. */
    type?: TrapType;
}

const isHazard = (t: Trap) => trapIsHazard(t.type ?? TrapType.Slumber);

const same = (a: GridPosition, b: GridPosition) => a.x === b.x && a.y === b.y;

function makeEntity(
    id: string,
    pos: GridPosition,
    opts: { isPlayer?: boolean; isAlly?: boolean; iq?: number; iqGroup?: string } = {},
): DungeonEntity {
    const stats = createEntityStats('Pikachu', 10);
    stats.iq = opts.iq;
    stats.iqGroup = opts.iqGroup;
    return {
        id,
        speciesName: id,
        pokemonId: '0025',
        position: { ...pos },
        direction: 'right',
        stats,
        moves: ['Tackle'],
        isPlayer: opts.isPlayer ?? false,
        isAlly: opts.isAlly ?? false,
        waitForAction: () => Promise.resolve({ type: 'wait' as const }),
        executeAction: () => Promise.resolve(),
        destroy: () => undefined,
    };
}

/** A context over a real EntityGrid, with the engine's three trap reads. */
function makeContext(entities: DungeonEntity[], walkableKeys: string[], traps: Trap[]): TurnEngineContext {
    const walkable = new Set(walkableKeys);
    const grid = new EntityGrid();
    for (const e of entities) grid.add(e);
    const isWalkable = (pos: GridPosition) => walkable.has(`${pos.x},${pos.y}`);
    return {
        isWalkable,
        getEntityAt: (pos: GridPosition) => grid.getAt(pos),
        getEntitiesById: (id: string) => entities.find(e => e.id === id),
        canMoveTo: (entity: DungeonEntity, pos: GridPosition) => {
            if (!isWalkable(pos)) return false;
            const occupant = grid.getAt(pos);
            return !occupant || occupant.id === entity.id;
        },
        hasTrapAt: (pos: GridPosition) => traps.some(t => same(t.at, pos)),
        hasTrapHazardAt: (pos: GridPosition) => traps.some(t => isHazard(t) && same(t.at, pos)),
        hasRevealedTrapAt: (pos: GridPosition) => traps.some(t => t.revealed && isHazard(t) && same(t.at, pos)),
    } as unknown as TurnEngineContext;
}

/** A 5×5 open room, x and y 0..4. */
const ROOM = Array.from({ length: 25 }, (_, i) => `${i % 5},${Math.floor(i / 5)}`);
/** A one-tile corridor along y = 0, x 0..5. */
const CORRIDOR = Array.from({ length: 6 }, (_, x) => `${x},0`);

/** Trap Avoider: IQ groups D and G, 240 IQ (`iq-skills.spec.ts`). */
const TRAP_AVOIDER = { iq: 240, iqGroup: 'D' };

/**
 * The partner two tiles left of the leader, a trap on the one tile between
 * them: the direct step is the trap.
 */
function roomCase(trap: Trap, partnerOpts: { iq?: number; iqGroup?: string } = {}) {
    const leader = makeEntity('player', { x: 3, y: 2 }, { isPlayer: true });
    const partner = makeEntity('ally', { x: 1, y: 2 }, { isAlly: true, ...partnerOpts });
    return { partner, context: makeContext([leader, partner], ROOM, [trap]) };
}

const BETWEEN = { x: 2, y: 2 };

describe('partners route around a revealed trap (#5608)', () => {
    it('walks round a revealed trap in a room, still closing on the leader', () => {
        const { partner, context } = roomCase({ at: BETWEEN, revealed: true });
        const action = EnemyAI.decide(partner, context);
        expect(action.type).toBe('move');
        expect(action.targetPosition).not.toEqual(BETWEEN);
        // A diagonal past the trap: one column nearer the leader.
        expect(action.targetPosition!.x).toBe(2);
    });

    it('does not avoid a hidden trap without Trap Avoider: it takes the direct step', () => {
        const { partner, context } = roomCase({ at: BETWEEN, revealed: false });
        expect(EnemyAI.decide(partner, context)).toMatchObject({ type: 'move', targetPosition: BETWEEN });
    });

    it('avoids a hidden trap with Trap Avoider', () => {
        const { partner, context } = roomCase({ at: BETWEEN, revealed: false }, TRAP_AVOIDER);
        const action = EnemyAI.decide(partner, context);
        expect(action.type).toBe('move');
        expect(action.targetPosition).not.toEqual(BETWEEN);
    });

    it('avoids a revealed trap with Trap Avoider too', () => {
        const { partner, context } = roomCase({ at: BETWEEN, revealed: true }, TRAP_AVOIDER);
        const action = EnemyAI.decide(partner, context);
        expect(action.type).toBe('move');
        expect(action.targetPosition).not.toEqual(BETWEEN);
    });

    it('still follows in a one-tile corridor whose only way on is the trap', () => {
        const leader = makeEntity('player', { x: 4, y: 0 }, { isPlayer: true });
        const partner = makeEntity('ally', { x: 1, y: 0 }, { isAlly: true });
        const trap = { x: 2, y: 0 };
        const context = makeContext([leader, partner], CORRIDOR, [{ at: trap, revealed: true }]);
        expect(EnemyAI.decide(partner, context)).toMatchObject({ type: 'move', targetPosition: trap });
    });

    it('prefers a longer way round over the trap when one exists', () => {
        // A corridor with a one-tile bypass loop: (2,0) holds the trap, and
        // (1,1)-(2,1)-(3,1) goes under it.
        const leader = makeEntity('player', { x: 4, y: 0 }, { isPlayer: true });
        const partner = makeEntity('ally', { x: 1, y: 0 }, { isAlly: true });
        const context = makeContext(
            [leader, partner],
            [...CORRIDOR, '1,1', '2,1', '3,1'],
            [{ at: { x: 2, y: 0 }, revealed: true }],
        );
        const action = EnemyAI.decide(partner, context);
        expect(action.type).toBe('move');
        expect(action.targetPosition).not.toEqual({ x: 2, y: 0 });
    });

    it('a Trap Avoider partner keeps off the trap even there (the skill is firm)', () => {
        const leader = makeEntity('player', { x: 4, y: 0 }, { isPlayer: true });
        const partner = makeEntity('ally', { x: 1, y: 0 }, { isAlly: true, ...TRAP_AVOIDER });
        const context = makeContext([leader, partner], CORRIDOR, [{ at: { x: 2, y: 0 }, revealed: true }]);
        expect(EnemyAI.decide(partner, context).type).toBe('wait');
    });

    it('leaves enemies as they were: a foe steps onto a revealed trap on its way', () => {
        const target = makeEntity('player', { x: 3, y: 2 }, { isPlayer: true });
        const foe = makeEntity('enemy-1', { x: 1, y: 2 });
        const context = makeContext([target, foe], ROOM, [{ at: BETWEEN, revealed: true }]);
        expect(EnemyAI.decide(foe, context)).toMatchObject({ type: 'move', targetPosition: BETWEEN });
    });
});

describe('partners walk over a Wonder Tile: it is no hazard', () => {
    const WONDER = TrapType.WonderTile;

    it('takes the direct step onto a revealed Wonder Tile in a room', () => {
        const { partner, context } = roomCase({ at: BETWEEN, revealed: true, type: WONDER });
        expect(EnemyAI.decide(partner, context)).toMatchObject({ type: 'move', targetPosition: BETWEEN });
    });

    it('a Trap Avoider partner takes it too', () => {
        const { partner, context } = roomCase({ at: BETWEEN, revealed: true, type: WONDER }, TRAP_AVOIDER);
        expect(EnemyAI.decide(partner, context)).toMatchObject({ type: 'move', targetPosition: BETWEEN });
    });

    it('crosses it in a corridor with a way round, where a trap there sends it round', () => {
        const tiles = [...CORRIDOR, '1,1', '2,1', '3,1'];
        const tile = { x: 2, y: 0 };
        const route = (trap: Trap, opts: { iq?: number; iqGroup?: string } = {}) => {
            const leader = makeEntity('player', { x: 4, y: 0 }, { isPlayer: true });
            const partner = makeEntity('ally', { x: 1, y: 0 }, { isAlly: true, ...opts });
            return EnemyAI.decide(partner, makeContext([leader, partner], tiles, [trap]));
        };
        expect(route({ at: tile, revealed: true }).targetPosition).not.toEqual(tile);
        expect(route({ at: tile, revealed: true, type: WONDER })).toMatchObject({ type: 'move', targetPosition: tile });
        expect(route({ at: tile, revealed: true, type: WONDER }, TRAP_AVOIDER)).toMatchObject({
            type: 'move',
            targetPosition: tile,
        });
    });

    it('a Trap Avoider partner crosses it in a one-tile corridor, where a trap holds it', () => {
        const leader = makeEntity('player', { x: 4, y: 0 }, { isPlayer: true });
        const partner = makeEntity('ally', { x: 1, y: 0 }, { isAlly: true, ...TRAP_AVOIDER });
        const tile = { x: 2, y: 0 };
        const context = makeContext([leader, partner], CORRIDOR, [{ at: tile, revealed: true, type: WONDER }]);
        expect(EnemyAI.decide(partner, context)).toMatchObject({ type: 'move', targetPosition: tile });
    });

    it('a context with no hazard predicate still treats every trap as one under Trap Avoider', () => {
        const { partner, context } = roomCase({ at: BETWEEN, revealed: false, type: WONDER }, TRAP_AVOIDER);
        delete (context as { hasTrapHazardAt?: unknown }).hasTrapHazardAt;
        const action = EnemyAI.decide(partner, context);
        expect(action.type).toBe('move');
        expect(action.targetPosition).not.toEqual(BETWEEN);
    });
});

describe('trapIsHazard', () => {
    it('is false for the Wonder Tile and true for every trap row and an unknown id', () => {
        expect(trapIsHazard(TrapType.WonderTile)).toBe(false);
        for (const type of Object.values(TrapType)) {
            if (type !== TrapType.WonderTile) expect(trapIsHazard(type)).toBe(true);
        }
        expect(trapIsHazard('NoSuchTrap')).toBe(true);
    });
});

describe('TurnEngine.hasRevealedTrapAt reads the floor trap records', () => {
    /** A 6×3 corridor, the walkable row at y = 1. */
    function floorTiles(): Tile[][] {
        const tiles: Tile[][] = [];
        for (let x = 0; x < 6; x++) {
            tiles[x] = [];
            for (let y = 0; y < 3; y++) {
                const tile = new Tile();
                tile.terrain_flags.terrain_type = y === 1 ? TerrainType.TERRAIN_NORMAL : TerrainType.TERRAIN_WALL;
                tile.room_index = y === 1 ? 0 : 0xff;
                tiles[x][y] = tile;
            }
        }
        return tiles;
    }

    function makeEngine() {
        const state = new DungeonStateManager();
        state.processGenerationResult(floorTiles(), NEUTRAL_LOOT_KEY);
        state.setTrapAt(2, 1, TrapType.Slumber);
        state.setTrapAt(4, 1, TrapType.Poison, true);
        state.setTrapAt(5, 1, TrapType.WonderTile, true);
        const store = {
            floorNumber: () => 1,
            belly: () => 100,
            currentWeather: () => null,
            inventory: () => [],
            addMessage: vi.fn(),
            syncEntities: vi.fn(),
            markExplored: vi.fn(),
            setMinimapPois: vi.fn(),
            terrainData: () => null,
            addToInventory: () => true,
        };
        const player = makeEntity('player', { x: 0, y: 1 }, { isPlayer: true });
        const engine = new TurnEngine(
            store as never,
            new EntityGrid(),
            { getTileAt: () => ({ type: 2, roomIndex: 0xff }) } as never,
            player as never,
            state as never,
        );
        return { engine, state };
    }

    it('is true for a revealed trap only, and follows a reveal', () => {
        const { engine, state } = makeEngine();
        expect(engine.hasRevealedTrapAt({ x: 4, y: 1 })).toBe(true);
        expect(engine.hasRevealedTrapAt({ x: 2, y: 1 })).toBe(false);
        expect(engine.hasRevealedTrapAt({ x: 3, y: 1 })).toBe(false);
        expect(engine.hasTrapAt({ x: 2, y: 1 })).toBe(true);
        state.revealTrap(2, 1);
        expect(engine.hasRevealedTrapAt({ x: 2, y: 1 })).toBe(true);
    });

    it('reaches the AI through the context the engine hands it', () => {
        const { engine } = makeEngine();
        const context = (
            engine as unknown as { withClaimedPositions(claimed: Set<string>): TurnEngineContext }
        ).withClaimedPositions(new Set());
        expect(context.hasRevealedTrapAt?.({ x: 4, y: 1 })).toBe(true);
        expect(context.hasRevealedTrapAt?.({ x: 2, y: 1 })).toBe(false);
        expect(context.hasTrapHazardAt?.({ x: 2, y: 1 })).toBe(true);
        expect(context.hasTrapHazardAt?.({ x: 5, y: 1 })).toBe(false);
    });

    it('answers no hazard on a laid Wonder Tile, while hasTrapAt still sees it (so it fires)', () => {
        const { engine } = makeEngine();
        const wonder = { x: 5, y: 1 };
        expect(engine.hasTrapAt(wonder)).toBe(true);
        expect(engine.hasRevealedTrapAt(wonder)).toBe(false);
        expect(engine.hasTrapHazardAt(wonder)).toBe(false);
        // Hidden or revealed, a real trap is a hazard.
        expect(engine.hasTrapHazardAt({ x: 2, y: 1 })).toBe(true);
        expect(engine.hasTrapHazardAt({ x: 4, y: 1 })).toBe(true);
        expect(engine.hasTrapHazardAt({ x: 3, y: 1 })).toBe(false);
    });
});
