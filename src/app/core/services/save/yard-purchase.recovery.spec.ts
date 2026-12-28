import { TestBed } from '@angular/core/testing';
import { SaveService } from './save.service';
import { DatabaseService } from '../database/database.service';
import { FakeCollection } from '../database/database.testing';
import { BALANCE } from '../../../shared/config/balance.config';
import { growHomeRooms } from '../../../shared/lib/home-layout/home-growth';
import type { YardPlotId } from '../../../shared/config/home/yard-plots.config';
import { campYardLimit, YARD_PLOTS } from '../../../shared/config/home/yard-plots.config';
import { CAMP_IDS } from '../../../shared/config/terrain-registry';

/**
 * A yard upgrade from Persian's counter (#4606) is a bank debit on the
 * profile and a grown yard on the home: two documents, like a deed, and the
 * same receipt answers the same hole. A KILL between the two is simulated
 * as `deed-purchase.recovery.spec.ts` does: the save is seeded as the debit
 * left it and a fresh service reads it, as the next launch would.
 */

const RING = BALANCE.yardPlots.ring.price;
const FARM = BALANCE.yardPlots['farm-strip'].price;

type Row = Record<string, unknown>;

/** A tier's rooms as a save holds them, the yard at its tier size or `yard`. */
function roomsAt(tier: number, yard?: { w: number; h: number }, placed: Row[] = []): Row[] {
    return growHomeRooms(tier, [], yard).map(room =>
        room['id'] === 'yard' ? { ...room, placed } : room);
}

function setup(seed: { tier?: number; rooms?: Row[]; banked?: number; deedPurchase?: unknown; terrain?: string } = {}) {
    const tier = seed.tier ?? 1;
    const collections = {
        pmdHome: new FakeCollection<Row>('id', [
            { id: 'main', tier, rooms: seed.rooms ?? roomsAt(tier), visibility: 'private', ...(seed.terrain ? { terrain: seed.terrain } : {}) },
        ]),
        pmdProfile: new FakeCollection<Row>('id', [{
            id: 'main',
            teamName: 'Test',
            money: 50,
            bankMoney: seed.banked ?? RING,
            rankPoints: 0,
            storyFlags: {},
            updatedAt: '',
            ...('deedPurchase' in seed ? { deedPurchase: seed.deedPurchase } : {}),
        }]),
    };
    TestBed.configureTestingModule({ providers: [
        { provide: DatabaseService, useValue: { collections: async () => collections } },
    ] });
    const yard = () => ((collections.pmdHome.rows[0]['rooms'] as Row[]).find(room => room['id'] === 'yard'));
    return {
        collections,
        save: TestBed.inject(SaveService),
        banked: () => collections.pmdProfile.rows[0]['bankMoney'] as number,
        receipt: () => collections.pmdProfile.rows[0]['deedPurchase'] as Row | undefined,
        yardSize: () => ({ w: yard()?.['w'], h: yard()?.['h'] }),
        yardPlaced: () => yard()?.['placed'] as Row[],
        tier: () => collections.pmdHome.rows[0]['tier'],
    };
}

afterEach(() => TestBed.resetTestingModule());

