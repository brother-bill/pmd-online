import { TestBed } from '@angular/core/testing';
import { DIALOG_DATA, DialogRef } from '@angular/cdk/dialog';
import { TranslateService } from '@ngx-translate/core';
import { TranslationService } from '@singularity/ngx-utils';
import { DatabaseService } from '../../../../../core/services/database/database.service';
import { fakeDatabaseService } from '../../../../../core/services/database/database.testing';
import { DailyCycleService } from '../../../../../core/services/daily-cycle/daily-cycle.service';
import { ItemGrantService } from '../../../../../core/services/grant/item-grant.service';
import { ProgressService } from '../../../../../core/services/progress/progress.service';
import { SaveService } from '../../../../../core/services/save/save.service';
import { SyncService } from '../../../../../core/services/sync/sync.service';
import { bagLimitFor } from '../../../../../shared/config/bag-limits.config';
import { rankForRp } from '../../../../../shared/lib/rank/rank-engine';
import { enInstant } from '../../../../../../testing/en-pack';
import { useBagLimits } from '../../../../../../testing/bag-limits-switch';
import { AppraisalDialogComponent } from '../appraisal-dialog/appraisal-dialog.component';
import { KecleonShopDialogComponent } from './kecleon-shop-dialog.component';

/**
 * Paying for, or being handed, a copy past the item's bag limit in town (doc
 * 104 §7): it goes to storage, over the real save service.
 */
const SEED = 'reviver_seed';
const LIMIT = bagLimitFor(SEED)!;
const BOX = 'deluxe_box';
const TIER1 = rankForRp(0);

interface Counter {
    buy(entry: { itemKey: string; buyPrice: number; qty: number; bundle?: number }): Promise<void>;
    buyBack(row: { itemId: string; price: number }): Promise<void>;
    notice(): string;
    cellDetail(row: { key: string; price: number; qty: number; showQty: boolean; stickyQty: number }): string;
    tab: { set(tab: string): void };
}

function setup(bag: { itemId: string; qty: number }[], storage: { itemId: string; qty: number }[] = []) {
    const fake = fakeDatabaseService({
        profile: [{ id: 'main', rankPoints: 0, money: 1_000, storyFlags: {}, updatedAt: '' }],
        bag,
        storage,
    });
    const instant = enInstant;
    const offerRoomFor = vi.fn(async () => false);
    TestBed.configureTestingModule({
        providers: [
            { provide: DatabaseService, useValue: fake.service },
            { provide: DialogRef, useValue: { close: vi.fn() } },
            { provide: DIALOG_DATA, useValue: { kind: 'items' } },
            { provide: TranslateService, useValue: { instant } },
            { provide: TranslationService, useValue: { instant } },
            { provide: SyncService, useValue: { markDirty: vi.fn() } },
            { provide: ItemGrantService, useValue: { offerRoomFor } },
            { provide: ProgressService, useValue: { clearedIds: () => new Set<string>() } },
            { provide: DailyCycleService, useValue: { resolve: async () => ({ dayKey: '2026-12-25' }) } },
        ],
    });
    const save = TestBed.inject(SaveService);
    return {
        offerRoomFor,
        shop: () => TestBed.createComponent(KecleonShopDialogComponent).componentInstance as unknown as Counter,
        appraisal: () => TestBed.createComponent(AppraisalDialogComponent).componentInstance,
        money: async () => (await save.getProfile()).money,
        seeds: async () => {
            const stored = (await save.getStorage()).find(row => row.itemId === SEED);
            return {
                bag: (await save.getBag()).find(row => row.itemId === SEED)?.qty ?? 0,
                storage: stored?.qty ?? 0,
                locked: stored?.lockedQty ?? 0,
            };
        },
    };
}
const FULL_STORAGE = [{ itemId: 'tm_dig', qty: TIER1.storageCap }];

