import {
    SHOP_PRICING,
    WORKSHOP_MATERIALS,
    WORKSHOP_STATIONS,
    WORKSHOP_TOOLS,
    dailyShopStock,
    gardenShelf,
    isCraftGated,
    isWaresRollCandidate,
    scrollWareId,
    scrollWareRecipe,
    swatchShelf,
    wardrobeShelf,
    wardrobeWareAccessory,
    wardrobeWareId,
    CAMP_WARE_ID,
    TERRAIN_WARE_ID,
    emoteShelf,
    wareKindKey,
    waresCategory,
    workshopShelf,
} from './shop.config';
import type { ShopStockEntry } from './shop.config';
import { CRAFT_RECIPES, CRAFT_STATIONS, starterCraftRecipeIds } from '../craft-recipes.config';
import { CRAFTING_TABLE_ID, furniturePrice, getFurnitureDef } from '../furniture-registry';
import { ACCESSORIES, waresAccessories } from '../accessories.config';
import { getEmoteDef } from '../emotes/emote-registry';
import { ITEM_CONFIGS } from '../../types/dungeon-item-types';
import { GARDEN_CAN_IDS, ITEM_REGISTRY, WATERING_CAN_ID } from '../item-registry';
import { BALANCE } from '../balance.config';
import { DUNGEON_REGISTRY } from '../dungeon-registry';
import { SWATCH_LIST } from '../swatch-registry';
import EN from '../../../../../public/i18n/en.json';

describe('dailyShopStock', () => {
    it('is deterministic for a given date (same rotation for everyone)', () => {
        const a = dailyShopStock('2026-07-04');
        const b = dailyShopStock('2026-07-04');
        expect(a).toEqual(b);
    });

    it('rotates between days', () => {
        const days = ['2026-07-04', '2026-07-05', '2026-07-06', '2026-07-07'];
        const keys = days.map(d =>
            dailyShopStock(d)
                .map(e => `${e.itemKey}:${e.qty}`)
                .join(','),
        );
        expect(new Set(keys).size).toBeGreaterThan(1);
    });

    it('stocks 6–10 distinct known items with sane prices', () => {
        for (const day of ['2026-01-01', '2026-07-04', '2026-12-31']) {
            const stock = dailyShopStock(day);
            expect(stock.length).toBeGreaterThanOrEqual(6);
            expect(stock.length).toBeLessThanOrEqual(10);
            expect(new Set(stock.map(e => e.itemKey)).size).toBe(stock.length);
            for (const entry of stock) {
                expect(ITEM_CONFIGS[entry.itemKey]).toBeDefined();
                expect(entry.buyPrice).toBeGreaterThan(entry.sellPrice);
                expect(entry.qty).toBeGreaterThanOrEqual(1);
            }
        }
    });

    it('prices every current item', () => {
        for (const key of Object.keys(ITEM_CONFIGS)) {
            expect(SHOP_PRICING[key], `missing pricing for ${key}`).toBeDefined();
        }
    });
});

