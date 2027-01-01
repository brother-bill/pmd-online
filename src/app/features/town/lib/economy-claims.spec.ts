import { NEVER } from 'rxjs';
import { TestBed } from '@angular/core/testing';
import { DIALOG_DATA, DialogRef } from '@angular/cdk/dialog';
import { TranslateService } from '@ngx-translate/core';
import {
    BOARD_REWARD_TUNING,
    MARKET_CONFIG,
    POKEMON_PRICE_BOUNDS,
    RANK_TIER_RP,
    TRADE_RULES,
    dailyImportBuysForTier,
    importAskFor,
    importBidFor,
    listingFeeFor,
    priceBoundsFor,
    rankTierForRp,
    rollBoardReward,
    saleTaxFor,
    stallSlotsForTier,
    tradeRuleFor,
} from '@singularity/pmd-contracts';
import { BALANCE } from '../../../shared/config/balance.config';
import { ITEM_REGISTRY, KEEPSAKE_ITEMS, getItemDef } from '../../../shared/config/item-registry';
import { SHOP_PRICING, dailyShopStock, stockQty } from '../../../shared/config/shops/shop.config';
import {
    dungeonBuyPrice,
    dungeonSellPrice,
    dungeonShopStock,
} from '../../../shared/config/shops/kecleon-shop.config';
import { RANK_TIERS, RP_AWARDS } from '../../../shared/config/rank.config';
import { HOME_TIERS } from '../../../shared/config/home.config';
import { firstClearRp, rankForRp } from '../../../shared/lib/rank/rank-engine';
import { setGameplayRng } from '../../../shared/lib/util/rng';
import { ShopRefreshService } from '../services/shop-refresh.service';
import { KecleonShopDialogComponent } from '../ui/dialog/kecleon-shop-dialog/kecleon-shop-dialog.component';
import { SaveService } from '../../../core/services/save/save.service';
import type { TownRecordsMutation } from '../../../core/services/save/save.service';
import type { PmdTownRecords } from '../../../core/services/database/database.service';
import { SyncService } from '../../../core/services/sync/sync.service';
import { DailyCycleService } from '../../../core/services/daily-cycle/daily-cycle.service';
import { ItemGrantService } from '../../../core/services/grant/item-grant.service';
import { ProgressService } from '../../../core/services/progress/progress.service';
import { HAGGLER_DISCOUNT } from '../../dungeon/lib/turn-system/iq-skills';
import {
    BAZAAR_STALLS,
    bazaarSellPrice,
    bazaarServicePrice,
    bazaarTradeReturn,
    bazaarWares,
} from '../../dungeon/config/secret-bazaar.config';
import { DungeonStateManager } from '../../dungeon/lib/dungeon-state';
import { shopTheftRpPenalty } from '../../../shared/lib/rank/rank-engine';
import { RESCUE_REWARD_RP } from '../../dungeon/services/rescue.service';

/**
 * The economy, claim by claim (#5448, area 4): every money path read end to
 * end and held to what its comments, BALANCE docstrings, wiki lines, UI text
 * and docs 04 / 24 / 54 / 81 say about it.
 *
 * Each `it` names ONE claim and asserts what the code ACTUALLY does. Where the
 * text was wrong, the test pins the behavior and its comment says which text
 * disagreed and where the correction went (fixed in place, or listed for
 * `balance.config.ts` / `wiki.content.ts` in the PR, or ticketed). Nothing
 * here moves a price: a value that looks wrong is a question, not a change.
 *
 * Paths covered: the hub Kecleon counters, their Refresh, Haggler, the
 * in-dungeon stall and its theft, the Secret Bazaar, the Persian Bank, money
 * piles, board rewards and rank RP, and the Trade Post's fee, tax, bounds and
 * stall slots as the client shows them (the contract's arithmetic, which
 * api-time charges).
 */

const DAY = '2026-12-03';
/** Enough days that a property seen on all of them is not one lucky roll. */
const DAYS = Array.from({ length: 40 }, (_, i) => new Date(Date.UTC(2026, 10, 1 + i)).toISOString().slice(0, 10));
const SEEDS = Array.from({ length: 60 }, (_, i) => 1000 + i * 7919);