describe('the Kecleon counter at an item\'s bag limit', () => {
    describe('limits on', () => {
        useBagLimits(true);

        it.each([
            { name: 'under it', held: 3, bundle: 2, seeds: { bag: 5, storage: 0, locked: 0 }, said: 'Bought Reviver Seed ×2!' },
            { name: 'crossing it', held: LIMIT - 1, bundle: 5, seeds: { bag: LIMIT, storage: 4, locked: 0 }, said: 'Bought Reviver Seed ×5! Your bag holds 10 at most, so 4 went to storage.' },
            { name: 'at it', held: LIMIT, bundle: 5, seeds: { bag: LIMIT, storage: 5, locked: 0 }, said: 'Bought Reviver Seed ×5! Your bag holds 10 at most, so 5 went to storage.' },
        ])('a purchase $name', async ({ held, bundle, seeds, said }) => {
            const s = setup([{ itemId: SEED, qty: held }]);
            const shop = s.shop();
            await shop.buy({ itemKey: SEED, buyPrice: 100, qty: 1, bundle });
            expect(await s.seeds()).toEqual(seeds);
            expect(shop.notice()).toBe(said);
            expect(await s.money()).toBe(900);
            expect(s.offerRoomFor).not.toHaveBeenCalled();
        });

        it('a purchase and a buyback go to the locked bin when storage is full too', async () => {
            const s = setup([{ itemId: SEED, qty: LIMIT }], FULL_STORAGE);
            const shop = s.shop();
            await shop.buy({ itemKey: SEED, buyPrice: 100, qty: 1 });
            const gone = 'Your bag holds 10 at most, so 1 went to storage. 1 locked: storage is full.';
            expect(shop.notice()).toBe(`Bought Reviver Seed! ${gone}`);
            await shop.buyBack({ itemId: SEED, price: 50 });
            expect(shop.notice()).toContain(`is yours again, for 50 Poké.” ${gone}`);
            expect(await s.seeds()).toEqual({ bag: LIMIT, storage: 0, locked: 2 });
            expect(await s.money()).toBe(850);
        });

        it('the Sell tab names a pile\'s limit, and the Buy tab, which counts the stock, does not', () => {
            const shop = setup([]).shop();
            const pile = (qty: number) => ({ key: SEED, price: 100, qty, showQty: true, stickyQty: 0 });
            shop.tab.set('sell');
            expect(shop.cellDetail(pile(3))).toContain('10 at most');
            expect(shop.cellDetail(pile(LIMIT + 1))).toContain('Over the limit of 10');
            shop.tab.set('buy');
            expect(shop.cellDetail(pile(3))).not.toContain('at most');
        });

        it('a bag with no slot for a new item still asks for room, and charges nothing', async () => {
            const s = setup([{ itemId: 'power_band', qty: TIER1.bagSlots }]);
            await s.shop().buy({ itemKey: SEED, buyPrice: 100, qty: 1 });
            expect(s.offerRoomFor).toHaveBeenCalledOnce();
            expect(await s.money()).toBe(1_000);
        });

        it('an appraised prize past the limit is stored, not refused', async () => {
            const s = setup([{ itemId: SEED, qty: LIMIT }, { itemId: BOX, qty: 1 }]);
            const xatu = s.appraisal() as unknown as { draw: () => Promise<string>; open(row: object): Promise<void> };
            xatu.draw = async () => SEED;
            await xatu.open({ itemId: BOX, qty: 1, foe: null });
            expect(await s.seeds()).toEqual({ bag: LIMIT, storage: 1, locked: 0 });
        });
    });

    describe('limits off', () => {
        useBagLimits(false);

        it('it all goes in the bag, as before', async () => {
            const s = setup([{ itemId: SEED, qty: LIMIT }]);
            const shop = s.shop();
            await shop.buy({ itemKey: SEED, buyPrice: 100, qty: 1, bundle: 5 });
            expect(await s.seeds()).toEqual({ bag: LIMIT + 5, storage: 0, locked: 0 });
            expect(shop.notice()).toBe('Bought Reviver Seed ×5!');
        });
    });
});
