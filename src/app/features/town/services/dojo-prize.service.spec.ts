import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { TestBed } from '@angular/core/testing';
import { TranslationService } from '@singularity/ngx-utils';
import { DatabaseService } from '../../../core/services/database/database.service';
import type { PmdPendingGrant, PmdTownRecords } from '../../../core/services/database/database.service';
import { fakeDatabaseService } from '../../../core/services/database/database.testing';
import { DialogService } from '../../../core/services/dialog/dialog.service';
import { ItemGrantService } from '../../../core/services/grant/item-grant.service';
import { WardrobeOwnershipService } from '../../../core/services/wardrobe/wardrobe-ownership.service';
import { dojoPrizeGrantId } from '../../../shared/config/dojo/dojo.config';
import { convertFurniture, usePacks } from '../../../shared/config/pack-assets';
import { emptyDojoRecord } from '../../../shared/lib/records/dojo-tickets';
import type { PmdDojoRecord } from '../../../shared/lib/records/dojo-tickets';
import { PackHomeService } from '../../home/services/pack-home.service';
import { FakeServerClock } from '../../../../testing/fake-server-clock';
import { DojoPrizeService } from './dojo-prize.service';

/**
 * Buying with dojo tickets, over the real save layer, grant ledger and
 * wardrobe (the yard wall's spec, `yard-prize.service.spec.ts`, does the same).
 */

/** Noon in New York, game day 2026-09-28. */
const NOW = '2026-09-28T16:00:00Z';
const TODAY = '2026-09-28';
const HEADBAND = 'dojo-prize-headband';
const DUMMY = 'dojo-prize-dummy';

function setup(dojo: Partial<PmdDojoRecord> = {}) {
    const fake = fakeDatabaseService({
        profile: [{ id: 'main', rankPoints: 0, money: 0, storyFlags: {}, updatedAt: '' }],
        townRecords: [
            {
                id: 'main',
                pendingRegistrations: [],
                pendingReleases: [],
                pendingRunReports: [],
                pendingPrizes: [],
                collectedIds: [],
                updatedAt: '',
                // No `prizes`: every save from before them looks like this.
                dojo: { ...emptyDojoRecord(), ticketDay: TODAY, ticketsToday: 12, ...dojo },
            },
        ],
    });
    TestBed.resetTestingModule();
    TestBed.configureTestingModule({
        providers: [
            { provide: DatabaseService, useValue: fake.service },
            { provide: TranslationService, useValue: { instant: (key: string) => key } },
            { provide: DialogService, useValue: { open: () => { throw new Error('no panel'); } } },
            new FakeServerClock(NOW).provider(),
        ],
    });
    const c = fake.collections;
    const town = () => c.pmdTownRecords.rows[0] as unknown as PmdTownRecords;
    return {
        prizes: TestBed.inject(DojoPrizeService),
        town,
        dojo: () => town().dojo!,
        worn: () => town().wardrobe?.owned ?? [],
        storage: () => (c.pmdStorage.rows as { itemId: string; qty: number }[]).map(({ itemId, qty }) => ({ itemId, qty })),
        grants: () => c.pmdPendingGrants.rows as unknown as PmdPendingGrant[],
    };
}