describe('economy claims — hub Kecleon counters (shop.config.ts)', () => {
    it('"prices tune there, not here": SHOP_PRICING is the item registry’s buy, sell and weight, row for row', () => {
        for (const item of Object.values(ITEM_REGISTRY)) {
            expect(SHOP_PRICING[item.id]).toEqual({
                buyPrice: item.buyPrice,
                sellPrice: item.sellPrice,
                shopWeight: item.shopWeight,
            });
        }
    });

    it('a counter’s day stock is a pure function of the day key (the same rotation for every player)', () => {
        expect(dailyShopStock(DAY, 1, 'items')).toEqual(dailyShopStock(DAY, 1, 'items'));
        expect(dailyShopStock(DAY, 1, 'tms')).toEqual(dailyShopStock(DAY, 1, 'tms'));
        // A refresh is a different roll, not the same one again.
        expect(dailyShopStock(DAY, 1, 'items', 1)).not.toEqual(dailyShopStock(DAY, 1, 'items', 0));
    });

    it('each counter carries exactly its own category: green no TM / furniture / mega / crafting stock, purple only TMs', () => {
        for (const day of DAYS) {
            for (const entry of dailyShopStock(day, 10, 'items')) {
                const item = ITEM_REGISTRY[entry.itemKey];
                expect(item.megaStone ?? false).toBe(false);
                expect(['tm', 'furniture', 'material', 'tool']).not.toContain(item.category);
            }
            for (const entry of dailyShopStock(day, 10, 'tms')) {
                expect(ITEM_REGISTRY[entry.itemKey].category).toBe('tm');
            }
        }
    });

    it('every row is priced at the registry’s buy and sell price — the rank tier changes the SIZE of a stock, never a price', () => {
        for (const kind of ['items', 'tms', 'megas'] as const) {
            for (const entry of dailyShopStock(DAY, 10, kind)) {
                expect(entry.buyPrice).toBe(ITEM_REGISTRY[entry.itemKey].buyPrice);
                expect(entry.sellPrice).toBe(ITEM_REGISTRY[entry.itemKey].sellPrice);
            }
        }
    });

    it('the Mega counter always has every Mega stone, one each, sorted by name, whatever the day, rank or refresh', () => {
        const all = Object.values(ITEM_REGISTRY).filter(item => item.megaStone);
        const stock = dailyShopStock(DAY, 1, 'megas');
        expect(stock.map(e => e.itemKey).sort()).toEqual(all.map(i => i.id).sort());
        expect(stock.every(e => e.qty === 1)).toBe(true);
        expect(stock.map(e => e.name)).toEqual([...stock.map(e => e.name)].sort((a, b) => a.localeCompare(b)));
        expect(dailyShopStock('2027-01-01', 10, 'megas', 2)).toEqual(stock);
    });

    it('the rank tier the dialog passes is 1–10 (rankForRp), and each three tiers add one row, capped at the counter’s maximum', () => {
        // The docstring said "rankTier (0–5)" and "tier 0 = 6–10 entries";
        // the dialog passes `rankForRp(rp).tier`, which is 1..10.
        expect(rankForRp(0).tier).toBe(1);
        expect(rankForRp(Number.MAX_SAFE_INTEGER).tier).toBe(10);
        for (const day of DAYS) {
            const normal = dailyShopStock(day, 1, 'items');
            expect(normal.length).toBeGreaterThanOrEqual(6);
            expect(normal.length).toBeLessThanOrEqual(10);
            expect(dailyShopStock(day, 2, 'items')).toEqual(normal);
            const silver = dailyShopStock(day, 3, 'items');
            const master = dailyShopStock(day, 9, 'items');
            expect(silver.length).toBe(Math.min(10, normal.length + 1));
            expect(master.length).toBe(Math.min(10, normal.length + 3));
            // The same stream: a bigger stock extends the smaller one.
            expect(master.slice(0, normal.length).map(e => e.itemKey)).toEqual(normal.map(e => e.itemKey));
            const tms = dailyShopStock(day, 1, 'tms');
            expect(tms.length).toBeGreaterThanOrEqual(4);
            expect(tms.length).toBeLessThanOrEqual(6);
            expect(dailyShopStock(day, 10, 'tms').length).toBe(Math.min(6, tms.length + 3));
        }
    });

    it('a row lists 1–3 copies, held to the item’s maxPerStock', () => {
        for (const day of DAYS) {
            for (const entry of dailyShopStock(day, 10, 'items')) {
                const cap = ITEM_REGISTRY[entry.itemKey].maxPerStock ?? 3;
                expect(entry.qty).toBeGreaterThanOrEqual(1);
                expect(entry.qty).toBeLessThanOrEqual(Math.min(3, cap));
            }
        }
        const capped = Object.values(ITEM_REGISTRY).find(item => item.maxPerStock !== undefined);
        if (capped) expect(stockQty(capped.id, 99)).toBe(capped.maxPerStock);
        expect(stockQty('oran_berry', 3)).toBe(3);
    });
});

