import { TestBed } from '@angular/core/testing';
import { TranslationService } from '@singularity/ngx-utils';
import { NEVER } from 'rxjs';
import { describe, expect, it, vi } from 'vitest';
import { GAME_CLOCK } from '../../../../core/services/clock/game-clock';
import { DatabaseService } from '../../../../core/services/database/database.service';
import { fakeDatabaseService } from '../../../../core/services/database/database.testing';
import { DialogService } from '../../../../core/services/dialog/dialog.service';
import { SaveService } from '../../../../core/services/save/save.service';
import { SyncService } from '../../../../core/services/sync/sync.service';
import { MAX_IQ } from '../../../../shared/lib/pokemon-data';
import { BERRY_JUICE_SETTING, type BerryPile } from '../../lib/berry-juice/berry-juice';
import { BerryJuiceService } from './berry-juice.service';

/**
 * Berry juice over the REAL SaveService on an in-memory save: the berries
 * leave from where they were taken, the IQ rises, and the day's count holds
 * wherever the save is opened. The arithmetic is `berry-juice.spec.ts`'s.
 */
type Row = Record<string, unknown>;

const DAY = new Date('2026-12-22T17:00:00Z');
const NEXT_DAY = new Date('2026-12-23T17:00:00Z');

const mon = (id: string, extra: Row = {}): Row => ({
    id,
    species: 'Bulbasaur',
    dexNo: 1,
    level: 10,
    xp: 0,
    moves: ['Tackle'],
    partySlot: id === 'leader' ? 0 : -1,
    isBossRecruit: false,
    recruitedAt: '2026-12-09T00:00:00.000Z',
    ...extra,
});

const put = (itemId: string, count: number, source: BerryPile['source'] = 'bag'): BerryPile => ({ itemId, source, count });

function harness(seed: { roster?: Row[]; bag?: Row[]; storage?: Row[]; settings?: Row } = {}) {
    const db = fakeDatabaseService({
        profile: [{ id: 'main', rankPoints: 0, money: 0, storyFlags: {}, updatedAt: '', settings: { other: 'kept', ...seed.settings } }],
        roster: seed.roster ?? [mon('leader')],
        bag: seed.bag ?? [],
        storage: seed.storage ?? [],
        townRecords: [{ id: 'main' }],
    });
    const markDirty = vi.fn();
    let now = DAY;
    /** The page as it opens on this save: a boot, or a reload. */
    const open = () => {
        TestBed.resetTestingModule();
        TestBed.configureTestingModule({
            providers: [
                { provide: DatabaseService, useValue: db.service },
                { provide: TranslationService, useValue: { instant: (key: string) => key } },
                { provide: DialogService, useValue: { open: () => ({ closed: NEVER }) } },
                { provide: SyncService, useValue: { markDirty } },
                { provide: GAME_CLOCK, useValue: { now: () => now } },
            ],
        });
        return { juice: TestBed.inject(BerryJuiceService), save: TestBed.inject(SaveService) };
    };
    const count = (rows: Row[], itemId: string, field = 'qty') => Number(rows.find(row => row['itemId'] === itemId)?.[field] ?? 0);
    return {
        ...open(),
        open,
        db,
        markDirty,
        at: (date: Date) => (now = date),
        bag: (itemId: string) => count(db.collections.pmdBag.rows, itemId),
        storage: (itemId: string, field?: string) => count(db.collections.pmdStorage.rows, itemId, field),
        iq: (id = 'leader') => db.collections.pmdRoster.rows.find(row => row['id'] === id)?.['iq'] ?? 0,
        settings: () => db.collections.pmdProfile.rows[0]['settings'] as Row,
    };
}

