import { existsSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { MARKET_CONFIG } from '@singularity/pmd-contracts';
import { BALANCE } from '../../shared/config/balance.config';
import { HOME_TIERS } from '../../shared/config/home.config';
import { YARD_PLOTS, yardPlotPrice } from '../../shared/config/home/yard-plots.config';
import { PIT_NAME } from '../../shared/config/pit-config';
import { ITEM_REGISTRY } from '../../shared/config/item-registry';
import { FISHING_PRIZES } from '../../shared/config/fishing/fishing.config';
import { EVOLUTION_STALL_DUNGEONS, floorStallStock } from '../../shared/config/shops/evolution-stall.config';
import { dungeonBuyPrice, dungeonShopStock } from '../../shared/config/shops/kecleon-shop.config';
import {
    CAMP_WARE_ID, TERRAIN_WARE_ID, dailyShopCandidates, dailyShopStock, dailyShopStockSizes, groundShelf,
} from '../../shared/config/shops/shop.config';
import { TM_TIERS, allTms, isTmStall, tmStallStock, tmTier } from '../../shared/config/shops/tm-stall.config';
import { CRAFT_RECIPES } from '../../shared/config/craft-recipes.config';
import { MAX_LEVEL } from '../../shared/types/pokemon';
import { pmdGenerations } from '../../shared/lib/pokemon-data/pmd-generations';
import { hash32 } from '../../shared/lib/util/rng';
import { DOJO_PRIZES } from '../../shared/config/dojo/dojo.config';
import { claimDojoPrize, emptyDojoRecord } from '../../shared/lib/records/dojo-tickets';
import { claimYardPrize, emptyYardRecords } from '../../shared/lib/minigames/yard-tickets';
import { buyPrize, emptyFishingRecord } from '../../shared/lib/fishing-records/fishing-records';
import { BAZAAR_STALLS } from '../dungeon/config/secret-bazaar.config';
import { splitCarriedSpend } from '../dungeon/lib/carried-money';
import { CAFE_COSMETICS } from '../restaurant/config/restaurant-quests.config';
import { CLUB_BAR } from '../rhythm/config/rhythm.config';
import { YARD_PRIZES } from '../town/config/yard-prizes';
import { TM_MATERIAL_ROUTE, TM_SCROLL_MATERIALS, WIKI_SECTIONS } from './wiki.content';
import type { WikiTopic } from './wiki.models';
import {
    GUIDE_CONTROLS_URL, GUIDE_SETTINGS_URL, PURSE_NAMES, SHOPS_SECTION, SHOPS_SECTION_ID, SHOP_ROWS, SHOP_TABLE,
    TM_CATALOG_SIZE, TM_COUNTER_LOW, TM_TIER_WORDS, TM_TUTOR_PRICE_WORDS, materialBundle, type Purse,
} from './wiki-shops.content';

/** A shipped source file, read from the app root or the superproject root. */
const source = (path: string): string => {
    const file = ['', 'apps/pmd-online/'].map(root => join(process.cwd(), `${root}src/app/${path}`)).find(existsSync);
    if (!file) throw new Error(`no such source: ${path}`);
    return readFileSync(file, 'utf-8');
};

const topicText = (topic: WikiTopic): string => [...(topic.paragraphs ?? []), ...(topic.bullets ?? [])].join(' ');
const topic = (title: string): WikiTopic => SHOPS_SECTION.topics.find(t => t.title === title)!;
const row = (id: string) => {
    const found = SHOP_ROWS.find(r => r.id === id);
    if (!found) throw new Error(`no row ${id}`);
    return found;
};
const poke = (n: number): string => `${n.toLocaleString('en')} Poké`;
/** The counter window, and the till it shares with the quick shop. */
const SHOP_FILES = ['kecleon-shop-dialog.component.ts', 'shop-counter.ts'].map(file => `features/town/ui/dialog/kecleon-shop-dialog/${file}`);
const SAVE = 'core/services/save/save.service.ts';

describe('wiki: Money & shops (player report 2026-12-09)', () => {
    it('sits right after Items, and the feature list links to it', () => {
        const ids = WIKI_SECTIONS.map(s => s.id);
        expect(ids.indexOf(SHOPS_SECTION_ID)).toBe(ids.indexOf('items') + 1);
        const features = WIKI_SECTIONS.find(s => s.id === 'features')!;
        const links = features.topics.flatMap(t => t.links ?? []).map(l => l.href);
        expect(links).toContain(`/wiki#${SHOPS_SECTION_ID}`);
    });

    it('keeps its summary inside the static page’s description bounds', () => {
        expect(SHOPS_SECTION.summary.length).toBeGreaterThanOrEqual(70);
        expect(SHOPS_SECTION.summary.length).toBeLessThanOrEqual(160);
    });

    it('pays every row from one of the purses, and lists each place once', () => {
        const purses: readonly Purse[] = ['carried', 'bank', 'post', 'yard-tickets', 'pond-tickets', 'dojo-tickets'];
        expect(Object.keys(PURSE_NAMES).sort()).toEqual([...purses].sort());
        expect(new Set(SHOP_ROWS.map(r => r.id)).size).toBe(SHOP_ROWS.length);
        expect(SHOP_TABLE.rows).toHaveLength(SHOP_ROWS.length);
        SHOP_ROWS.forEach((r, i) => {
            expect(purses).toContain(r.pays);
            expect(SHOP_TABLE.rows[i]).toEqual([r.who, r.where, r.what, PURSE_NAMES[r.pays]]);
        });
        expect(PURSE_NAMES['yard-tickets']).toMatch(/tickets$/);
        expect(PURSE_NAMES['pond-tickets']).toMatch(/tickets$/);
        expect(PURSE_NAMES['dojo-tickets']).toMatch(/tickets$/);
    });

    describe('the square', () => {
        const dialog = SHOP_FILES.map(source).join('\n');

        it('charges and pays every Kecleon and Wares counter in carried Poké', () => {
            // One till for every bag row, emote, Wardrobe piece and scroll; a sale pays into the same purse.
            expect(dialog.match(/await this\.save\.spendMoney\((?:entry\.buyPrice|price)\)/g)?.length).toBeGreaterThanOrEqual(4);
            expect(dialog).toMatch(/await this\.save\.earnMoney\(price\)/);
            expect(source(SAVE)).toMatch(/async spendMoney\(amount: number\)[\s\S]{0,300}patch: \{ money: current\.money - amount \}/);
            for (const id of ['kecleon-items', 'kecleon-tms', 'kecleon-megas', 'wares']) expect(row(id).pays).toBe('carried');
        });

        it('says what each counter buys back, as sellableHere decides', () => {
            expect(dialog).toMatch(/this\.kind === 'megas'\) return item\?\.megaStone === true/);
            expect(dialog).toMatch(/this\.kind === 'tms'\) return item\?\.category === 'tm'/);
            expect(dialog).toMatch(/this\.kind === 'wares'\) return item\?\.category === 'furniture'/);
            expect(dialog).toMatch(/item\?\.category !== 'tm' &&\s*item\?\.category !== 'furniture' &&\s*!item\?\.megaStone &&\s*item\?\.sellPrice !== 0/);
            expect(row('kecleon-items').what).toContain('Buys back anything else of value but TMs, furniture and Mega stones.');
            expect(row('kecleon-tms').what).toContain('Buys TMs back.');
            expect(row('kecleon-megas').what).toContain('Buys Mega stones back.');
            expect(row('wares').what).toContain('Buys furniture back.');
        });

        it('stocks the green counter with no TM, furniture or Mega stone, and the Link Box among its wares', () => {
            const green = dailyShopCandidates('items').map(([id]) => ITEM_REGISTRY[id]);
            for (const item of green) {
                expect(item.category, item.id).not.toBe('tm');
                expect(item.category, item.id).not.toBe('furniture');
                expect(item.megaStone, item.id).not.toBe(true);
            }
            expect(green.map(item => item.id)).toContain('link_box');
            for (const [id] of dailyShopCandidates('tms')) expect(ITEM_REGISTRY[id].category, id).toBe('tm');
        });

        it('states the purple counter’s shelf against the whole TM catalog, and points to Electivire for one move', () => {
            const tms = row('kecleon-tms').what;
            expect(TM_CATALOG_SIZE).toBe(allTms().length);
            const shelf = dailyShopStockSizes('tms', 0);
            expect(tms).toContain(`${Math.min(...shelf)} to ${Math.max(...shelf)} discs of the ${TM_CATALOG_SIZE.toLocaleString('en')} there are`);
            // No rank lifts the shelf past its maximum, so the count holds for every team.
            for (let tier = 0; tier <= 30; tier++) expect(Math.max(...dailyShopStockSizes('tms', tier))).toBe(Math.max(...shelf));
            // The counter draws from the same catalog, so "rarely there" is the shelf's share of it.
            const sold = new Set(allTms().map(item => item.id));
            for (const [id] of dailyShopCandidates('tms')) expect(sold.has(id), id).toBe(true);
            expect(Math.max(...shelf) / TM_CATALOG_SIZE).toBeLessThan(0.05);
            expect(tms.includes('Electivire on the Guild Grounds teaches it with no disc')).toBe(BALANCE.tmSupply.tutorEnabled);
        });

        it('sells every Mega stone at the Mega counter, every day', () => {
            const megas = Object.values(ITEM_REGISTRY).filter(item => item.megaStone).map(item => item.id).sort();
            expect(dailyShopStock('2026-12-09', 1, 'megas').map(entry => entry.itemKey).sort()).toEqual(megas);
            expect(dailyShopStock('2026-01-01', 10, 'megas').map(entry => entry.itemKey).sort()).toEqual(megas);
        });

        it('keeps a Buy back tab at twice the price, and a paid Refresh at the green and purple counters', () => {
            expect(BALANCE.shopBuyback.markup).toBe(2);
            expect(topicText(topic('Who sells what'))).toContain('at twice what it paid');
            expect(dialog).toMatch(/shopRefresh\.refreshable\(kind\) && kind !== 'megas'/);
            expect(dialog).toMatch(/performRefresh\(\)[\s\S]{0,800}await this\.save\.spendMoney\(cost\)/);
        });

        it('sells the loans and the yards from the bank, at Persian’s prices', () => {
            const save = source(SAVE);
            expect(save).toMatch(/buyHomeDeed\([\s\S]{0,1600}bankMoney: banked - clean/);
            expect(save).toMatch(/buyYardPlot\([\s\S]{0,1600}bankMoney: banked - clean/);
            expect(source('features/home/services/home-deeds.service.ts')).toContain('Payment comes out of the BANK');
            const loans = HOME_TIERS.map(tier => tier.loanPoke).filter(price => price > 0);
            const yards = YARD_PLOTS.filter(plot => plot.offered).map(plot => yardPlotPrice(plot.id));
            const persian = row('persian');
            expect(persian.pays).toBe('bank');
            expect(persian.what).toContain(`${Math.min(...loans).toLocaleString('en')} to ${poke(Math.max(...loans))}`);
            expect(persian.what).toContain(`${Math.min(...yards).toLocaleString('en')} to ${poke(Math.max(...yards))}`);
        });
    });

    describe('your camp and your friends', () => {
        it('prices Change of Ground and the Friend Areas as the Ground shelf does, both from carried Poké', () => {
            const [ground, camps] = [TERRAIN_WARE_ID, CAMP_WARE_ID].map(id => groundShelf().find(entry => entry.itemKey === id)!);
            expect(row('change-of-ground').what).toContain(poke(ground.buyPrice));
            expect(ground.buyPrice).toBe(BALANCE.terrainRepickPrice);
            expect(row('friend-areas').what).toContain(`from ${poke(camps.buyPrice)}`);
            // The ground picker charges; a Friend Area is one profile write that takes carried Poké.
            expect(source('features/home/ui/dialog/terrain-picker-dialog/terrain-picker-dialog.component.ts'))
                .toMatch(/await this\.save\.spendMoney\(this\.price\)/);
            expect(source(SAVE)).toMatch(/async buyCamp\([\s\S]{0,600}money: current\.money - price/);
        });

        it('links the Friend Areas row to its own section', () => {
            const links = topic('Who sells what').links ?? [];
            expect(links.map(l => l.href)).toContain('/wiki#friend-areas');
        });
    });

    describe('the Guild Grounds', () => {
        it('charges the move tutor’s prices in carried Poké', () => {
            expect(row('move-tutor').what).toContain(poke(BALANCE.relearnCost));
            expect(row('move-tutor').what).toContain(poke(BALANCE.eggMoveCost));
            expect(row('move-tutor').what).toContain(`${BALANCE.eggMoveHatchedCost.toLocaleString('en-US')} for a Pokémon you hatched`);
            expect(source('features/town/ui/dialog/move-relearner-dialog/move-relearner-dialog.component.ts'))
                .toMatch(/await this\.save\.spendMoney\(cost\)/);
        });

        it('prices Electivire’s TM page per tier in crafted materials, named from the registry, while the page is on', () => {
            const tutor = row('move-tutor').what;
            expect(tutor.includes('His TM page')).toBe(BALANCE.tmSupply.tutorEnabled);
            if (!BALANCE.tmSupply.tutorEnabled) return;
            expect(tutor).toContain(TM_TUTOR_PRICE_WORDS);
            for (const tier of TM_TIERS) {
                const cost = BALANCE.tmSupply.tutorCost[tier];
                expect(tutor).toContain(`${materialBundle(cost)} for a tier ${tier} move (${TM_TIER_WORDS[tier]})`);
                for (const input of cost) {
                    expect(tutor).toContain(`${ITEM_REGISTRY[input.itemId].name} ×${input.qty}`);
                    // Crafted, never a raw find: some recipe makes every material he asks for.
                    expect(CRAFT_RECIPES.some(r => r.output.kind === 'item' && r.output.id === input.itemId), input.itemId).toBe(true);
                }
            }
            expect(materialBundle([{ itemId: 'plank', qty: 5 }, { itemId: 'nails', qty: 5 }])).toBe(`${ITEM_REGISTRY['plank'].name} ×5 and ${ITEM_REGISTRY['nails'].name} ×5`);
            expect(source('features/town/lib/tm-tutor.ts')).toMatch(/return BALANCE\.tmSupply\.tutorCost\[tmTier\(item\)\]/);
        });

        it('describes each TM tier by the discs it holds', () => {
            const moves = pmdGenerations.get(9).moves;
            const discs = (tier: number) => allTms().filter(item => tmTier(item) === tier).map(item => {
                if (item.effect.kind !== 'teach-move') throw new Error(item.id);
                const move = moves.get(item.effect.move);
                if (!move) throw new Error(`${item.id}: no move ${item.effect.move}`);
                return move;
            });
            const status = (tier: number) => discs(tier).filter(m => m.category === 'Status').length;
            // 1: mostly status moves.
            expect(status(1) / discs(1).length).toBeGreaterThan(0.5);
            // 2: most attacks — more attacking discs than any other tier.
            const attacks = (tier: number) => discs(tier).length - status(tier);
            expect(attacks(2)).toBeGreaterThan(attacks(1) + attacks(3));
            // 3: the strongest attacks — none is a status move, and none is weaker than tier 2's median.
            expect(status(3)).toBe(0);
            const power2 = discs(2).map(m => m.basePower).sort((a, b) => a - b);
            const median2 = power2[Math.floor(power2.length / 2)];
            for (const move of discs(3)) expect(move.basePower, move.name).toBeGreaterThanOrEqual(median2);
        });

        it('sells Spinda’s cosmetics at CAFE_COSMETICS prices, from carried Poké', () => {
            const prices = CAFE_COSMETICS.map(c => c.price).filter(p => p > 0);
            expect(row('cafe-board').what).toContain(`${Math.min(...prices).toLocaleString('en')} to ${poke(Math.max(...prices))}`);
            expect(source('features/restaurant/services/restaurant-records.service.ts'))
                .toMatch(/await this\.save\.spendMoney\(def\.price\)/);
        });

        it('lists Zosma’s café only while it is open, at BALANCE.cafeMeal.price', () => {
            const zosma = SHOP_ROWS.find(r => r.id === 'zosma-cafe');
            expect(!!zosma).toBe(BALANCE.worldCafe);
            if (zosma) expect(zosma.what).toContain(poke(BALANCE.cafeMeal.price));
            expect(source('features/restaurant/services/zosma-cafe-meal.service.ts'))
                .toMatch(/await this\.save\.spendMoney\(price\)/);
        });

        it('sells Dream Juice at the Stadium bar for CLUB_BAR.price', () => {
            expect(CLUB_BAR.itemId).toBe('dream_juice');
            expect(row('dream-bar').what).toContain(poke(CLUB_BAR.price));
            expect(source('features/rhythm/scenes/club.scene.ts')).toMatch(/await this\.save\.spendMoney\(CLUB_BAR\.price\)/);
        });

        it('takes the Colosseum’s entry fee from carried Poké', () => {
            expect(row('colosseum').what).toContain(poke(BALANCE.colosseum.entryFee));
            const run = source('features/colosseum/services/colosseum-run.service.ts');
            expect(run).toMatch(/startArmyRunReceipt\(.*, profile\.money\)\)/);
            expect(run).toMatch(/const money = profile\.money \+ moneyDelta/);
        });
    });

    describe('dungeons', () => {
        it('stocks a floor shop with no TM, furniture, Mega stone or evolution item', () => {
            for (let seed = 1; seed <= 40; seed++) {
                for (const entry of dungeonShopStock(seed, 20)) {
                    const item = ITEM_REGISTRY[entry.itemKey];
                    expect(['tm', 'furniture']).not.toContain(item.category);
                    expect(item.megaStone || item.evolutionItem, entry.itemKey).toBeFalsy();
                }
            }
            expect(row('floor-shop').what).toContain(`${Math.round(BALANCE.dungeonShopSellShare * 1000) / 10}% of a price`);
        });

        it('spends the run’s Poké first, then the Poké brought in, and debits the save for the rest', () => {
            expect(splitCarriedSpend(10, 100, 30)).toEqual({ fromRun: 10, fromWallet: 20 });
            expect(splitCarriedSpend(10, 5, 30)).toBeNull();
            expect(source('features/dungeon/lib/carried-wallet.provider.ts')).toMatch(/this\.save\.spendMoney\(amount\)/);
            expect(topicText(topic('Who sells what'))).toContain('takes the Poké you found on that run first, then the Poké you brought');
            for (const id of ['floor-shop', 'evolution-stall', 'secret-bazaar']) expect(row(id).pays).toBe('carried');
        });

        it('lists the Pit’s rest-floor relearner while rest floors are on, at BALANCE.pitRest’s price and limits (doc 97 §3)', () => {
            const { enabled, minGapFloors, maxGapFloors, relearnCost, maxMovePower, movesPerRun } = BALANCE.pitRest;
            const tutor = SHOP_ROWS.find(r => r.id === 'pit-tutor');
            expect(!!tutor).toBe(enabled);
            if (!tutor) return;
            expect(tutor.pays).toBe('carried');
            expect(tutor.where).toBe(`The ${PIT_NAME}, every ${minGapFloors} to ${maxGapFloors} floors`);
            expect(tutor.what).toContain(`back for that run only, ${poke(relearnCost)}`);
            expect(tutor.what).toContain(`power ${maxMovePower} or less`);
            expect(tutor.what).toContain(`can buy ${movesPerRun} ${movesPerRun === 1 ? 'move' : 'moves'} a run`);
            // Paid as a floor shop is: the run's Poké, then the Poké brought in.
            expect(source('features/dungeon/lib/progression/pit-tutor.ts')).toMatch(/purse\.spendCarriedMoney\(price\)/);
        });

        it('counts the dungeons with an evolution stall, and stocks it with evolution items alone', () => {
            const dungeons = Object.keys(EVOLUTION_STALL_DUNGEONS);
            expect(row('evolution-stall').where).toBe(`Some floors of ${dungeons.length} dungeons`);
            let seen = 0;
            for (let seed = 1; seed <= 400 && seen === 0; seed++) {
                const { band, stock } = floorStallStock(seed, 30, dungeons[0]);
                if (!band) continue;
                seen++;
                for (const entry of stock) expect(ITEM_REGISTRY[entry.itemKey].evolutionItem, entry.itemKey).toBe(true);
            }
            expect(seen).toBeGreaterThan(0);
        });

        it('opens TM stalls by tier at BALANCE.tmSupply’s dungeon levels, with its stock size and prices', () => {
            const { minDungeonLevel, stallStockSize, stallBasePrice } = BALANCE.tmSupply;
            const stall = row('tm-stall');
            expect(stall.pays).toBe('carried');
            expect(stall.where).toBe(`Some dungeon floors, from dungeon level ${minDungeonLevel[1]}`);
            for (const tier of TM_TIERS) {
                expect(stall.what).toContain(`${tier === TM_TIERS[0] ? 'Tier' : 'tier'} ${tier} discs (${TM_TIER_WORDS[tier]}) from dungeon level ${minDungeonLevel[tier]}`);
            }
            expect(stall.what).toContain(`${stallStockSize.min} to ${stallStockSize.max} discs, one of each`);
            const bases = TM_TIERS.map(tier => stallBasePrice[tier]);
            expect(stall.what).toContain(`${Math.min(...bases).toLocaleString('en')} to ${poke(Math.max(...bases))} a disc`);
            expect(stall.what).toContain(`the town counter asks ${poke(TM_COUNTER_LOW)} or more`);
            // None below tier 1's level, and from there a shelf of the stated size at its tier's base, marked up by depth.
            const seeds = Array.from({ length: 400 }, (_, i) => hash32(0x51a1 + i));
            expect(seeds.some(seed => isTmStall('tiny-woods', seed, minDungeonLevel[1] - 1))).toBe(false);
            expect(seeds.some(seed => isTmStall('tiny-woods', seed, minDungeonLevel[1]))).toBe(true);
            for (const dl of [minDungeonLevel[1], minDungeonLevel[2], minDungeonLevel[3]]) {
                const stock = tmStallStock(seeds[0], dl);
                expect(stock.length).toBeGreaterThanOrEqual(stallStockSize.min);
                expect(stock.length).toBeLessThanOrEqual(stallStockSize.max);
                for (const entry of stock) {
                    const tier = tmTier(ITEM_REGISTRY[entry.itemKey]);
                    expect(dl, entry.itemKey).toBeGreaterThanOrEqual(minDungeonLevel[tier]);
                    expect(entry.buyPrice, entry.itemKey).toBe(dungeonBuyPrice(stallBasePrice[tier], dl));
                }
            }
            // "Far cheaper than in town" at every dungeon level there is.
            expect(TM_COUNTER_LOW).toBe(Math.min(...allTms().map(item => item.buyPrice)));
            for (const tier of TM_TIERS) expect(dungeonBuyPrice(stallBasePrice[tier], MAX_LEVEL)).toBeLessThan(TM_COUNTER_LOW);
        });

        it('names the Secret Bazaar’s keepers as BAZAAR_STALLS does', () => {
            for (const stall of BAZAAR_STALLS) expect(row('secret-bazaar').what).toContain(stall.species);
        });
    });

    describe('where a TM comes from (parent #6397)', () => {
        const relearning = WIKI_SECTIONS.flatMap(s => s.topics).find(t => t.title === 'Relearning and linking moves')!;
        const text = topicText(relearning);

        it('gives the TM page a paragraph while it is on, with the prices by tier', () => {
            expect(text.includes('Electivire’s TM page')).toBe(BALANCE.tmSupply.tutorEnabled);
            if (BALANCE.tmSupply.tutorEnabled) expect(text).toContain(TM_TUTOR_PRICE_WORDS);
        });

        it('walks the crafting route as CRAFT_RECIPES makes each material', () => {
            if (!BALANCE.tmSupply.tutorEnabled) return;
            const name = (id: string) => ITEM_REGISTRY[id].name;
            const recipe = (id: string) => CRAFT_RECIPES.find(r => r.output.kind === 'item' && r.output.id === id)!;
            // Nails from an Iron Ingot, the ingot from ore, cloth from fiber, glass from sand: all at the one table.
            expect(recipe('nails').inputs.map(i => i.itemId)).toEqual(['iron_ingot']);
            expect(TM_MATERIAL_ROUTE).toContain(`${name('nails')} from ${name('iron_ingot')}`);
            expect(recipe('iron_ingot').station).toBe('anvil');
            expect(TM_MATERIAL_ROUTE).toContain(`${name('iron_ingot')} from ${name('iron_ore')}`);
            expect(recipe('cloth').station).toBe('loom');
            expect(TM_MATERIAL_ROUTE).toContain(`${name('cloth')} from ${name('plant_fiber')}`);
            expect(recipe('glass').station).toBe('potter');
            expect(TM_MATERIAL_ROUTE).toContain(`${name('glass')} from ${name('sand')}`);
            // Every material any price names is on the route, and none waits on a scroll.
            const asked = new Set(Object.values(BALANCE.tmSupply.tutorCost).flat().map(i => name(i.itemId)));
            for (const material of asked) expect(TM_MATERIAL_ROUTE.some(line => line.startsWith(`${material} from `)), material).toBe(true);
            for (const id of ['iron_ingot', 'cloth', 'glass']) {
                expect(recipe(id).learn).toBe('starter');
            }
            expect(TM_SCROLL_MATERIALS).toEqual([]);
            expect(text).not.toContain('A recipe scroll teaches the');
            for (const line of TM_MATERIAL_ROUTE) expect(text).toContain(line);
        });

        it('links the shops and the crafting sections', () => {
            const links = (relearning.links ?? []).map(l => l.href);
            expect(links).toEqual(expect.arrayContaining([`/wiki#${SHOPS_SECTION_ID}`, '/wiki#crafting']));
        });
    });

    describe('the Post and the prize walls', () => {
        it('trades at the Import stall and the Trade Post through the Vault, in the Post wallet', () => {
            const market = source('features/town/services/market.service.ts');
            expect(market).toMatch(/buyImport\([\s\S]{0,200}'\/pmd\/import\/buy'[\s\S]{0,80}parseVault/);
            expect(market).toMatch(/sellImport\([\s\S]{0,200}'\/pmd\/import\/sell'[\s\S]{0,80}parseVault/);
            expect(row('import-stall').pays).toBe('post');
            expect(row('trade-post').pays).toBe('post');
            expect(row('trade-post').what).toContain(`${MARKET_CONFIG.listingFeeRate * 100}% of the price`);
        });

        it('spends Play Yard tickets at Munchlax’s wall and pond tickets at the pond', () => {
            const yard = { ...emptyYardRecords(), tickets: 5 };
            expect(claimYardPrize(yard, YARD_PRIZES[0].id, 3)?.tickets).toBe(2);
            expect(claimYardPrize(yard, YARD_PRIZES[0].id, 6)).toBeNull();
            const pond = { ...emptyFishingRecord(), tickets: 5 };
            expect(buyPrize(pond, FISHING_PRIZES[0].id, 3)).toMatchObject({ bought: true, rec: { tickets: 2 } });
            expect(row('yard-prizes').pays).toBe('yard-tickets');
            expect(row('pond-prizes').pays).toBe('pond-tickets');
            expect(new Set(YARD_PRIZES.map(p => p.kind))).toEqual(new Set(['furniture', 'phrase']));
            expect(row('yard-prizes').what).toContain('Quick Chat phrases');
            for (const kind of new Set(FISHING_PRIZES.map(p => p.kind))) {
                expect(row('pond-prizes').what).toContain({ 'rod-skin': 'rod skins', furniture: 'furniture', ware: 'furniture', emote: 'emotes' }[kind]);
            }
        });
    });

    describe('the purses', () => {
        it('says a collapse takes all the carried Poké and leaves the bank alone', () => {
            expect(BALANCE.collapseMoneyLossPct).toBe(1);
            const save = source(SAVE);
            expect(save).toMatch(/money: atHome \+ atStake - Math\.floor\(atStake \* BALANCE\.collapseMoneyLossPct\)/);
            expect(topicText(topic('Your money'))).toContain('you lose all the Poké you carried');
            expect(SHOPS_SECTION.inShort?.[1]).toContain('Banked Poké is safe');
            expect((topic('Your money').links ?? []).map(l => l.href)).toContain('/wiki#exploring');
        });

        it('fills the bank from deposits and Post withdrawals, and empties it into carried Poké', () => {
            const save = source(SAVE);
            expect(save).toMatch(/money: current\.money \+ clean, bankMoney: banked - clean/);
            expect(save).toMatch(/case 'poke': \{[\s\S]{0,200}bankMoney: next/);
            expect(topicText(topic('Where each purse fills'))).toContain('Poké you withdraw from the Post wallet');
        });

        it('links the storage limits and the Post wallet topics rather than restating them', () => {
            const links = (topic('Where each purse fills').links ?? []).map(l => l.href);
            expect(links).toEqual(expect.arrayContaining(['/wiki#items', '/wiki#trading-rescues']));
            const items = WIKI_SECTIONS.find(s => s.id === 'items')!.topics.map(t => t.title);
            expect(items).toContain('Storage limits');
            const trade = WIKI_SECTIONS.find(s => s.id === 'trading-rescues')!.topics.map(t => t.title);
            expect(trade).toContain('The Post wallet and Persian’s bank');
        });

        it('spends dojo tickets on a spar and on Marowak’s prizes', () => {
            expect(source('features/multiplayer/services/dojo-session.service.ts')).toMatch(/await this\.records\.spendDojoTickets\(\)/);
            expect(topicText(topic('Where each purse fills'))).toContain('Dojo tickets come from the dojo’s bouts and pay for spars and prizes.');
            const record = { ...emptyDojoRecord(), tickets: 5 };
            expect(claimDojoPrize(record, DOJO_PRIZES[0].id, 3)?.tickets).toBe(2);
            expect(claimDojoPrize(record, DOJO_PRIZES[0].id, 6)).toBeNull();
            expect(row('dojo-prizes').pays).toBe('dojo-tickets');
            for (const kind of new Set(DOJO_PRIZES.map(p => p.kind))) {
                expect(row('dojo-prizes').what).toContain({ accessory: 'Wardrobe pieces', furniture: 'furniture' }[kind]);
            }
        });
    });

    it('points to the guide for controls and settings, in two lines', () => {
        const controls = topic('Controls and settings');
        expect(controls.paragraphs).toHaveLength(2);
        expect((controls.links ?? []).map(l => l.href)).toEqual([GUIDE_CONTROLS_URL, GUIDE_SETTINGS_URL]);
        expect(GUIDE_CONTROLS_URL).toBe('https://pmd-online.com/guide/#controls');
        expect(GUIDE_SETTINGS_URL).toBe('https://pmd-online.com/guide/#settings');
        // The guide's own section ids.
        const guide = readFileSync(
            ['', 'apps/pmd-online/'].map(root => join(process.cwd(), `${root}scripts/site-pages/pages/guide/page.ts`)).find(existsSync)!,
            'utf-8',
        );
        expect(guide).toContain("{ id: 'controls', title: 'Controls' }");
        expect(guide).toContain("{ id: 'settings',");
    });
});
