import {
    GREEN_COUNTER_STAPLES,
    SHOP_PRICING,
    WORKSHOP_MATERIALS,
    WORKSHOP_STATIONS,
    WORKSHOP_TOOLS,
    dailyShopStock,
    foodRestockStock,
    flowerSeedShelf,
    gardenShelf,
    isCraftGated,
    isWaresRollCandidate,
    scrollWareId,
    scrollWareRecipe,
    shelfWithDelivery,
    stockQty,
    swatchShelf,
    wardrobeWareAccessory,
    wardrobeWareId,
    CAMP_WARE_ID,
    TERRAIN_WARE_ID,
    emoteShelf,
    wareKindKey,
    waresCategory,
    waresStockShelves,
    workshopShelf,
} from './shop.config';
import type { ShopStockEntry } from './shop.config';
import { WARES_CATALOG, WARES_CONFIG, waresPurchaseVerdict, waresStockForDayKey } from '@singularity/pmd-contracts';
import { CRAFT_RECIPES, isCraftOffered, offeredCraftRecipes, starterCraftRecipeIds } from '../craft-recipes.config';
import { convertFurniture, usePacks } from '../pack-assets';
import { CRAFTING_TABLE_ID, furniturePrice, getFurnitureDef } from '../furniture-registry';
import { ACCESSORIES, waresAccessories } from '../accessories.config';
import { getEmoteDef } from '../emotes/emote-registry';
import { greenCounterOdds } from '../../lib/items/treasure-rates';
import { ITEM_CONFIGS } from '../../types/dungeon-item-types';
import { GARDEN_CAN_IDS, ITEM_REGISTRY, WATERING_CAN_ID } from '../item-registry';
import { BALANCE } from '../balance.config';
import { DUNGEON_REGISTRY } from '../dungeon-registry';
import { SWATCH_LIST } from '../swatch-registry';
import type { SwatchFitTable } from '../swatch-fit.config';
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

describe('the green counter has no daily staple (owner 2026-12-09, food supply audit)', () => {
    const days = Array.from({ length: 400 }, (_, d) =>
        new Date(Date.UTC(2026, 0, 1) + d * 86_400_000).toISOString().slice(0, 10),
    );

    it('lists no staple: the Apple is a rolled row like any other', () => {
        expect(GREEN_COUNTER_STAPLES).toEqual([]);
        const withApple = days.filter(day => dailyShopStock(day, 1, 'items').some(row => row.itemKey === 'apple_red'));
        // Some days have Apples and some do not.
        expect(withApple.length).toBeGreaterThan(0);
        expect(withApple.length).toBeLessThan(days.length);
        for (const day of days) {
            for (const rankTier of [1, 10]) {
                for (const refresh of [0, 1, 2]) {
                    const stock = dailyShopStock(day, rankTier, 'items', refresh);
                    const at = `${day} tier ${rankTier} #${refresh}`;
                    expect(stock.filter(row => row.itemKey === 'apple_red').length, at).toBeLessThanOrEqual(1);
                    expect(stock.length, at).toBeGreaterThanOrEqual(6);
                    expect(stock.length, at).toBeLessThanOrEqual(10);
                }
            }
        }
    });

    it('leaves the TM counter without Apples', () => {
        for (const day of days.slice(0, 50)) {
            expect(dailyShopStock(day, 10, 'tms').some(row => row.itemKey === 'apple_red'), day).toBe(false);
        }
    });

    it('publishes the Apple at the odds its roll gives, and they match the days it shows', () => {
        for (const id of ['apple_red', 'oran_berry']) {
            const seen = days.filter(day => dailyShopStock(day, 1, 'items').some(row => row.itemKey === id)).length;
            const [p] = greenCounterOdds(id, [1]);
            expect(p, id).toBeGreaterThan(0);
            expect(p, id).toBeLessThan(1);
            expect(Math.abs(seen / days.length - p), id).toBeLessThan(4 * Math.sqrt((p * (1 - p)) / days.length));
        }
    });
});

