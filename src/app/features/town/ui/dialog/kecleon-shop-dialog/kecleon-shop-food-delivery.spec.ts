import { TestBed } from '@angular/core/testing';
import { NEVER } from 'rxjs';
import { DIALOG_DATA, DialogRef } from '@angular/cdk/dialog';
import { TranslateService } from '@ngx-translate/core';
import { KecleonShopDialogComponent } from './kecleon-shop-dialog.component';
import { SaveService } from '../../../../../core/services/save/save.service';
import type { TownRecordsMutation } from '../../../../../core/services/save/save.service';
import { SyncService } from '../../../../../core/services/sync/sync.service';
import { ItemGrantService } from '../../../../../core/services/grant/item-grant.service';
import { ProgressService } from '../../../../../core/services/progress/progress.service';
import { DailyCycleService } from '../../../../../core/services/daily-cycle/daily-cycle.service';
import type { PmdTownRecords } from '../../../../../core/services/database/database.service';
import { ITEM_CONFIGS } from '../../../../../shared/types/dungeon-item-types';
import { SHOP_PRICING, dailyShopStock, foodRestockStock } from '../../../../../shared/config/shops/shop.config';
import type { FoodRestockRecord } from '../../../../../shared/lib/records/food-restock';

/**
 * The green counter's delivery after a dungeon clear (owner 2026-12-04;
 * 2026-12-06, dec7 review: 2 Apples, 2 Oran Berries and 1 Elixir a clear,
 * +25% for each further delivery that day): the day's roll stays as it was,
 * a ware on both shelves is one cell, and the rest of the delivery sits
 * after the roll. Driven through the REAL dialog on a save whose town
 * records outlive one opening.
 *
 * The counter has no daily Apple since 2026-12-09 (owner, food supply
 * audit), so the day is one whose ROLL lists Apples and not an Elixir: the
 * first such day of 2026-12, found from the shipped roll rather than pinned.
 */