describe("Kecleon Wares — the fourth counter (doc 22 §5.2)", () => {
    it('is identical for two clients on the same date and rank tier', () => {
        // The multiplayer promise the whole daily-rotation design rests on:
        // two players comparing notes must be looking at the same shelf.
        for (const day of ['2026-01-01', '2026-09-09', '2026-12-31']) {
            for (const tier of [0, 2, 4, 6]) {
                const a = dailyShopStock(day, tier, 'wares');
                const b = dailyShopStock(day, tier, 'wares');
                expect(a).toEqual(b);
            }
        }
    });

    it('rotates between days', () => {
        const keys = ['2026-09-09', '2026-09-10', '2026-09-11', '2026-09-12'].map(d =>
            dailyShopStock(d, 0, 'wares')
                .map(e => `${e.itemKey}:${e.qty}`)
                .join(','),
        );
        expect(new Set(keys).size).toBeGreaterThan(1);
    });

    it('rolls independently of the green and purple counters', () => {
        const day = '2026-09-09';
        const wares = dailyShopStock(day, 0, 'wares').map(e => e.itemKey);
        const items = dailyShopStock(day, 0, 'items').map(e => e.itemKey);
        const tms = dailyShopStock(day, 0, 'tms').map(e => e.itemKey);
        // Not just different entries — different CATEGORIES, no leakage
        for (const key of wares) expect(ITEM_REGISTRY[key].category).toBe('furniture');
        for (const key of [...items, ...tms]) {
            expect(ITEM_REGISTRY[key].category).not.toBe('furniture');
        }
    });

    it('rolls only isWaresRollCandidate rows, the set pmd-contracts WARES_CATALOG is generated from (#4598)', () => {
        const rolled = new Set<string>();
        for (let d = 0; d < 60; d++) {
            const day = `2026-09-${String(1 + (d % 30)).padStart(2, '0')}`;
            for (const entry of dailyShopStock(day, 20, 'wares', Math.floor(d / 30))) rolled.add(entry.itemKey);
        }
        for (const key of rolled) expect(isWaresRollCandidate(key), key).toBe(true);
        // …and the test is no wider than the roll's own filter.
        for (const item of Object.values(ITEM_REGISTRY)) {
            const expected =
                item.category === 'furniture' &&
                item.shopWeight > 0 &&
                item.megaStone !== true &&
                !isCraftGated('furniture', item.id);
            expect(isWaresRollCandidate(item.id), item.id).toBe(expected);
        }
        expect(isWaresRollCandidate('no_such_item')).toBe(false);
    });

    it('stocks BALANCE.wareStockSize entries, growing with rank', () => {
        const { min, max } = BALANCE.wareStockSize;
        for (const tier of [0, 1, 2, 4, 8, 20]) {
            const stock = dailyShopStock('2026-09-09', tier, 'wares');
            expect(stock.length).toBeGreaterThanOrEqual(Math.min(min, stock.length));
            expect(stock.length).toBeLessThanOrEqual(max);
            expect(new Set(stock.map(e => e.itemKey)).size).toBe(stock.length);
        }
        // Rank raises the floor: a high tier never stocks fewer than a low one
        const low = dailyShopStock('2026-09-09', 0, 'wares').length;
        const high = dailyShopStock('2026-09-09', 20, 'wares').length;
        expect(high).toBeGreaterThanOrEqual(low);
    });

    it('never stocks a swatch in the daily roll', () => {
        for (const day of ['2026-09-09', '2026-09-10']) {
            for (const entry of dailyShopStock(day, 4, 'wares')) {
                expect(entry.itemKey.startsWith('swatch_'), entry.itemKey).toBe(false);
            }
        }
    });
});

describe('gardenShelf — the cans and the Wild beds (doc 31 §2.1, v2)', () => {
    const cans = (options: Parameters<typeof gardenShelf>[0]) =>
        gardenShelf(options).filter(entry => entry.itemKey.startsWith('watering_can')).map(entry => entry.itemKey);

    it('offers the one can above the best the player owns, each once', () => {
        expect(cans({ ownsWateringCan: false, wildRows: [] })).toEqual([WATERING_CAN_ID]);
        expect(cans({ ownsWateringCan: true, wildRows: [] })).toEqual(['watering_can_copper']);
        expect(cans({ ownsWateringCan: true, ownedCans: ['watering_can_copper'], wildRows: [] })).toEqual(['watering_can_gold']);
        expect(cans({ ownsWateringCan: true, ownedCans: GARDEN_CAN_IDS, wildRows: [] })).toEqual([]);
        // A Copper can sold the plain one off: Gold is next, never the plain can again.
        expect(cans({ ownsWateringCan: false, ownedCans: ['watering_can_copper'], wildRows: [] })).toEqual(['watering_can_gold']);
        expect(cans({ ownsWateringCan: false, ownedCans: ['watering_can_gold'], wildRows: [] })).toEqual([]);
    });

    it('sells a better can at its registry price, one of a kind, on the Plants shelf', () => {
        for (const id of GARDEN_CAN_IDS) {
            const owned = GARDEN_CAN_IDS.slice(0, GARDEN_CAN_IDS.indexOf(id));
            const [entry] = gardenShelf({ ownsWateringCan: true, ownedCans: owned, wildRows: [] });
            expect(entry, id).toMatchObject({ itemKey: id, buyPrice: ITEM_REGISTRY[id].buyPrice, unique: true });
            expect(waresCategory(id), id).toBe('plants');
        }
    });

    it('stocks every Wild bed the ledger unlocked, a new breed\'s too', () => {
        const ids = gardenShelf({ ownsWateringCan: true, ownedCans: GARDEN_CAN_IDS, wildRows: ['flowers_rose_wild', 'flowers_daisy_wild'] })
            .map(entry => entry.itemKey);
        expect(ids).toEqual(['flowers_daisy_wild', 'flowers_rose_wild']);
    });
});