describe('BerryJuiceService', () => {
    it('blends mixed kinds from the bag and storage, and leaves the berry over', async () => {
        const h = harness({
            roster: [mon('leader', { iq: 40 })],
            bag: [{ itemId: 'pecha_berry', qty: 4 }],
            storage: [{ itemId: 'rawst_berry', qty: 9, lockedQty: 5 }],
        });
        const outcome = await h.juice.drink('leader', [put('pecha_berry', 4), put('rawst_berry', 3, 'storage')]);
        expect(outcome).toMatchObject({ kind: 'drank', name: 'Bulbasaur', used: 6, gain: 2, iq: 42 });
        expect([h.bag('pecha_berry'), h.storage('rawst_berry'), h.storage('rawst_berry', 'lockedQty')]).toEqual([0, 7, 5]);
        expect(h.iq()).toBe(42);
        expect(h.settings()).toEqual({ other: 'kept', [BERRY_JUICE_SETTING]: '2026-12-22|6' });
        expect(await h.juice.leftToday()).toBe(24);
        expect(h.markDirty).toHaveBeenCalledTimes(1);
    });

    it('gives nothing and takes nothing for fewer than three', async () => {
        const h = harness({ bag: [{ itemId: 'pecha_berry', qty: 2 }] });
        expect(await h.juice.drink('leader', [put('pecha_berry', 2)])).toEqual({ kind: 'refused', reason: 'too-few' });
        expect([h.bag('pecha_berry'), h.iq(), await h.juice.leftToday()]).toEqual([2, 0, 30]);
        expect(h.markDirty).not.toHaveBeenCalled();
    });

    it('never touches stuck copies, the locked bin, a held berry or another item', async () => {
        const h = harness({
            roster: [mon('leader', { heldItem: 'pecha_berry' })],
            bag: [{ itemId: 'pecha_berry', qty: 5, stickyQty: 3 }, { itemId: 'lum_berry', qty: 3 }],
            storage: [{ itemId: 'cheri_berry', qty: 0, lockedQty: 6 }],
        });
        const missing = { kind: 'refused', reason: 'missing' };
        expect(await h.juice.drink('leader', [put('pecha_berry', 3)])).toEqual(missing);
        expect(await h.juice.drink('leader', [put('cheri_berry', 3, 'storage')])).toEqual(missing);
        expect(await h.juice.drink('leader', [put('cheri_berry', 3, 'storageLocked' as 'storage')])).toEqual(missing);
        expect(await h.juice.drink('leader', [put('lum_berry', 3)])).toEqual(missing);
        expect([h.bag('pecha_berry'), h.bag('lum_berry'), h.storage('cheri_berry', 'lockedQty')]).toEqual([5, 3, 6]);
        expect(h.db.collections.pmdRoster.rows[0]['heldItem']).toBe('pecha_berry');
        expect([h.iq(), await h.juice.leftToday()]).toEqual([0, 30]);
    });

    it('stops at 30 a day across Pokémon and a reload, and starts again the next game day', async () => {
        const h = harness({ roster: [mon('leader'), mon('boxed')], bag: [{ itemId: 'chesto_berry', qty: 90 }] });
        expect(await h.juice.drink('leader', [put('chesto_berry', 27)])).toMatchObject({ gain: 9 });
        const back = h.open();
        expect(await back.juice.leftToday()).toBe(3);
        expect(await back.juice.drink('boxed', [put('chesto_berry', 6)])).toEqual({ kind: 'refused', reason: 'day-limit' });
        expect([h.bag('chesto_berry'), h.iq('boxed')]).toEqual([63, 0]);
        expect(await back.juice.drink('boxed', [put('chesto_berry', 3)])).toMatchObject({ gain: 1 });
        expect(await back.juice.leftToday()).toBe(0);
        h.at(NEXT_DAY);
        expect(await back.juice.leftToday()).toBe(30);
    });

    it('two presses at once cannot pass the limit together', async () => {
        const h = harness({ bag: [{ itemId: 'chesto_berry', qty: 60 }], settings: { [BERRY_JUICE_SETTING]: '2026-12-22|24' } });
        const outcomes = await Promise.all([1, 2].map(() => h.juice.drink('leader', [put('chesto_berry', 6)])));
        expect(outcomes.filter(outcome => outcome.kind === 'drank')).toHaveLength(1);
        expect([h.bag('chesto_berry'), h.iq(), await h.juice.leftToday()]).toEqual([54, 2, 0]);
    });

    it('is in the save another device restores', async () => {
        const first = harness({ bag: [{ itemId: 'chesto_berry', qty: 30 }] });
        await first.juice.drink('leader', [put('chesto_berry', 30)]);
        const other = harness({ settings: JSON.parse(JSON.stringify(first.settings())) as Row });
        expect(await other.juice.leftToday()).toBe(0);
    });

    it('brings a stamp from a clock wound back to today, so tomorrow is a new day', async () => {
        const h = harness({ settings: { [BERRY_JUICE_SETTING]: '2026-12-23|30' } });
        expect(await h.juice.leftToday()).toBe(0);
        expect(h.settings()[BERRY_JUICE_SETTING]).toBe('2026-12-22|30');
        h.at(NEXT_DAY);
        expect(await h.juice.leftToday()).toBe(30);
    });

    it('spends only what reaches the IQ cap, and nothing at it', async () => {
        const h = harness({ roster: [mon('leader', { iq: MAX_IQ - 1 })], bag: [{ itemId: 'aspear_berry', qty: 12 }] });
        expect(await h.juice.drink('leader', [put('aspear_berry', 12)])).toMatchObject({ used: 3, gain: 1, iq: MAX_IQ });
        expect(await h.juice.drink('leader', [put('aspear_berry', 9)])).toEqual({ kind: 'refused', reason: 'iq-max' });
        expect([h.bag('aspear_berry'), await h.juice.leftToday()]).toEqual([9, 27]);
    });

    it('refuses a Pokémon that is gone', async () => {
        const h = harness({ bag: [{ itemId: 'aspear_berry', qty: 3 }] });
        expect(await h.juice.drink('nobody', [put('aspear_berry', 3)])).toEqual({ kind: 'refused', reason: 'no-member' });
        expect(h.bag('aspear_berry')).toBe(3);
    });
});