describe('DojoPrizeService: buying (doc 25 §2.2)', () => {
    it('the headband: spends the tickets and puts it in the wardrobe, on a save with no prizes yet', async () => {
        const h = setup({ tickets: 30 });
        expect(h.dojo().prizes).toBeUndefined();

        const bought = await h.prizes.buy(HEADBAND);

        expect(bought).toMatchObject({ ok: true, delivery: 'wardrobe', record: { tickets: 6 } });
        expect(h.dojo()).toMatchObject({ tickets: 6, prizes: [HEADBAND], ticketDay: TODAY, ticketsToday: 12 });
        expect(h.worn()).toEqual(['dojo-headband']);
        expect(h.grants()).toEqual([]);
    });

    it('the dummy: spends the tickets and hands it over under its fixed grant id', async () => {
        const h = setup({ tickets: 12 });

        const bought = await h.prizes.buy(DUMMY);

        expect(bought).toMatchObject({ ok: true, delivery: 'storage' });
        expect(h.dojo()).toMatchObject({ tickets: 0, prizes: [DUMMY], ticketsToday: 12 });
        expect(h.storage()).toEqual([{ itemId: 'dojo_dummy', qty: 1 }]);
        expect(h.grants()).toEqual([
            expect.objectContaining({ id: dojoPrizeGrantId(DUMMY), status: 'settled', source: 'dojo' }),
        ]);
    });

    it('refuses when the tickets are short, says by how many, and writes nothing', async () => {
        const h = setup({ tickets: 20 });
        const before = structuredClone(h.town());

        expect(await h.prizes.buy(HEADBAND)).toMatchObject({ ok: false, reason: 'short', short: 4 });

        expect(h.town()).toEqual(before);
        expect(h.grants()).toEqual([]);
    });

    it('refuses an id there is no prize for, and charges nothing', async () => {
        const h = setup({ tickets: 99 });
        const before = structuredClone(h.town());
        expect(await h.prizes.buy('dojo-nothing')).toMatchObject({ ok: false, reason: 'unknown', short: 0 });
        expect(h.town()).toEqual(before);
    });

    it('refuses a second buy, and charges nothing for it', async () => {
        const h = setup({ tickets: 60 });
        await h.prizes.buy(HEADBAND);

        expect(await h.prizes.buy(HEADBAND)).toMatchObject({ ok: false, reason: 'owned', short: 0 });
        expect(h.dojo()).toMatchObject({ tickets: 36, prizes: [HEADBAND] });
    });

    it('two presses racing each other buy the prize once', async () => {
        const h = setup({ tickets: 60 });

        const both = await Promise.all([h.prizes.buy(DUMMY), h.prizes.buy(DUMMY)]);

        expect(both.map(({ ok }) => ok).sort()).toEqual([false, true]);
        expect(h.dojo()).toMatchObject({ tickets: 48, prizes: [DUMMY] });
        expect(h.storage()).toEqual([{ itemId: 'dojo_dummy', qty: 1 }]);
    });

    it('a refusal still persists a healed day stamp (#1453), and nothing else', async () => {
        const h = setup({ tickets: 5, ticketDay: '2026-09-29' });
        expect(await h.prizes.buy(DUMMY)).toMatchObject({ ok: false, reason: 'short', short: 7 });
        expect(h.dojo()).toMatchObject({ tickets: 5, ticketDay: TODAY, ticketsToday: 12 });
        expect(h.dojo().prizes).toBeUndefined();
    });
});

describe('DojoPrizeService: reconcile', () => {
    it('delivers what was paid for when the tab died before the delivery, once', async () => {
        const h = setup({ tickets: 36 });
        vi.spyOn(TestBed.inject(ItemGrantService), 'grant').mockRejectedValueOnce(new Error('the tab died'));
        vi.spyOn(TestBed.inject(WardrobeOwnershipService), 'grant').mockRejectedValueOnce(new Error('the tab died'));
        await expect(h.prizes.buy(DUMMY)).rejects.toThrow('the tab died');
        await expect(h.prizes.buy(HEADBAND)).rejects.toThrow('the tab died');
        expect(h.dojo()).toMatchObject({ tickets: 0, prizes: [DUMMY, HEADBAND] });
        expect([h.storage(), h.worn()]).toEqual([[], []]);

        await h.prizes.reconcile();
        await h.prizes.reconcile();

        expect(h.storage()).toEqual([{ itemId: 'dojo_dummy', qty: 1 }]);
        expect(h.worn()).toEqual(['dojo-headband']);
        expect(h.dojo().tickets).toBe(0);
    });

    it('hands over nothing on an old save, and skips a prize of a newer build', async () => {
        const old = setup();
        await old.prizes.reconcile();
        expect([old.storage(), old.worn()]).toEqual([[], []]);

        const newer = setup({ prizes: ['dojo-prize-later', HEADBAND] });
        await newer.prizes.reconcile();
        expect(newer.worn()).toEqual(['dojo-headband']);
        expect(newer.dojo().prizes).toEqual(['dojo-prize-later', HEADBAND]);
    });
});

describe('DojoPrizeService: once the old furniture is converted', () => {
    beforeEach(() => {
        usePacks();
        convertFurniture();
    });
    afterEach(() => {
        usePacks(false);
        convertFurniture(false);
    });

    it('takes the dummy home as the packs\' training dummy, once', async () => {
        const h = setup({ tickets: 12 });
        expect(await h.prizes.buy(DUMMY)).toMatchObject({ ok: true, delivery: 'home' });
        await h.prizes.reconcile();
        const home = await TestBed.inject(PackHomeService).load();
        expect(home.owned).toEqual({ 'nature/adventure-training-dummy': 1 });
        expect(home.converted.due).toEqual([]);
    });
});