describe('KecleonShopDialogComponent — the delivery after a clear', () => {
    const DAY = Array.from({ length: 31 }, (_, d) => `2026-12-${String(d + 1).padStart(2, '0')}`).find(day => {
        const keys = dailyShopStock(day, 0, 'items', 0).map(row => row.itemKey);
        return keys.includes('apple_red') && !keys.includes('elixir');
    })!;
    const dayStock = dailyShopStock(DAY, 0, 'items', 0);
    const dayApples = dayStock.find(row => row.itemKey === 'apple_red')?.qty ?? 0;
    const onShelf = new Set(dayStock.map(row => row.itemKey));
    const delivery = foodRestockStock();
    const offShelf = delivery.filter(row => !onShelf.has(row.itemKey));
    const record = (run: number): FoodRestockRecord => ({ restock: 1, run, sold: {}, told: false, day: DAY, ofDay: 1 });
    const RUN = 77;

    class CounterSave {
        money = 10_000;
        town = { id: 'main' } as PmdTownRecords;
        profileChanges = () => NEVER;
        getFavoriteItems = async () => new Set<string>();
        getProfile = async () => ({ money: this.money, rankPoints: 0 });
        getTownLook = async () => ({});
        getBag = async () => [];
        canAddToBag = async () => true;
        addToBag = async () => true;
        deliverToBag = async (itemId: string, qty: number) => {
            await (this.addToBag as (itemId: string, qty: number) => Promise<unknown>)(itemId, qty);
            return { toBag: qty, toStorage: 0, locked: 0 };
        };
        spendMoney = async (amount: number) => {
            if (amount > this.money) return false;
            this.money -= amount;
            return true;
        };
        getTownRecords = async () => ({ ...this.town });
        mutateTownRecords = async <T>(mutate: (current: PmdTownRecords) => TownRecordsMutation<T>): Promise<T> => {
            const { patch, result } = mutate({ ...this.town });
            this.town = { ...this.town, ...patch };
            return result;
        };
    }

    let save: CounterSave;
    let fixture: ReturnType<typeof TestBed.createComponent<KecleonShopDialogComponent>>;

    beforeEach(async () => {
        save = new CounterSave();
        await TestBed.configureTestingModule({
            imports: [KecleonShopDialogComponent],
            providers: [
                { provide: DialogRef, useValue: { close: vi.fn() } },
                { provide: DIALOG_DATA, useValue: { kind: 'items' } },
                {
                    provide: TranslateService,
                    useValue: {
                        instant: (key: string, params?: object) => (params ? `${key} ${JSON.stringify(params)}` : key),
                    },
                },
                { provide: SaveService, useValue: save },
                { provide: SyncService, useValue: { markDirty: vi.fn() } },
                { provide: ItemGrantService, useValue: { offerRoomFor: async () => false } },
                { provide: ProgressService, useValue: { clearedIds: () => new Set<string>() } },
                { provide: DailyCycleService, useValue: { resolve: async () => ({ dayKey: DAY }) } },
            ],
        }).compileComponents();
    });

    afterEach(() => fixture?.destroy());

    async function settle(): Promise<void> {
        for (let i = 0; i < 4; i++) {
            await new Promise(resolve => setTimeout(resolve, 0));
            fixture.detectChanges();
        }
    }

    async function open(): Promise<HTMLElement> {
        fixture?.destroy();
        fixture = TestBed.createComponent(KecleonShopDialogComponent);
        fixture.detectChanges();
        await settle();
        return fixture.nativeElement as HTMLElement;
    }

    const labels = (el: HTMLElement): string[] =>
        [...el.querySelectorAll<HTMLButtonElement>('.grid [role="gridcell"] button')].map(
            b => b.getAttribute('aria-label') ?? '',
        );
    const labelFor = (el: HTMLElement, itemKey: string): string | undefined =>
        labels(el).find(label => label.startsWith(`${ITEM_CONFIGS[itemKey]?.name ?? itemKey}, `));
    const notice = (el: HTMLElement): string => el.querySelector('.notice')?.textContent ?? '';

    function deliver(run: number, extra: Partial<FoodRestockRecord> = {}): void {
        save.town = { ...save.town, shopRefreshes: { dateUtc: '', counts: {}, food: { ...record(run), ...extra } } };
    }

    async function buy(el: HTMLElement, itemKey: string): Promise<void> {
        const name = ITEM_CONFIGS[itemKey]?.name ?? itemKey;
        const cell = [...el.querySelectorAll<HTMLButtonElement>('.grid [role="gridcell"] button')].find(b =>
            b.getAttribute('aria-label')!.startsWith(`${name}, `),
        )!;
        cell.click();
        fixture.detectChanges();
        await fixture.whenStable();
        el.querySelector<HTMLButtonElement>('.panel-actions button.action')!.click();
        await settle();
    }

    it('is the delivery the owner set, the Apple on the day shelf and the Elixir off it', () => {
        expect(DAY).toBeDefined();
        expect(dayApples).toBeGreaterThan(0);
        expect(delivery.map(row => [row.itemKey, row.qty])).toEqual([
            ['apple_red', 2],
            ['oran_berry', 2],
            ['elixir', 1],
        ]);
        expect(onShelf.has('apple_red')).toBe(true);
        expect(offShelf.some(row => row.itemKey === 'elixir')).toBe(true);
    });

    it('shows no delivery and says nothing of one before the first clear', async () => {
        const el = await open();
        expect(labels(el).length).toBe(dayStock.length);
        expect(labels(el).some(label => label.includes('story.shop.food.row'))).toBe(false);
        expect(labelFor(el, 'apple_red')).toContain(`"count":${dayApples}`);
        expect(notice(el)).not.toContain('story.shop.food');
    });

    it("puts the delivery on the shelf, one cell a ware, says so in each cell, and announces it once", async () => {
        deliver(RUN);
        let el = await open();
        expect(labels(el).length).toBe(dayStock.length + offShelf.length);
        for (const row of delivery) {
            const label = labelFor(el, row.itemKey)!;
            const day = dayStock.find(d => d.itemKey === row.itemKey)?.qty ?? 0;
            expect(label, row.itemKey).toContain('story.shop.food.row');
            expect(label, row.itemKey).toContain(`"count":${day + row.qty}`);
            expect(label, row.itemKey).not.toContain('story.shop.food.markup');
        }
        for (const row of dayStock) {
            if (delivery.some(d => d.itemKey === row.itemKey)) continue;
            expect(labelFor(el, row.itemKey)).not.toContain('story.shop.food.row');
        }
        expect(notice(el)).toContain('story.shop.food.delivered');
        expect(notice(el)).not.toContain('deliveredMarkup');
        expect(save.town.shopRefreshes!.food!.told).toBe(true);

        el = await open();
        expect(notice(el)).not.toContain('story.shop.food');
    });

    it('books a ware only the delivery has in the delivery ledger, not the day ledger, and it stays sold', async () => {
        deliver(RUN, { told: true });
        let el = await open();
        const ware = offShelf[0];
        await buy(el, ware.itemKey);

        expect(save.money).toBe(10_000 - ware.buyPrice);
        expect(save.town.shopRefreshes!.food!.sold).toEqual({ [ware.itemKey]: 1 });
        expect(save.town.shopSales).toBeUndefined();

        el = await open();
        const left = ware.qty - 1;
        expect(labelFor(el, ware.itemKey)).toContain(`"count":${left}`);
        if (left === 0) expect(labelFor(el, ware.itemKey)).toContain('story.shop.grid.soldOut');
    });

    it("sells the day's Apples first at the day's price, then the delivery's at its own", async () => {
        // The second delivery today: 25% over list.
        deliver(RUN, { told: true, ofDay: 2 });
        const el = await open();
        const list = dayStock.find(row => row.itemKey === 'apple_red')!.buyPrice;
        const dearer = foodRestockStock(1.25).find(row => row.itemKey === 'apple_red')!.buyPrice;
        expect(dearer).toBeGreaterThan(list);
        expect(labelFor(el, 'apple_red')).not.toContain('story.shop.food.markup');

        for (let i = 0; i < dayApples; i++) await buy(el, 'apple_red');
        expect(save.money).toBe(10_000 - list * dayApples);
        expect(save.town.shopRefreshes!.food!.sold).toEqual({});
        expect(labelFor(el, 'apple_red')).toContain('story.shop.food.markup');

        await buy(el, 'apple_red');
        expect(save.money).toBe(10_000 - list * dayApples - dearer);
        expect(save.town.shopRefreshes!.food!.sold).toEqual({ apple_red: 1 });
    });

    it("prices a further delivery that day 25% up, says why, and is back at list price the next day", async () => {
        deliver(RUN, { ofDay: 3 });
        let el = await open();
        const elixir = SHOP_PRICING['elixir'].buyPrice;
        expect(labelFor(el, 'elixir')).toContain(`${Math.round(elixir * 1.5)}`);
        expect(labelFor(el, 'elixir')).toContain('story.shop.food.markup');
        expect(notice(el)).toContain('story.shop.food.deliveredMarkup');
        expect(notice(el)).toContain('"percent":50');

        deliver(RUN, { ofDay: 3, day: '2026-11-30', told: true });
        el = await open();
        expect(labelFor(el, 'elixir')).toContain(`"price":${elixir}`);
        expect(labelFor(el, 'elixir')).not.toContain('story.shop.food.markup');
    });

    it('keeps the delivery through a paid refresh of the day roll', async () => {
        deliver(RUN, { told: true });
        const el = await open();
        el.querySelector<HTMLButtonElement>('.refresh')!.click();
        await settle();
        expect(save.town.shopRefreshes!.counts.items).toBe(1);
        expect(save.town.shopRefreshes!.food).toEqual({ ...record(RUN), told: true });
        for (const row of delivery) {
            expect(labelFor(el, row.itemKey), row.itemKey).toContain('story.shop.food.row');
        }
    });
});