describe('buying a yard upgrade (#4606)', () => {
    it('debits the vault, grows the yard to the row and leaves no receipt', async () => {
        const { save, banked, receipt, yardSize, tier } = setup({ banked: RING + 5 });
        expect(await save.buyYardPlot('ring', RING)).toBe('bought');
        expect(banked()).toBe(5);
        expect(yardSize()).toEqual({ w: 9, h: 9 });
        expect(tier()).toBe(1);
        expect(receipt()).toEqual({});
        expect(await save.recoverDeedPurchase()).toBeNull();
    });

    it('keeps every yard piece on the same ground: one cell right and down at 7×7 → 9×9', async () => {
        const piece = { instanceId: 'well-1', itemId: 'well', x: 2, y: 5 };
        const { save, yardPlaced } = setup({ rooms: roomsAt(1, undefined, [piece]) });
        expect(await save.buyYardPlot('ring', RING)).toBe('bought');
        expect(yardPlaced()).toEqual([{ ...piece, x: 3, y: 6 }]);
    });

    it('stamps the debit and the receipt in one write, and the receipt is a yard one', async () => {
        // Every state the profile passes through while the yard is still
        // small: money gone must come with a receipt naming the row.
        const { save, collections } = setup();
        const seen: { banked: number; yardW: number; receipt?: Row }[] = [];
        const upsert = collections.pmdProfile.upsert.bind(collections.pmdProfile);
        vi.spyOn(collections.pmdProfile, 'upsert').mockImplementation(async row => {
            const yard = (collections.pmdHome.rows[0]['rooms'] as Row[]).find(room => room['id'] === 'yard')!;
            seen.push({
                banked: row['bankMoney'] as number,
                yardW: yard['w'] as number,
                receipt: row['deedPurchase'] as Row | undefined,
            });
            return upsert(row);
        });
        expect(await save.buyYardPlot('ring', RING)).toBe('bought');
        expect(seen.length).toBeGreaterThan(0);
        for (const state of seen) {
            if (state.banked < RING && state.yardW < 9) {
                expect(state.receipt).toMatchObject({ kind: 'yard', plot: 'ring', price: RING });
                expect(state.receipt).not.toHaveProperty('tier');
            }
        }
    });

    it('refunds a REFUSED yard write at once and clears the receipt', async () => {
        const { save, collections, banked, receipt, yardSize } = setup();
        vi.spyOn(collections.pmdHome, 'upsert').mockRejectedValue(new Error('disk full'));
        await expect(save.buyYardPlot('ring', RING)).rejects.toThrow('disk full');
        expect(banked()).toBe(RING);
        expect(receipt()).toEqual({});
        expect(yardSize()).toEqual({ w: 7, h: 7 });
        expect(await save.recoverDeedPurchase()).toBeNull();
    });

    it('refuses without a receipt when the vault is short', async () => {
        const { save, banked, receipt, yardSize } = setup({ banked: RING - 1 });
        expect(await save.buyYardPlot('ring', RING)).toBe('short');
        expect(banked()).toBe(RING - 1);
        expect(receipt()).toBeUndefined();
        expect(yardSize()).toEqual({ w: 7, h: 7 });
    });

    it('charges nothing for a row that is not the next one on sale', async () => {
        // Skipping a size, buying one already held (the next size, or one
        // further back), or a tier-0 campsite (no yard to grow): all stale,
        // no money moves. Every row is on sale since the 3D camp draws 15×15
        // (#1701), so no case is a row held back.
        const cases: [Parameters<typeof setup>[0], YardPlotId][] = [
            [{}, 'farm-strip'],
            [{ rooms: roomsAt(1, { w: 9, h: 9 }) }, 'ring'],
            [{ rooms: roomsAt(1, { w: 13, h: 13 }) }, 'farm-strip'],
            [{ tier: 0, rooms: [] }, 'ring'],
        ];
        for (const [seed, plot] of cases) {
            const { save, banked, receipt } = setup({ ...seed, banked: 99_999 });
            expect(await save.buyYardPlot(plot, 1)).toBe('stale');
            expect(banked()).toBe(99_999);
            expect(receipt()).toBeUndefined();
            TestBed.resetTestingModule();
        }
    });

    it('charges nothing for a row past the camp\'s limit, on each camp whose ground stops before the largest yard (#6142)', async () => {
        // Spring today. A camp at the largest row has nothing past it to
        // sell (`yard-plots.config.spec.ts` holds each camp's limit).
        const largest = YARD_PLOTS[YARD_PLOTS.length - 1];
        const stopsShort = CAMP_IDS.filter(id => campYardLimit(id).w < largest.w);
        expect(stopsShort.length).toBeGreaterThan(0);
        for (const terrain of stopsShort) {
            const { w, h } = campYardLimit(terrain);
            const past = YARD_PLOTS.filter(plot => plot.w > w);
            const { save, banked, receipt, yardSize } = setup({ rooms: roomsAt(1, { w, h }), terrain, banked: 999_999 });
            for (const plot of past) expect(await save.buyYardPlot(plot.id, 1), `${String(terrain)} ${plot.id}`).toBe('stale');
            expect(banked()).toBe(999_999);
            expect(receipt()).toBeUndefined();
            expect(yardSize()).toEqual({ w, h });
            TestBed.resetTestingModule();
        }
    });

    it('sells a tier-4 owner the row past their own 13×13 yard, never a smaller one', async () => {
        const { save } = setup({ tier: 4, banked: 99_999 });
        expect(await save.buyYardPlot('ring', RING)).toBe('stale');
        expect(await save.buyYardPlot('wide', 1)).toBe('stale');
    });

    it('settles a deed receipt left over before charging for the yard', async () => {
        // An interrupted cabin-to-tier-2 deed: the loan is owed back. The yard
        // purchase must not overwrite that receipt in the one field.
        const loan = BALANCE.homeLoanTier2;
        const { save, banked, receipt, yardSize } = setup({
            banked: RING, deedPurchase: { tier: 2, price: loan },
        });
        expect(await save.buyYardPlot('ring', RING)).toBe('bought');
        expect(banked()).toBe(loan);
        expect(yardSize()).toEqual({ w: 9, h: 9 });
        expect(receipt()).toEqual({});
    });

    it('a deed purchase settles a yard receipt left over the same way', async () => {
        const loan = BALANCE.homeLoanTier2;
        const { save, banked, receipt, tier } = setup({
            banked: loan, deedPurchase: { kind: 'yard', plot: 'ring', price: RING },
        });
        expect(await save.buyHomeDeed(2, loan)).toBe('bought');
        expect(tier()).toBe(2);
        expect(banked()).toBe(RING);
        expect(receipt()).toEqual({});
    });

    it('keeps a bought yard when a later deed grows the house', async () => {
        const loan = BALANCE.homeLoanTier2;
        const { save, yardSize } = setup({ banked: RING + loan });
        expect(await save.buyYardPlot('ring', RING)).toBe('bought');
        expect(await save.buyHomeDeed(2, loan)).toBe('bought');
        expect(yardSize()).toEqual({ w: 9, h: 9 });
    });
});