describe('the delivery after a clear (owner 2026-12-06, dec7 review)', () => {
    it('brings 2 Apples, 2 Oran Berries and 1 Elixir at list price', () => {
        expect(foodRestockStock().map(row => [row.itemKey, row.qty, row.buyPrice])).toEqual([
            ['apple_red', 2, SHOP_PRICING['apple_red'].buyPrice],
            ['oran_berry', 2, SHOP_PRICING['oran_berry'].buyPrice],
            ['elixir', 1, SHOP_PRICING['elixir'].buyPrice],
        ]);
    });

    it('prices a dearer delivery by its factor, rounded, never under list price', () => {
        const list = SHOP_PRICING['elixir'].buyPrice;
        const elixir = (factor: number) => foodRestockStock(factor).find(row => row.itemKey === 'elixir')!;
        expect(elixir(1.25).buyPrice).toBe(Math.round(list * 1.25));
        expect(elixir(1.5).buyPrice).toBe(Math.round(list * 1.5));
        expect(elixir(0.5).buyPrice).toBe(list);
        expect(elixir(1.5).sellPrice).toBe(SHOP_PRICING['elixir'].sellPrice);
    });
});

describe('shelfWithDelivery: one cell a ware', () => {
    const row = (itemKey: string, qty: number, buyPrice: number) => ({ itemKey, name: itemKey, qty, buyPrice, sellPrice: 1 });

    it("adds the delivery's copies to the day's cell, sold at the day's price while the day's last", () => {
        const shelf = shelfWithDelivery([row('apple_red', 2, 50), row('x_speed', 1, 90)], [row('apple_red', 2, 63), row('elixir', 1, 150)]);
        expect(shelf).toEqual([
            { ...row('apple_red', 4, 50), fromDelivery: false },
            { ...row('x_speed', 1, 90), fromDelivery: false },
            { ...row('elixir', 1, 150), fromDelivery: true },
        ]);
    });

    it("sells the delivery's copies at the delivery's price once the day's are gone", () => {
        expect(shelfWithDelivery([row('apple_red', 0, 50)], [row('apple_red', 2, 63)])).toEqual([
            { ...row('apple_red', 2, 63), fromDelivery: true },
        ]);
    });

    it('keeps a sold-out delivery as the day\'s own cell, sold out when both are', () => {
        expect(shelfWithDelivery([row('apple_red', 1, 50)], [row('apple_red', 0, 63)])).toEqual([
            { ...row('apple_red', 1, 50), fromDelivery: false },
        ]);
        expect(shelfWithDelivery([row('apple_red', 0, 50)], [row('apple_red', 0, 63)])).toEqual([
            { ...row('apple_red', 0, 50), fromDelivery: false },
        ]);
    });

    it('is the day\'s shelf alone with no delivery', () => {
        const day = [row('apple_red', 2, 50)];
        expect(shelfWithDelivery(day, [])).toEqual([{ ...day[0], fromDelivery: false }]);
    });
});

describe('maxPerStock: one of a kind on a Kecleon counter (owner playtest 2026-11-29)', () => {
    const days = (count: number) =>
        Array.from({ length: count }, (_, d) =>
            new Date(Date.UTC(2026, 0, 1) + d * 86_400_000).toISOString().slice(0, 10),
        );

    it('never lists more than one pair of Farsight Specs, or two of any capped held item', () => {
        let specsDays = 0;
        let cappedRows = 0;
        for (const day of days(2000)) {
            for (const refresh of [0, 1]) {
                for (const entry of dailyShopStock(day, 9, 'items', refresh)) {
                    const cap = ITEM_REGISTRY[entry.itemKey].maxPerStock;
                    if (cap === undefined) continue;
                    cappedRows++;
                    expect(entry.qty, `${day}#${refresh} ${entry.itemKey}`).toBeLessThanOrEqual(cap);
                    if (entry.itemKey === 'farsight_specs') specsDays++;
                }
            }
        }
        // The sweep really saw capped rows, Farsight Specs among them.
        expect(cappedRows).toBeGreaterThan(100);
        expect(specsDays).toBeGreaterThan(0);
    });

    it('shows Farsight Specs on about one restock in a hundred', () => {
        const sample = days(6000);
        const hits = sample.filter(day => dailyShopStock(day, 0, 'items').some(e => e.itemKey === 'farsight_specs'));
        const share = hits.length / sample.length;
        expect(share).toBeGreaterThan(0.005);
        expect(share).toBeLessThan(0.02);
    });

    it('trims the quantity only: the rest of the stock is the same roll', () => {
        // Capping spends no draw of its own, so the rows (and their order)
        // are exactly what the roll picked; an uncapped row keeps 1 to 3.
        for (const day of days(200)) {
            const stock = dailyShopStock(day, 0, 'items');
            expect(stock.length).toBeGreaterThanOrEqual(6);
            for (const entry of stock) {
                const cap = ITEM_REGISTRY[entry.itemKey].maxPerStock ?? 3;
                expect(entry.qty).toBeGreaterThanOrEqual(1);
                expect(entry.qty).toBeLessThanOrEqual(cap);
            }
        }
        const uncapped = days(200).flatMap(day =>
            dailyShopStock(day, 0, 'items').filter(e => ITEM_REGISTRY[e.itemKey].maxPerStock === undefined),
        );
        expect(uncapped.some(e => e.qty === 3)).toBe(true);
    });

    it('stockQty holds a roll to the cap and leaves an uncapped row alone', () => {
        expect(stockQty('farsight_specs', 3)).toBe(1);
        expect(stockQty('farsight_specs', 1)).toBe(1);
        expect(stockQty('oran_berry', 3)).toBe(3);
        expect(stockQty('no_such_item', 2)).toBe(2);
    });
});