describe('swatchShelf (doc 22 §5.3)', () => {
    it('is empty until a dungeon has been cleared', () => {
        expect(swatchShelf(new Set())).toEqual([]);
    });

    it('shows both swatches of every cleared dungeon, priced from BALANCE', () => {
        const first = DUNGEON_REGISTRY[0];
        const shelf = swatchShelf(new Set([first.id]));
        expect(shelf.length).toBe(2);
        for (const row of shelf) {
            expect(row.buyPrice).toBe(BALANCE.wallpaperPrice);
            expect(row.sellPrice).toBe(BALANCE.swatchSellPrice);
            expect(ITEM_CONFIGS[row.itemKey]).toBeDefined();
        }
    });

    it('is stably ordered for the same clears', () => {
        const cleared = new Set(DUNGEON_REGISTRY.slice(0, 5).map(d => d.id));
        expect(swatchShelf(cleared)).toEqual(swatchShelf(cleared));
    });
});

describe('wardrobeShelf — the Wardrobe shelf at Kecleon Wares (2026-10-04)', () => {
    const none = new Set<string>();
    const ids = (day: string, owned = none, refresh = 0) =>
        wardrobeShelf(day, owned, refresh).map(entry => entry.itemKey);

    it('rolls the same shelf for everyone on a day, BALANCE.wardrobeShelf pieces per slot', () => {
        expect(wardrobeShelf('2026-10-04', none)).toEqual(wardrobeShelf('2026-10-04', none));
        for (const day of ['2026-01-01', '2026-10-04', '2026-12-31']) {
            const pieces = wardrobeShelf(day, none).map(entry => wardrobeWareAccessory(entry.itemKey)!);
            expect(new Set(pieces.map(def => def.id)).size).toBe(pieces.length);
            for (const slot of ['hat', 'face', 'neck'] as const) {
                expect(pieces.filter(def => def.slot === slot)).toHaveLength(BALANCE.wardrobeShelf[slot]);
            }
        }
    });

    it('rotates between days and on a paid refresh', () => {
        const week = ['2026-10-04', '2026-10-05', '2026-10-06', '2026-10-07'].map(day => ids(day).join());
        expect(new Set(week).size).toBe(week.length);
        expect(ids('2026-10-04', none, 1)).not.toEqual(ids('2026-10-04'));
    });

    it('rotates through every piece: any 17 days hold a whole cycle of each slot', () => {
        // The longest cycle is the hats' ceil(25 / 3) = 9 days, so any run of
        // 2 x 9 - 1 days contains one whole cycle — and with it every piece.
        for (const start of [Date.UTC(2026, 10, 1), Date.UTC(2027, 1, 13)]) {
            const seen = new Set<string>();
            for (let day = 0; day < 17; day++) {
                const key = new Date(start + day * 86_400_000).toISOString().slice(0, 10);
                for (const id of ids(key)) seen.add(id);
            }
            expect(seen.size).toBe(waresAccessories().length);
        }
    });

    it('takes owned pieces off without changing what anyone else is offered', () => {
        const today = ids('2026-10-04');
        const owned = new Set([wardrobeWareAccessory(today[0])!.id]);
        expect(ids('2026-10-04', owned)).toEqual(today.slice(1));
    });

    it('prices from BALANCE.wardrobePrice by tier, sells nothing back, and is one of a kind', () => {
        for (let day = 1; day <= 9; day++) {
            for (const entry of wardrobeShelf(`2026-10-0${day}`, none)) {
                const def = wardrobeWareAccessory(entry.itemKey)!;
                expect(entry.buyPrice).toBe(BALANCE.wardrobePrice[def.waresTier!]);
                expect(entry.sellPrice).toBe(0);
                expect(entry.unique).toBe(true);
                expect(entry.qty).toBe(1);
            }
        }
        expect(BALANCE.wardrobePrice.fancy).toBeGreaterThan(BALANCE.wardrobePrice.plain);
    });

    it('files its rows on the Wardrobe tab under ids no other shelf can answer for', () => {
        for (const def of waresAccessories()) {
            const key = wardrobeWareId(def.id);
            expect(waresCategory(key)).toBe('wardrobe');
            expect(SHOP_PRICING[key]).toBeUndefined();
            expect(getEmoteDef(key)).toBeUndefined();
        }
        // A free or café piece is not for sale, and a bare id is not a row.
        for (const id of ['straw-hat', 'golden-toque']) {
            expect(wardrobeWareAccessory(wardrobeWareId(id))).toBeUndefined();
        }
        expect(wardrobeWareAccessory(ACCESSORIES.at(-1)!.id)).toBeUndefined();
    });
});