describe('economy claims — hub Refresh (shop-refresh.service.ts, BALANCE.shopRefresh)', () => {
    const service = new ShopRefreshService();

    it('cost N = baseCost × costMultiplier^N: 100, then 150 — and the daily cap of two stops it there', () => {
        expect(service.getCostForNextRefresh(0)).toBe(100);
        expect(service.getCostForNextRefresh(1)).toBe(150);
        expect(BALANCE.shopRefresh.maxRefreshesPerDay).toBe(2);
        expect(service.canRefresh('items', 0)).toBe(true);
        expect(service.canRefresh('items', 1)).toBe(true);
        expect(service.canRefresh('items', 2)).toBe(false);
    });

    it('the Wares have no Refresh — the BALANCE docstring’s "green/purple/wares" is wrong', () => {
        expect(service.refreshable('wares')).toBe(false);
        expect(service.canRefresh('wares', 0)).toBe(false);
        expect(service.recordRefresh(undefined, 'wares', DAY)).toEqual({ dateUtc: DAY, counts: {} });
    });

    it('the service still calls the Mega counter refreshable, though a refresh there re-rolls nothing (the dialog hides its button)', () => {
        // Only the green and purple counters can actually refresh. A mega
        // "refresh" would be paid for and change nothing, because the mega
        // stock ignores the refresh count; the dialog's `kind !== 'megas'`
        // is the only thing standing between a player and that.
        expect(service.refreshable('megas')).toBe(true);
        expect(dailyShopStock(DAY, 1, 'megas', 1)).toEqual(dailyShopStock(DAY, 1, 'megas', 0));
    });

    it('refreshes reset on the caller’s day key (the game day), not a UTC date, and a later day’s record is never rewound', () => {
        const record = service.recordRefresh(undefined, 'items', DAY);
        expect(service.getRefreshCountToday(record, 'items', DAY)).toBe(1);
        expect(service.getRefreshCountToday(record, 'tms', DAY)).toBe(0);
        expect(service.getRefreshCountToday(record, 'items', '2026-12-04')).toBe(0);
        expect(service.recordRefresh(record, 'items', '2026-12-02')).toBe(record);
    });
});

describe('economy claims — Haggler (kecleon-shop-dialog, HAGGLER_DISCOUNT)', () => {
    /** Caterpie (#10) is IQ group A, which Haggler's groups ("AB") include. */
    const HAGGLER_LEADER = { species: 'caterpie', dexNo: 10, iq: 9999, shiny: false };
    const BAG = [{ itemId: 'oran_berry', qty: 3, stickyQty: 0 }];

    async function counter(leader: typeof HAGGLER_LEADER | null) {
        await TestBed.configureTestingModule({
            imports: [KecleonShopDialogComponent],
            providers: [
                { provide: DialogRef, useValue: { close: vi.fn() } },
                { provide: DIALOG_DATA, useValue: { kind: 'items' } },
                { provide: TranslateService, useValue: { instant: (key: string) => key } },
                {
                    provide: SaveService,
                    useValue: {
                        profileChanges: () => NEVER,
                        getProfile: async () => ({ money: 900, rankPoints: 0 }),
                        getLeader: async () => leader,
                        getTownLook: async () => ({ leader }),
                        getFavoriteItems: async () => new Set<string>(),
                        getBag: async () => BAG,
                        canAddToBag: async () => true,
                        spendMoney: async () => true,
                        addToBag: async () => true,
                        removeFromBag: async () => true,
                        earnMoney: async () => undefined,
                        // The Buy back tab reads and writes the town records (#5802).
                        getTownRecords: async () => ({}),
                        mutateTownRecords: async <T>(
                            mutate: (current: PmdTownRecords) => TownRecordsMutation<T>,
                        ): Promise<T> => mutate({} as PmdTownRecords).result,
                    },
                },
                { provide: SyncService, useValue: { markDirty: vi.fn() } },
                { provide: DailyCycleService, useValue: { resolve: async () => ({ dayKey: DAY }) } },
                { provide: ItemGrantService, useValue: { offerRoomFor: async () => false } },
                { provide: ProgressService, useValue: { clearedIds: () => new Set<string>() } },
            ],
        }).compileComponents();
        const fixture = TestBed.createComponent(KecleonShopDialogComponent);
        fixture.detectChanges();
        for (let i = 0; i < 4; i++) {
            await new Promise(resolve => setTimeout(resolve, 0));
            fixture.detectChanges();
        }
        return fixture.componentInstance as unknown as {
            pricedStock(): { itemKey: string; buyPrice: number }[];
            pricedBag(): { itemId: string; sellPrice: number }[];
        };
    }

    it('at the hub counter a Haggler leader buys at 20% off (rounded, at least 1) and sells at 20% more', async () => {
        expect(HAGGLER_DISCOUNT).toBe(0.2);
        const plain = await counter(null);
        const plainStock = plain.pricedStock();
        expect(plainStock.length).toBeGreaterThan(0);
        for (const row of plainStock) expect(row.buyPrice).toBe(ITEM_REGISTRY[row.itemKey].buyPrice);
        expect(plain.pricedBag()).toEqual([expect.objectContaining({ itemId: 'oran_berry', sellPrice: 15 })]);

        TestBed.resetTestingModule();
        const haggler = await counter(HAGGLER_LEADER);
        for (const row of haggler.pricedStock()) {
            expect(row.buyPrice).toBe(Math.max(1, Math.round(ITEM_REGISTRY[row.itemKey].buyPrice * 0.8)));
        }
        expect(haggler.pricedBag()).toEqual([
            expect.objectContaining({ itemId: 'oran_berry', sellPrice: Math.round(15 * 1.2) }),
        ]);
    });

    it('a dungeon Kecleon stall does NOT apply Haggler: its prices are the depth formula and nothing else', () => {
        // Haggler's player text promises "the Kecleon shops"; the stall's
        // prices are a pure function of (floor seed, DL) with no leader
        // term at all, and the turn engine's sell offer is the same
        // `dungeonSellPrice` (turn-engine.ts, `sellItemToShop`).
        for (const seed of SEEDS) {
            for (const ware of dungeonShopStock(seed, 30)) {
                const item = ITEM_REGISTRY[ware.itemKey];
                expect(ware.buyPrice).toBe(dungeonBuyPrice(item.buyPrice * ware.count, 30));
                expect(ware.sellPrice).toBe(dungeonSellPrice(item.sellPrice, 30));
            }
        }
    });
});

