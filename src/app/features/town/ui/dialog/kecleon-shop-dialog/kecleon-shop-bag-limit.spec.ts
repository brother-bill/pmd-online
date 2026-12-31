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
 * Paying for a copy past a full stack in town (doc 104 §7): it opens another
 * stack while a slot is free, and with none it is a full bag's offer to make
 * room, over the real save service.
 */
const SEED = 'reviver_seed';
const LIMIT = bagLimitFor(SEED)!;
const BOX = 'deluxe_box';
const TIER1 = rankForRp(0);
/** Bands in every slot but `free`. */
const bands = (free: number) => ({ itemId: 'power_band', qty: TIER1.bagSlots - free });
const ROCK = 'gravelerock';
const ROCKS = bagLimitFor(ROCK)!;

interface Counter {
    buy(entry: { itemKey: string; buyPrice: number; qty: number; bundle?: number }): Promise<void>;
    buyBack(row: { itemId: string; qty: number; price: number; prices: number[] }): Promise<void>;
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
    const held = async (itemId: string) => {
        const stored = (await save.getStorage()).find(row => row.itemId === itemId);
        return {
            bag: (await save.getBag()).find(row => row.itemId === itemId)?.qty ?? 0,
            storage: stored?.qty ?? 0,
            locked: stored?.lockedQty ?? 0,
        };
    };
    return {
        held,
        offerRoomFor,
        shop: () => TestBed.createComponent(KecleonShopDialogComponent).componentInstance as unknown as Counter,
        appraisal: () => TestBed.createComponent(AppraisalDialogComponent).componentInstance,
        money: async () => (await save.getProfile()).money,
        seeds: () => held(SEED),
    };
}
const FULL_STORAGE = [{ itemId: 'tm_dig', qty: TIER1.storageCap }];

describe('the Kecleon counter and a full stack', () => {
    describe('limits on', () => {
        useBagLimits(true);

        it('opens another stack while a slot is free', async () => {
            const s = setup([{ itemId: SEED, qty: LIMIT }, bands(2)]);
            const shop = s.shop();
            await shop.buy({ itemKey: SEED, buyPrice: 100, qty: 1, bundle: 5 });
            expect(await s.seeds()).toEqual({ bag: LIMIT + 5, storage: 0, locked: 0 });
            expect(shop.notice()).toBe('Bought Reviver Seed ×5!');
            await shop.buyBack({ itemId: SEED, qty: 1, price: 50, prices: [50] });
            expect(await s.seeds()).toEqual({ bag: LIMIT + 6, storage: 0, locked: 0 });
            expect(await s.money()).toBe(850);
            expect(s.offerRoomFor).not.toHaveBeenCalled();
        });

        it('with no slot for all of it, asks for room and charges nothing', async () => {
            const s = setup([{ itemId: SEED, qty: LIMIT - 1 }, bands(1)]);
            await s.shop().buy({ itemKey: SEED, buyPrice: 100, qty: 1, bundle: 5 });
            await s.shop().buyBack({ itemId: 'oran_berry', qty: 1, price: 50, prices: [50] });
            expect(s.offerRoomFor).toHaveBeenCalledTimes(2);
            expect(await s.seeds()).toEqual({ bag: LIMIT - 1, storage: 0, locked: 0 });
            expect(await s.money()).toBe(1_000);
        });

        it.each([{ storage: 'free', stored: [], locked: '' }, { storage: 'full', stored: FULL_STORAGE, locked: ' LOCKED' }])(
            'a handful of rocks bigger than the last stack has room for: the rest goes to storage, $storage, and the counter says so',
            async ({ stored, locked }) => {
                const s = setup([{ itemId: ROCK, qty: ROCKS - 1 }, bands(1)], stored);
                const shop = s.shop();
                await shop.buy({ itemKey: ROCK, buyPrice: 100, qty: 1 });
                const [, bought] = /×(\d+)!/.exec(shop.notice())!;
                const sent = Number(bought) - 1;
                expect(sent).toBeGreaterThan(0);
                expect(shop.notice()).toBe(`Bought Gravelerock ×${bought}! Your bag is full, so ${sent} went to storage.${locked && ` ${sent} locked: storage is full.`}`);
                expect(await s.held(ROCK)).toEqual({ bag: ROCKS, storage: locked ? 0 : sent, locked: locked ? sent : 0 });
            },
        );

        it('the Sell tab says how many go to a stack, and the Buy tab, which counts the stock, does not', () => {
            const shop = setup([]).shop();
            const pile = (qty: number) => ({ key: SEED, price: 100, qty, showQty: true, stickyQty: 0 });
            shop.tab.set('sell');
            expect(shop.cellDetail(pile(3))).toContain('10 a stack');
            shop.tab.set('buy');
            expect(shop.cellDetail(pile(3))).not.toContain('a stack');
        });

        it('an appraised prize opens another stack', async () => {
            const s = setup([{ itemId: SEED, qty: LIMIT }, { itemId: BOX, qty: 1 }]);
            const xatu = s.appraisal() as unknown as { draw: () => Promise<string>; open(row: object): Promise<void> };
            xatu.draw = async () => SEED;
            await xatu.open({ itemId: BOX, qty: 1, foe: null });
            expect(await s.seeds()).toEqual({ bag: LIMIT + 1, storage: 0, locked: 0 });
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
