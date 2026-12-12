import { describe, expect, it, beforeEach } from 'vitest';
import { DungeonStateManager } from './dungeon-state';
import { setGameplayRng, resetGameplayRng } from '../../../shared/lib/util/rng';
import { POKE_MONEY_ITEM_ID } from '../../../shared/config/item-registry';
import type { Tile } from '../../../shared/lib/floor-generator';
import { NEUTRAL_LOOT_KEY } from '../../../shared/lib/items/floor-loot-pool';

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
        state.processGenerationResult(makeTiles(10, 10), NEUTRAL_LOOT_KEY);
        const items = state.getItemLocations();
        expect(items.length).toBe(10);
        expect(items.every(i => i.itemKey === POKE_MONEY_ITEM_ID)).toBe(true);
    });

    it('amount scales with dungeon level, one pile per tile', () => {
        setGameplayRng(() => 0.1); // amount = round(6·DL·0.68)
        const at = (dl: number) => {
            const state = new DungeonStateManager();
            state.setMoneyLevel(dl);
            state.processGenerationResult(makeTiles(2, 1), NEUTRAL_LOOT_KEY);
            return state.getItemLocations()[0]?.count ?? 0;
        };
        const low = at(1);
        const high = at(20);
        expect(low).toBeGreaterThan(0);
        expect(high).toBeGreaterThan(low * 3);
    });

    it('keeps big piles a late-game find', () => {
        // The reported problem: 200-Poké piles were turning up around dungeon
        // 10 and 600-Poké piles by dungeon 50. Pinned at the median roll, a
        // 200 pile is now a mid-game sight and 600 belongs to the deepest
        // dungeons. DLs here are dungeonLevel(index) for 1 / 10 / 50 / 104.
        // Two draws per item tile: the money-pile chance, then the amount.
        // 0.1 passes the 0.22 chance; 0.5 is the median amount roll, which is
        // exactly the curve value.
        const at = (dl: number) => {
            let draw = 0;
            setGameplayRng(() => (draw++ % 2 === 0 ? 0.1 : 0.5));
            const state = new DungeonStateManager();
            state.setMoneyLevel(dl);
            state.processGenerationResult(makeTiles(2, 1), NEUTRAL_LOOT_KEY);
            return state.getItemLocations()[0]?.count ?? 0;
        };
        expect(at(3)).toBeLessThan(50); // dungeon 1
        expect(at(12)).toBeLessThan(120); // dungeon 10 — was ~174
        expect(at(50)).toBeLessThan(400); // dungeon 50 — was ~630
        expect(at(100)).toBeGreaterThanOrEqual(600); // dungeon 104
        expect(at(100)).toBeLessThan(700);
    });

    it('high rolls stay regular items', () => {
        setGameplayRng(() => 0.9); // 0.9 > 0.22 → never money
        const state = new DungeonStateManager();
        state.processGenerationResult(makeTiles(10, 10), NEUTRAL_LOOT_KEY);
        const items = state.getItemLocations();
        expect(items.length).toBe(10);
        expect(items.some(i => i.itemKey === POKE_MONEY_ITEM_ID)).toBe(false);
    });
});
