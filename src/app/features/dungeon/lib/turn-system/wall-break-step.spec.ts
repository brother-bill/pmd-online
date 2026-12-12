import { vi } from 'vitest';

// EventBus wraps a Phaser EventEmitter and the real bundle can't boot under
// jsdom, so the package is stubbed from the one shared factory.
vi.mock('phaser', async () =>
    (await import('../../../../../testing/phaser.mock')).phaserModuleMock(),
);

import { describe, expect, it } from 'vitest';
import { TerrainType, type Tile } from '../../../../shared/lib/floor-generator';
import { BALANCE } from '../../../../shared/config/balance.config';
import { EventBus } from '../../../../shared/events/event-bus';
import { AppEvents } from '../../../../shared/events/event-types';
import type { GridPosition } from '../../../../shared/types/grid';
import { dtefAtlasFrames, fakeTileScene, tilesFromRows } from '../../../../../testing/dungeon-tile-scene.fake';
import { DungeonPlayer } from '../dungeon-player/dungeon-player';
import { DungeonTileSelector } from '../dungeon-renderer/dungeon-tile-selector';
import { SimpleDungeonRenderer } from '../dungeon-renderer/simple-dungeon-renderer';
import { DungeonStateManager } from '../dungeon-state';
import { applyWallBreak } from '../wall-break/apply-wall-break';
import { EntityGrid } from './entity-grid';
import { createEntityStats } from './entity-stats-factory';
import type { DungeonEntity, EntityAction } from './entity-types';
import { applyIqStatSkills } from './iq-skills';
import { canEnterTile, traversalOf } from './terrain-traversal';
import { TurnEngine } from './turn-engine';
import { NEUTRAL_LOOT_KEY } from '../../../../shared/lib/items/floor-loot-pool';

/**
 * Absolute Mover breaks walls (it used to phase through them, as a Ghost
 * does). The leader's committed step onto a BREAKABLE wall breaks it before
 * the step resolves: the wall becomes ground in the tiles, the renderer (and
 * so the engine's walkability) and the store, the belly pays
 * `BALANCE.wallBreakBellyCost` (none since #6317, as in Explorers of Sky),
 * and an item buried in the wall is dug out
 * onto the tile the leader now stands on, so the step's own pickup takes it.
 *
 * Driven through the real run loop over a real renderer, data manager and
 * floor state; only input, animation and the store are fake. The leader's
 * step check is `DungeonPlayer`'s own, under the policy the scene gives it.
 */

/**
 * A corridor through rock (y = 2). Below it, (3, 3) is an unbreakable wall
 * and (5, 3) an impassable one; everything else interior is breakable.
 */
const MAP = [
    '#########',
    '#########',
    '#.......#',
    '###U#X###',
    '#########',
    '#########',
];

const APPLE = 'apple';

interface FixtureOptions {
    species?: string;
    /** Give the leader Absolute Mover (default true). */
    absoluteMover?: boolean;
    from?: GridPosition;
    /** The leader's steps, one per prompt; it waits once they run out. */
    steps?: GridPosition[];
    /** Take the steps in speed sub-rounds (travel speed 2). */
    speed?: boolean;
    /** Wire the scene's hook (default true). */
    hook?: boolean;
    bellyDisabled?: boolean;
}