describe('economy claims — in-dungeon Kecleon (kecleon-shop.config.ts, kecleon-shop.ts)', () => {
    it('depth markup is linear in DL: a DL-30 stall charges 1.9× the guild price, a DL-60 one 2.8×', () => {
        expect(BALANCE.dungeonShopDepthMarkup).toBe(0.03);
        expect(dungeonBuyPrice(100, 0)).toBe(100);
        expect(dungeonBuyPrice(100, 30)).toBe(190);
        expect(dungeonBuyPrice(100, 60)).toBe(280);
        expect(dungeonBuyPrice(100, -5)).toBe(100);
        expect(dungeonBuyPrice(0, 30)).toBe(1);
    });

    it('he pays 35% of the depth-scaled SELL price — not 35% of his own asking price, as the BALANCE docstring says', () => {
        const oran = ITEM_REGISTRY['oran_berry'];
        const asking = dungeonBuyPrice(oran.buyPrice, 30);
        const paid = dungeonSellPrice(oran.sellPrice, 30);
        expect(asking).toBe(95);
        expect(paid).toBe(Math.round(Math.round(oran.sellPrice * 1.9) * BALANCE.dungeonShopSellShare));
        expect(paid).toBe(10);
        // What "a share of his own asking price" would have paid:
        expect(Math.round(asking * BALANCE.dungeonShopSellShare)).toBe(33);
        // So a stall pays LESS than the square's counter does for the same berry.
        expect(paid).toBeLessThan(oran.sellPrice);
    });

    it('a stall lays out 4–8 distinct wares from the green counter’s catalogue, never a TM, furniture, Mega stone, evolution item or crafting stock', () => {
        for (const seed of SEEDS) {
            const stock = dungeonShopStock(seed, 20);
            expect(stock.length).toBeGreaterThanOrEqual(BALANCE.dungeonShopStockSize.min);
            expect(stock.length).toBeLessThanOrEqual(BALANCE.dungeonShopStockSize.max);
            expect(new Set(stock.map(e => e.itemKey)).size).toBe(stock.length);
            for (const ware of stock) {
                const item = ITEM_REGISTRY[ware.itemKey];
                expect(item.megaStone ?? false).toBe(false);
                expect(item.evolutionItem ?? false).toBe(false);
                expect(['tm', 'furniture', 'material', 'tool']).not.toContain(item.category);
            }
        }
    });

    it('the shelf is a pure function of (floor seed, DL), so every peer reads one shelf', () => {
        expect(dungeonShopStock(42, 12)).toEqual(dungeonShopStock(42, 12));
        expect(dungeonShopStock(42, 12).map(e => e.itemKey)).toEqual(dungeonShopStock(42, 50).map(e => e.itemKey));
    });

    it('a throwable lies in a handful of 3–5 and its price is the whole stack’s', () => {
        let seen = 0;
        for (const seed of SEEDS) {
            for (const ware of dungeonShopStock(seed, 10)) {
                const item = ITEM_REGISTRY[ware.itemKey];
                if (item.category !== 'throwable') continue;
                seen++;
                expect(ware.count).toBeGreaterThanOrEqual(Math.min(3, item.maxPerStock ?? 3));
                expect(ware.count).toBeLessThanOrEqual(5);
                expect(ware.buyPrice).toBe(dungeonBuyPrice(item.buyPrice * ware.count, 10));
            }
        }
        expect(seen).toBeGreaterThan(0);
    });

    it('theft docks 2 RP per 100 Poké stolen, the PRODUCT rounded up (not the hundreds), capped at 60', () => {
        // BALANCE: "per 100 Poké of loot stolen (rounded up …)" reads as
        // ceil(stolen / 100) × 2; the code is ceil(stolen / 100 × 2).
        expect(shopTheftRpPenalty(50)).toBe(1);
        expect(shopTheftRpPenalty(150)).toBe(3);
        expect(shopTheftRpPenalty(100)).toBe(2);
        expect(shopTheftRpPenalty(1)).toBe(1);
        expect(shopTheftRpPenalty(2_999)).toBe(60);
        expect(shopTheftRpPenalty(1_000_000)).toBe(BALANCE.kecleonTheftRpPenaltyCap);
    });
});

