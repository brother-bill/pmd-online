import { TestBed } from '@angular/core/testing';
import { SaveService } from './save.service';
import { DatabaseService } from '../database/database.service';
import { FakeCollection } from '../database/database.testing';
import { BALANCE } from '../../../shared/config/balance.config';

/**
 * A home deed is two writes in two RxDB documents — the bank debit on the
 * profile, the tier and its grown rooms on the home — and a process killed
 * between them used to take the loan and deliver nothing (doc 22 §1.1).
 *
 * `SaveService` has always refunded a layout write that REFUSED; the hole
 * was the one no compensating write can reach, because the tab is gone. A
 * KILL is simulated here the only honest way: by seeding the save in the
 * state the debit left it — money out, receipt stamped, home untouched —
 * and starting a fresh service over it, exactly as the next launch does.
 * Nothing is mocked; both documents are real fakes and both are asserted.
 */

const PRICE = BALANCE.homeLoanTier2;
const ROOM = { id: 'main', w: 8, h: 6, placed: [] as Record<string, unknown>[] };

function setup(seed: { tier?: number; banked?: number; deedPurchase?: unknown } = {}) {
    const collections = {
        pmdHome: new FakeCollection<Record<string, unknown>>('id', [
            { id: 'main', tier: seed.tier ?? 1, rooms: [ROOM], visibility: 'private' },
        ]),
        pmdProfile: new FakeCollection<Record<string, unknown>>('id', [{
            id: 'main',
            teamName: 'Test',
            money: 50,
            bankMoney: seed.banked ?? PRICE,
            rankPoints: 0,
            storyFlags: {},
            updatedAt: '',
            ...('deedPurchase' in seed ? { deedPurchase: seed.deedPurchase } : {}),
        }]),
    };
    TestBed.configureTestingModule({ providers: [
        { provide: DatabaseService, useValue: { collections: async () => collections } },
    ] });
    return {
        collections,
        save: TestBed.inject(SaveService),
        profile: () => collections.pmdProfile.rows[0],
        banked: () => collections.pmdProfile.rows[0]['bankMoney'] as number,
        receipt: () => collections.pmdProfile.rows[0]['deedPurchase'] as
            Record<string, unknown> | undefined,
        tier: () => collections.pmdHome.rows[0]['tier'] as number | undefined,
    };
}

/** The save as a process killed between the debit and the home write left it. */
function interrupted(tier = 2, price = PRICE) {
    return {
        tier: tier - 1,
        banked: 0,
        deedPurchase: { tier, price, startedAt: '2026-09-21T00:00:00.000Z' },
    };
}

afterEach(() => TestBed.resetTestingModule());

describe('an interrupted deed purchase (doc 22 §1.1)', () => {
    it('gives the loan back when the deed never reached the home', async () => {
        const { save, banked, receipt, tier } = setup(interrupted());
        expect(await save.recoverDeedPurchase()).toBe('refunded');
        expect(banked()).toBe(PRICE);
        expect(tier()).toBe(1);
        // And the receipt is torn up in the same write that pays it, so
        // nothing is left to pay a second time.
        expect(receipt()).toEqual({});
    });

    it('refunds exactly what was taken, on top of money earned since', async () => {
        // The refund reads its amount from the RECEIPT, not from today's
        // price list or a remembered balance: a Trade Post ack can credit
        // the vault while the tab is dead, and restoring a stale balance
        // would eat it.
        const { save, banked } = setup({ ...interrupted(), banked: 1200 });
        expect(await save.recoverDeedPurchase()).toBe('refunded');
        expect(banked()).toBe(1200 + PRICE);
    });

    it('pays once, however many times recovery runs', async () => {
        const { save, banked } = setup(interrupted());
        expect(await save.recoverDeedPurchase()).toBe('refunded');
        expect(await save.recoverDeedPurchase()).toBeNull();
        expect(await save.recoverDeedPurchase()).toBeNull();
        expect(banked()).toBe(PRICE);
    });

    it('pays once when two passes race the same receipt', async () => {
        // Hub entry and a bank visit can both reach it; the debit-and-clear
        // is one profile mutation, so the loser finds no receipt to match.
        const { save, banked } = setup(interrupted());
        const outcomes = await Promise.all([
            save.recoverDeedPurchase(), save.recoverDeedPurchase(),
        ]);
        expect(outcomes.filter(o => o === 'refunded')).toHaveLength(1);
        expect(banked()).toBe(PRICE);
    });

    it('keeps the money when the deed DID land and only the receipt was lost', async () => {
        // Killed after the home write, before the receipt was cleared. The
        // player has the house they paid for; a refund here is a free tier.
        const { save, banked, receipt, tier } = setup({
            tier: 2, banked: 0, deedPurchase: { tier: 2, price: PRICE },
        });
        expect(await save.recoverDeedPurchase()).toBe('completed');
        expect(banked()).toBe(0);
        expect(tier()).toBe(2);
        expect(receipt()).toEqual({});
    });

    it('does nothing at all to a save with no purchase in flight', async () => {
        const { save, collections, profile } = setup();
        const write = vi.spyOn(collections.pmdProfile, 'upsert');
        expect(await save.recoverDeedPurchase()).toBeNull();
        expect(write).not.toHaveBeenCalled();
        expect(profile()['bankMoney']).toBe(PRICE);
    });

    it('ignores a receipt it cannot read rather than inventing a refund', async () => {
        const { save, banked } = setup({ ...interrupted(), deedPurchase: { price: PRICE } });
        expect(await save.recoverDeedPurchase()).toBeNull();
        expect(banked()).toBe(0);
    });
});