function fixture(opts: FixtureOptions = {}) {
    const tiles = tilesFromRows(MAP);
    const fake = fakeTileScene('atlas', dtefAtlasFrames());
    const renderer = new SimpleDungeonRenderer(fake.scene, tiles.length, tiles[0].length, 'test', 'atlas');
    renderer.renderTiles(tiles);
    const dataManager = renderer.getDataManager();

    const state = new DungeonStateManager();
    state.processGenerationResult(tiles, NEUTRAL_LOOT_KEY);

    let turns = 0;
    let belly = 100;
    let bag: { itemKey: string; count: number }[] = [];
    let terrain: number[][] | null = tiles.map(column => column.map(t => t.terrain_flags.terrain_type));
    const rounds = Math.max(1, opts.steps?.length ?? 1);
    const store = {
        dungeonActive: () => turns < rounds,
        turnNumber: () => turns,
        advanceTurn: () => {
            turns++;
        },
        floorNumber: () => 3,
        belly: () => belly,
        depleteBelly: vi.fn((n: number) => {
            belly = Math.max(0, belly - n);
        }),
        currentWeather: () => null,
        tickWeather: vi.fn(() => null),
        inventory: () => bag,
        inventorySlots: () => bag.length,
        bagCap: () => 48,
        setMaxBelly: vi.fn(),
        markExplored: vi.fn(),
        setMinimapPois: vi.fn(),
        syncEntities: vi.fn(),
        setPhase: vi.fn(),
        terrainData: () => terrain,
        setTerrainAt: vi.fn((x: number, y: number, type: number) => {
            if (!terrain) return;
            terrain = terrain.map((column, cx) =>
                cx === x ? column.map((t, cy) => (cy === y ? type : t)) : column,
            );
        }),
        allyTactic: () => 'normal' as const,
        allyTacticFor: () => undefined,
        addMessage: vi.fn(),
        addToInventory: vi.fn((itemKey: string, count: number) => {
            bag = [...bag, { itemKey, count }];
            return true;
        }),
        unpaidItems: () => [],
        earnRunMoney: vi.fn(),
    };

    const stats = createEntityStats(opts.species ?? 'Machop', 10);
    if (opts.absoluteMover ?? true) {
        stats.iqSkills = ['Absolute Mover'];
        applyIqStatSkills(stats);
    }
    if (opts.speed) stats.travelSpeed = 2;
    const inputs = (opts.steps ?? []).map(
        (to): EntityAction => ({ type: 'move', direction: 'down', targetPosition: { ...to } }),
    );
    let promptedTurn = -1;
    const leader = {
        id: 'player',
        speciesName: opts.species ?? 'Machop',
        pokemonId: '0066',
        position: { ...(opts.from ?? { x: 2, y: 2 }) },
        direction: 'down' as const,
        stats,
        moves: ['Low Kick'],
        isPlayer: true,
        isAlly: false,
        statuses: [] as { type: string; turnsLeft: number }[],
        setConfusionRedirect: vi.fn(),
        waitForAction: () => {
            // A step is each turn's FIRST action; at travel speed 2 that
            // prompt is the speed sub-round's (#5790), and the normal
            // round's after it waits.
            const first = promptedTurn !== turns;
            promptedTurn = turns;
            const next = first ? inputs.shift() : undefined;
            return Promise.resolve<EntityAction>(next ?? { type: 'wait' });
        },
        executeAction: (action: EntityAction) => {
            if (action.type === 'move' && action.targetPosition) leader.position = { ...action.targetPosition };
            return Promise.resolve();
        },
        tickIdleWait: () => false,
        lockInput: vi.fn(),
    };
    const grid = new EntityGrid();
    grid.add(leader as unknown as DungeonEntity);
    const engine = new TurnEngine(store as never, grid, dataManager, leader as never, state);
    vi.spyOn(engine as unknown as { yieldFrame(): Promise<void> }, 'yieldFrame').mockResolvedValue();
    vi.spyOn(engine as unknown as { delayMs(ms: number): Promise<void> }, 'delayMs').mockResolvedValue();
    if (opts.bellyDisabled) engine.setBellyDisabled(true);

    // The scene's wiring: the wall breaks everywhere it lives.
    const broken: { at: GridPosition; by: string }[] = [];
    if (opts.hook ?? true) {
        engine.onWallBroken = (at, breaker) => {
            broken.push({ at, by: breaker.id });
            applyWallBreak({ tiles, renderer, store }, at);
        };
    }

    // The leader's own step check, under the policy the scene gives it.
    const player = Object.assign(Object.create(DungeonPlayer.prototype) as object, {
        dataManager,
    }) as unknown as DungeonPlayer;
    player.setTerrainPolicy((tileType, breakable, impassable) =>
        canEnterTile(tileType, traversalOf(stats), 'water', breakable, impassable),
    );
    const canStep = (from: GridPosition, to: GridPosition) =>
        (
            player as unknown as {
                canMoveToWithDiagonalChecks(x: number, y: number, dx: number, dy: number): boolean;
            }
        ).canMoveToWithDiagonalChecks(from.x, from.y, to.x - from.x, to.y - from.y);

    async function run(): Promise<string[]> {
        const picked: string[] = [];
        const onPicked = (payload: { itemKey: string }) => void picked.push(payload.itemKey);
        EventBus.on(AppEvents.ITEM_PICKED_UP, onPicked);
        try {
            await engine.run();
        } finally {
            EventBus.off(AppEvents.ITEM_PICKED_UP, onPicked);
        }
        return picked;
    }

    return {
        tiles,
        renderer,
        dataManager,
        state,
        store,
        engine,
        grid,
        leader,
        player,
        broken,
        canStep,
        run,
        belly: () => belly,
        bag: () => bag,
        terrain: () => terrain,
    };
}