describe('an interrupted yard upgrade (#4606)', () => {
    const interrupted = (plot: 'ring' | 'farm-strip', price: number, rooms?: Row[]) => ({
        banked: 0,
        ...(rooms ? { rooms } : {}),
        deedPurchase: { kind: 'yard', plot, price, startedAt: '2026-11-22T00:00:00.000Z' },
    });

    it('refunds the money when the yard never grew', async () => {
        const { save, banked, receipt, yardSize } = setup(interrupted('ring', RING));
        expect(await save.recoverDeedPurchase()).toBe('refunded');
        expect(banked()).toBe(RING);
        expect(receipt()).toEqual({});
        expect(yardSize()).toEqual({ w: 7, h: 7 });
    });

    it('refunds a farm strip whose yard is still the 9×9 ring', async () => {
        const { save, banked } = setup(interrupted('farm-strip', FARM, roomsAt(1, { w: 9, h: 9 })));
        expect(await save.recoverDeedPurchase()).toBe('refunded');
        expect(banked()).toBe(FARM);
    });

    it('keeps the money when the yard DID grow and only the receipt was lost', async () => {
        const { save, banked, receipt } = setup(interrupted('farm-strip', FARM, roomsAt(1, { w: 13, h: 9 })));
        expect(await save.recoverDeedPurchase()).toBe('completed');
        expect(banked()).toBe(0);
        expect(receipt()).toEqual({});
    });

    it('pays once, however many passes reach it', async () => {
        const { save, banked } = setup(interrupted('ring', RING));
        const outcomes = await Promise.all([save.recoverDeedPurchase(), save.recoverDeedPurchase()]);
        expect(outcomes.filter(outcome => outcome === 'refunded')).toHaveLength(1);
        expect(await save.recoverDeedPurchase()).toBeNull();
        expect(banked()).toBe(RING);
    });

    it('refunds the old purchase before a retry charges again', async () => {
        const { save, banked, yardSize, receipt } = setup({ ...interrupted('ring', RING), banked: 0 });
        expect(await save.buyYardPlot('ring', RING)).toBe('bought');
        expect(banked()).toBe(0);
        expect(yardSize()).toEqual({ w: 9, h: 9 });
        expect(receipt()).toEqual({});
    });
});
