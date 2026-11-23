import { describe, expect, it } from 'vitest';
import { DMA_ALL_NEIGHBORS, DmaNeighbor, DungeonTileSelector, solidMiddleTileIndex } from './dungeon-tile-selector';

describe('solidMiddleTileIndex', () => {
    it('is the 47-rule table answer for all eight neighbors: 7, not the corner at 0', () => {
        expect(DMA_ALL_NEIGHBORS).toBe(Object.values(DmaNeighbor).reduce((all, bit) => all | bit, 0));
        expect(solidMiddleTileIndex()).toBe(7);
        expect(solidMiddleTileIndex()).toBe(new DungeonTileSelector().getTileIndexFor(1, 1, () => true));
        // Index 0 is a mass's top-left corner: east, south and south-east the same.
        expect(new DungeonTileSelector().getTileIndexFromMask(DmaNeighbor.EAST | DmaNeighbor.SOUTH | DmaNeighbor.SOUTH_EAST)).toBe(0);
    });
});
