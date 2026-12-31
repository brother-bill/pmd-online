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
import { SHOP_PRICING } from '../../../../../shared/config/shops/shop.config';
import { buybackPrice } from '../../../../../shared/lib/records/shop-buyback';

/**
 * Buying back what you sold by mistake (ticket #5802; owner, dec7 review
 * 2026-12-06: the last 5 sold, until the next daily restock, at 2x what
 * Kecleon paid, on a 'Buy back' tab), through the REAL dialog on a save whose bag, wallet and town
 * records outlive one opening.
 */
describe('KecleonShopDialogComponent — Buy back', () => {
    const DAY = '2026-12-07';
    const ITEM = 'oran_berry';
    const SELL = SHOP_PRICING[ITEM]!.sellPrice;
    const BACK = buybackPrice(SELL);

    class CounterSave {
        money = 1_000;
        bag = [{ itemId: ITEM, qty: 7, stickyQty: 0 }];
        town = { id: 'main' } as PmdTownRecords;
        roomInBag = true;
        profileChanges = () => NEVER;
        getFavoriteItems = async () => new Set<string>();
        getProfile = async () => ({ money: this.money, rankPoints: 0 });
        getTownLook = async () => ({});
        getBag = async () => this.bag.filter(row => row.qty > 0).map(row => ({ ...row }));
        canAddToBag = async () => this.roomInBag;
        addToBag = async (itemId: string, qty: number) => {
            const row = this.bag.find(r => r.itemId === itemId);
            if (row) row.qty += qty;
            else this.bag.push({ itemId, qty, stickyQty: 0 });
            return true;
        };
        deliverToBag = async (itemId: string, qty: number) => {
            await (this.addToBag as (itemId: string, qty: number) => Promise<unknown>)(itemId, qty);
            return { toBag: qty, toStorage: 0, locked: 0 };
        };
        removeFromBag = async (itemId: string, qty: number) => {
            const row = this.bag.find(r => r.itemId === itemId);
            if (!row || row.qty < qty) return false;
            row.qty -= qty;
            return true;
        };
        earnMoney = async (amount: number) => {
            this.money += amount;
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
    let day: string;
    let fixture: ReturnType<typeof TestBed.createComponent<KecleonShopDialogComponent>>;

    function configure(kind: 'items' | 'tms' = 'items'): Promise<void> {
        return TestBed.configureTestingModule({
            imports: [KecleonShopDialogComponent],
            providers: [
                { provide: DialogRef, useValue: { close: vi.fn() } },
                { provide: DIALOG_DATA, useValue: { kind } },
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
                { provide: DailyCycleService, useValue: { resolve: async () => ({ dayKey: day }) } },
            ],
        }).compileComponents();
    }

    beforeEach(() => {
        save = new CounterSave();
        day = DAY;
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

    function clickTab(el: HTMLElement, name: string): void {
        [...el.querySelectorAll<HTMLButtonElement>('.tab')].find(b => b.textContent!.trim() === name)!.click();
        fixture.detectChanges();
    }

    const cellButtons = (el: HTMLElement): HTMLButtonElement[] => [
        ...el.querySelectorAll<HTMLButtonElement>('.grid [role="gridcell"] button'),
    ];
    const notice = (el: HTMLElement): string => el.querySelector('.notice')?.textContent ?? '';

    /** Press the first cell, then the panel's button. */
    async function pressFirst(el: HTMLElement): Promise<void> {
        cellButtons(el)[0].click();
        fixture.detectChanges();
        await fixture.whenStable();
        el.querySelector<HTMLButtonElement>('.panel-actions button.action')!.click();
        await settle();
    }

    it('has a Buy back tab after Sell, which says what it is for while nothing was sold', async () => {
        await configure();
        const el = await open();
        const tabs = [...el.querySelectorAll('.tab')].map(b => b.textContent!.trim());
        expect(tabs).toEqual(['story.shop.tab.buy', 'story.shop.tab.sell', 'story.shop.tab.buyback']);
        clickTab(el, 'story.shop.tab.buyback');
        expect(el.querySelector('.grid')!.getAttribute('aria-label')).toBe('story.shop.list.buyback');
        expect(el.querySelector('.cell.empty')!.textContent).toContain('story.shop.buyback.empty');
    });

    it('offers a sold copy back for twice what it fetched, and buying it back returns it to the bag', async () => {
        await configure();
        const el = await open();
        clickTab(el, 'story.shop.tab.sell');
        await pressFirst(el);
        expect(save.money).toBe(1_000 + SELL);
        expect(save.bag[0].qty).toBe(6);

        clickTab(el, 'story.shop.tab.buyback');
        expect(BACK).toBe(SELL * 2);
        const [cell] = cellButtons(el);
        expect(cellButtons(el)).toHaveLength(1);
        expect(cell.getAttribute('aria-label')).toContain(`story.shop.grid.price {"price":${BACK}}`);
        expect(cell.getAttribute('aria-label')).toContain('story.shop.grid.buyback_qty {"count":1}');

        await pressFirst(el);
        expect(save.money).toBe(1_000 + SELL - BACK);
        expect(save.bag[0].qty).toBe(7);
        expect(notice(el)).toContain('story.shop.notice.bought_back');
        expect(el.querySelector('.cell.empty')!.textContent).toContain('story.shop.buyback.empty');
    });

    it('keeps the last five sold across a reopen, and forgets them at the next restock', async () => {
        await configure();
        let el = await open();
        clickTab(el, 'story.shop.tab.sell');
        for (let n = 0; n < 6; n++) await pressFirst(el);
        expect(save.bag[0].qty).toBe(1);

        el = await open();
        clickTab(el, 'story.shop.tab.buyback');
        expect(cellButtons(el)[0].getAttribute('aria-label')).toContain('story.shop.grid.buyback_qty {"count":5}');

        day = '2026-12-08';
        el = await open();
        clickTab(el, 'story.shop.tab.buyback');
        expect(cellButtons(el)).toHaveLength(0);
        expect(el.querySelector('.cell.empty')!.textContent).toContain('story.shop.buyback.empty');
    });

    it("refuses in the keeper's words when short of Poké, and takes nothing", async () => {
        await configure();
        const el = await open();
        clickTab(el, 'story.shop.tab.sell');
        await pressFirst(el);
        save.money = BACK - 1;
        const reopened = await open();
        clickTab(reopened, 'story.shop.tab.buyback');
        expect(cellButtons(reopened)[0].getAttribute('aria-label')).toContain('story.shop.grid.cantAfford');
        await pressFirst(reopened);
        expect(notice(reopened)).toContain('story.shop.refresh.short');
        expect(save.money).toBe(BACK - 1);
        expect(save.bag[0].qty).toBe(6);
        expect(cellButtons(el)).toHaveLength(1);
    });

    it('says the bag is full and charges nothing when no room is made', async () => {
        await configure();
        const el = await open();
        clickTab(el, 'story.shop.tab.sell');
        await pressFirst(el);
        save.roomInBag = false;
        const before = save.money;
        clickTab(el, 'story.shop.tab.buyback');
        await pressFirst(el);
        expect(notice(el)).toContain('story.shop.bagFull');
        expect(save.money).toBe(before);
        expect(cellButtons(el)).toHaveLength(1);
    });

    it("lists only this counter's sales: the TM brother does not offer back the green one's", async () => {
        await configure('tms');
        save.town = {
            ...save.town,
            shopRefreshes: {
                dateUtc: '',
                counts: {},
                buyback: { dateUtc: DAY, sold: { items: [{ itemId: ITEM, paid: SELL }] } },
            },
        };
        const el = await open();
        clickTab(el, 'story.shop.tab.buyback');
        expect(cellButtons(el)).toHaveLength(0);
    });
});