describe('a deed purchase that is not interrupted', () => {
    it('leaves no receipt behind when it completes', async () => {
        const { save, banked, receipt, tier } = setup();
        expect(await save.buyHomeDeed(2, PRICE)).toBe('bought');
        expect(banked()).toBe(0);
        expect(tier()).toBe(2);
        expect(receipt()).toEqual({});
        // Nothing for the next launch to repair — the whole point.
        expect(await save.recoverDeedPurchase()).toBeNull();
        expect(banked()).toBe(0);
    });

    it('never leaves the vault short without a receipt to say why', async () => {
        // The claim the recovery rests on. Every state the profile document
        // is left in during a purchase is inspected against the home as it
        // stood at that instant: money gone AND the tier not yet written can
        // only ever be a state that names the deed it is waiting on. A debit
        // and a separate stamp would put one unnamed state between them,
        // which is the hole, not a smaller version of it.
        const { save, collections } = setup();
        const seen: { banked: number; tier: number; owed?: number }[] = [];
        const upsert = collections.pmdProfile.upsert.bind(collections.pmdProfile);
        vi.spyOn(collections.pmdProfile, 'upsert').mockImplementation(async row => {
            seen.push({
                banked: row['bankMoney'] as number,
                tier: collections.pmdHome.rows[0]['tier'] as number,
                owed: (row['deedPurchase'] as { tier?: number } | undefined)?.tier,
            });
            return upsert(row);
        });
        expect(await save.buyHomeDeed(2, PRICE)).toBe('bought');
        expect(seen.length).toBeGreaterThan(0);
        for (const state of seen) {
            if (state.banked < PRICE && state.tier < 2) expect(state.owed).toBe(2);
        }
    });

    it('still compensates a REFUSED layout write, and clears the receipt with it', async () => {
        const { save, collections, banked, receipt, tier } = setup();
        vi.spyOn(collections.pmdHome, 'upsert').mockRejectedValue(new Error('disk full'));
        await expect(save.buyHomeDeed(2, PRICE)).rejects.toThrow('disk full');
        expect(banked()).toBe(PRICE);
        expect(tier()).toBe(1);
        expect(receipt()).toEqual({});
        // Compensated AND settled, so the next launch finds nothing owed.
        expect(await save.recoverDeedPurchase()).toBeNull();
        expect(banked()).toBe(PRICE);
    });

    it('refuses without a receipt when the vault is short', async () => {
        const { save, banked, receipt, tier } = setup({ banked: PRICE - 1 });
        expect(await save.buyHomeDeed(2, PRICE)).toBe('short');
        expect(banked()).toBe(PRICE - 1);
        expect(tier()).toBe(1);
        expect(receipt()).toBeUndefined();
    });

    it('settles an interrupted purchase before charging for a new one', async () => {
        // Otherwise the second receipt overwrites the first and buries the
        // loan it was the only record of: the player pays twice for one
        // cabin. The refund lands first, so the vault funds the retry.
        const { save, banked, receipt, tier } = setup({ ...interrupted(), banked: PRICE });
        expect(await save.buyHomeDeed(2, PRICE)).toBe('bought');
        expect(banked()).toBe(PRICE);
        expect(tier()).toBe(2);
        expect(receipt()).toEqual({});
    });
});
