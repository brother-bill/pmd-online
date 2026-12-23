import { TestBed } from '@angular/core/testing';
import { of } from 'rxjs';
import { TranslationService } from '@singularity/ngx-utils';
import { DatabaseService, type PmdPendingGrant } from '../../../../core/services/database/database.service';
import { fakeDatabaseService } from '../../../../core/services/database/database.testing';
import { DialogService } from '../../../../core/services/dialog/dialog.service';
import { CrashReportService } from '../../../../core/services/crash-report/crash-report.service';
import { ItemGrantService } from '../../../../core/services/grant/item-grant.service';
import { PendingGrantStore } from '../../../../core/services/grant/pending-grant.store';
import { SwapShopService } from './swap-shop.service';
import { offeredSwaps } from '../../lib/swap-shop/swap-shop';

/**
 * Doc 88 §5, §8 EX-2: a swap refuses without writing, spends exactly its
 * inputs from the bag and storage in one write, and owes its item BEFORE the
 * inputs leave, the crafting bench's guarantee (`crafting.service.spec.ts`).
 * A "reload" is a fresh set of services over the same collections.
 */

type Row = Record<string, unknown>;

function setup(seed: { bag?: Row[]; storage?: Row[] } = {}) {
    const fake = fakeDatabaseService({
        profile: [{ id: 'main', rankPoints: 0, money: 0, storyFlags: {}, updatedAt: '' }],
        bag: seed.bag ?? [],
        storage: seed.storage ?? [],
        townRecords: [{ id: 'main' }],
    });
    const reported: { where: string; error: unknown }[] = [];
    const build = () => {
        TestBed.resetTestingModule();
        TestBed.configureTestingModule({
            providers: [
                { provide: DatabaseService, useValue: fake.service },
                { provide: TranslationService, useValue: { instant: (key: string) => key } },
                { provide: DialogService, useValue: { open: () => ({ closed: of(undefined) }) } },
                {
                    provide: CrashReportService,
                    useValue: {
                        reportRejection: (where: string) => (error: unknown) => reported.push({ where, error }),
                    },
                },
            ],
        });
        return {
            shop: TestBed.inject(SwapShopService),
            grants: TestBed.inject(ItemGrantService),
            ledger: TestBed.inject(PendingGrantStore),
        };
    };
    return { ...build(), collections: fake.collections, reported, reload: build };
}

type Collections = ReturnType<typeof setup>['collections'];

const bagOf = (c: Collections) => c.pmdBag.rows as { itemId: string; qty: number }[];
const storageOf = (c: Collections) => c.pmdStorage.rows as { itemId: string; qty: number; lockedQty?: number }[];
const ledgerOf = (c: Collections) => c.pmdPendingGrants.rows as unknown as PmdPendingGrant[];
const qtyIn = (rows: { itemId: string; qty: number }[], itemId: string) =>
    rows.find(r => r.itemId === itemId)?.qty ?? 0;
const snapshot = (c: Collections) => JSON.stringify([c.pmdBag.rows, c.pmdStorage.rows, c.pmdPendingGrants.rows]);

/** Scizor Wing + Scizor Card → Steel Charm (doc 88 §2.2, the request's Scizor family). */
const CHARM_INPUTS = [
    { itemId: 'scizor_wing', qty: 1 },
    { itemId: 'scizor_card', qty: 1 },
];

/** An any-five item this build offers today. */
const ANY_FIVE = offeredSwaps().find(r => r.kind === 'any')!.outputId;

afterEach(() => TestBed.resetTestingModule());

describe('SwapShopService — refusals write nothing', () => {
    it('refuses an item no offered swap gives (no such item, or a row-less output)', async () => {
        const h = setup({ bag: [{ itemId: 'eevee_tail', qty: 1 }], storage: [{ itemId: 'eevee_card', qty: 1 }] });
        const before = snapshot(h.collections);
        expect(await h.shop.swap('no_such_item')).toEqual({ ok: false, reason: 'unknown' });
        // Evolve Charm has no registry row: the source gives no number for its effect (doc 88 §11.2).
        expect(await h.shop.swap('evolve_charm')).toEqual({ ok: false, reason: 'unknown' });
        expect(snapshot(h.collections)).toBe(before);
    });

    it('refuses a missing input and names it', async () => {
        const h = setup({ bag: [{ itemId: 'scizor_wing', qty: 1 }] });
        const before = snapshot(h.collections);
        expect(await h.shop.swap('steel_charm')).toMatchObject({ ok: false, reason: 'short', missing: ['scizor_card'] });
        expect(snapshot(h.collections)).toBe(before);
    });

    it('refuses an any-five swap paid with four items, or with an ordinary item', async () => {
        const h = setup({ bag: [{ itemId: 'scizor_wing', qty: 5 }, { itemId: 'oran_berry', qty: 1 }] });
        const before = snapshot(h.collections);
        expect(await h.shop.swap(ANY_FIVE, { picks: Array(4).fill('scizor_wing') })).toMatchObject({
            ok: false,
            reason: 'picks',
        });
        expect(
            await h.shop.swap(ANY_FIVE, { picks: [...Array(4).fill('scizor_wing'), 'oran_berry'] }),
        ).toMatchObject({ ok: false, reason: 'picks', missing: ['oran_berry'] });
        expect(snapshot(h.collections)).toBe(before);
    });
});

