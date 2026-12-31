import { TestBed } from '@angular/core/testing';
import { NEVER } from 'rxjs';
import { TranslateService } from '@ngx-translate/core';
import { LibGamepadButton } from '@singularity/ngx-ui';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { KecleonShopDialogComponent } from './kecleon-shop-dialog.component';
import { DialogService } from '../../../../../core/services/dialog/dialog.service';
import { SaveService } from '../../../../../core/services/save/save.service';
import type { TownRecordsMutation } from '../../../../../core/services/save/save.service';
import { SyncService } from '../../../../../core/services/sync/sync.service';
import { ItemGrantService } from '../../../../../core/services/grant/item-grant.service';
import { ProgressService } from '../../../../../core/services/progress/progress.service';
import { DailyCycleService } from '../../../../../core/services/daily-cycle/daily-cycle.service';
import type { PmdTownRecords } from '../../../../../core/services/database/database.service';
import { BALANCE } from '../../../../../shared/config/balance.config';
import { bagLimitFor } from '../../../../../shared/config/bag-limits.config';
import { SHOP_PRICING, dailyShopStock } from '../../../../../shared/config/shops/shop.config';
import { itemNameText } from '../../../../../shared/lib/items/item-name';
import { buybackPrice } from '../../../../../shared/lib/records/shop-buyback';
import { rankForRp } from '../../../../dungeon/lib/progression';
import { HUD_ICON_PATHS } from '../../../../../shared/components/hud-icon/hud-icon.component';
import { holdKey, holdPad, rendered } from '../../../../../../testing/hold-confirm';

const DAY = '2026-12-07';
const BERRY = 'oran_berry';
const SELL = SHOP_PRICING[BERRY]!.sellPrice;
const instant = (key: string, params?: object): string => (params ? `${key} ${JSON.stringify(params)}` : key);
const SLOTS = rankForRp(0).bagSlots;

/**
 * How many to buy, sell or buy back (owner 2026-12-31), through the real
 * dialog, the real `DialogService` and the real pad service.
 */