describe('economy claims — the Secret Bazaar (secret-bazaar.config.ts)', () => {
    it('five keepers stand in it, and THREE of them (not "four") sell a fixed-price service', () => {
        expect(BAZAAR_STALLS.map(s => s.key)).toEqual(['heal', 'belly', 'wares', 'trade', 'escape']);
        expect(Object.keys(BALANCE.secretBazaarPrices).sort()).toEqual(['belly', 'escape', 'heal']);
        expect(bazaarServicePrice('wares', 30)).toBe(0);
        expect(bazaarServicePrice('trade', 30)).toBe(0);
    });

    it('the services ride Kecleon’s depth markup', () => {
        for (const kind of ['heal', 'belly', 'escape'] as const) {
            for (const dl of [1, 30, 99]) {
                expect(bazaarServicePrice(kind, dl)).toBe(dungeonBuyPrice(BALANCE.secretBazaarPrices[kind], dl));
            }
        }
        expect(bazaarServicePrice('heal', 30)).toBe(665);
    });

    it('Ursaring’s shelf is a Kecleon shelf cut to secretBazaarWares, on its own seed, at the same prices', () => {
        for (const seed of SEEDS) {
            const wares = bazaarWares(seed, 25);
            expect(wares.length).toBeLessThanOrEqual(BALANCE.secretBazaarWares);
            expect(wares).toEqual(dungeonShopStock(seed ^ 0x8a2be2, 25).slice(0, wares.length));
        }
    });

    it('Swalot buys at the same share Kecleon pays', () => {
        expect(bazaarSellPrice('oran_berry', 1, 30)).toBe(dungeonSellPrice(ITEM_REGISTRY['oran_berry'].sellPrice, 30));
        expect(bazaarSellPrice('no-such-item', 1, 30)).toBe(0);
    });

    it('a Swalot swap returns a different floor item worth at most 1.1× the sell value given, and so trades DOWN on average although the share is above 1', () => {
        // The BALANCE docstring explains the share as "below 1 he trades
        // down"; it is 1.1, and it is a ceiling on a uniform pick among
        // everything cheaper, which is why he still trades down.
        expect(BALANCE.secretBazaarTradeShare).toBe(1.1);
        const given = ITEM_REGISTRY['escape_orb'];
        const pool = Object.values(ITEM_REGISTRY).filter(
            item => item.floorLoot && item.id !== given.id && item.sellPrice > 0 && item.sellPrice <= given.sellPrice * 1.1,
        );
        const mean = pool.reduce((sum, item) => sum + item.sellPrice, 0) / pool.length;
        expect(mean).toBeLessThan(given.sellPrice);
        for (const seed of SEEDS) {
            const back = bazaarTradeReturn(seed, given.id, 1)!;
            expect(back).not.toBe(given.id);
            expect(getItemDef(back)!.floorLoot).toBe(true);
            expect(getItemDef(back)!.sellPrice).toBeLessThanOrEqual(given.sellPrice * BALANCE.secretBazaarTradeShare);
        }
    });

    it('a swap comes back empty only for an item worth nothing; the cheapest floor items have each other, never themselves', () => {
        // The function's comment said an Oran Berry "is always within reach
        // of itself" — but the pool excludes the item given. What keeps a
        // real floor item from coming back empty is that the cheapest sell
        // price is shared; a bag item worth 0 Poké (the Watering Can) has
        // nothing at all, and `applyBazaarOffer` refuses it with
        // `dungeon.log.bazaar.no-swap` and the bag untouched. A3-4b's
        // keepsakes are worth 0 too, so a job's keepsake is never swapped away.
        // Every exclusive item is worth 0 too (doc 88 §3): no counter buys one
        // and Swalot offers it no row, so all of them come back empty.
        const exclusive = Object.values(ITEM_REGISTRY).filter(item => item.category === 'exclusive');
        expect(exclusive.length).toBeGreaterThan(600);
        expect(exclusive.every(item => item.sellPrice === 0 && bazaarTradeReturn(1, item.id, 1) === null)).toBe(true);
        const empty = Object.values(ITEM_REGISTRY).filter(
            item => item.category !== 'exclusive' && bazaarTradeReturn(1, item.id, 1) === null,
        );
        const floorItems = Object.values(ITEM_REGISTRY).filter(item => item.floorLoot && item.sellPrice > 0);
        const cheapest = Math.min(...floorItems.map(item => item.sellPrice));
        // The Egg too (doc 91 §8): never sold, so Swalot offers it no row at
        // all. And the Plain Seed (doc 06 §3.12), worth 1 Poké, less than
        // every floor item: one alone buys nothing, so the swap is refused
        // the same way. And the fourteen items that give a legendary another form
        // (docs 109, 113 and 114: the masks, the Rusted Sword and Shield, the
        // fusion tools and the Zygardite among them), worth 0 and never on Swalot's list.
        const formeItems = empty.filter(item => item.formeFor).map(item => item.id);
        expect(formeItems).toHaveLength(14);
        expect(empty.map(item => item.id).sort()).toEqual(
            [...Object.values(KEEPSAKE_ITEMS), ...formeItems, 'egg', 'plain_seed', 'poke_money', 'watering_can'].sort(),
        );
        expect(empty.every(item => item.sellPrice * BALANCE.secretBazaarTradeShare < cheapest)).toBe(true);
        expect(empty.filter(item => item.sellPrice > 0).map(item => item.id)).toEqual(['plain_seed']);
        const tied = floorItems.filter(item => item.sellPrice === cheapest);
        expect(tied.length).toBeGreaterThanOrEqual(2);
        for (const item of tied) {
            const back = bazaarTradeReturn(1, item.id, 1);
            expect(back).not.toBe(item.id);
            expect(tied.map(t => t.id)).toContain(back);
        }
    });
});

