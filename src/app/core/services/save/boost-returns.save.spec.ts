import { TestBed } from '@angular/core/testing';
import { TranslationService } from '@singularity/ngx-utils';
import { PAGE_DIED, stopAtWrite } from '../../../../testing/stop-at-write';
import { boostLimit } from '../../../shared/lib/permanent-boosts/boost-limits';
import type { PermanentBoosts } from '../../../shared/lib/permanent-boosts/boost-limits';
import { rankForRp } from '../../../shared/lib/rank/rank-engine';
import { DatabaseService, type PmdRosterEntry } from '../database/database.service';
import { fakeDatabaseService, type FakeCollection } from '../database/database.testing';
import { SaveService } from './save.service';

/**
 * Permanent boosts above the limit, given back to storage (owner,
 * 2026-12-29): once each, whatever stops it half way, with storage full too.
 */

interface Row { itemId: string; qty: number; lockedQty?: number; tutorialSkipReceipts?: Record<string, boolean> }

const ATK = boostLimit('Mewtwo', 'atk');
const SP_ATK = boostLimit('Mewtwo', 'spAtk');

function member(id: string, species: string, statBoosts?: PermanentBoosts, over: Partial<PmdRosterEntry> = {}): PmdRosterEntry {
    return {
        id, species, dexNo: 1, level: 20, xp: 0, moves: [], heldItem: null, partySlot: -1, isBossRecruit: false,
        recruitedAt: '2026-11-01T00:00:00.000Z', ...(statBoosts ? { statBoosts } : {}), ...over,
    };
}

function setup(roster: PmdRosterEntry[], storage: Row[] = []) {
    const fake = fakeDatabaseService({
        profile: [{ id: 'main', rankPoints: 0, money: 0, storyFlags: {}, updatedAt: '' }],
        roster: roster as unknown as Record<string, unknown>[],
        storage: storage as unknown as Record<string, unknown>[],
    });
    const { pmdStorage, pmdRoster } = fake.collections;
    const page = stopAtWrite([pmdStorage, pmdRoster] as unknown as FakeCollection<Record<string, unknown>>[]);
    const load = () => {
        TestBed.resetTestingModule();
        TestBed.configureTestingModule({
            providers: [
                { provide: DatabaseService, useValue: fake.service },
                { provide: TranslationService, useValue: { instant: (key: string) => key } },
            ],
        });
    };
    load();
    const rows = () => pmdStorage.rows as unknown as Row[];
    return {
        page,
        reload: load,
        save: () => TestBed.inject(SaveService),
        boosts: (id: string) => (pmdRoster.rows as unknown as PmdRosterEntry[]).find(row => row.id === id)?.statBoosts,
        copies: (itemId: string) => rows().filter(row => row.itemId === itemId).reduce((sum, row) => sum + row.qty + (row.lockedQty ?? 0), 0),
        row: (itemId: string) => rows().find(row => row.itemId === itemId),
    };
}

