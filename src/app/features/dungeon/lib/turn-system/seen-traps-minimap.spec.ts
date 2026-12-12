import { vi } from 'vitest';

// EventBus wraps a Phaser EventEmitter and the real bundle can't boot under
// jsdom, so the package is stubbed — from the ONE shared factory, which has
// real emitter semantics (see `src/testing/phaser.mock.ts`).
vi.mock('phaser', async () =>
    (await import('../../../../../testing/phaser.mock')).phaserModuleMock(),
);

import { TestBed } from '@angular/core/testing';
import { Tile, TerrainType } from '../../../../shared/lib/floor-generator';
import { TrapType } from '../../../../shared/config/trap-table';
import { DungeonStateManager } from '../dungeon-state';
import { DungeonTurnStore } from './dungeon-turn.store';
import { EntityGrid } from './entity-grid';
import { TurnEngine } from './turn-engine';
import { createEntityStats } from './entity-stats-factory';
import { NEUTRAL_LOOT_KEY } from '../../../../shared/lib/items/floor-loot-pool';

/**
 * Seen traps on the minimap (doc 30 §1.2). The wiki used to say "nothing
 * reveals traps on the minimap", and the half of that sentence the owner
 * wants kept is the important half: no ITEM and no SKILL puts an unmet trap
 * on the map — X-Ray Specs explicitly included, because the trap-spotting
 * glasses were a separate pair in the original games and this game does not
 * have them.
 *
 * What changes is only memory: once the floor has given a trap up, the map
 * remembers where it was, for as long as you are on that floor.
 *
 * These assert the ENGINE's derivation, which is the rule. The canvas draws
 * whatever reaches the store and gates each marker on `exploredTiles`, so a
 * marker the engine never emits is one the map can never paint.
 */

const HIDDEN_TRAP = { x: 8, y: 1 };
const STEPPED_TRAP = { x: 3, y: 1 };
const WONDER_TILE = { x: 5, y: 1 };

/** A 12×3 corridor with three trap tiles on the walkable row. */
function floorTiles(): Tile[][] {
    const tiles: Tile[][] = [];
    for (let x = 0; x < 12; x++) {
        tiles[x] = [];
        for (let y = 0; y < 3; y++) {
            const tile = new Tile();
            tile.terrain_flags.terrain_type =
                y === 1 ? TerrainType.TERRAIN_NORMAL : TerrainType.TERRAIN_WALL;
            tile.room_index = y === 1 ? 0 : 0xff;
            tiles[x][y] = tile;
        }
    }
    return tiles;
}

function makeEngine() {
    const state = new DungeonStateManager();
    state.processGenerationResult(floorTiles(), NEUTRAL_LOOT_KEY);
    state.setTrapAt(HIDDEN_TRAP.x, HIDDEN_TRAP.y, TrapType.Slumber);
    state.setTrapAt(STEPPED_TRAP.x, STEPPED_TRAP.y, TrapType.Poison);
    // Born revealed, like every `kind: 'tile'` row — the one case that would
    // put a marker on the map from floor build if the filter were dropped.
    state.setTrapAt(WONDER_TILE.x, WONDER_TILE.y, TrapType.WonderTile, true);

    const store = {
        floorNumber: () => 2,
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

    const player = {
        id: 'player',
        speciesName: 'Pikachu',
        pokemonId: '0025',
        position: { x: 1, y: 1 },
        direction: 'down' as const,
        stats: createEntityStats('Pikachu', 10),
        moves: ['Tackle'],
        isPlayer: true,
        isAlly: false,
        statuses: [],
    };

    const engine = new TurnEngine(
        store as never,
        new EntityGrid(),
        { getTileAt: () => ({ type: 2, roomIndex: 0xff }) } as never,
        player as never,
        state as never,
    );

    return {
        state,
        store,
        walkTo: (x: number, y: number) => {
            player.position = { x, y };
            (
                engine as never as { markTilesAroundPlayer(p: { x: number; y: number }): void }
            ).markTilesAroundPlayer({ x, y });
        },
        /** The trap markers from the most recent POI sync. */
        traps: () =>
            (store.setMinimapPois.mock.lastCall?.[2] ?? []) as { x: number; trapType: string }[],
    };
}

describe('seen traps reach the minimap (doc 30 §1.2)', () => {
    it('a hidden trap is not on the map, however close you walk to it', () => {
        const { walkTo, traps } = makeEngine();
        walkTo(HIDDEN_TRAP.x - 1, 1);
        expect(traps()).toEqual([]);
    });

    it('a sprung trap goes on the map, and stays on it as you walk away', () => {
        const { state, walkTo, traps } = makeEngine();
        walkTo(1, 1);
        expect(traps()).toEqual([]);

        state.revealTrap(STEPPED_TRAP.x, STEPPED_TRAP.y);
        walkTo(STEPPED_TRAP.x, 1);
        expect(traps()).toHaveLength(1);
        expect(traps()[0]).toMatchObject({ ...STEPPED_TRAP, trapType: TrapType.Poison });

        // The PMD promise: the map never forgets what it has been shown.
        walkTo(11, 1);
        expect(traps()).toHaveLength(1);
    });

    it('a trap revealed WITHOUT being sprung counts too', () => {
        // Trap Seer, Trap Avoider and a floater drifting over a ground trap
        // all set `revealed` without firing anything — one predicate covers
        // every route, so none of them can be forgotten here.
        const { state, walkTo, traps } = makeEngine();
        state.revealTrap(HIDDEN_TRAP.x, HIDDEN_TRAP.y);
        walkTo(HIDDEN_TRAP.x - 1, 1);
        expect(traps()).toHaveLength(1);
        expect(traps()[0]).toMatchObject({ x: HIDDEN_TRAP.x });
    });

    it('a Wonder Tile is never a trap marker, even though it is born revealed', () => {
        const { state, walkTo, traps } = makeEngine();
        state.revealTrap(STEPPED_TRAP.x, STEPPED_TRAP.y);
        walkTo(WONDER_TILE.x, 1);
        expect(traps().map(t => t.x)).toEqual([STEPPED_TRAP.x]);
    });
});

describe('the markers are floor-scoped (doc 30 §1.2)', () => {
    let store: InstanceType<typeof DungeonTurnStore>;

    beforeEach(() => {
        TestBed.resetTestingModule();
        TestBed.configureTestingModule({});
        store = TestBed.inject(DungeonTurnStore);
        store.startDungeon();
    });

    it('a new floor starts with an empty map again', () => {
        store.setMinimapPois([], [], [{ x: 3, y: 1, trapType: TrapType.Poison }]);
        expect(store.minimapTraps()).toHaveLength(1);

        store.resetForNewFloor();

        // Derived state, so the next step would rebuild it anyway — clearing
        // here is what makes "until the floor changes" a promise rather than
        // an accident of when the first step happens to land.
        expect(store.minimapTraps()).toEqual([]);
        expect(store.minimapStairs()).toEqual([]);
        expect(store.minimapItems()).toEqual([]);
    });
});