describe('economy claims — the Persian Bank (save.service.ts)', () => {
    /** Runs a SaveService money method over a plain profile: its own body, no database. */
    function bank(money: number, bankMoney: number) {
        const profile = { money, bankMoney, rankPoints: 50 };
        const self = {
            mutateProfile: async <R>(fn: (p: typeof profile) => { patch: Partial<typeof profile>; result: R }) => {
                const { patch, result } = fn(profile);
                Object.assign(profile, patch);
                return result;
            },
        };
        return {
            profile,
            deposit: (amount: number) => SaveService.prototype.depositMoney.call(self, amount),
            withdraw: (amount: number) => SaveService.prototype.withdrawMoney.call(self, amount),
            penalizeRp: (amount: number) => SaveService.prototype.penalizeRp.call(self, amount),
        };
    }

    it('a deposit and a withdrawal move exactly the amount, whole Poké only: no interest, no fee', async () => {
        const account = bank(1_000, 0);
        expect(await account.deposit(400.9)).toBe(true);
        expect(account.profile).toMatchObject({ money: 600, bankMoney: 400 });
        expect(await account.withdraw(150)).toBe(true);
        expect(account.profile).toMatchObject({ money: 750, bankMoney: 250 });
        expect(account.profile.money + account.profile.bankMoney).toBe(1_000);
    });

    it('short or non-positive amounts change nothing', async () => {
        const account = bank(100, 50);
        expect(await account.deposit(101)).toBe(false);
        expect(await account.withdraw(51)).toBe(false);
        expect(await account.deposit(0)).toBe(false);
        expect(await account.withdraw(-5)).toBe(false);
        expect(account.profile).toMatchObject({ money: 100, bankMoney: 50 });
    });

    it('a collapse takes the carried fraction collapseMoneyLossPct (all of it) and never the bank', () => {
        // The debit itself is `applyCollapsePenalty` (dungeon.scene.ts) and
        // the frozen-collapse settlement (save.service.ts): both are
        // `floor(money × collapseMoneyLossPct)` off the carried `money` (the
        // settlement's is the wallet the frozen run holds), `bankMoney` untouched (read, not run here: both need a live scene or save).
        expect(BALANCE.collapseMoneyLossPct).toBe(1);
    });

    it('a home deed is a purchase from BANKED Poké, not a loan: four tiers, 77,500 in all, no interest', async () => {
        // BALANCE calls these "Persian Bank loan for each home tier" and the
        // wiki "Persian's loans"; `buyHomeDeed` debits `bankMoney` once, at
        // the price, and nothing is owed afterwards.
        const prices = HOME_TIERS.map(t => t.loanPoke).filter(p => p > 0);
        expect(prices).toEqual([3_500, 9_000, 20_000, 45_000]);
        expect(prices.reduce((a, b) => a + b, 0)).toBe(77_500);
        const profile: { money: number; bankMoney: number; deedPurchase?: unknown } = { money: 50_000, bankMoney: 4_000 };
        const self = {
            queueHomeWrite: <R>(fn: () => Promise<R>) => fn(),
            settleDeedPurchase: async () => undefined,
            readHome: async () => ({ tier: 0, rooms: [] }),
            writeHome: async () => undefined,
            mutateProfile: async <R>(fn: (p: typeof profile) => { patch: Partial<typeof profile>; result: R }) => {
                const { patch, result } = fn(profile);
                Object.assign(profile, patch);
                return result;
            },
            clearDeedPurchase: async () => undefined,
        };
        const buy = (price: number) =>
            (SaveService.prototype.buyHomeDeed as (tier: number, price: number) => Promise<string>).call(self, 1, price);
        expect(await buy(5_000)).toBe('short');
        expect(profile).toMatchObject({ money: 50_000, bankMoney: 4_000 });
        expect(await buy(3_500)).toBe('bought');
        expect(profile).toMatchObject({ money: 50_000, bankMoney: 500 });
    });

    it('rank points CAN go down: a theft penalty is taken off, floored at zero (the wiki says they only go up)', async () => {
        const account = bank(0, 0);
        expect(await account.penalizeRp(20)).toBe(20);
        expect(account.profile.rankPoints).toBe(30);
        expect(await account.penalizeRp(500)).toBe(30);
        expect(account.profile.rankPoints).toBe(0);
    });
});