describe('workshopShelf — the Workshop shelf at Kecleon Wares (doc 53 §2.3)', () => {
    const DAY = '2026-10-05';
    const fresh = (over: Partial<Parameters<typeof workshopShelf>[0]> = {}): ShopStockEntry[] =>
        workshopShelf({ dateUtc: DAY, ownedStations: new Set(), ownedTools: new Set(), known: new Set(), ...over });
    const scrolls = (rows: ShopStockEntry[]) => rows.filter(row => scrollWareRecipe(row.itemKey));
    const scrollRecipes = CRAFT_RECIPES.filter(recipe => recipe.learn === 'scroll');

    it('stocks every station, the basic tools and every bulk material until owned', () => {
        const ids = fresh().map(row => row.itemKey);
        expect(ids[0]).toBe(CRAFTING_TABLE_ID);
        for (const id of [...WORKSHOP_STATIONS, ...WORKSHOP_TOOLS, ...WORKSHOP_MATERIALS]) expect(ids, id).toContain(id);
        for (const row of fresh()) expect(waresCategory(row.itemKey), row.itemKey).toBe('workshop');
    });

    it('takes each station and each tool off once owned, and never the bulk rows', () => {
        const ids = fresh({ ownedStations: new Set(WORKSHOP_STATIONS), ownedTools: new Set(WORKSHOP_TOOLS) }).map(
            row => row.itemKey,
        );
        for (const id of WORKSHOP_STATIONS) expect(ids, id).not.toContain(id);
        const tableOnly = fresh({ ownedStations: new Set([CRAFTING_TABLE_ID]) }).map(row => row.itemKey);
        expect(tableOnly).not.toContain(CRAFTING_TABLE_ID);
        for (const id of WORKSHOP_STATIONS.slice(1)) expect(tableOnly, id).toContain(id);
        for (const id of WORKSHOP_TOOLS) expect(ids, id).not.toContain(id);
        for (const id of WORKSHOP_MATERIALS) expect(ids, id).toContain(id);
    });

    it('sells materials by the BALANCE bundle, at the material price each', () => {
        const bundle = BALANCE.crafting.workshopBundle;
        for (const id of WORKSHOP_MATERIALS) {
            const row = fresh().find(entry => entry.itemKey === id)!;
            expect(row.bundle, id).toBe(bundle);
            expect(row.buyPrice, id).toBe(ITEM_REGISTRY[id].buyPrice * bundle);
            expect(ITEM_REGISTRY[id].category, id).toBe('material');
        }
        for (const id of WORKSHOP_TOOLS) expect(ITEM_REGISTRY[id].category, id).toBe('tool');
    });

    it("rolls the same day's scrolls for everyone, BALANCE.crafting.workshopScrolls of them", () => {
        const today = scrolls(fresh());
        expect(today).toHaveLength(BALANCE.crafting.workshopScrolls);
        expect(scrolls(fresh())).toEqual(today);
        for (const row of today) {
            expect(scrollWareRecipe(row.itemKey)!.learn).toBe('scroll');
            expect(row.buyPrice).toBe(BALANCE.crafting.scrollPrice);
            // Not an item: nothing to sell back, and no registry row to be.
            expect(row.sellPrice).toBe(0);
            expect(ITEM_REGISTRY[row.itemKey]).toBeUndefined();
        }
        expect(scrolls(fresh({ refreshCount: 1 }))).not.toEqual(today);
    });

    it('offers every scroll recipe within one cycle of days', () => {
        const cycle = Math.ceil(scrollRecipes.length / BALANCE.crafting.workshopScrolls);
        const seen = new Set<string>();
        const start = Date.parse(`${DAY}T00:00:00Z`);
        for (let d = 0; d < 2 * cycle; d++) {
            const day = new Date(start + d * 86_400_000).toISOString().slice(0, 10);
            for (const row of scrolls(fresh({ dateUtc: day }))) seen.add(row.itemKey);
        }
        expect([...seen].sort()).toEqual(scrollRecipes.map(recipe => scrollWareId(recipe.id)).sort());
    });

    it('rotates the Reviver bed scroll, removes it once learned, and never sells the bed as Wares', () => {
        const id = 'crop_bed_reviver';
        const ware = scrollWareId(id);
        const cycle = Math.ceil(scrollRecipes.length / BALANCE.crafting.workshopScrolls);
        const start = Date.parse(`${DAY}T00:00:00Z`);
        const offered: string[] = [];
        for (let d = 0; d < 2 * cycle; d++) {
            const day = new Date(start + d * 86_400_000).toISOString().slice(0, 10);
            if (fresh({ dateUtc: day }).some(row => row.itemKey === ware)) offered.push(day);
            expect(fresh({ dateUtc: day, known: new Set([id]) }).map(row => row.itemKey)).not.toContain(ware);
            expect(dailyShopStock(day, 20, 'wares').map(row => row.itemKey)).not.toContain(id);
        }
        expect(offered.length).toBeGreaterThan(0);
    });

    it('drops a known recipe after the roll, without changing the others', () => {
        const today = scrolls(fresh());
        const learned = scrollWareRecipe(today[0].itemKey)!.id;
        const after = scrolls(fresh({ known: new Set([learned]) }));
        expect(after).toEqual(today.slice(1));
    });

    it('never sells a starter as a scroll, nor anything that is not a recipe', () => {
        for (const id of starterCraftRecipeIds()) expect(scrollWareRecipe(scrollWareId(id)), id).toBeUndefined();
        expect(scrollWareRecipe('plank')).toBeUndefined();
        expect(scrollWareRecipe(scrollWareId('no_such_recipe'))).toBeUndefined();
    });

    it('never lets a buy-craft-sell loop make money (doc 53 §7, second invariant)', () => {
        // Every recipe whose inputs are ALL on the shelf: what the shelf asks
        // for them is at least what the output sells back for.
        const unitPrice = new Map(
            WORKSHOP_MATERIALS.map(id => [id, ITEM_REGISTRY[id].buyPrice] as const),
        );
        for (const recipe of CRAFT_RECIPES) {
            if (recipe.output.kind === 'accessory') continue;
            if (!recipe.inputs.every(input => unitPrice.has(input.itemId))) continue;
            const cost = recipe.inputs.reduce((sum, input) => sum + unitPrice.get(input.itemId)! * input.qty, 0);
            const back = ITEM_REGISTRY[recipe.output.id].sellPrice * recipe.output.qty;
            expect(cost, `${recipe.id}: costs ${cost}, sells ${back}`).toBeGreaterThanOrEqual(back);
        }
    });
});

