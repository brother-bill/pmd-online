import { DungeonGenerator, floorGenerationProfile, floorGenerationProps } from './dungeon-generator';
import { FloorLayout } from '../../../../shared/lib/floor-generator';
import type { Tile } from '../../../../shared/lib/floor-generator';
import { BALANCE } from '../../../../shared/config/balance.config';
import { getDungeonById } from '../../../../shared/config/dungeon-registry';
import { tutorialFloorProperties } from '../tutorial/tutorial-floor';

/**
 * Early-dungeon floor sizing (doc 02): low-DL runs use the small layout
 * with fewer rooms so first dungeons aren't a hike across a full grid.
 */

function walkableTiles(tiles: Tile[][]): number {
    let count = 0;
    for (const column of tiles) {
        for (const tile of column) {
            if (tile.terrain_flags.terrain_type !== 0) count++;
        }
    }
    return count;
}

function generateWalkableCount(seed: number, dl?: number): number {
    const result = DungeonGenerator.generateDungeonSync({
        storeAllSteps: false,
        seed,
        ...(dl !== undefined ? { floorProperties: floorGenerationProps(dl) } : {}),
    });
    const last = result.generationSteps[result.generationSteps.length - 1];
    return walkableTiles(last.dungeon_data.list_tiles);
}

describe('floorGenerationProps', () => {
    it('scales layout tiers with dungeon level', () => {
        expect(floorGenerationProps(3).layout).toBe(FloorLayout.LAYOUT_SMALL);
        expect(floorGenerationProps(5).layout).toBe(FloorLayout.LAYOUT_SMALL);
        expect(floorGenerationProps(10).layout).toBe(FloorLayout.LAYOUT_MEDIUM);
        // Full-size default layout — only the loot density is overridden.
        expect(floorGenerationProps(20).layout).toBeUndefined();
    });

    it('ramps floor loot density with dungeon level', () => {
        // Starter dungeons used to spawn the endgame's 4–7 items per floor.
        expect(floorGenerationProps(3).item_density).toBe(2);
        expect(floorGenerationProps(10).item_density).toBe(3);
        expect(floorGenerationProps(20).item_density).toBe(4);
        expect(floorGenerationProps(60).item_density).toBe(5);
    });

    it("buries the dungeon's own density in its walls, else the balance default", () => {
        const relic = getDungeonById('buried-relic')!;
        for (const dl of [3, 10, 20]) {
            expect(floorGenerationProps(dl).buried_item_density).toBe(BALANCE.buriedItemDensity);
            expect(floorGenerationProps(dl, getDungeonById('tiny-woods')).buried_item_density).toBe(
                BALANCE.buriedItemDensity,
            );
            expect(floorGenerationProps(dl, relic).buried_item_density).toBe(relic.buriedItemDensity);
        }
        // The profile the generator runs on carries it, and free roam buries
        // the default.
        expect(floorGenerationProfile(10, undefined, relic).floor.buried_item_density).toBe(
            relic.buriedItemDensity,
        );
        expect(floorGenerationProfile(10).floor.buried_item_density).toBe(BALANCE.buriedItemDensity);
        expect(floorGenerationProfile().floor.buried_item_density).toBe(BALANCE.buriedItemDensity);
        // The tutorial buries nothing.
        expect(tutorialFloorProperties().buried_item_density).toBe(0);
    });

    it('generates a genuinely smaller floor for early dungeon levels', () => {
        // Averaged over a few seeds — generation randomizes grid rows/rooms
        const seeds = [11, 42, 1337];
        let small = 0;
        let large = 0;
        for (const seed of seeds) {
            small += generateWalkableCount(seed, 3); // tiny-woods tier
            large += generateWalkableCount(seed); // free-roam default
        }
        // The small layout clamps the grid to 4×2-3 cells; expect a clear
        // reduction, not a marginal one
        expect(small).toBeLessThan(large * 0.7);
    });
});
