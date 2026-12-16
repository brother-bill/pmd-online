import { BOARD_REWARD_POOLS, TRADE_RULES, WARES_CATALOG } from '@singularity/pmd-contracts';
import { BALANCE } from '../../shared/config/balance.config';
import { BURIED_LOOT_TABLE } from '../../shared/config/buried-loot.config';
import { CAFE_MEALS } from '../../shared/config/cafe/cafe-meals.config';
import { RECIPES, isCookedStep } from '../../shared/config/cafe/recipes.config';
import { CRAFT_RECIPES } from '../../shared/config/craft-recipes.config';
import { DEPOSIT_BOX_IDS } from '../../shared/config/deposit-box.config';
import { DUNGEON_REGISTRY } from '../../shared/config/dungeon-registry';
import {
    FLOOR_LOOT_POOL,
    ITEM_REGISTRY,
    PLAIN_SEED_ITEM_ID,
    isLookalike,
    isLookalikeFamily,
    type ItemDef,
} from '../../shared/config/item-registry';
import { dungeonBuyPrice, dungeonShopStock, dungeonStallCandidates } from '../../shared/config/shops/kecleon-shop.config';
import { LOOKALIKE_LOOT } from '../../shared/config/lookalike-loot';
import { lookalikesFor } from '../../shared/lib/items/floor-loot-pool';
import { dailyShopCandidates, isWaresRollCandidate } from '../../shared/config/shops/shop.config';
import { allTms, tmStallPool } from '../../shared/config/shops/tm-stall.config';
import { depositBoxPrizesFor } from '../../shared/lib/items/deposit-box';
import { TREASURE_SUBPOOL, floorLootPool, type LootBand, type LootTheme } from '../../shared/lib/items/floor-loot-pool';
import { bazaarTradeReturn, bazaarWares } from '../dungeon/config/secret-bazaar.config';
import { JUICE_BAR_ITEMS } from '../restaurant/ui/dialog/juice-bar/juice-bar.model';

/**
 * Where the lookalikes and the Plain Seed come from (doc 06 §3.12, #6643):
 * a lookalike lies on its Explorers of Sky dungeons' floors, in a draw step
 * of its own (`LOOKALIKE_LOOT`), and the Y-Ray Specs, which Sky sells only
 * in one deep Kecleon shop, are a dungeon stall's ware from
 * `BALANCE.stallMinDungeonLevel` (and so Ursaring's, whose shelf is the
 * stall's roll). The Plain Seed comes only from a spent Reviser Seed. Every
 * other source the game draws an item from is read, not just the weights
 * that keep a row out of it, so a source that ignores `shopWeight` is
 * caught too.
 */
const FAMILY: readonly ItemDef[] = Object.values(ITEM_REGISTRY).filter(item => isLookalikeFamily(item));
const FAMILY_IDS: ReadonlySet<string> = new Set(FAMILY.map(item => item.id));

/** The ids in `ids` that are a lookalike or the Plain Seed. */
function leaked(ids: Iterable<string>): string[] {
    return [...new Set(ids)].filter(id => FAMILY_IDS.has(id)).sort();
}

/** The one stall ware of the family, and the level its stalls start at. */
const YRAY = 'yray_specs';
const YRAY_FROM = BALANCE.stallMinDungeonLevel[YRAY];