/** The DTEF index the selector gives a cell of `tiles`. */
function indexAt(tiles: Tile[][], x: number, y: number): number {
    return new DungeonTileSelector().getTileIndexFromNeighbors(x, y, tiles);
}

/** A second renderer's data-manager entries for the 3x3 around `at`, drawn fresh from `tiles`. */
function freshCells(tiles: Tile[][], at: GridPosition): unknown[] {
    const fake = fakeTileScene('atlas', dtefAtlasFrames());
    const fresh = new SimpleDungeonRenderer(fake.scene, tiles.length, tiles[0].length, 'test', 'atlas');
    fresh.renderTiles(tiles);
    return around(fresh, at);
}

function around(renderer: SimpleDungeonRenderer, at: GridPosition): unknown[] {
    const out: unknown[] = [];
    for (let x = at.x - 1; x <= at.x + 1; x++) {
        for (let y = at.y - 1; y <= at.y + 1; y++) {
            out.push({ x, y, ...renderer.getDataManager().getTileAt(x, y) });
        }
    }
    return out;
}

const SITES = [
    { name: 'the turn’s own step', speed: false },
    { name: 'a speed sub-round step', speed: true },
];

for (const site of SITES) {
    describe(`Absolute Mover breaks a wall — ${site.name}`, () => {
        it('a step into a corridor wall leaves hallway ground, retiled as a full render of the new map draws it', async () => {
            const at = { x: 2, y: 3 };
            const f = fixture({ steps: [at], speed: site.speed });
            const before = f.tiles.map(column => column.map(tile => tile.terrain_flags.terrain_type));
            expect(f.canStep({ x: 2, y: 2 }, at)).toBe(true);

            await f.run();

            expect(f.leader.position).toEqual(at);
            expect(f.grid.getAt(at)?.id).toBe('player');
            expect(f.broken).toEqual([{ at, by: 'player' }]);
            expect(f.tiles[2][3].terrain_flags.terrain_type).toBe(TerrainType.TERRAIN_NORMAL);
            expect(f.tiles[2][3].room_index).toBe(0xff);
            expect(f.engine.isWalkable(at)).toBe(true);
            expect(f.dataManager.getTileAt(2, 3)).toMatchObject({ type: 2, breakable: false });
            expect(f.terrain()![2][3]).toBe(TerrainType.TERRAIN_NORMAL);
            // Only that one cell changed.
            const after = f.tiles.map(column => column.map(tile => tile.terrain_flags.terrain_type));
            after[2][3] = TerrainType.TERRAIN_WALL;
            expect(after).toEqual(before);
            // Every neighbor reads the opening: the same DTEF data a fresh
            // render of the broken map computes.
            expect(around(f.renderer, at)).toEqual(freshCells(f.tiles, at));
            // The corridor tile above grew a south opening.
            expect(indexAt(f.tiles, 2, 2)).not.toBe(indexAt(tilesFromRows(MAP), 2, 2));
        });

        it('costs no belly beyond the step, and no in-wall drain: the wall is floor (EoS, #6317)', async () => {
            const f = fixture({ steps: [{ x: 2, y: 3 }], speed: site.speed });

            await f.run();

            expect(BALANCE.wallBreakBellyCost).toBe(0);
            expect(f.belly()).toBe(100);
            expect(f.store.depleteBelly).not.toHaveBeenCalled();
        });

        it('digs out the buried item, which the step then picks up', async () => {
            const at = { x: 2, y: 3 };
            const f = fixture({ steps: [at], speed: site.speed });
            f.state.restoreBuriedItem(at.x, at.y, { itemKey: APPLE, count: 1 });

            const picked = await f.run();

            expect(f.state.hasBuriedItemAt(at.x, at.y)).toBe(false);
            expect(f.state.getTileStateAt(at.x, at.y)?.hasItem).toMatchObject({ itemKey: APPLE, pickedUp: true });
            expect(f.bag()).toEqual([{ itemKey: APPLE, count: 1 }]);
            expect(picked).toEqual([APPLE]);
        });
    });
}

