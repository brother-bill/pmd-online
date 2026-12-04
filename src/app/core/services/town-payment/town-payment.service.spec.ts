import { TestBed } from '@angular/core/testing';
import { TranslationService } from '@singularity/ngx-utils';
import { DatabaseService } from '../database/database.service';
import type { PmdProfile } from '../database/database.service';
import { FakeCollection } from '../database/database.testing';
import { DialogService } from '../dialog/dialog.service';
import { SaveService } from '../save/save.service';
import { TownPaymentService } from './town-payment.service';
import type { FriendAreaSlug } from '../../../shared/lib/camp-housing/camps.config';
import EN from '../../../../../public/i18n/en.json';

const LAKE: FriendAreaSlug = 'mystic-lake';

/**
 * The town till over the REAL `SaveService` money paths: a short bag topped
 * up from the Persian Bank after a confirm line that names both shares, the
 * bank never spent past what that line said, both short refused with no
 * prompt, and a refund that goes back to the purse each part came from.
 */

const BASE: PmdProfile = {
    id: 'main',
    teamName: 'Rescue Team',
    quizCompletedAt: null,
    quizNature: null,
    money: 0,
    rankPoints: 0,
    storyFlags: {},
    updatedAt: '2026-12-04T00:00:00.000Z',
};

/** A key and its params, so a spec can read which line was asked and with what. */
function said(key: string, params?: Record<string, unknown>): string {
    return params ? `${key} ${JSON.stringify(params)}` : key;
}

function setup(seed: Partial<PmdProfile>, answer = true) {
    const profiles = new FakeCollection<PmdProfile & Record<string, unknown>>('id', [
        { ...BASE, ...seed } as PmdProfile & Record<string, unknown>,
    ]);
    const collections = {
        pmdRoster: new FakeCollection('id', []),
        pmdProfile: profiles,
        pmdBag: new FakeCollection('itemId', []),
        pmdStorage: new FakeCollection('itemId', []),
        pmdMissions: new FakeCollection('id', []),
        pmdTownRecords: new FakeCollection('id', []),
        pmdPendingGrants: new FakeCollection('id', []),
    };
    const confirm = vi.fn(async () => answer);
    TestBed.configureTestingModule({
        providers: [
            {
                provide: DatabaseService,
                useValue: { collections: async () => collections, listRunStates: async () => [] },
            },
            { provide: TranslationService, useValue: { instant: said } },
            { provide: DialogService, useValue: { confirm } },
        ],
    });
    return {
        till: TestBed.inject(TownPaymentService),
        save: TestBed.inject(SaveService),
        confirm,
        stored: () => profiles.rows[0] as unknown as PmdProfile,
    };
}