describe('economy claims — money piles (dungeon-state.ts)', () => {
    function pile(dungeonLevel: number, roll: number, floor = 1): number {
        const state = new DungeonStateManager();
        state.setMoneyLevel(dungeonLevel, floor);
        setGameplayRng(() => roll);
        return (state as unknown as { rollMoneyAmount(): number }).rollMoneyAmount();
    }

    it('one pile = moneyPilePerDL × DL × the depth climb, ±40%: DL 100 B1F centers on 600', () => {
        expect(pile(100, 0.5)).toBe(600);
        expect(pile(100, 0)).toBe(Math.round(600 * 0.6));
        expect(pile(100, 0.999_999)).toBe(Math.round(600 * 1.4));
        expect(pile(32, 0.5)).toBe(6 * 32);
        // Floor 98 of a DL 100 dungeon: 600 × (1 + 0.003 × 97) = 774.6 → 775.
        expect(pile(100, 0.5, 98)).toBe(775);
    });

    it('DL is held to at least 1, and the least pile is the moneyPileMin floor of 5', () => {
        expect(pile(0, 0)).toBe(pile(1, 0));
        // 6 × 0.6 = 3.6 → 4, under the floor.
        expect(pile(1, 0)).toBe(BALANCE.moneyPileMin);
    });
});