describe('Absolute Mover: what it cannot break', () => {
    it('unbreakable, impassable and border walls refuse the step', () => {
        const f = fixture({ from: { x: 4, y: 2 } });
        expect(f.canStep({ x: 4, y: 2 }, { x: 3, y: 3 })).toBe(false); // unbreakable (diagonal)
        expect(f.canStep({ x: 4, y: 2 }, { x: 5, y: 3 })).toBe(false); // impassable (diagonal)
        const g = fixture({ from: { x: 3, y: 2 } });
        expect(g.canStep({ x: 3, y: 2 }, { x: 3, y: 3 })).toBe(false); // unbreakable
        const h = fixture({ from: { x: 5, y: 2 } });
        expect(h.canStep({ x: 5, y: 2 }, { x: 5, y: 3 })).toBe(false); // impassable
        const i = fixture({ from: { x: 1, y: 2 } });
        expect(i.canStep({ x: 1, y: 2 }, { x: 0, y: 2 })).toBe(false); // the map border
        // ...while the breakable wall beside them is a legal step.
        expect(i.canStep({ x: 1, y: 2 }, { x: 1, y: 3 })).toBe(true);
    });

    it('a step the engine is handed onto an unbreakable wall breaks nothing and costs nothing', async () => {
        const f = fixture({ from: { x: 3, y: 2 }, steps: [{ x: 3, y: 3 }] });

        await f.run();

        expect(f.broken).toEqual([]);
        expect(f.tiles[3][3].terrain_flags.terrain_type).toBe(TerrainType.TERRAIN_WALL);
        // No break cost. The leader was put inside rock, though, and a turn
        // there pays the in-wall drain (`buried-pickup.spec.ts`).
        expect(f.belly()).toBe(100 - BALANCE.inWallBellyPerTurn);
    });

    it('a leader without the skill cannot step into a wall at all', () => {
        const f = fixture({ absoluteMover: false });
        expect(f.canStep({ x: 2, y: 2 }, { x: 2, y: 3 })).toBe(false);
    });

    it('a planned (tapped) walk never digs', () => {
        const f = fixture();
        expect(f.player.canWalkStep(2, 2, 0, 1)).toBe(false);
        expect(f.player.canWalkStep(2, 2, 1, 0)).toBe(true);
    });

    it('the dojo has no belly clock: the break is free there', async () => {
        const f = fixture({ steps: [{ x: 2, y: 3 }], bellyDisabled: true });

        await f.run();

        expect(f.broken).toHaveLength(1);
        expect(f.belly()).toBe(100);
    });
});

