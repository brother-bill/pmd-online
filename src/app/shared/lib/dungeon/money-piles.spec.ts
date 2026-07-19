import { describe, expect, it, beforeEach } from 'vitest';
import { DungeonStateManager } from './dungeon-state';
import { setGameplayRng, resetGameplayRng } from './rng';
import { POKE_MONEY_ITEM_ID } from '../../config/item-registry';
import type { Tile } from '../dungeon-mystery';

/** Minimal floor: every tile open ground, `items` of them flagged f_item. */
function makeTiles(width: number, itemTiles: number): Tile[][] {
    const tiles: Tile[][] = [];
    for (let x = 0; x < width; x++) {
        tiles.push([]);
        for (let y = 0; y < 4; y++) {
            tiles[x].push({
                terrain_flags: { terrain_type: 1 },
                spawn_or_visibility_flags: { f_item: y === 0 && x < itemTiles },
            } as unknown as Tile);
        }
    }
    return tiles;
}

describe('Poké money piles (doc 06)', () => {
    beforeEach(() => resetGameplayRng());

    it('a share of item tiles seed as money piles', () => {
        // rng 0.1 < MONEY_PILE_CHANCE 0.22 → every item tile is money
        setGameplayRng(() => 0.1);
        const state = new DungeonStateManager();
        state.setMoneyLevel(5);
        state.processGenerationResult(makeTiles(10, 10));
        const items = state.getItemLocations();
        expect(items.length).toBe(10);
        expect(items.every(i => i.itemKey === POKE_MONEY_ITEM_ID)).toBe(true);
    });

    it('amount scales with dungeon level, one pile per tile', () => {
        setGameplayRng(() => 0.1); // amount = round((30+12·DL)·0.68)
        const at = (dl: number) => {
            const state = new DungeonStateManager();
            state.setMoneyLevel(dl);
            state.processGenerationResult(makeTiles(2, 1));
            return state.getItemLocations()[0]?.count ?? 0;
        };
        const low = at(1);
        const high = at(20);
        expect(low).toBeGreaterThan(0);
        expect(high).toBeGreaterThan(low * 3);
    });

    it('high rolls stay regular items', () => {
        setGameplayRng(() => 0.9); // 0.9 > 0.22 → never money
        const state = new DungeonStateManager();
        state.processGenerationResult(makeTiles(10, 10));
        const items = state.getItemLocations();
        expect(items.length).toBe(10);
        expect(items.some(i => i.itemKey === POKE_MONEY_ITEM_ID)).toBe(false);
    });
});
