import { vi } from 'vitest';

// EventBus wraps a Phaser EventEmitter and the real bundle can't boot under
// jsdom, so the package is stubbed — from the ONE shared factory.
vi.mock('phaser', async () =>
    (await import('../../../../../testing/phaser.mock')).phaserModuleMock(),
);

import { Tile, TerrainType } from '../../../../shared/lib/floor-generator';
import { DungeonStateManager } from '../dungeon-state';
import { TurnEngine } from './turn-engine';
import { EntityGrid } from './entity-grid';
import { createEntityStats } from './entity-stats-factory';
import { BALANCE } from '../../../../shared/config/balance.config';
import type { DarknessLevel } from '../../../../shared/config/dungeon-registry';
import { NEUTRAL_LOOT_KEY } from '../../../../shared/lib/items/floor-loot-pool';

/**
 * WHAT A DARK FLOOR LETS THE MINIMAP REMEMBER (doc 30 §1.3).
 *
 * The minimap draws explored tiles and the ENGINE decides what "explored"
 * means, so "the map only reveals what has been seen" is this one narrowing:
 * on a dark floor the walk marks the visible area instead of the fixed ±5
 * box a lit floor marks. The map itself is untouched — which is the point,
 * because a second visibility rule living in the HUD is how the two would
 * drift apart.
 *
 * The floor is 20×10: room 0 is [5..9]×[3..6], everything else is hall.
 */
const ROOM = { x0: 5, x1: 9, y0: 3, y1: 6 };
const W = 20;
const H = 10;

function inRoom(x: number, y: number): boolean {
    return x >= ROOM.x0 && x <= ROOM.x1 && y >= ROOM.y0 && y <= ROOM.y1;
}

function floorTiles(): Tile[][] {
    const tiles: Tile[][] = [];
    for (let x = 0; x < W; x++) {
        tiles[x] = [];
        for (let y = 0; y < H; y++) {
            const tile = new Tile();
            tile.terrain_flags.terrain_type = TerrainType.TERRAIN_NORMAL;
            tile.room_index = inRoom(x, y) ? 0 : 0xff;
            tiles[x][y] = tile;
        }
    }
    return tiles;
}

function terrainData(): number[][] {
    return Array.from({ length: W }, () => Array.from({ length: H }, () => 1));
}

function makeEngine(darkness: DarknessLevel, lit = false) {
    const explored = new Set<string>();
    const store = {
        floorNumber: () => 4,
        belly: () => 100,
        currentWeather: () => null,
        inventory: () => [],
        allyTactic: () => 'normal' as const,
        addMessage: vi.fn(),
        syncEntities: vi.fn(),
        setMinimapPois: vi.fn(),
        addToInventory: () => true,
        terrainData: () => terrainData(),
        floorDarkness: () => darkness,
        floorLit: () => lit,
        markExplored: (tiles: { x: number; y: number }[]) => {
            for (const tile of tiles) explored.add(`${tile.x},${tile.y}`);
        },
    };
    const state = new DungeonStateManager();
    state.processGenerationResult(floorTiles(), NEUTRAL_LOOT_KEY);
    const player = {
        id: 'player',
        speciesName: 'Piplup',
        pokemonId: '0393',
        position: { x: 1, y: 1 },
        direction: 'right' as const,
        stats: createEntityStats('Piplup', 10),
        moves: ['Pound'],
        isPlayer: true,
        isAlly: false,
        statuses: [] as { type: string; turnsLeft: number }[],
    };
    const engine = new TurnEngine(
        store as never,
        new EntityGrid(),
        {
            getTileAt: (x: number, y: number) => ({
                type: 2,
                roomIndex: inRoom(x, y) ? 0 : 0xff,
            }),
        } as never,
        player as never,
        state as never,
    );
    return {
        engine,
        explored,
        walkTo: (x: number, y: number) => {
            player.position = { x, y };
            (
                engine as never as { markTilesAroundPlayer(p: { x: number; y: number }): void }
            ).markTilesAroundPlayer({ x, y });
        },
    };
}

describe('exploration on a dark floor', () => {
    it('marks only the sight radius in a hall — not the ±5 box a lit floor marks', () => {
        const dark = makeEngine('dark');
        dark.walkTo(15, 8);
        const radius = BALANCE.darknessSightTiles.dark;
        expect(dark.explored.has(`${15 + radius},8`)).toBe(true);
        expect(dark.explored.has(`${15 + radius + 1},8`)).toBe(false);

        // The same step on an undarkened floor is the old wide box.
        const lit = makeEngine('none');
        lit.walkTo(15, 8);
        expect(lit.explored.has(`${15 + radius + 1},8`)).toBe(true);
    });

    it('remembers the whole room once you step into it', () => {
        const { explored, walkTo } = makeEngine('dark');
        walkTo(ROOM.x0, ROOM.y0);
        expect(explored.has(`${ROOM.x1},${ROOM.y1}`)).toBe(true);
        // …and its wall ring, so the minimap can outline the room.
        expect(explored.has(`${ROOM.x1 + 1},${ROOM.y1 + 1}`)).toBe(true);
        // …and nothing beyond it.
        expect(explored.has(`${ROOM.x1 + 2},${ROOM.y1}`)).toBe(false);
    });

    it('does not remember a room you only walked PAST in the dark', () => {
        const { explored, walkTo } = makeEngine('dark');
        // Two tiles clear of the room's right edge: the sight box touches
        // nothing of it, and the room is not entered.
        walkTo(ROOM.x1 + 3, ROOM.y0);
        expect(explored.has(`${ROOM.x0},${ROOM.y0}`)).toBe(false);
    });

    it('a floor a Luminous Orb lit explores as widely as an undarkened one', () => {
        const { explored, walkTo } = makeEngine('dark', true);
        walkTo(15, 8);
        expect(explored.has(`${15 + BALANCE.darknessSightTiles.dark + 1},8`)).toBe(true);
    });
});