/** api-time's rows for a game day, exactly as `GET /pmd/wares` carries them. */
const serverRows = (dayKey: string) => waresStockForDayKey(dayKey)!;
const nothingOwned = { ownedAccessories: new Set<string>(), knownRecipes: new Set<string>() };
/** A scroll for a recipe every player has: the server sells it until its list is generated again, and the counter leaves it off. */
const knownFromTheStart = (itemKey: string): boolean => starterCraftRecipeIds().some(id => scrollWareId(id) === itemKey);
const dayKeyAfter = (start: string, d: number) =>
    new Date(Date.parse(`${start}T00:00:00Z`) + d * 86_400_000).toISOString().slice(0, 10);

/** The server's lists are made for the release, where the art packs' furniture took the old's place. */
const withTheConversion = (): void => {
    beforeEach(() => {
        usePacks();
        convertFurniture();
    });
    afterEach(() => {
        convertFurniture(false);
        usePacks(false);
    });
};

describe("Sudowoodo Wares — api-time's day stock, shelved (#4598)", () => {
    withTheConversion();

    it('shelves every row of the server stock exactly once, at its list price and quantity', () => {
        for (const day of ['2026-01-01', '2026-09-09', '2026-10-15', '2026-12-10']) {
            const rows = serverRows(day).filter(({ itemKey }) => !knownFromTheStart(itemKey));
            const { furniture, wardrobe, scrolls } = waresStockShelves(serverRows(day), nothingOwned);
            const shelved = [...furniture, ...wardrobe, ...scrolls];
            expect(shelved.map(entry => entry.itemKey).sort(), day).toEqual(rows.map(row => row.itemKey).sort());
            for (const row of rows) {
                const entry = shelved.find(candidate => candidate.itemKey === row.itemKey)!;
                expect(entry.buyPrice, row.itemKey).toBe(row.buyPrice);
                expect(entry.qty, row.itemKey).toBe(row.qty);
            }
            for (const entry of furniture) expect(ITEM_REGISTRY[entry.itemKey].category).toBe('furniture');
            for (const entry of wardrobe) expect(waresCategory(entry.itemKey)).toBe('wardrobe');
            for (const entry of scrolls) expect(waresCategory(entry.itemKey)).toBe('workshop');
        }
    });

    it("agrees with api-time's purchase check for a year of days, the set slots included", () => {
        // The dialog checks a shelved row as { dayKey, itemKey, qty: 1, the
        // row's list price } (`KecleonShopDialogComponent.serverAllows`); api-time judges it
        // with waresPurchaseVerdict over its own roll of the same day key.
        const SET_ROWS = new Set(WARES_CATALOG.filter(row => row.set === true).map(row => row.id));
        const disagree: string[] = [];
        let setRows = 0;
        for (let d = 0; d < 365; d++) {
            const day = dayKeyAfter('2027-01-01', d);
            const rows = serverRows(day);
            const { furniture, wardrobe, scrolls } = waresStockShelves(rows, nothingOwned);
            const shelved = [...furniture, ...wardrobe, ...scrolls];
            for (const entry of shelved) {
                const verdict = waresPurchaseVerdict(day, { dayKey: day, itemKey: entry.itemKey, qty: 1, buyPrice: entry.buyPrice });
                if (!verdict.ok) disagree.push(`${day} ${entry.itemKey}: ${verdict.code}`);
            }
            // Every set row the server stocks is one this build can shelve.
            for (const row of rows.filter(candidate => SET_ROWS.has(candidate.itemKey))) {
                setRows++;
                if (!furniture.some(entry => entry.itemKey === row.itemKey)) disagree.push(`${day} ${row.itemKey}: not shelved`);
            }
        }
        expect(disagree).toEqual([]);
        expect(setRows).toBeGreaterThanOrEqual(365 * WARES_CONFIG.setSlots);
    });

    it('names a furniture row and prices its sell-back from the registry', () => {
        const [entry] = waresStockShelves(serverRows('2026-09-09'), nothingOwned).furniture;
        expect(entry.name).toBe(ITEM_CONFIGS[entry.itemKey].name);
        expect(entry.sellPrice).toBe(SHOP_PRICING[entry.itemKey].sellPrice);
        expect(entry.unique).toBeUndefined();
    });

    it('drops owned pieces and known recipes after the roll, without changing the rest', () => {
        const rows = serverRows('2026-09-09');
        const all = waresStockShelves(rows, nothingOwned);
        const piece = wardrobeWareAccessory(all.wardrobe[0].itemKey)!.id;
        const recipe = scrollWareRecipe(all.scrolls[0].itemKey)!.id;
        const mine = waresStockShelves(rows, {
            ownedAccessories: new Set([piece]),
            knownRecipes: new Set([recipe]),
        });
        expect(mine.wardrobe).toEqual(all.wardrobe.slice(1));
        expect(mine.scrolls).toEqual(all.scrolls.slice(1));
        expect(mine.furniture).toEqual(all.furniture);
    });

    it('leaves off a row this build cannot name, rather than showing a bare id', () => {
        const row = { shelf: 'seating', buyPrice: 100, qty: 1, seasonal: false };
        const shelves = waresStockShelves(
            [
                { ...row, itemKey: 'a_newer_chair' },
                { ...row, itemKey: 'wardrobe:a-newer-hat' },
                { ...row, itemKey: scrollWareId('a_newer_recipe') },
                // An item, but not furniture: never a Wares row.
                { ...row, itemKey: 'apple' },
            ],
            nothingOwned,
        );
        expect(shelves).toEqual({ furniture: [], wardrobe: [], scrolls: [] });
    });

    it('never shelves a swatch: the swatch shelf is built from the save', () => {
        for (let d = 0; d < 30; d++) {
            const { furniture } = waresStockShelves(serverRows(dayKeyAfter('2026-09-01', d)), nothingOwned);
            for (const entry of furniture) expect(entry.itemKey.startsWith('swatch_'), entry.itemKey).toBe(false);
        }
    });

    it('has isWaresRollCandidate, the set pmd-contracts WARES_CATALOG is generated from, as wide as its rule', () => {
        for (const item of Object.values(ITEM_REGISTRY)) {
            const expected =
                item.category === 'furniture' &&
                item.shopWeight > 0 &&
                item.megaStone !== true &&
                !isCraftGated('furniture', item.id);
            expect(isWaresRollCandidate(item.id), item.id).toBe(expected);
        }
        expect(isWaresRollCandidate('no_such_item')).toBe(false);
        // Every furniture row the server stocks is one of them.
        for (let d = 0; d < 30; d++) {
            for (const row of serverRows(dayKeyAfter('2026-09-01', d))) {
                if (ITEM_REGISTRY[row.itemKey]) expect(isWaresRollCandidate(row.itemKey), row.itemKey).toBe(true);
            }
        }
    });

    it('leaves furniture out of every Kecleon roll', () => {
        for (const day of ['2026-09-09', '2026-09-10']) {
            for (const kind of ['items', 'tms', 'megas'] as const) {
                for (const entry of dailyShopStock(day, 20, kind)) {
                    expect(ITEM_REGISTRY[entry.itemKey].category, `${kind}: ${entry.itemKey}`).not.toBe('furniture');
                }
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

describe('flowerSeedShelf: the breeds that take turns (owner, 2026-12-22)', () => {
    const days = Array.from({ length: 30 }, (_, d) => dayKeyAfter('2026-12-22', d));
    const breeds = (day: string) => new Set(flowerSeedShelf(day).map(({ itemKey }) => /^flowers_(\w+)_[12]$/.exec(itemKey)?.[1]));

    it('offers both beds of three breeds a day, at their registry price', () => {
        for (const day of days) {
            const shelf = flowerSeedShelf(day);
            expect(shelf).toHaveLength(6);
            expect(breeds(day).size).toBe(BALANCE.gardenV2.seedBreedsPerDay);
            for (const row of shelf) {
                expect(row.buyPrice, row.itemKey).toBe(SHOP_PRICING[row.itemKey].buyPrice);
                expect(row.buyPrice, row.itemKey).toBeGreaterThan(row.sellPrice);
                expect(waresCategory(row.itemKey), row.itemKey).toBe('plants');
            }
        }
    });

    it('brings all nine round every three days, and never the Gracidea', () => {
        for (let d = 0; d + 3 <= days.length; d++) {
            const round = new Set(days.slice(d, d + 3).flatMap(day => [...breeds(day)]));
            expect([...round].sort()).toEqual(['bellflower', 'cosmos', 'hyacinth', 'lotus', 'mum', 'orchid', 'poppy', 'sunflower', 'windflower']);
        }
    });

    it('is empty before the day is known', () => {
        expect(flowerSeedShelf('')).toEqual([]);
        expect(flowerSeedShelf('soon')).toEqual([]);
    });
});

describe('swatchShelf (doc 22 §5.3)', () => {
    it('is empty until a dungeon has been cleared', () => {
        expect(swatchShelf(new Set())).toEqual([]);
    });

    /** Every atlas offered at `fine`: the grades are this spec's, not T3's (#4732). */
    const allFine: SwatchFitTable = Object.fromEntries(
        DUNGEON_REGISTRY.map(d => [d.tileset, { wall: 'fine', floor: 'fine' }]),
    );

    it('shows both swatches of every cleared dungeon, priced from BALANCE', () => {
        const first = DUNGEON_REGISTRY[0];
        const shelf = swatchShelf(new Set([first.id]), allFine);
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

    it('leaves an unsuited swatch off and puts best first, then fine, each by id (#4727)', () => {
        const dungeons = DUNGEON_REGISTRY.slice(0, 3);
        const [unsuited, fine, best] = dungeons;
        const fit: SwatchFitTable = {
            ...allFine,
            [unsuited.tileset]: { wall: 'unsuited', floor: 'unsuited' },
            [best.tileset]: { wall: 'best', floor: 'fine' },
        };
        const ids = swatchShelf(new Set(dungeons.map(d => d.id)), fit).map(row => row.itemKey);
        const id = (section: string, tileset: string) => `swatch_${section}_${tileset.toLowerCase()}`;
        expect(ids).toEqual([
            id('wall', best.tileset),
            ...[id('floor', best.tileset), id('wall', fine.tileset), id('floor', fine.tileset)]
                .sort((a, b) => a.localeCompare(b)),
        ]);
    });

    it('still offers an animated swatch whose still atlas is unsuited', () => {
        const sheet = SWATCH_LIST.find(s => s.art.kind === 'sheet')!;
        const dungeon = DUNGEON_REGISTRY.find(d => d.id === sheet.dungeonId)!;
        const fit: SwatchFitTable = {
            ...allFine,
            [dungeon.tileset]: { wall: 'unsuited', floor: 'unsuited' },
        };
        expect(swatchShelf(new Set([dungeon.id]), fit).map(row => row.itemKey)).toEqual([sheet.id]);
    });

    it('never shelves a retired wall, which still sells back as an item, and shelves the still floors (#7148 item 5)', () => {
        const retired = SWATCH_LIST.filter(s => s.retired);
        const still = SWATCH_LIST.filter(s => s.stillTile);
        expect(retired.length).toBe(2);
        expect(still.length).toBe(3);
        const cleared = new Set([...retired, ...still].map(s => s.dungeonId));
        const shelf = swatchShelf(cleared, allFine).map(row => row.itemKey);
        for (const def of retired) {
            expect(shelf, def.id).not.toContain(def.id);
            expect(ITEM_CONFIGS[def.id], def.id).toBeDefined();
            expect(SHOP_PRICING[def.id]?.sellPrice, def.id).toBe(BALANCE.swatchSellPrice);
        }
        for (const def of still) expect(shelf, def.id).toContain(def.id);
    });
});

describe("the Wardrobe rows of api-time's stock (2026-10-04, #4598)", () => {
    it('prices from BALANCE.wardrobePrice by tier, sells nothing back, and is one of a kind', () => {
        for (let d = 0; d < 9; d++) {
            const { wardrobe } = waresStockShelves(serverRows(dayKeyAfter('2026-10-01', d)), nothingOwned);
            expect(wardrobe.length).toBeGreaterThan(0);
            for (const entry of wardrobe) {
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

describe('workshopShelf — the Workshop shelf at Sudowoodo Wares (doc 53 §2.3)', () => {
    const DAY = '2026-10-05';
    const fresh = (over: Partial<Parameters<typeof workshopShelf>[0]> = {}): ShopStockEntry[] =>
        workshopShelf({ ownedStations: new Set(), ownedTools: new Set(), ...over });
    /** The day's scrolls: api-time's rows, shelved. */
    const scrolls = (day = DAY, knownRecipes: ReadonlySet<string> = new Set()) =>
        waresStockShelves(serverRows(day), { ownedAccessories: new Set(), knownRecipes }).scrolls;
    const scrollRecipes = () => offeredCraftRecipes().filter(recipe => recipe.learn === 'scroll');
    const cycle = () => Math.ceil(scrollRecipes().length / WARES_CONFIG.scrollsPerDay);
    withTheConversion();

    it('builds no scroll itself: those are rows of the server stock', () => {
        expect(fresh().filter(row => scrollWareRecipe(row.itemKey))).toEqual([]);
    });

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

    it("shelves the server's scrolls for the day at the scroll price, never as an item", () => {
        const today = scrolls();
        const known = serverRows(DAY).filter(({ itemKey }) => knownFromTheStart(itemKey)).length;
        expect(today).toHaveLength(WARES_CONFIG.scrollsPerDay - known);
        for (const row of today) {
            expect(scrollWareRecipe(row.itemKey)!.learn).toBe('scroll');
            expect(row.buyPrice).toBe(BALANCE.crafting.scrollPrice);
            // Not an item: nothing to sell back, and no registry row to be.
            expect(row.sellPrice).toBe(0);
            expect(ITEM_REGISTRY[row.itemKey]).toBeUndefined();
        }
    });

    it('offers every scroll recipe within two cycles of server days', () => {
        const seen = new Set<string>();
        for (let d = 0; d < 2 * cycle(); d++) {
            for (const row of scrolls(dayKeyAfter(DAY, d))) seen.add(row.itemKey);
        }
        expect([...seen].sort()).toEqual(scrollRecipes().map(recipe => scrollWareId(recipe.id)).sort());
    });

    it('rotates the Reviver bed scroll, removes it once learned, and never sells the bed as Wares', () => {
        const id = 'crop_bed_reviver';
        const ware = scrollWareId(id);
        const offered: string[] = [];
        for (let d = 0; d < 2 * cycle(); d++) {
            const day = dayKeyAfter(DAY, d);
            if (scrolls(day).some(row => row.itemKey === ware)) offered.push(day);
            expect(scrolls(day, new Set([id])).map(row => row.itemKey)).not.toContain(ware);
            expect(serverRows(day).map(row => row.itemKey)).not.toContain(id);
        }
        expect(offered.length).toBeGreaterThan(0);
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
    withTheConversion();
    const START = Date.parse('2026-10-05T00:00:00Z');
    const dayKey = (d: number) => new Date(START + d * 86_400_000).toISOString().slice(0, 10);
    const pieceRecipes = CRAFT_RECIPES.filter(recipe => recipe.output.kind !== 'item');
    const gatedRecipes = pieceRecipes.filter(recipe =>
        isCraftGated(recipe.output.kind === 'accessory' ? 'accessory' : 'furniture', recipe.output.id),
    );
    const gatedFurniture = gatedRecipes.filter(recipe => recipe.output.kind === 'furniture').map(recipe => recipe.output.id);

    /**
     * What this ruling took off the Wares stock: the pieces that had a recipe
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

    it('gates every furniture and wardrobe piece a recipe makes', () => {
        for (const recipe of pieceRecipes) expect(gatedRecipes.includes(recipe), recipe.id).toBe(true);
        expect(gatedFurniture.filter(id => ITEM_REGISTRY[id].shopWeight > 0).sort()).toEqual(LEFT_THE_COUNTER);
        // Crafting stock is not a piece: the workshop decides what of it to sell.
        for (const id of [...WORKSHOP_TOOLS, ...WORKSHOP_MATERIALS, 'plank', 'nails']) {
            expect(isCraftGated('furniture', id), id).toBe(false);
        }
    });

    it("never finds a gated piece in api-time's Wares stock, over a year of days", () => {
        let rolled = 0;
        // Collected, then asserted once: an `expect` per rolled piece was
        // most of this test's time, and the list names every day that slipped.
        const slipped: string[] = [];
        for (let d = 0; d < 366; d++) {
            for (const entry of waresStockShelves(serverRows(dayKey(d)), nothingOwned).furniture) {
                rolled++;
                if (isCraftGated('furniture', entry.itemKey)) slipped.push(`${dayKey(d)}: ${entry.itemKey} is gated`);
                if (CRAFT_RECIPES.some(recipe => recipe.output.id === entry.itemKey)) slipped.push(`${dayKey(d)}: ${entry.itemKey} is crafted`);
            }
        }
        expect(slipped).toEqual([]);
        expect(rolled).toBeGreaterThan(0);
    });

    it('leaves the server several full days of furniture from the pieces no recipe makes', () => {
        const buyable = Object.values(ITEM_REGISTRY).filter(item => isWaresRollCandidate(item.id));
        expect(buyable.length).toBeGreaterThanOrEqual(3 * WARES_CONFIG.stockSize.max);
    });

    it('keeps the Crafting Table for sale on the workshop shelf, and none of the stations it took over', () => {
        expect(WORKSHOP_STATIONS).toEqual([CRAFTING_TABLE_ID]);
        const shelf = workshopShelf({ ownedStations: new Set(), ownedTools: new Set() });
        for (const id of WORKSHOP_STATIONS) {
            expect(isCraftGated('furniture', id), id).toBe(false);
            const row = shelf.find(entry => entry.itemKey === id);
            expect(row, id).toBeDefined();
            expect(row!.buyPrice, id).toBe(furniturePrice(getFurnitureDef(id)!).buy);
        }
    });

    it('leaves no gated piece unobtainable: a starter, a scroll the server rotates or a taught recipe, at the table the shelf sells', () => {
        const scrolls = offeredCraftRecipes().filter(recipe => recipe.learn === 'scroll').length;
        const cycle = Math.ceil(scrolls / WARES_CONFIG.scrollsPerDay);
        const onShelf = new Set<string>(
            workshopShelf({ ownedStations: new Set(), ownedTools: new Set() }).map(row => row.itemKey),
        );
        for (let d = 0; d < 2 * cycle; d++) {
            for (const row of waresStockShelves(serverRows(dayKey(d)), nothingOwned).scrolls) onShelf.add(row.itemKey);
        }
        expect(onShelf.has(CRAFTING_TABLE_ID)).toBe(true);
        for (const recipe of gatedRecipes.filter(isCraftOffered)) {
            // A story or rank recipe is taught by its gate, and never sold.
            const learnable = recipe.learn === 'starter' || recipe.taughtBy !== undefined || onShelf.has(scrollWareId(recipe.id));
            expect(learnable, `${recipe.id}: no learn source`).toBe(true);
            if (recipe.taughtBy) expect(onShelf.has(scrollWareId(recipe.id)), `${recipe.id}: sold as a scroll`).toBe(false);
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
            for (const row of waresStockShelves(serverRows(dayKey(d)), nothingOwned).wardrobe) {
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