describe('SwapShopService — spend and deliver', () => {
    it('spends the named inputs from the bag and storage and hands the item over under a swap: id', async () => {
        const h = setup({ bag: [{ itemId: 'scizor_wing', qty: 1 }], storage: [{ itemId: 'scizor_card', qty: 2 }] });
        expect(await h.shop.swap('steel_charm', { interactive: true })).toMatchObject({ ok: true, delivery: 'bag' });
        expect(qtyIn(bagOf(h.collections), 'scizor_wing')).toBe(0);
        expect(qtyIn(storageOf(h.collections), 'scizor_card')).toBe(1);
        expect(qtyIn(bagOf(h.collections), 'steel_charm')).toBe(1);
        const [row] = ledgerOf(h.collections);
        expect(row.id).toMatch(/^swap:steel_charm:[0-9a-f-]{36}$/);
        expect(row).toMatchObject({ itemId: 'steel_charm', qty: 1, source: 'swap', status: 'settled', outcome: 'bag' });
    });

    it('spends exactly the five copies picked for an any-five swap, and nothing else', async () => {
        const h = setup({
            bag: [
                { itemId: 'scizor_wing', qty: 3 },
                { itemId: 'oran_berry', qty: 2 },
            ],
            storage: [{ itemId: 'red_armlet', qty: 1 }, { itemId: 'scizor_card', qty: 2 }],
        });
        const picks = ['scizor_wing', 'scizor_wing', 'red_armlet', 'scizor_card', 'scizor_card'];
        expect(await h.shop.swap(ANY_FIVE, { picks })).toMatchObject({ ok: true });
        expect(qtyIn(bagOf(h.collections), 'scizor_wing')).toBe(1);
        expect(qtyIn(bagOf(h.collections), 'oran_berry')).toBe(2);
        expect(qtyIn(storageOf(h.collections), 'red_armlet')).toBe(0);
        expect(qtyIn(storageOf(h.collections), 'scizor_card')).toBe(0);
        expect(qtyIn(bagOf(h.collections), ANY_FIVE) + qtyIn(storageOf(h.collections), ANY_FIVE)).toBe(1);
    });

    it('lets only one of two racing swaps spend inputs that cover one', async () => {
        const h = setup({ bag: CHARM_INPUTS });
        const [a, b] = await Promise.all([h.shop.swap('steel_charm'), h.shop.swap('steel_charm')]);
        expect([a.ok, b.ok].sort()).toEqual([false, true]);
        expect([a, b].find(r => !r.ok)).toMatchObject({ reason: 'short' });
        expect(qtyIn(bagOf(h.collections), 'steel_charm')).toBe(1);
        expect(ledgerOf(h.collections)).toHaveLength(1);
    });
});

describe('SwapShopService — a crash never loses the item', () => {
    it('a delivery that fails after the spend leaves the item owed, reported, and handed over after a reload', async () => {
        const h = setup({ bag: CHARM_INPUTS });
        vi.spyOn(h.grants, 'grant').mockRejectedValue(new Error('IndexedDB went away'));

        expect(await h.shop.swap('steel_charm')).toMatchObject({ ok: true, delivery: 'owed' });
        expect(h.reported).toEqual([{ where: 'swap-shop', error: expect.any(Error) }]);
        expect(qtyIn(bagOf(h.collections), 'scizor_wing')).toBe(0);
        expect(ledgerOf(h.collections)[0]).toMatchObject({ itemId: 'steel_charm', status: 'queued', source: 'swap' });

        expect(await h.reload().grants.drain()).toMatchObject([{ itemId: 'steel_charm' }]);
        expect(qtyIn(bagOf(h.collections), 'steel_charm') + qtyIn(storageOf(h.collections), 'steel_charm')).toBe(1);
    });

    it('a ledger write that fails spends nothing', async () => {
        const h = setup({ bag: CHARM_INPUTS });
        vi.spyOn(h.ledger, 'enqueue').mockRejectedValue(new Error('quota'));
        await expect(h.shop.swap('steel_charm')).rejects.toThrow('quota');
        expect(bagOf(h.collections)).toEqual(CHARM_INPUTS);
    });
});
