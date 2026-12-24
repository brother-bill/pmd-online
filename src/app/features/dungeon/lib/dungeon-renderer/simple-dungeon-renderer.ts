import type { Scene } from 'phaser';
import { DungeonConfig } from '../../../../shared/lib/floor-generator/tile-config';
import { DungeonTileset } from './dungeon-tileset';
import { DungeonDataManager } from './dungeon-data-manager';
import { DungeonTileSelector, dmaTypeForTerrain } from './dungeon-tile-selector';
import type { Tile } from '../../../../shared/lib/floor-generator';
import { TerrainType } from '../../../../shared/lib/floor-generator';
import type { GridPosition } from '../../../../shared/types/grid';
import { canBreakWall, cellsAround, isImpassableWall } from '../wall-break/wall-break';

export class SimpleDungeonRenderer {
    private dataManager: DungeonDataManager;
    private tileSelector: DungeonTileSelector;
    private dungeonTileset: DungeonTileset;
    private container: Phaser.GameObjects.Container;
    private tiles = new Map<
        string,
        {
            base: Phaser.GameObjects.Image;
            animation?: Phaser.GameObjects.Sprite;
        }
    >();

    width: number;
    height: number;

    /** The generator's tiles the floor was last drawn from (`renderTiles`). */
    private drawnFrom: Tile[][] | null = null;

    public getDataManager(): DungeonDataManager {
        return this.dataManager;
    }

    /**
     * The `Tile[][]` the last `renderTiles` drew, by reference: the array a
     * wall break mutates (`applyWallBreak`) and retiles from. Null before
     * the first draw.
     */
    renderedTiles(): Tile[][] | null {
        return this.drawnFrom;
    }

    /**
     * Every drawn cell, with the still frame it shows and whether it is open
     * floor: what a recolored copy of the floor is painted from
     * (`arena-paint.ts`).
     */
    drawnCells(): { x: number; y: number; floor: boolean; frame: Phaser.Textures.Frame }[] {
        return [...this.tiles].map(([key, { base }]) => {
            const [x, y] = key.split(',').map(Number);
            const terrain = this.drawnFrom?.[x]?.[y]?.terrain_flags.terrain_type;
            return { x, y, floor: terrain === TerrainType.TERRAIN_NORMAL, frame: base.frame };
        });
    }

    /** Lay `picture` over the tiles and under everything that stands on them. It goes with the renderer. */
    layOver(picture: Phaser.GameObjects.Image): void {
        this.container.add(picture);
    }

    constructor(scene: Scene, width: number, height: number, mapName: string, atlasKey?: string) {
        // <-- NEW param
        this.width = width;
        this.height = height;
        this.container = scene.add.container(0, 0);

        this.dungeonTileset = new DungeonTileset(
            scene,
            mapName,
            DungeonConfig.TILE.TILE_SIZE,
            atlasKey, // <-- pass through
        );
        this.dataManager = new DungeonDataManager(this.dungeonTileset.variantMap);
        this.tileSelector = new DungeonTileSelector();
    }

    /** Move the whole rendered map (a map whose tile (0, 0) is not the world's). */
    moveTo(x: number, y: number): void {
        this.container.setPosition(x, y);
    }

    renderTiles(tileMap: Tile[][]) {
        this.clear();
        this.drawnFrom = tileMap;

        // First pass: Calculate tile indices based on neighbors
        const tileIndices = new Map<string, number>();

        for (let x = 0; x < tileMap.length; x++) {
            for (let y = 0; y < tileMap[0].length; y++) {
                tileIndices.set(`${x},${y}`, this.storeCell(x, y, tileMap));
            }
        }

        // Second pass: Render tiles with correct variants
        for (let x = 0; x < this.width; x++) {
            for (let y = 0; y < this.height; y++) {
                const tileObjects = this.createCellSprites(x, y, tileIndices.get(`${x},${y}`) ?? 0);
                if (!tileObjects) continue;

                this.tiles.set(`${x},${y}`, tileObjects);
                this.container.add(tileObjects.base);
                if (tileObjects.animation) {
                    this.container.add(tileObjects.animation);
                }
            }
        }
    }

    /**
     * Redraw the 3x3 around `at` after `tiles` changed there (a broken wall,
     * `lib/wall-break`). Every cell whose DTEF index reads `at` as a
     * neighbor gets its index, section and variant recomputed exactly as
     * `renderTiles` computes them, its data-manager entry replaced (so
     * walkability, the pathfinder and the AI see the new terrain), and its
     * sprites rebuilt from the same tileset in the same container slot they
     * held, so the result is the frame a full `renderTiles` of the mutated
     * map would draw.
     */
    retileAround(at: GridPosition, tiles: Tile[][]): void {
        for (const { x, y } of cellsAround(tiles, at)) {
            const tileIndex = this.storeCell(x, y, tiles);
            const key = `${x},${y}`;

            // Phaser drops a destroyed child from its container, so the
            // slot the old base held is where the new one goes.
            const old = this.tiles.get(key);
            const slot = old ? this.container.getIndex(old.base) : -1;
            old?.base.destroy();
            old?.animation?.destroy();
            this.tiles.delete(key);

            // `renderTiles` draws only inside the renderer's own bounds.
            if (x >= this.width || y >= this.height) continue;
            const tileObjects = this.createCellSprites(x, y, tileIndex);
            if (!tileObjects) continue;

            this.tiles.set(key, tileObjects);
            const sprites = tileObjects.animation
                ? [tileObjects.base, tileObjects.animation]
                : [tileObjects.base];
            if (slot >= 0) this.container.addAt(sprites, slot);
            else this.container.add(sprites);
        }
    }

    /**
     * Compute one cell's DTEF index from `tileMap` and record its data
     * (terrain, room, breakability; the variant is picked by the data
     * manager from position). Returns the index for drawing.
     */
    private storeCell(x: number, y: number, tileMap: Tile[][]): number {
        const tile = tileMap[x][y];
        const tileIndex = this.tileSelector.getTileIndexFromNeighbors(x, y, tileMap);
        this.dataManager.setTileAt(
            x,
            y,
            {
                type: dmaTypeForTerrain(tile.terrain_flags.terrain_type),
                variant: '0', // Initial variant, will be properly selected in dataManager
                roomIndex: tile.room_index,
                breakable: canBreakWall(tileMap, { x, y }),
                impassable:
                    tile.terrain_flags.terrain_type === TerrainType.TERRAIN_WALL &&
                    isImpassableWall(tileMap, { x, y }),
            },
            tileIndex,
        );
        return tileIndex;
    }

    /** The sprites for one recorded cell (none when it has no data). */
    private createCellSprites(
        x: number,
        y: number,
        tileIndex: number,
    ): { base: Phaser.GameObjects.Image; animation?: Phaser.GameObjects.Sprite } | undefined {
        const tileData = this.dataManager.getTileAt(x, y);
        if (!tileData) return undefined;
        const section = this.dungeonTileset.getSectionFromType(tileData.type);
        // Use the variant selected by dataManager
        return this.dungeonTileset.createTileSprite(x, y, section, tileIndex, tileData.variant);
    }

    clear() {
        this.tiles.forEach(tile => {
            tile.base.destroy();
            if (tile.animation) {
                tile.animation.destroy();
            }
        });
        this.tiles.clear();
        this.dataManager.clear();
        this.drawnFrom = null;
    }

    destroy() {
        this.clear();
        this.container.destroy();
        this.dungeonTileset.destroy();
        this.dataManager.destroy();
    }
}