describe('where a lookalike can come from (doc 06 §3.12, #6643)', () => {
    it('has the thirteen lookalikes and the Plain Seed', () => {
        expect(FAMILY.filter(item => isLookalike(item)).map(item => item.id).sort()).toEqual([
            'dough_seed', 'dropeye_seed', 'gaggle_specs', 'gone_pebble', 'gravelyrock', 'mix_elixir', 'no_slip_cap',
            'oren_berry', 'reviser_seed', 'slip_seed', 'via_seed', 'wander_gummi', 'yray_specs',
        ]);
        expect(FAMILY_IDS.has(PLAIN_SEED_ITEM_ID)).toBe(true);
        expect(isLookalike(ITEM_REGISTRY[PLAIN_SEED_ITEM_ID])).toBe(false);
    });

    it('weights every row out of the counters and the pools, and every row but the Y-Ray Specs out of the stalls', () => {
        for (const item of FAMILY) {
            expect(item.shopWeight, item.id).toBe(0);
            expect(item.floorLoot, item.id).toBeFalsy();
            expect(item.lootWeight, item.id).toBeUndefined();
            if (item.id === YRAY) expect(item.stallWeight, item.id).toBeGreaterThan(0);
            else expect(item.stallWeight, item.id).toBe(0);
        }
        expect(YRAY_FROM).toBe(70);
        expect(ITEM_REGISTRY[YRAY].maxPerStock).toBe(1);
    });

    it('is in neither Kecleon counter’s daily roll', () => {
        for (const kind of ['items', 'tms'] as const) {
            expect(leaked(dailyShopCandidates(kind).map(([id]) => id)), kind).toEqual([]);
        }
    });

    it('is on no dungeon stall, TM stall or bazaar shelf, but for the Y-Ray Specs from DL 70', () => {
        expect(leaked(dungeonStallCandidates(YRAY_FROM - 1).map(candidate => candidate.key))).toEqual([]);
        expect(leaked(dungeonStallCandidates(YRAY_FROM).map(candidate => candidate.key))).toEqual([YRAY]);
        expect(leaked(dungeonStallCandidates(100).map(candidate => candidate.key))).toEqual([YRAY]);
        expect(leaked(allTms().map(item => item.id))).toEqual([]);
        for (let dungeonLevel = 1; dungeonLevel <= 99; dungeonLevel += 7) {
            expect(leaked(tmStallPool(dungeonLevel)), `TM stall at DL ${dungeonLevel}`).toEqual([]);
        }
        const shelves = Array.from({ length: 300 }, (_, seed) => [
            ...dungeonShopStock(seed * 7919, 1 + (seed % (YRAY_FROM - 1))),
            ...bazaarWares(seed * 104729, 1 + (seed % (YRAY_FROM - 1))),
        ]).flat();
        expect(shelves.length).toBeGreaterThan(0);
        expect(shelves.every(entry => typeof entry.itemKey === 'string')).toBe(true);
        expect(leaked(shelves.map(entry => entry.itemKey))).toEqual([]);
        // Deep stalls stock the Y-Ray Specs now and then, one at a time, at
        // Explorers of Sky's 9,000 with the depth markup; nothing else of
        // the family.
        const deep = Array.from({ length: 2000 }, (_, seed) => {
            const dungeonLevel = YRAY_FROM + (seed % 31);
            return dungeonShopStock(seed * 7919, dungeonLevel).map(ware => ({ ware, dungeonLevel }));
        }).flat();
        expect(leaked(deep.map(({ ware }) => ware.itemKey))).toEqual([YRAY]);
        expect(ITEM_REGISTRY[YRAY].buyPrice).toBe(9000);
        for (const { ware, dungeonLevel } of deep.filter(({ ware }) => ware.itemKey === YRAY)) {
            expect(ware.count).toBe(1);
            expect(ware.buyPrice).toBe(dungeonBuyPrice(9000, dungeonLevel));
        }
    });

    it('is never what Swalot brings back up', () => {
        const returns: string[] = [];
        for (let seed = 0; seed < 2000; seed++) {
            // A budget past every sell price, so his whole pool is in reach.
            const back = bazaarTradeReturn(seed * 2654435761, 'farsight_specs', 99);
            if (back) returns.push(back);
        }
        expect(returns.length).toBeGreaterThan(0);
        expect(leaked(returns)).toEqual([]);
    });

    it('is not at the Wares counter', () => {
        expect(FAMILY.filter(item => isWaresRollCandidate(item.id)).map(item => item.id)).toEqual([]);
        expect(leaked(WARES_CATALOG.map(row => row.id))).toEqual([]);
    });

    it('is not blended at the juice bar', () => {
        expect(leaked(JUICE_BAR_ITEMS)).toEqual([]);
    });

    it('is in no café dish or meal', () => {
        const ingredients = RECIPES.flatMap(dish =>
            dish.components.flatMap(component => (isCookedStep(component) ? component.of : [component]).map(step => step.item)),
        );
        expect(ingredients.length).toBeGreaterThan(0);
        expect(leaked(ingredients)).toEqual([]);
        expect(leaked(Object.keys(CAFE_MEALS))).toEqual([]);
    });

    it('is no craft recipe’s output', () => {
        expect(leaked(CRAFT_RECIPES.map(recipe => recipe.output.id))).toEqual([]);
    });

    it('is never dug out of a wall', () => {
        expect(leaked(BURIED_LOOT_TABLE.map(row => row.itemId))).toEqual([]);
    });

    it('is in no deposit box', () => {
        expect(leaked(DEPOSIT_BOX_IDS.flatMap(id => depositBoxPrizesFor(id)))).toEqual([]);
    });

    it('is not on the market or a board reward (TRADE_RULES has no row for it)', () => {
        expect(leaked(Object.keys(TRADE_RULES))).toEqual([]);
        expect(leaked(Object.values(BOARD_REWARD_POOLS).flat())).toEqual([]);
    });

    it('lies on its EoS dungeons’ floors through the lookalike step, the Plain Seed and the Y-Ray Specs on none', () => {
        const found = new Set(LOOKALIKE_LOOT.map(row => row.itemId));
        expect(found.has(YRAY)).toBe(false);
        expect(found.has(PLAIN_SEED_ITEM_ID)).toBe(false);
        expect([...found].every(id => isLookalike(ITEM_REGISTRY[id]))).toBe(true);
        // A dungeon no row names draws none on any floor.
        const named = new Set(LOOKALIKE_LOOT.map(row => row.dungeonId));
        for (const dungeon of DUNGEON_REGISTRY.filter(def => !named.has(def.id))) {
            for (const floor of [1, dungeon.floors]) {
                expect(lookalikesFor({ theme: 'neutral', band: 'deep', dungeonId: dungeon.id, floor }), dungeon.id).toEqual([]);
            }
        }
    });

    it('is in no floor pool: every theme, band and dungeon’s pool, and the treasure sub-pool', () => {
        expect(leaked(FLOOR_LOOT_POOL)).toEqual([]);
        expect(leaked(TREASURE_SUBPOOL)).toEqual([]);
        const themes: LootTheme[] = ['neutral', ...(Object.keys(BALANCE.floorLoot.themeMultipliers) as LootTheme[])];
        const bands = BALANCE.floorLoot.bands.map(entry => entry.band) as LootBand[];
        const dungeons: (string | null)[] = [null, ...DUNGEON_REGISTRY.map(dungeon => dungeon.id)];
        for (const theme of themes) {
            for (const band of bands) {
                for (const dungeonId of dungeons) {
                    for (const floor of [1, 5, 10, 20, 40, 99]) {
                        expect(leaked(floorLootPool({ theme, band, dungeonId, floor })), `${theme}/${band}/${dungeonId}/${floor}`).toEqual([]);
                    }
                }
            }
        }
    });
});