describe('SaveService.returnExtraBoosts', () => {
    it('gives back what is over, for every Pokémon at once, and leaves the rest alone', async () => {
        const h = setup([
            member('a', 'Mewtwo', { atk: ATK + 6, spAtk: SP_ATK + 1, def: 3 }, { registered: true, partySlot: 0 }),
            member('b', 'Mewtwo', { atk: ATK + 2 }),
            member('c', 'Bulbasaur', { atk: 4 }),
        ], [{ itemId: 'protein', qty: 1 }]);

        expect(await h.save().returnExtraBoosts()).toBe(true);

        expect(h.boosts('a')).toEqual({ atk: ATK, spAtk: SP_ATK, def: 3 });
        expect(h.boosts('b')).toEqual({ atk: ATK });
        expect(h.boosts('c')).toEqual({ atk: 4 });
        expect(h.copies('protein')).toBe(1 + 6 + 2);
        expect(h.copies('calcium')).toBe(1);
        expect(h.copies('iron')).toBe(0);
    });

    it('a second run, and one after a reload, gives nothing more', async () => {
        const h = setup([member('a', 'Mewtwo', { atk: ATK + 6 })]);
        await Promise.all([h.save().returnExtraBoosts(), h.save().returnExtraBoosts()]);
        expect(await h.save().returnExtraBoosts()).toBe(false);
        h.reload();
        expect(await h.save().returnExtraBoosts()).toBe(false);
        expect(h.copies('protein')).toBe(6);
    });

    it('stopped before any of its writes, the next run finishes it: no copy lost, none twice', async () => {
        for (let write = 1; write <= 6; write++) {
            const h = setup([member('a', 'Mewtwo', { atk: ATK + 6, spAtk: SP_ATK + 4 }), member('b', 'Mewtwo', { atk: ATK + 1 })]);
            h.page.dieAt(write);
            await h.save().returnExtraBoosts().catch((error: unknown) => expect(error).toBe(PAGE_DIED));
            h.page.revive();
            h.reload();
            await h.save().returnExtraBoosts();
            expect([h.copies('protein'), h.copies('calcium')], `stopped at write ${write}`).toEqual([7, 4]);
            expect([h.boosts('a'), h.boosts('b')]).toEqual([{ atk: ATK, spAtk: SP_ATK }, { atk: ATK }]);
        }
    });

    it('a save built after a stop half way finishes it first', async () => {
        const h = setup([member('a', 'Mewtwo', { atk: ATK + 6 })]);
        h.page.dieAt(2);
        await h.save().returnExtraBoosts().catch(() => undefined);
        expect(h.boosts('a')).toEqual({ atk: ATK + 6 });
        h.page.revive();
        h.reload();
        await h.save().finishBagReturns();
        expect(h.boosts('a')).toEqual({ atk: ATK });
        expect(h.copies('protein')).toBe(6);
    });

    it('with storage full the copies wait in its locked bin', async () => {
        const h = setup([member('a', 'Mewtwo', { atk: ATK + 6 })], [{ itemId: 'tm_dig', qty: rankForRp(0).storageCap }]);
        await h.save().returnExtraBoosts();
        expect(h.row('protein')).toMatchObject({ qty: 0, lockedQty: 6 });
        expect(await h.save().untoldBoostReturns()).toEqual([{ itemId: 'protein', qty: 6, locked: 6 }]);
        expect(h.boosts('a')).toEqual({ atk: ATK });
    });

    it('a boost the game cannot have given comes down, and nothing comes back', async () => {
        const h = setup([member('a', 'Mewtwo', { speed: 7, atk: 99_999 })]);
        expect(await h.save().returnExtraBoosts()).toBe(true);
        expect(h.boosts('a')).toEqual({ speed: 0, atk: ATK });
        expect(h.copies('protein')).toBe(0);
        expect(await h.save().untoldBoostReturns()).toEqual([]);
    });

    it('is told until it has been, a reload in between or not', async () => {
        const h = setup([member('a', 'Mewtwo', { atk: ATK + 6 }), member('b', 'Mewtwo', { atk: ATK + 2 })]);
        await h.save().returnExtraBoosts();
        h.reload();
        expect(await h.save().untoldBoostReturns()).toEqual([{ itemId: 'protein', qty: 8, locked: 0 }]);
        await h.save().boostReturnsTold();
        expect(await h.save().untoldBoostReturns()).toEqual([]);
        expect(h.row('protein')).toMatchObject({ qty: 8, tutorialSkipReceipts: {} });
    });
});

describe('the other ways a boost gets above its limit', () => {
    it('an evolution into a species that takes less gives the extra back, in the write that changes it', async () => {
        const full = boostLimit('Machop', 'atk');
        const h = setup([member('a', 'Machop', { atk: full, def: 2 })]);
        const evolved = await h.save().applyEvolution('a', 'Machoke', 67);
        const kept = boostLimit('Machoke', 'atk');
        expect(evolved).toMatchObject({ species: 'Machoke', statBoosts: { atk: kept, def: 2 } });
        expect(h.boosts('a')).toEqual({ atk: kept, def: 2 });
        expect(h.copies('protein')).toBe(full - kept);
        expect(await h.save().untoldBoostReturns()).toEqual([{ itemId: 'protein', qty: full - kept, locked: 0 }]);
        expect(await h.save().returnExtraBoosts()).toBe(false);
    });

    it('an evolution inside the limit keeps every vitamin', async () => {
        const h = setup([member('a', 'Machop', { atk: 5 })]);
        expect(await h.save().applyEvolution('a', 'Machoke', 67)).toMatchObject({ statBoosts: { atk: 5 } });
        expect(h.copies('protein')).toBe(0);
    });

    it('a Pokémon that arrives with more (a gift, one home from Minecraft) gives it back as it joins', async () => {
        const h = setup([]);
        const options = { id: 'reg-1', origin: 'minecraft' as const, registeredAt: '2026-12-01T00:00:00.000Z', statBoosts: { atk: ATK + 3 }, toStorage: true };
        const entry = await h.save().addToRoster('Mewtwo', 40, options);
        expect(entry.statBoosts).toEqual({ atk: ATK });
        expect(h.copies('protein')).toBe(3);
        // A replay of the same arrival is the same Pokémon, and gives nothing.
        await h.save().addToRoster('Mewtwo', 40, options);
        expect(h.copies('protein')).toBe(3);
    });

    it('the save takes no boost past the limit', async () => {
        const h = setup([member('a', 'Mewtwo', { atk: ATK - 1 })]);
        await h.save().applyStatBoost('a', 'atk', 1);
        await h.save().applyStatBoost('a', 'atk', 1);
        expect(h.boosts('a')).toEqual({ atk: ATK });
    });
});
