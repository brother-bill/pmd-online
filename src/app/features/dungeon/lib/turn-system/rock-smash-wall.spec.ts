import { vi } from 'vitest';

// EventBus wraps a Phaser EventEmitter and the real bundle can't boot under
// jsdom, so the package is stubbed from the one shared factory.
vi.mock('phaser', async () =>
    (await import('../../../../../testing/phaser.mock')).phaserModuleMock(),
);

import { TestBed } from '@angular/core/testing';
import { TerrainType } from '../../../../shared/lib/floor-generator';
import { seedGameplayRng } from '../../../../shared/lib/util/rng';
import type { Direction8, GridPosition } from '../../../../shared/types/grid';
import { dtefAtlasFrames, fakeTileScene, tilesFromRows } from '../../../../../testing/dungeon-tile-scene.fake';
import { SimpleDungeonRenderer } from '../dungeon-renderer/simple-dungeon-renderer';
import { DungeonStateManager } from '../dungeon-state';
import { applyWallBreak } from '../wall-break/apply-wall-break';
import { CombatResolver } from './combat-resolver';
import { DungeonTurnStore } from './dungeon-turn.store';
import { EntityGrid } from './entity-grid';
import { createEntityStats } from './entity-stats-factory';
import type { DungeonEntity } from './entity-types';
import { TurnEngine } from './turn-engine';
import { NEUTRAL_LOOT_KEY } from '../../../../shared/lib/items/floor-loot-pool';

/**
 * Rock Smash in a dungeon: once its damage has resolved, the wall tile its
 * user faces breaks, and only that tile (a front move that does not cut
 * corners, `pmd-canon-ranges.ts`). The break is the engine's one path
 * (`TurnEngine.breakWallAt` → `onWallBroken`), so it opens everywhere the
 * wall lives and its buried item comes out.
 *
 * Driven through the real CombatResolver with a real TurnEngine as its
 * context, over a real renderer, data manager, floor state and turn store.
 */

/**
 * A room (x 1-3, y 1-3) in solid rock; (5, 2) is the far side of a second
 * wall, and (4, 3) is unbreakable.
 */
const MAP = [
    '########',
    '#...####',
    '#...####',
    '#...U###',
    '########',
    '########',
];

interface FixtureOptions {
    from: GridPosition;
    facing: Direction8;
    hook?: boolean;
    /** A foe standing on this tile. */
    foeAt?: GridPosition;
}

function fixture(opts: FixtureOptions) {
    const tiles = tilesFromRows(MAP);
    const fake = fakeTileScene('atlas', dtefAtlasFrames());
    const renderer = new SimpleDungeonRenderer(fake.scene, tiles.length, tiles[0].length, 'test', 'atlas');
    renderer.renderTiles(tiles);
    const store = TestBed.inject(DungeonTurnStore);
    store.setTerrainData(tiles.map(column => column.map(tile => tile.terrain_flags.terrain_type)));
    const state = new DungeonStateManager();
    state.processGenerationResult(tiles, NEUTRAL_LOOT_KEY);

    const body = (id: string, species: string, at: GridPosition, enemy: boolean) =>
        ({
            id,
            speciesName: species,
            pokemonId: '0066',
            position: { ...at },
            direction: opts.facing,
            stats: createEntityStats(species, 20),
            moves: ['Rock Smash'],
            isPlayer: !enemy,
            isAlly: false,
            isEnemy: enemy,
            statuses: [],
            waitForAction: () => Promise.resolve({ type: 'wait' as const }),
            executeAction: () => Promise.resolve(),
        }) as unknown as DungeonEntity;
    const leader = body('player', 'Machop', opts.from, false);
    const grid = new EntityGrid();
    grid.add(leader);
    const foe = opts.foeAt ? body('foe', 'Rattata', opts.foeAt, true) : undefined;
    if (foe) grid.add(foe);
    const engine = new TurnEngine(store, grid, renderer.getDataManager(), leader as never, state);
    const keys: string[] = [];
    vi.spyOn(engine, 'addMessage').mockImplementation(key => {
        keys.push(typeof key === 'string' ? key : key.key);
    });
    const broken: { at: GridPosition; by: string }[] = [];
    if (opts.hook ?? true) {
        engine.onWallBroken = (at, breaker) => {
            broken.push({ at, by: breaker.id });
            applyWallBreak({ tiles, renderer, store }, at);
        };
    }
    const wallsNow = () =>
        tiles.flatMap((column, x) =>
            column.flatMap((tile, y) => (tile.terrain_flags.terrain_type === TerrainType.TERRAIN_WALL ? [`${x},${y}`] : [])),
        );
    const before = wallsNow();
    return {
        tiles,
        state,
        store,
        engine,
        leader,
        foe,
        broken,
        keys,
        /** The walls that are ground now. */
        opened: () => before.filter(cell => !wallsNow().includes(cell)),
        swing: (moveName = 'Rock Smash') =>
            CombatResolver.resolve(leader, { type: 'attack', moveName, direction: leader.direction }, engine),
    };
}