describe('TownPaymentService — the bag first, then the Persian Bank', () => {
    it('pays from the bag with no prompt when the bag covers the price', async () => {
        const { till, confirm, stored } = setup({ money: 500, bankMoney: 1_000 });

        const result = await till.payAtCounter(300, 'Apple');

        expect(result).toEqual({ ok: true, payment: { carried: 300, bank: 0 } });
        expect(confirm).not.toHaveBeenCalled();
        expect(stored().money).toBe(200);
        expect(stored().bankMoney).toBe(1_000);
    });

    it('splits a short bag: asks with both shares named, then takes the rest from the bank', async () => {
        const { till, confirm, stored } = setup({ money: 300, bankMoney: 1_000 });

        const result = await till.payAtCounter(800, 'Apple');

        expect(result).toEqual({ ok: true, payment: { carried: 300, bank: 500 } });
        expect(confirm).toHaveBeenCalledExactlyOnceWith({
            title: said('story.bank.pay.title-item', { item: 'Apple' }),
            body: said('story.bank.pay.split', { price: 800, carried: 300, bank: 500 }),
            confirmLabel: 'story.bank.pay.yes',
            cancelLabel: 'story.bank.pay.no',
            // It spends savings, so a stray press lands on Don't pay.
            defaultTo: 'cancel',
        });
        expect(stored().money).toBe(0);
        expect(stored().bankMoney).toBe(500);
    });

    it('says "all from the bank" when the bag is empty', async () => {
        const { till, confirm } = setup({ money: 0, bankMoney: 1_000 });

        await till.payAtCounter(400);

        expect(confirm).toHaveBeenCalledExactlyOnceWith(
            expect.objectContaining({
                title: 'story.bank.pay.title',
                body: said('story.bank.pay.all-bank', { price: 400, bank: 400 }),
            }),
        );
    });

    it('refuses with no prompt and no change when the bag and the bank together are short', async () => {
        const { till, confirm, stored } = setup({ money: 300, bankMoney: 400 });

        const result = await till.payAtCounter(800, 'Apple');

        expect(result).toEqual({ ok: false, reason: 'short' });
        expect(confirm).not.toHaveBeenCalled();
        expect(stored().money).toBe(300);
        expect(stored().bankMoney).toBe(400);
    });

    it('a declined line pays nothing', async () => {
        const { till, stored } = setup({ money: 300, bankMoney: 1_000 }, false);

        const result = await till.payAtCounter(800, 'Apple');

        expect(result).toEqual({ ok: false, reason: 'declined' });
        expect(stored().money).toBe(300);
        expect(stored().bankMoney).toBe(1_000);
    });

    it('never takes more from the bank than the line said, when the bag moved under the prompt', async () => {
        const { till, save, stored } = setup({ money: 300, bankMoney: 1_000 });
        const quote = await till.quote(800);
        expect(quote.split).toEqual({ carried: 300, bank: 500 });

        // Another tab spends from the bag while the prompt is up: the same
        // price would now need 600 from the bank, more than the player agreed to.
        await save.spendMoney(100);

        expect(await till.pay(quote)).toBeNull();
        expect(stored().money).toBe(200);
        expect(stored().bankMoney).toBe(1_000);
    });

    it('bankLine is null whenever the bank is not touched', async () => {
        const { till } = setup({ money: 500, bankMoney: 1_000 });
        expect(till.bankLine(await till.quote(100))).toBeNull();
        expect(till.bankLine(await till.quote(5_000))).toBeNull();
    });

    it('refunds each share to the purse it came from', async () => {
        const { till, stored } = setup({ money: 300, bankMoney: 1_000 });
        const result = await till.payAtCounter(800);
        if (!result.ok) throw new Error('expected a payment');

        await till.refund(result.payment);

        expect(stored().money).toBe(300);
        expect(stored().bankMoney).toBe(1_000);
    });
});

describe('SaveService town payments — one profile write each', () => {
    it('payFromBagOrBank with no bank allowance is spendMoney: a short bag pays nothing', async () => {
        const { save, stored } = setup({ money: 300, bankMoney: 1_000 });

        expect(await save.payFromBagOrBank(800)).toBeNull();
        expect(stored().money).toBe(300);
        expect(stored().bankMoney).toBe(1_000);
    });

    it('two split payments racing one bag and bank cannot both pass', async () => {
        const { save, stored } = setup({ money: 300, bankMoney: 500 });

        const results = await Promise.all([save.payFromBagOrBank(600, 600), save.payFromBagOrBank(600, 600)]);

        expect(results.filter(Boolean)).toHaveLength(1);
        expect(stored().money + (stored().bankMoney ?? 0)).toBe(200);
    });

    it('buyCamp splits the same way, in the one write that deeds the camp', async () => {
        const { save, stored } = setup({ money: 100, bankMoney: 1_000 });

        expect(await save.buyCamp(LAKE, 400)).toBe('short');
        expect(await save.buyCamp(LAKE, 400, 300)).toBe('bought');

        expect(stored().money).toBe(0);
        expect(stored().bankMoney).toBe(700);
    });

    it('buyCamp refuses when the bag and the bank together are short', async () => {
        const { save, stored } = setup({ money: 100, bankMoney: 100 });

        expect(await save.buyCamp(LAKE, 400, 400)).toBe('short');
        expect(stored().money).toBe(100);
        expect(stored().bankMoney).toBe(100);
    });
});

describe('town payment lines', () => {
    it('has an English row for every key the till says', () => {
        const pay = EN.story.bank.pay as Record<string, string>;
        for (const key of ['title', 'title-item', 'split', 'all-bank', 'yes', 'no']) {
            expect(typeof pay[key]).toBe('string');
        }
        expect(pay['split']).toContain('{{carried}}');
        expect(pay['split']).toContain('{{bank}}');
    });
});