describe('crafting gates its pieces (the owner, 2026-10-05; doc 53 §13 Q2)', () => {
    const START = Date.parse('2026-10-05T00:00:00Z');
    const dayKey = (d: number) => new Date(START + d * 86_400_000).toISOString().slice(0, 10);
    const pieceRecipes = CRAFT_RECIPES.filter(recipe => recipe.output.kind !== 'item');
    const gatedRecipes = pieceRecipes.filter(recipe =>
        isCraftGated(recipe.output.kind === 'accessory' ? 'accessory' : 'furniture', recipe.output.id),
    );
    const gatedFurniture = gatedRecipes.filter(recipe => recipe.output.kind === 'furniture').map(recipe => recipe.output.id);

    /**
     * What this ruling took off the Wares roll: the pieces that had a recipe
     * AND a `shopWeight`. Pinned by name so a piece can only leave (or come
     * back to) the counter in a diff someone reads.
     */
    const LEFT_THE_COUNTER = [
        'banner', 'bed', 'bookshelf', 'candle', 'chair_soft', 'clock', 'cushion', 'flowerbed', 'lamp',
        'mailbox', 'painting_large', 'painting_small', 'plant_leafy', 'plant_tall', 'rug_round', 'vase',
        'well', 'window',
        // Crafting v2 (doc 53 §15): statues, plush and base decorations.
        'beach_sandcastle', 'berry_basket_blue', 'berry_basket_red', 'block_guild', 'campfire', 'chest',
        'cottage_birdhouse', 'crate', 'crystal_cluster', 'crystal_geode', 'doll_bulbasaur', 'doll_charmander',
        'doll_eevee', 'doll_jigglypuff', 'doll_mudkip', 'doll_psyduck', 'doll_squirtle', 'doll_togepi',
        'explorer_bag', 'explorer_compass', 'explorer_globe', 'explorer_map', 'extra_fireplace_tools',
        'festival_daruma', 'festival_lantern_stand', 'festival_wind_chime', 'garden_bird_bath',
        'garden_lantern_post', 'garden_scarecrow', 'mission_board', 'picnic_blanket', 'rug_long', 'sign',
        'spooky_gravestone', 'statue_dungeon', 'statue_friend', 'statue_guild', 'tile_switch', 'tile_wonder',
        'toys_kite', 'toys_plush', 'wall_guild_tapestry',
    ].sort();

    it('gates every furniture and wardrobe piece a recipe makes, except the stations', () => {
        for (const recipe of pieceRecipes) {
            const station = recipe.output.kind === 'furniture' ? getFurnitureDef(recipe.output.id)?.station : undefined;
            expect(gatedRecipes.includes(recipe), recipe.id).toBe(!station);
        }
        expect(gatedFurniture.filter(id => ITEM_REGISTRY[id].shopWeight > 0).sort()).toEqual(LEFT_THE_COUNTER);
        // Crafting stock is not a piece: the workshop decides what of it to sell.
        for (const id of [...WORKSHOP_TOOLS, ...WORKSHOP_MATERIALS, 'plank', 'nails']) {
            expect(isCraftGated('furniture', id), id).toBe(false);
        }
    });

    it('never rolls a gated piece into the Wares stock, over a year of days, tiers and refreshes', () => {
        let rolled = 0;
        // Collected, then asserted once: an `expect` per rolled piece was
        // most of this test's time, and the list names every day that slipped.
        const slipped: string[] = [];
        for (let d = 0; d < 366; d++) {
            for (const tier of [0, 20]) {
                for (const refresh of [0, 1]) {
                    for (const entry of dailyShopStock(dayKey(d), tier, 'wares', refresh)) {
                        rolled++;
                        if (isCraftGated('furniture', entry.itemKey)) slipped.push(`${dayKey(d)}: ${entry.itemKey} is gated`);
                        if (CRAFT_RECIPES.some(recipe => recipe.output.id === entry.itemKey)) slipped.push(`${dayKey(d)}: ${entry.itemKey} is crafted`);
                    }
                }
            }
        }
        expect(slipped).toEqual([]);
        expect(rolled).toBeGreaterThan(0);
    });

    it('still fills BALANCE.wareStockSize from the pieces no recipe makes', () => {
        const { min, max } = BALANCE.wareStockSize;
        const buyable = Object.values(ITEM_REGISTRY).filter(
            item => item.category === 'furniture' && item.shopWeight > 0 && !isCraftGated('furniture', item.id),
        );
        // A refresh never runs the shelf dry: several full rolls' worth remain.
        expect(buyable.length).toBeGreaterThanOrEqual(3 * max);
        for (let d = 0; d < 30; d++) {
            expect(dailyShopStock(dayKey(d), 0, 'wares').length).toBeGreaterThanOrEqual(min);
            // Rank 20 tops the roll out at `max`, which only a full catalogue can do.
            expect(dailyShopStock(dayKey(d), 20, 'wares')).toHaveLength(max);
        }
    });

    it('keeps every station for sale on the workshop shelf, the five the table can make included', () => {
        expect(WORKSHOP_STATIONS.map(id => getFurnitureDef(id)!.station)).toEqual([...CRAFT_STATIONS]);
        const shelf = workshopShelf({ dateUtc: dayKey(0), ownedStations: new Set(), ownedTools: new Set(), known: new Set() });
        for (const id of WORKSHOP_STATIONS) {
            expect(isCraftGated('furniture', id), id).toBe(false);
            const row = shelf.find(entry => entry.itemKey === id);
            expect(row, id).toBeDefined();
            expect(row!.buyPrice, id).toBe(furniturePrice(getFurnitureDef(id)!).buy);
        }
    });

    it('leaves no gated piece unobtainable: a starter or a scroll the shelf rotates, at a station it sells', () => {
        const scrolls = CRAFT_RECIPES.filter(recipe => recipe.learn === 'scroll').length;
        const cycle = Math.ceil(scrolls / BALANCE.crafting.workshopScrolls);
        const onShelf = new Set<string>();
        for (let d = 0; d < 2 * cycle; d++) {
            const shelf = workshopShelf({ dateUtc: dayKey(d), ownedStations: new Set(), ownedTools: new Set(), known: new Set() });
            for (const row of shelf) onShelf.add(row.itemKey);
        }
        const stationFor = new Map(WORKSHOP_STATIONS.map(id => [getFurnitureDef(id)!.station!, id]));
        for (const recipe of gatedRecipes) {
            const learnable = recipe.learn === 'starter' || onShelf.has(scrollWareId(recipe.id));
            expect(learnable, `${recipe.id}: no scroll source`).toBe(true);
            expect(onShelf.has(stationFor.get(recipe.station)!), `${recipe.id}: its station is not sold`).toBe(true);
            for (const toolId of recipe.tools ?? []) {
                const made = CRAFT_RECIPES.some(other => other.output.kind === 'item' && other.output.id === toolId);
                expect(onShelf.has(toolId) || made, `${recipe.id}: ${toolId} has no source`).toBe(true);
            }
        }
    });

    it('still buys a gated piece back at its band, unchanged', () => {
        for (const id of gatedFurniture) {
            const band = furniturePrice(getFurnitureDef(id)!);
            expect(SHOP_PRICING[id].sellPrice, id).toBe(band.sell);
            expect(SHOP_PRICING[id].sellPrice, id).toBeGreaterThan(0);
        }
    });

    it('never puts a crafted wardrobe piece on the Wardrobe shelf', () => {
        const crafted = gatedRecipes.filter(recipe => recipe.output.kind === 'accessory').map(recipe => recipe.output.id);
        expect(crafted.length).toBeGreaterThan(0);
        for (let d = 0; d < 60; d++) {
            for (const row of wardrobeShelf(dayKey(d), new Set())) {
                expect(crafted).not.toContain(wardrobeWareAccessory(row.itemKey)!.id);
            }
        }
        for (const id of crafted) expect(wardrobeWareAccessory(wardrobeWareId(id)), id).toBeUndefined();
    });
});