describe('KecleonShopDialogComponent — how many', () => {
    let bag: Map<string, { qty: number; stickyQty: number }>;
    let money: number;
    let town: PmdTownRecords;
    let starred: Set<string>;
    let writes: string[];
    let canAdd: () => boolean;
    const markDirty = vi.fn();

    beforeEach(() => {
        vi.useFakeTimers();
        bag = new Map([[BERRY, { qty: 12, stickyQty: 0 }], ['apple', { qty: 5, stickyQty: 0 }]]);
        money = 1_000_000;
        town = { id: 'main' } as PmdTownRecords;
        starred = new Set();
        writes = [];
        canAdd = () => true;
        markDirty.mockClear();
        const add = (itemId: string, qty: number) => {
            const row = bag.get(itemId) ?? { qty: 0, stickyQty: 0 };
            bag.set(itemId, { ...row, qty: row.qty + qty });
        };
        TestBed.configureTestingModule({
            providers: [
                {
                    provide: TranslateService,
                    useValue: { instant, onLangChange: NEVER },
                },
                {
                    provide: SaveService,
                    useValue: {
                        profileChanges: () => NEVER,
                        getProfile: async () => ({ money, rankPoints: 0 }),
                        getTownLook: async () => ({}),
                        getRoster: async () => [],
                        getFavoriteItems: async () => new Set(starred),
                        getBag: async () => [...bag].filter(([, { qty }]) => qty > 0).map(([itemId, row]) => ({ itemId, ...row })),
                        canAddToBag: async () => canAdd(),
                        deliverToBag: async (itemId: string, qty: number) => {
                            writes.push(`deliver ${itemId} ${qty}`);
                            add(itemId, qty);
                            return { toBag: qty, toStorage: 0, locked: 0 };
                        },
                        removeFromBag: async (itemId: string, qty: number) => {
                            const row = bag.get(itemId);
                            if (!row || row.qty - row.stickyQty < qty) return false;
                            writes.push(`remove ${itemId} ${qty}`);
                            add(itemId, -qty);
                            return true;
                        },
                        earnMoney: async (amount: number) => {
                            writes.push(`earn ${amount}`);
                            money += amount;
                        },
                        spendMoney: async (amount: number) => {
                            if (amount > money) return false;
                            writes.push(`spend ${amount}`);
                            money -= amount;
                            return true;
                        },
                        getTownRecords: async () => ({ ...town }),
                        mutateTownRecords: async <T>(mutate: (current: PmdTownRecords) => TownRecordsMutation<T>): Promise<T> => {
                            const { patch, result } = mutate({ ...town });
                            if (Object.keys(patch).length) writes.push('ledger');
                            town = { ...town, ...patch };
                            return result;
                        },
                    },
                },
                { provide: SyncService, useValue: { markDirty } },
                { provide: ItemGrantService, useValue: { offerRoomFor: async () => false } },
                { provide: ProgressService, useValue: { clearedIds: () => new Set<string>() } },
                { provide: DailyCycleService, useValue: { resolve: async () => ({ dayKey: DAY }) } },
            ],
        });
        vi.spyOn(HTMLElement.prototype, 'offsetParent', 'get').mockImplementation(() => document.body);
        vi.spyOn(HTMLElement.prototype, 'getClientRects').mockReturnValue([{}] as unknown as DOMRectList);
    });

    afterEach(() => {
        TestBed.inject(DialogService).closeAll();
        vi.restoreAllMocks();
        vi.useRealTimers();
        TestBed.resetTestingModule();
    });

    async function open(tab: 'buy' | 'sell' | 'buyback', kind = 'items'): Promise<void> {
        TestBed.inject(DialogService).open(KecleonShopDialogComponent, { data: { kind } as never });
        await rendered();
        await rendered();
        await openTab(tab);
        writes.length = 0;
        markDirty.mockClear();
    }

    const all = (selector: string) => [...document.querySelectorAll<HTMLButtonElement>(`app-kecleon-shop-dialog ${selector}`)];
    const cells = () => all('.grid [role="gridcell"] button');
    const number = () => all('[role="spinbutton"]')[0] as HTMLElement | undefined;
    const plus = () => all('.lib-game-stepper__step--increase')[0];
    const minus = () => all('.lib-game-stepper__step--decrease')[0];
    const action = () => all('.panel-actions button.action')[0];
    const qty = () => Number(number()?.getAttribute('aria-valuenow') ?? NaN);
    const most = () => Number(number()?.getAttribute('aria-valuemax') ?? NaN);
    const notice = () => all('.notice')[0]?.textContent ?? '';
    const question = () => document.querySelector('app-confirm-dialog');
    const answers = () => [...document.querySelectorAll<HTMLButtonElement>('app-confirm-dialog .actions button')];
    const has = (itemId: string) => bag.get(itemId)?.qty ?? 0;

    async function openTab(name: string): Promise<void> {
        all('.tab').find(tab => tab.textContent!.trim() === `story.shop.tab.${name}`)!.click();
        await rendered();
    }

    async function press(button: HTMLElement): Promise<void> {
        button.focus();
        button.click();
        await rendered();
    }

    async function choose(itemId: string): Promise<void> {
        const name = itemNameText(itemId, instant);
        await press(cells().find(button => button.getAttribute('aria-label')!.startsWith(`${name},`))!);
    }

    async function set(count: number): Promise<void> {
        while (qty() < count) await press(plus());
        expect(qty()).toBe(count);
    }

    /** The day's row with the most copies of one the bag stacks. */
    const stocked = () => dailyShopStock(DAY, rankForRp(0).tier, 'items', 0)
        .filter(row => bagLimitFor(row.itemKey) !== undefined)
        .sort((a, b) => b.qty - a.qty)[0];

    describe('the most', () => {
        it('Sell: the loose copies, never the stuck ones', async () => {
            bag.set(BERRY, { qty: 12, stickyQty: 5 });
            await open('sell');
            await choose(BERRY);
            expect([qty(), most()]).toEqual([1, 7]);
        });

        it('Sell: a starred item goes one at a time, with no number and no Sell all, and says it is starred', async () => {
            starred.add(BERRY);
            await open('sell');
            await choose(BERRY);
            expect(number()).toBeUndefined();
            expect(all('[data-testid="sell-all"]')).toHaveLength(0);
            expect(all('.panel-sub')[0].textContent).toContain('story.register.cell.favorite');
            await press(action());
            expect(question()).toBeNull();
            expect(has(BERRY)).toBe(11);
            await choose('apple');
            expect(most()).toBe(5);
        });

        it('Buy: the stock', async () => {
            const { itemKey, qty: stock } = stocked();
            await open('buy');
            await choose(itemKey);
            expect(stock).toBeGreaterThan(1);
            expect(most()).toBe(stock);
        });

        it('Buy: what the purse pays for, and one where it pays for none, to be told so', async () => {
            const { itemKey, buyPrice } = stocked();
            money = buyPrice * 2 + buyPrice - 1;
            await open('buy');
            await choose(itemKey);
            expect(most()).toBe(2);
            await set(2);
            await press(action());
            await press(answers()[0]);
            expect(money).toBe(buyPrice - 1);
            expect(number()).toBeUndefined();
            await press(action());
            expect(notice()).toContain('story.shop.refresh.short');
            expect(money).toBe(buyPrice - 1);
        });

        it('Buy: what the bag has room for', async () => {
            const { itemKey } = stocked();
            const limit = bagLimitFor(itemKey)!;
            bag = new Map([[itemKey, { qty: limit - 2, stickyQty: 0 }], ['power_band', { qty: SLOTS - 1, stickyQty: 0 }]]);
            await open('buy');
            await choose(itemKey);
            expect(most()).toBe(2);
        });

        it('Buy back: the copies listed, each at its own price', async () => {
            town = { ...town, shopRefreshes: { dateUtc: DAY, counts: {}, buyback: { dateUtc: DAY, sold: { items: [10, 20, 30].map(paid => ({ itemId: BERRY, paid })) } } } } as unknown as PmdTownRecords;
            await open('buyback');
            await choose(BERRY);
            expect(most()).toBe(3);
            await set(2);
            const price = buybackPrice(30) + buybackPrice(20);
            expect(action().textContent).toContain(`story.shop.action.buyback ×2 · story.shop.grid.price {"price":"${price}"}`);
            await press(action());
            expect(question()!.textContent).toContain('story.many.buy_item');
            await press(answers()[0]);
            expect(writes).toEqual([`spend ${price}`, `deliver ${BERRY} 2`, 'ledger']);
            expect(most()).toBeNaN();
            expect(action().textContent).toContain(`{"price":${buybackPrice(10)}}`);
        });

        it('a copy of the day and a dearer one of the delivery are one trade at both prices, booked in both ledgers', async () => {
            const { itemKey, qty: delivered } = BALANCE.shopFoodRestock.rows.find(row => bagLimitFor(row.itemKey) !== undefined)!;
            const listed = dailyShopStock(DAY, rankForRp(0).tier, 'items', 0).find(row => row.itemKey === itemKey);
            // A staple of the counter's, so it is on the day's shelf too.
            expect(listed?.qty).toBeGreaterThan(0);
            town = { ...town, shopRefreshes: { dateUtc: DAY, counts: {}, food: { restock: 3, run: 1, day: DAY, ofDay: 3, sold: {}, told: true } } } as unknown as PmdTownRecords;
            await open('buy');
            await choose(itemKey);
            expect(most()).toBe(listed!.qty + delivered);
            await set(listed!.qty + 1);
            const dearer = Math.round(listed!.buyPrice * (1 + BALANCE.shopFoodRestock.priceStep * 2));
            expect(dearer).toBeGreaterThan(listed!.buyPrice);
            await press(action());
            await press(answers()[0]);
            expect(writes).toEqual([`spend ${listed!.buyPrice * listed!.qty + dearer}`, `deliver ${itemKey} ${listed!.qty + 1}`, 'ledger']);
            expect((town.shopRefreshes as unknown as { food: { sold: object } }).food.sold).toEqual({ [itemKey]: 1 });
            expect(JSON.stringify(town.shopSales)).toContain(`"${itemKey}":${listed!.qty}`);
        });
    });

    it('goes back to 1 for another item, another tab and after a trade, and stays after No', async () => {
        await open('sell');
        await choose(BERRY);
        await set(3);
        await choose('apple');
        expect(qty()).toBe(1);
        await choose(BERRY);
        expect(qty()).toBe(1);
        await set(3);
        await openTab('buy');
        await openTab('sell');
        await choose(BERRY);
        expect(qty()).toBe(1);

        await set(3);
        await press(action());
        await press(answers()[1]);
        expect(question()).toBeNull();
        expect(writes).toEqual([]);
        expect(qty()).toBe(3);
        await press(action());
        await press(answers()[0]);
        expect(has(BERRY)).toBe(9);
        expect(qty()).toBe(1);
        expect(document.activeElement).toBe(action());
    });

    it('Sell all is an icon with its whole sentence for a name and a tooltip, beside Sell in one box', async () => {
        await open('sell');
        await choose(BERRY);
        const sellAll = all('[data-testid="sell-all"]')[0];
        const says = `story.shop.action.sell_all_aria {"item":"${itemNameText(BERRY, instant)}","count":12,"price":"${SELL * 12}"}`;
        expect(sellAll.textContent!.trim()).toBe('');
        expect(sellAll.querySelector('app-hud-icon path')!.getAttribute('d')).toBe(HUD_ICON_PATHS['sell-all']);
        expect(sellAll.getAttribute('aria-label')).toBe(says);
        // They wrap together or not at all, so neither is ever alone on a third row.
        expect(sellAll.parentElement).toBe(action().parentElement);
        expect(sellAll.parentElement!.children).toHaveLength(2);
        sellAll.focus();
        await vi.advanceTimersByTimeAsync(500);
        await rendered();
        expect(document.querySelector('lib-tooltip-content')?.textContent).toBe(says);

        // The words it used to wear head its question; Sell's own keeps its own.
        await press(sellAll);
        expect(question()!.querySelector('h2')!.textContent!.trim()).toBe('story.shop.action.sell_all {"count":12}');
        await press(answers()[1]);
        await set(2);
        await press(action());
        expect(question()!.querySelector('h2')!.textContent!.trim()).toBe('story.market.action.sell');
    });

    it('Sell is as wide as its longest label from the start, so a held plus moves nothing', async () => {
        await open('sell');
        await choose(BERRY);
        const longest = `story.market.action.sell ×12 · story.shop.grid.price {"price":"${(SELL * 12).toLocaleString('en')}"}`;
        expect(action().dataset['longest']).toBe(longest);
        await press(plus());
        expect(action().dataset['longest']).toBe(longest);
        await set(12);
        expect(action().textContent!.trim()).toBe(longest);
    });

    it('one trades at once; two ask first, with the total and No in focus', async () => {
        await open('sell');
        await choose(BERRY);
        expect(action().textContent!.trim()).toBe(`story.market.action.sell · story.shop.grid.price {"price":${SELL}}`);
        // Its name has the words on it (WCAG 2.5.3), and what of.
        expect(action().getAttribute('aria-label')).toContain(action().textContent!.trim());
        await press(action());
        expect(question()).toBeNull();
        expect(has(BERRY)).toBe(11);

        await set(2);
        expect(action().textContent!.trim()).toBe(`story.market.action.sell ×2 · story.shop.grid.price {"price":"${SELL * 2}"}`);
        await press(action());
        expect(question()!.textContent).toContain('story.many.sell_item');
        expect(question()!.textContent).toContain(`"count":"2","price":"${SELL * 2}"`);
        expect(document.activeElement).toBe(answers()[1]);
        expect(has(BERRY)).toBe(11);
    });

    it('many are one trade: one write of each kind, one line, one save', async () => {
        await open('sell');
        await choose(BERRY);
        await set(4);
        await press(action());
        await press(answers()[0]);
        expect(writes).toEqual([`remove ${BERRY} 4`, `earn ${SELL * 4}`, 'ledger']);
        expect(notice()).toContain('story.shop.notice.sold');
        expect(notice()).toContain('×4');
        expect(markDirty).toHaveBeenCalledTimes(1);
    });

    it('all of them or none: a bag that lost some meanwhile sells nothing, and a full one buys nothing', async () => {
        await open('sell');
        await choose(BERRY);
        await set(4);
        await press(action());
        bag.set(BERRY, { qty: 3, stickyQty: 0 });
        await press(answers()[0]);
        expect(writes).toEqual([]);
        expect(has(BERRY)).toBe(3);

        await openTab('buy');
        await choose(stocked().itemKey);
        await set(2);
        await press(action());
        canAdd = () => false;
        await press(answers()[0]);
        expect(writes).toEqual([]);
        expect(notice()).toContain('story.shop.bagFull');
    });

    for (const [name, hold] of [
        ['Enter', () => holdKey('Enter')],
        ['the pad’s A', () => holdPad(LibGamepadButton.A)],
    ] as const) {
        it(`${name} held on the plus goes to the most and trades nothing`, async () => {
            await open('sell');
            await choose(BERRY);
            plus().focus();
            await hold();
            expect(qty()).toBe(12);
            minus().focus();
            await hold();
            expect(qty()).toBe(1);
            expect(question()).toBeNull();
            expect(writes).toEqual([]);
        });

        it(`${name} held on Sell opens the question for several, and answers nothing`, async () => {
            await open('sell');
            await choose(BERRY);
            await set(3);
            action().focus();
            await hold();
            expect(question()).not.toBeNull();
            expect(writes).toEqual([]);
            answers()[0].focus();
            await hold();
            expect(writes.filter(write => write.startsWith('remove'))).toEqual([`remove ${BERRY} 3`]);
        });
    }

    it('Enter on the number goes on to the button, and one held there trades nothing', async () => {
        await open('sell');
        await choose(BERRY);
        number()!.focus();
        await holdKey('Enter');
        expect(document.activeElement).toBe(action());
        expect(writes).toEqual([]);
    });

    it('focus does not fall off the pane when the last pair goes, and the number with it', async () => {
        bag.set(BERRY, { qty: 3, stickyQty: 0 });
        await open('sell');
        await choose(BERRY);
        await set(2);
        await press(action());
        await press(answers()[0]);
        expect(number()).toBeUndefined();
        expect(document.activeElement).toBe(action());
    });

    it('up and down on the number change it, on the keyboard and the pad; left and right walk on from it', async () => {
        await open('sell');
        await choose(BERRY);
        number()!.focus();
        const pad = async (button: number) => holdPad(button, 100);
        await pad(LibGamepadButton.DPAD_UP);
        expect(qty()).toBe(2);
        await pad(LibGamepadButton.DPAD_DOWN);
        expect(qty()).toBe(1);
        await pad(LibGamepadButton.DPAD_RIGHT);
        expect(document.activeElement).toBe(plus());
        await pad(LibGamepadButton.DPAD_RIGHT);
        expect(document.activeElement).toBe(action());
        await pad(LibGamepadButton.DPAD_LEFT);
        await pad(LibGamepadButton.DPAD_LEFT);
        expect(document.activeElement).toBe(number());
        expect(qty()).toBe(1);
    });
});
