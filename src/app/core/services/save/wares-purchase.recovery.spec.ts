import { TestBed } from '@angular/core/testing';
import { afterEach, describe, expect, it, vi } from 'vitest';

import { DatabaseService } from '../database/database.service';
import { fakeDatabaseService } from '../database/database.testing';
import { SaveService } from './save.service';

/**
 * A room's furniture bought in one press: the money is on the profile, the
 * furniture on the home. The debit and its receipt are one write, and a save
 * that stopped between the two documents is settled from the receipt. A kill
 * is played as `deed-purchase.recovery.spec.ts` plays it: the save is seeded
 * as the first write left it, and a fresh service reads it.
 */

type Row = Record<string, unknown>;
const RECORD = { id: 'pack-home', owned: { '1/Chair': 1 } };

function setup({ money = 500, placed = [RECORD] as Row[], deedPurchase }: { money?: number; placed?: Row[]; deedPurchase?: Row } = {}) {
    const { collections, service } = fakeDatabaseService({
        profile: [{ id: 'main', teamName: 'Test', money, bankMoney: 40, rankPoints: 0, storyFlags: {}, updatedAt: '', ...(deedPurchase && { deedPurchase }) }],
        home: [{ id: 'main', placed }],
    });
    TestBed.configureTestingModule({ providers: [{ provide: DatabaseService, useValue: service }] });
    const profile = () => collections.pmdProfile.rows[0] as Row;
    return { collections, save: TestBed.inject(SaveService), profile, placed: () => (collections.pmdHome.rows[0] as Row)['placed'] };
}

const bed = (_home: unknown, mark: string) => ({ placed: [{ id: 'pack-home', owned: { '1/Chair': 1, '3/Bed': 2 }, bought: mark }] });

afterEach(() => TestBed.resetTestingModule());

describe('buying a list of furniture', () => {
    it('takes the money and brings the furniture, and leaves no receipt', async () => {
        const { save, profile, placed } = setup();
        expect(await save.buyHomeWares(300, bed)).toBe('bought');
        expect(profile()).toMatchObject({ money: 200, bankMoney: 40, deedPurchase: {} });
        expect(placed()).toEqual([expect.objectContaining({ owned: { '1/Chair': 1, '3/Bed': 2 } })]);
        expect(await save.recoverDeedPurchase()).toBeNull();
    });

    it('has the money gone at no moment without the receipt or the furniture', async () => {
        const { save, collections, profile, placed } = setup();
        const seen: { money: unknown; receipt: boolean; bed: boolean }[] = [];
        const look = (): void => { seen.push({ money: profile()['money'], receipt: !!(profile()['deedPurchase'] as Row | undefined)?.['mark'], bed: JSON.stringify(placed()).includes('3/Bed') }); };
        for (const collection of [collections.pmdProfile, collections.pmdHome]) {
            const upsert = collection.upsert.bind(collection);
            vi.spyOn(collection, 'upsert').mockImplementation(async row => { await upsert(row); look(); });
        }
        await save.buyHomeWares(300, bed);
        expect(seen).toEqual([
            { money: 200, receipt: true, bed: false },
            { money: 200, receipt: true, bed: true },
            { money: 200, receipt: false, bed: true },
        ]);
    });

    it('writes nothing for a player who is short, or when the home refuses', async () => {
        const { save, profile, placed } = setup();
        expect(await save.buyHomeWares(501, bed)).toBe('short');
        expect(await save.buyHomeWares(300, () => null)).toBe('refused');
        expect(await save.buyHomeWares(-300, bed)).toBe('refused');
        expect(profile()).toMatchObject({ money: 500 });
        expect(profile()['deedPurchase']).toBeUndefined();
        expect(placed()).toEqual([RECORD]);
    });

    it('sells to two presses at once what the money is enough for', async () => {
        const { save, profile } = setup();
        expect(await Promise.all([save.buyHomeWares(300, bed), save.buyHomeWares(300, bed)])).toEqual(['bought', 'short']);
        expect(profile()).toMatchObject({ money: 200 });
    });

    it('gives the money back at once when the home cannot be written', async () => {
        const { save, collections, profile, placed } = setup();
        vi.spyOn(collections.pmdHome, 'upsert').mockRejectedValueOnce(new Error('disk full'));
        await expect(save.buyHomeWares(300, bed)).rejects.toThrow('disk full');
        expect(profile()).toMatchObject({ money: 500, bankMoney: 40, deedPurchase: {} });
        expect(placed()).toEqual([RECORD]);
    });

    it('is bought when the home was written and only said it was not', async () => {
        const { save, collections, profile } = setup();
        const upsert = collections.pmdHome.upsert.bind(collections.pmdHome);
        vi.spyOn(collections.pmdHome, 'upsert').mockImplementationOnce(async row => { await upsert(row); throw new Error('late'); });
        expect(await save.buyHomeWares(300, bed)).toBe('bought');
        expect(profile()).toMatchObject({ money: 200, deedPurchase: {} });
    });

    it('writes nothing once the save was replaced', async () => {
        const { save, profile, placed } = setup();
        const buying = save.buyHomeWares(300, bed);
        void TestBed.inject(DatabaseService).replaceSave(async () => undefined);
        expect(await buying).toBeNull();
        expect(profile()).toMatchObject({ money: 500 });
        expect(placed()).toEqual([RECORD]);
    });
});

describe('a list of furniture that was paid for when the game stopped', () => {
    const receipt = { kind: 'wares', mark: 'm1', price: 300, startedAt: '2026-12-27T00:00:00.000Z' };

    it('gives back what was paid, once, into what the player carries', async () => {
        const { save, profile } = setup({ money: 200, deedPurchase: receipt });
        expect(await save.recoverDeedPurchase()).toBe('refunded');
        expect(await save.recoverDeedPurchase()).toBeNull();
        expect(profile()).toMatchObject({ money: 500, bankMoney: 40, deedPurchase: {} });
    });

    it('gives nothing back when the furniture is there', async () => {
        const { save, profile } = setup({ money: 200, deedPurchase: receipt, placed: [{ ...RECORD, bought: 'm1' }] });
        expect(await save.recoverDeedPurchase()).toBe('completed');
        expect(profile()).toMatchObject({ money: 200, deedPurchase: {} });
    });

    it('is settled before the next purchase, of furniture or of a deed, writes its own receipt', async () => {
        const { save, profile } = setup({ money: 200, deedPurchase: receipt });
        expect(await save.buyHomeWares(450, bed)).toBe('bought');
        expect(profile()).toMatchObject({ money: 50 });
        TestBed.resetTestingModule();
        const other = setup({ money: 200, deedPurchase: receipt });
        await other.save.buyHomeDeed(1, 9_999);
        expect(other.profile()).toMatchObject({ money: 500 });
    });
});