/**
 * Every ware says what KIND of thing it is (owner playtest 2026-11-21): the
 * Buy panel draws `wareKindKey` over the name, so every row any counter can
 * show needs a key with an English row.
 */
describe('wareKindKey', () => {
    const kinds = (EN as { story: { shop: { kind: Record<string, string> } } }).story.shop.kind;
    const text = (key: string): string | undefined => kinds[key.replace('story.shop.kind.', '')];

    it('names every ware a counter can show, in en.json', () => {
        const allCleared = new Set(Object.keys(DUNGEON_REGISTRY));
        const ids = [
            ...Object.keys(ITEM_REGISTRY),
            ...SWATCH_LIST.map(swatch => swatch.id),
            ...emoteShelf(new Set()).map(entry => entry.itemKey),
            ...waresAccessories().map(def => wardrobeWareId(def.id)),
            ...CRAFT_RECIPES.map(recipe => scrollWareId(recipe.id)),
            ...swatchShelf(allCleared).map(entry => entry.itemKey),
            TERRAIN_WARE_ID,
            CAMP_WARE_ID,
        ];
        for (const id of ids) {
            const key = wareKindKey(id);
            expect(key, id).toMatch(/^story\.shop\.kind\./);
            expect(text(key), `${id} → ${key} has no English row`).toBeTruthy();
        }
    });

    it.each([
        ['emote', 'portrait.happy'],
        ['emote', 'anim.bounce'],
        ['emote', 'emoji.star'],
        ['land', TERRAIN_WARE_ID],
        ['camp', CAMP_WARE_ID],
        ['gardenTool', WATERING_CAN_ID],
        ['station', CRAFTING_TABLE_ID],
        ['tool', WORKSHOP_TOOLS[0]],
        ['material', WORKSHOP_MATERIALS[0]],
        ['megaStone', 'abomasite'],
        ['berry', 'oran_berry'],
    ])('is %s for %s', (kind, id) => {
        expect(wareKindKey(id)).toBe(`story.shop.kind.${kind}`);
    });

    it('tells a Wardrobe piece, a recipe, a swatch and a piece of furniture apart', () => {
        const piece = waresAccessories()[0];
        expect(wareKindKey(wardrobeWareId(piece.id))).toBe('story.shop.kind.cosmetic');
        const scroll = CRAFT_RECIPES.find(recipe => recipe.learn === 'scroll')!;
        expect(wareKindKey(scrollWareId(scroll.id))).toBe('story.shop.kind.recipe');
        const wall = SWATCH_LIST.find(swatch => swatch.section === 'wall')!;
        const floor = SWATCH_LIST.find(swatch => swatch.section !== 'wall')!;
        expect(wareKindKey(wall.id)).toBe('story.shop.kind.wallpaper');
        expect(wareKindKey(floor.id)).toBe('story.shop.kind.flooring');
        const stool = Object.keys(ITEM_REGISTRY).find(id => getFurnitureDef(id) && !getFurnitureDef(id)!.station && waresCategory(id) === 'seating')!;
        expect(wareKindKey(stool)).toBe('story.shop.kind.furniture');
    });
});