describe('Absolute Mover diagonals follow the corner rule, and only the destination breaks', () => {
    it('a breakable corner does not block; it stays rock', async () => {
        // (6, 2) → (7, 3): corners (7, 2) corridor and (6, 3) breakable rock.
        const f = fixture({ from: { x: 6, y: 2 }, steps: [{ x: 7, y: 3 }] });
        expect(f.canStep({ x: 6, y: 2 }, { x: 7, y: 3 })).toBe(true);

        await f.run();

        expect(f.leader.position).toEqual({ x: 7, y: 3 });
        expect(f.tiles[7][3].terrain_flags.terrain_type).toBe(TerrainType.TERRAIN_NORMAL);
        expect(f.tiles[6][3].terrain_flags.terrain_type).toBe(TerrainType.TERRAIN_WALL);
        expect(f.broken.map(b => b.at)).toEqual([{ x: 7, y: 3 }]);
    });

    it('an unbreakable corner blocks the diagonal', () => {
        // (3, 2) → (4, 3): corners (4, 2) corridor and (3, 3) unbreakable.
        const f = fixture({ from: { x: 3, y: 2 } });
        expect(f.canStep({ x: 3, y: 2 }, { x: 4, y: 3 })).toBe(false);
        // The same diagonal one tile east, past a breakable corner, is fine.
        expect(f.canStep({ x: 6, y: 2 }, { x: 7, y: 3 })).toBe(true);
    });
});

describe('A breaker sees and strikes rock as rock; a Ghost still phases', () => {
    it('sight and reach keep a breaker’s walls solid; only its steps may break them', () => {
        const f = fixture();
        const ally = {
            ...f.leader,
            id: 'ally',
            isPlayer: false,
            isAlly: true,
            stats: f.leader.stats,
        } as unknown as DungeonEntity;
        expect(f.engine.isWalkableFor(ally, { x: 2, y: 3 })).toBe(false);
        expect(f.engine.isWalkableFor(ally, { x: 3, y: 2 })).toBe(true);
        // Its step may break that wall (owner 2026-12-06), never the
        // unbreakable one beside it.
        expect(f.engine.breaksInto(ally, { x: 2, y: 3 })).toBe(true);
        expect(f.engine.breaksInto(ally, { x: 3, y: 3 })).toBe(false);
        expect(f.engine.canMoveTo({ ...ally, position: { x: 2, y: 2 } } as DungeonEntity, { x: 2, y: 3 })).toBe(true);
    });

    it('a Ghost leader phases into the wall and nothing changes', async () => {
        const f = fixture({ species: 'Gastly', absoluteMover: false, steps: [{ x: 2, y: 3 }] });
        expect(traversalOf(f.leader.stats).walls).toBe(true);
        expect(f.canStep({ x: 2, y: 2 }, { x: 2, y: 3 })).toBe(true);
        const before = around(f.renderer, { x: 2, y: 3 });

        await f.run();

        expect(f.leader.position).toEqual({ x: 2, y: 3 });
        expect(f.broken).toEqual([]);
        expect(f.tiles[2][3].terrain_flags.terrain_type).toBe(TerrainType.TERRAIN_WALL);
        expect(f.dataManager.getTileAt(2, 3)?.type).toBe(0);
        expect(around(f.renderer, { x: 2, y: 3 })).toEqual(before);
        expect(f.store.setTerrainAt).not.toHaveBeenCalled();
        // No break cost; the turn in the rock costs the in-wall drain
        // (`buried-pickup.spec.ts`).
        expect(f.belly()).toBe(100 - BALANCE.inWallBellyPerTurn);
    });

    it('a Ghost with Absolute Mover still phases rather than breaking', async () => {
        const f = fixture({ species: 'Gastly', steps: [{ x: 2, y: 3 }] });

        await f.run();

        expect(f.leader.position).toEqual({ x: 2, y: 3 });
        expect(f.broken).toEqual([]);
        expect(f.tiles[2][3].terrain_flags.terrain_type).toBe(TerrainType.TERRAIN_WALL);
    });
});