describe('Rock Smash breaks the wall it faces', () => {
    beforeEach(() => {
        TestBed.resetTestingModule();
        TestBed.configureTestingModule({});
        seedGameplayRng(7);
    });

    it('breaks the faced wall tile and nothing past it or beside it', () => {
        const f = fixture({ from: { x: 3, y: 2 }, facing: 'right' });

        f.swing();

        expect(f.broken).toEqual([{ at: { x: 4, y: 2 }, by: 'player' }]);
        expect(f.opened()).toEqual(['4,2']);
        expect(f.engine.isWalkable({ x: 4, y: 2 })).toBe(true);
        expect(f.store.terrainData()![4][2]).toBe(TerrainType.TERRAIN_NORMAL);
        expect(f.keys).toEqual(['dungeon.log.combat.used-move', 'dungeon.log.combat.wall-smashed']);
    });

    it('breaks a wall below it too, and never the border', () => {
        const down = fixture({ from: { x: 2, y: 3 }, facing: 'down' });
        down.swing();
        expect(down.opened()).toEqual(['2,4']);

        // The map's top row and left column are its border.
        for (const [from, facing] of [
            [{ x: 2, y: 1 }, 'up'],
            [{ x: 1, y: 2 }, 'left'],
        ] as const) {
            TestBed.resetTestingModule();
            TestBed.configureTestingModule({});
            const f = fixture({ from, facing });
            f.swing();
            expect(f.opened(), facing).toEqual([]);
        }
    });

    it('digs out what was buried in the wall, and costs no Belly', () => {
        const f = fixture({ from: { x: 3, y: 2 }, facing: 'right' });
        f.state.restoreBuriedItem(4, 2, { itemKey: 'iron', count: 1 });
        const belly = f.store.belly();

        f.swing();

        expect(f.state.hasBuriedItemAt(4, 2)).toBe(false);
        expect(f.state.getTileStateAt(4, 2)?.hasItem).toEqual({ itemKey: 'iron', count: 1, pickedUp: false });
        expect(f.store.belly()).toBe(belly);
    });

    it('leaves an unbreakable wall standing and hits nothing', () => {
        const f = fixture({ from: { x: 3, y: 3 }, facing: 'right' });

        f.swing();

        expect(f.broken).toEqual([]);
        expect(f.opened()).toEqual([]);
        expect(f.keys).toEqual(['dungeon.log.combat.used-move-nothing']);
    });

    it('on a foe on open ground: the damage lands and no wall breaks', () => {
        const f = fixture({ from: { x: 2, y: 2 }, facing: 'right', foeAt: { x: 3, y: 2 } });
        const hp = f.foe!.stats.hp;

        const results = f.swing();

        expect(results).toHaveLength(1);
        expect(results[0].targetId).toBe('foe');
        if (results[0].hit) expect(f.foe!.stats.hp).toBeLessThan(hp);
        expect(f.broken).toEqual([]);
        expect(f.opened()).toEqual([]);
        expect(f.keys).not.toContain('dungeon.log.combat.wall-smashed');
    });

    it('a diagonal wall breaks only past two open corners', () => {
        // From the room's corner (3, 1) down-right: (4, 2) sits past the
        // corners (3, 2), open, and (4, 1), rock. The swing cannot get round.
        const boxed = fixture({ from: { x: 3, y: 1 }, facing: 'down-right' });
        boxed.swing();
        expect(boxed.opened()).toEqual([]);

        // Once (4, 1) is dug out, the same swing reaches (4, 2).
        TestBed.resetTestingModule();
        TestBed.configureTestingModule({});
        const open = fixture({ from: { x: 3, y: 1 }, facing: 'down-right' });
        expect(open.engine.breakWallAt({ x: 4, y: 1 }, open.leader)).toBe(true);
        open.broken.length = 0;
        open.swing();
        expect(open.broken).toEqual([{ at: { x: 4, y: 2 }, by: 'player' }]);
    });

    it('is the only move that does it', () => {
        const f = fixture({ from: { x: 3, y: 2 }, facing: 'right' });

        f.swing('Brick Break');

        expect(f.opened()).toEqual([]);
    });

    it('breaks nothing where no break hook is wired (the Colosseum)', () => {
        const f = fixture({ from: { x: 3, y: 2 }, facing: 'right', hook: false });

        f.swing();

        expect(f.opened()).toEqual([]);
        expect(f.keys).toEqual(['dungeon.log.combat.used-move-nothing']);
    });
});