describe('economy claims — board jobs and rank (board-rewards.ts, rank.config.ts, rank-engine.ts)', () => {
    /** One scripted stream: the jitter step, then the item draws. */
    function rewardAt(difficulty: 1 | 2 | 3 | 4 | 5, floor: number, jitterIndex: number) {
        const steps = BOARD_REWARD_TUNING.jitterSteps.length;
        const draws = [(jitterIndex + 0.5) / steps, 0.99, 0, 0];
        let i = 0;
        return rollBoardReward(() => draws[i++ % draws.length], difficulty, floor);
    }

    it('the "flat 10/25/50/90/150" RP of doc 04 is only the BASE: a B1F notice with no jitter', () => {
        const zero = BOARD_REWARD_TUNING.jitterSteps.indexOf(0);
        expect([1, 2, 3, 4, 5].map(d => rewardAt(d as 1, 1, zero).rp)).toEqual([10, 25, 50, 90, 150]);
        expect([1, 2, 3, 4, 5].map(d => rewardAt(d as 1, 1, zero).money)).toEqual([100, 250, 500, 900, 1500]);
    });

    it('RP and money scale with depth (×1.12 a floor below B1F) and a seeded jitter from −15% to +25%', () => {
        const top = BOARD_REWARD_TUNING.jitterSteps.length - 1;
        // 150 × 1.48 × 1.25 = 277.5 → 278; 1500 × 1.48 × 1.25 = 2775 → 2780.
        expect(rewardAt(5, 5, top)).toMatchObject({ rp: 278, money: 2780 });
        // 150 × 1.48 × 0.85 = 188.7 → 189: doc 04's "189–278" for a 5★ B5F job.
        expect(rewardAt(5, 5, 0).rp).toBe(189);
        // 10 × 0.85 = 8.5 → 9 (Math.round); money 85 → 90.
        expect(rewardAt(1, 1, 0)).toMatchObject({ rp: 9, money: 90 });
    });

    it('rank thresholds are the contract’s RANK_TIER_RP, and the client resolves a tier with the server’s own function', () => {
        expect(RANK_TIERS.map(t => t.rpNeeded)).toEqual([...RANK_TIER_RP]);
        expect([...RANK_TIER_RP]).toEqual([0, 100, 300, 800, 2_000, 4_000, 7_500, 12_000, 20_000, 35_000]);
        for (const rp of [0, 99, 100, 7_499, 7_500, 35_000, 99_999]) {
            expect(rankForRp(rp).tier).toBe(rankTierForRp(rp));
        }
    });

    it('a dungeon first clear pays 5 + ⌊DL ÷ 10⌋ RP', () => {
        expect(firstClearRp(1)).toBe(5);
        expect(firstClearRp(39)).toBe(8);
        expect(firstClearRp(100)).toBe(15);
    });

    it('a player rescue pays 30 RP, from one definition', () => {
        expect(RP_AWARDS.playerRescue).toBe(30);
        expect(RESCUE_REWARD_RP).toBe(RP_AWARDS.playerRescue);
    });

    it('a tier’s one-time reward money is doc 04’s column', () => {
        expect(RANK_TIERS.map(t => t.rewardMoney)).toEqual([0, 500, 1_000, 2_000, 4_000, 6_000, 10_000, 15_000, 25_000, 0]);
    });
});

describe('economy claims — the Trade Post as the client shows it (pmd-contracts market.ts)', () => {
    it('stall slots by tier are 3/4/5/6/7/8/8/9/9/10 (doc 24 §5 item 9 said …9/10/10 and named a RankTier.stallSize that does not exist)', () => {
        expect(RANK_TIERS.map(t => stallSlotsForTier(t.tier))).toEqual([3, 4, 5, 6, 7, 8, 8, 9, 9, 10]);
        expect(stallSlotsForTier(0)).toBe(3);
        expect(stallSlotsForTier(11)).toBe(10);
        expect('stallSize' in RANK_TIERS[0]).toBe(false);
    });

    it('the listing fee is 5% of price × qty, rounded down', () => {
        expect(listingFeeFor(100, 10)).toBe(50);
        expect(listingFeeFor(19, 1)).toBe(0);
        expect(listingFeeFor(19, 10)).toBe(9);
    });

    it('the sale tax is 5% of the whole sale, rounded down once — not per unit', () => {
        expect(saleTaxFor(1_000)).toBe(50);
        expect(saleTaxFor(19 * 10)).toBe(9);
        expect(10 * saleTaxFor(19)).toBe(0);
    });

    it('an item listing must sit in [max(1, ⌊refSell × 0.5⌋), min(999,999, ⌈refBuy × 3⌉)]; a Pokémon in [1, 999,999]', () => {
        for (const rule of Object.values(TRADE_RULES)) {
            const bounds = priceBoundsFor(rule.id);
            if (!rule.vaultEligible) {
                expect(bounds).toBeNull();
                continue;
            }
            expect(bounds).toEqual({
                min: Math.max(1, Math.floor(rule.refSell * 0.5)),
                max: Math.min(999_999, Math.max(1, Math.ceil(rule.refBuy * 3))),
            });
        }
        expect(POKEMON_PRICE_BOUNDS).toEqual({ min: 1, max: MARKET_CONFIG.maxPrice });
    });

    it('Kecleon Imports asks round(refBuy × 1.5) and pays ⌊refSell × 0.5⌋, at least 1 each', () => {
        const rule = tradeRuleFor('oran_berry')!;
        expect(importAskFor(rule)).toBe(Math.max(1, Math.round(rule.refBuy * 1.5)));
        expect(importBidFor(rule)).toBe(Math.max(1, Math.floor(rule.refSell * 0.5)));
        expect(importAskFor(rule)).toBeGreaterThan(importBidFor(rule));
    });

    it('the daily Import cap is dailyImportBuysForTier (doc 24 called it dailyImportBuy[tier])', () => {
        expect(RANK_TIERS.map(t => dailyImportBuysForTier(t.tier))).toEqual([...MARKET_CONFIG.dailyImportBuyByTier]);
        expect('dailyImportBuy' in MARKET_CONFIG).toBe(false);
    });
});
