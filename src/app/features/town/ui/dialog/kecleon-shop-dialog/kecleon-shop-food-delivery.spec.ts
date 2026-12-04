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
import { dailyShopStock, foodRestockStock } from '../../../../../shared/config/shops/shop.config';
import { foodRestockSeed, type FoodRestockRecord } from '../../../../../shared/lib/records/food-restock';

/**
 * The green counter's food delivery after a dungeon clear (owner
 * 2026-12-04): the day's roll stays as it was, and the delivery's wares sit
 * after it. Driven through the REAL dialog on a save whose town records
 * outlive one opening.
 */
describe('KecleonShopDialogComponent — the food delivery after a clear', () => {
    const DAY = '2026-12-04';
    const dayStock = dailyShopStock(DAY, 0, 'items', 0);
    const onShelf = new Set(dayStock.map(row => row.itemKey));
    const record = (run: number): FoodRestockRecord => ({ restock: 1, run, sold: {}, told: false });

    /** A clear whose delivery brought something, none of it on the day's shelf. Searched for, so a roll change cannot make the test vacuous. */
    const FULL = (() => {
        for (let run = 1; run < 5000; run++) {
            const delivery = foodRestockStock(foodRestockSeed(record(run)));
            if (delivery.length >= 2 && delivery.every(row => !onShelf.has(row.itemKey))) return { run, delivery };
        }
        throw new Error('no delivery of two wares off the day shelf in 5000 runs');
    })();
    /** A clear whose delivery brought nothing: the bad hit. */
    const EMPTY_RUN = (() => {
        for (let run = 1; run < 5000; run++) {
            if (foodRestockStock(foodRestockSeed(record(run))).length === 0) return run;
        }
        throw new Error('no empty delivery in 5000 runs');
    })();

    class CounterSave {
        money = 10_000;
        town = { id: 'main' } as PmdTownRecords;
        profileChanges = () => NEVER;
        getProfile = async () => ({ money: this.money, rankPoints: 0 });
        getLeader = async () => null;
        getBag = async () => [];
        canAddToBag = async () => true;
        addToBag = async () => true;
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

    it('shows no delivery and says nothing of one before the first clear', async () => {
        const el = await open();
        expect(labels(el).length).toBe(dayStock.length);
        expect(labels(el).some(label => label.includes('story.shop.food.row'))).toBe(false);
        expect(notice(el)).not.toContain('story.shop.food');
    });

    it("puts the delivery after the day's roll, says so in each cell, and announces it once", async () => {
        deliver(FULL.run);
        let el = await open();
        expect(labels(el).length).toBe(dayStock.length + FULL.delivery.length);
        for (const row of FULL.delivery) {
            const label = labelFor(el, row.itemKey)!;
            expect(label, row.itemKey).toContain('story.shop.food.row');
            expect(label).toContain('"count":1');
        }
        for (const row of dayStock) expect(labelFor(el, row.itemKey)).not.toContain('story.shop.food.row');
        expect(notice(el)).toContain('story.shop.food.delivered');
        expect(save.town.shopRefreshes!.food!.told).toBe(true);

        el = await open();
        expect(notice(el)).not.toContain('story.shop.food');
    });

    it('books a bought ware in the delivery ledger, not the day ledger, and it stays sold', async () => {
        deliver(FULL.run, { told: true });
        let el = await open();
        const ware = FULL.delivery[0];
        const cell = [...el.querySelectorAll<HTMLButtonElement>('.grid [role="gridcell"] button')].find(b =>
            b.getAttribute('aria-label')!.startsWith(`${ware.name}, `),
        )!;
        cell.click();
        fixture.detectChanges();
        await fixture.whenStable();
        el.querySelector<HTMLButtonElement>('.panel-actions button')!.click();
        await settle();

        expect(save.money).toBe(10_000 - ware.buyPrice);
        expect(save.town.shopRefreshes!.food!.sold).toEqual({ [ware.itemKey]: 1 });
        expect(save.town.shopSales).toBeUndefined();

        el = await open();
        expect(labelFor(el, ware.itemKey)).toContain('"count":0');
        expect(labelFor(el, ware.itemKey)).toContain('story.shop.grid.soldOut');
    });

    it('says so when the delivery brought nothing (the bad hit)', async () => {
        deliver(EMPTY_RUN);
        const el = await open();
        expect(labels(el).length).toBe(dayStock.length);
        expect(notice(el)).toContain('story.shop.food.empty');
    });

    it('keeps the delivery through a paid refresh of the day roll', async () => {
        deliver(FULL.run, { told: true });
        const el = await open();
        el.querySelector<HTMLButtonElement>('.refresh')!.click();
        await settle();
        expect(save.town.shopRefreshes!.counts.items).toBe(1);
        expect(save.town.shopRefreshes!.food).toEqual({ ...record(FULL.run), told: true });
        const refreshed = new Set(dailyShopStock(DAY, 0, 'items', 1).map(row => row.itemKey));
        for (const row of FULL.delivery) {
            if (refreshed.has(row.itemKey)) continue;
            expect(labelFor(el, row.itemKey), row.itemKey).toContain('story.shop.food.row');
        }
    });
});
