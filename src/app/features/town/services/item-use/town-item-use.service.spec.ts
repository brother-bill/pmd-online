import { describe, expect, it, vi } from 'vitest';
import { TestBed } from '@angular/core/testing';
import { of } from 'rxjs';
import { TranslationService } from '@singularity/ngx-utils';
import { DatabaseService, type PmdRosterEntry } from '../../../../core/services/database/database.service';
import { fakeDatabaseService } from '../../../../core/services/database/database.testing';
import { DialogService } from '../../../../core/services/dialog/dialog.service';
import { SaveService } from '../../../../core/services/save/save.service';
import { SyncService } from '../../../../core/services/sync/sync.service';
import { CrashReportService } from '../../../../core/services/crash-report/crash-report.service';
import { MOVE_REPLACE_DIALOG } from '../../../../core/dialogs/move-replace.dialog';
import { getItemDef, tmItemId } from '../../../../shared/config/item-registry';
import { getPMDMove } from '../../../../shared/lib/pokemon-data';
import { TownItemUseService } from './town-item-use.service';

/**
 * Gummis and TMs used in town (owner-approved request, 2026-12-04), over the
 * REAL SaveService on an in-memory save: what has to hold is the dungeon's
 * rule, applied to the roster entry, and the copy spent from exactly where
 * it was taken, once, and never when the use did nothing.
 */

type Row = Record<string, unknown>;

const TM = tmItemId('Energy Ball');
const MOVE = 'Energy Ball';

const member = (id: string, species: string, partySlot: number, extra: Partial<PmdRosterEntry> = {}): Row => ({
    id,
    species,
    dexNo: 1,
    level: 10,
    xp: 0,
    moves: ['Tackle', 'Growl'],
    partySlot,
    isBossRecruit: false,
    recruitedAt: '2026-12-04T00:00:00.000Z',
    ...extra,
});

function setup(seed: { roster?: Row[]; bag?: Row[]; storage?: Row[] } = {}) {
    const fake = fakeDatabaseService({
        profile: [{ id: 'main', rankPoints: 0, money: 0, storyFlags: {}, updatedAt: '' }],
        roster: seed.roster ?? [
            member('leader', 'Charmander', 0),
            member('partner', 'Bulbasaur', 1, { iq: 40 }),
            member('boxed', 'Geodude', -1),
        ],
        bag: seed.bag ?? [],
        storage: seed.storage ?? [],
        townRecords: [{ id: 'main' }],
    });
    const markDirty = vi.fn();
    const forgetAnswer = { value: null as string | null };
    const opened: unknown[] = [];
    TestBed.configureTestingModule({
        providers: [
            { provide: DatabaseService, useValue: fake.service },
            { provide: TranslationService, useValue: { instant: (key: string) => key } },
            { provide: SyncService, useValue: { markDirty } },
            { provide: CrashReportService, useValue: { reportRejection: () => () => undefined } },
            {
                provide: DialogService,
                useValue: {
                    openDialog: (key: unknown, config: { data: unknown }, options: unknown) => {
                        opened.push({ key, data: config.data, options });
                        return { closed: of(forgetAnswer.value) };
                    },
                },
            },
        ],
    });
    const use = TestBed.inject(TownItemUseService);
    const rosterRow = (id: string) => fake.collections.pmdRoster.rows.find(r => r['id'] === id) as unknown as PmdRosterEntry;
    const qty = (collection: 'pmdBag' | 'pmdStorage', itemId: string, field = 'qty') =>
        (fake.collections[collection].rows.find(r => r['itemId'] === itemId)?.[field] as number | undefined) ?? 0;
    return { use, fake, markDirty, forgetAnswer, opened, rosterRow, qty };
}

describe('TownItemUseService — Gummis', () => {
    it('a Gummi from the bag raises IQ by the type rule and spends one copy', async () => {
        const h = setup({ bag: [{ itemId: 'grass_gummi', qty: 3 }] });
        // Bulbasaur is Grass: its favourite, +5 (pmd-gummi.ts).
        const outcome = await h.use.use('grass_gummi', 'bag', 'partner');
        expect(outcome).toEqual({ kind: 'iq', name: 'Bulbasaur', gain: 5, iq: 45 });
        expect(h.rosterRow('partner').iq).toBe(45);
        expect(h.qty('pmdBag', 'grass_gummi')).toBe(2);
        expect(h.markDirty).toHaveBeenCalledTimes(1);
    });

    it('the gain is the same number the dungeon and the team desk use', async () => {
        const h = setup({ bag: [{ itemId: 'water_gummi', qty: 1 }] });
        const partner = h.rosterRow('partner');
        const expected = h.use.gainFor(partner, 'water_gummi');
        const outcome = await h.use.use('water_gummi', 'bag', 'partner');
        expect(outcome).toMatchObject({ kind: 'iq', gain: expected });
    });

    it('any roster member, not only the party: a boxed Pokémon eats from storage', async () => {
        const h = setup({ storage: [{ itemId: 'wonder_gummi', qty: 2, lockedQty: 0 }] });
        const outcome = await h.use.use('wonder_gummi', 'storage', 'boxed');
        expect(outcome).toMatchObject({ kind: 'iq', gain: 15, iq: 15 });
        expect(h.qty('pmdStorage', 'wonder_gummi')).toBe(1);
    });

    it("storage's locked bin spends its own copies, not the free ones", async () => {
        const h = setup({ storage: [{ itemId: 'nectar', qty: 1, lockedQty: 2 }] });
        await h.use.use('nectar', 'storageLocked', 'leader');
        expect(h.qty('pmdStorage', 'nectar')).toBe(1);
        expect(h.qty('pmdStorage', 'nectar', 'lockedQty')).toBe(1);
        expect(h.rosterRow('leader').iq).toBe(10);
    });

    it('a stuck bag copy cannot be eaten: nothing is spent and IQ stays', async () => {
        const h = setup({ bag: [{ itemId: 'grass_gummi', qty: 1, stickyQty: 1 }] });
        expect(await h.use.available('grass_gummi', 'bag')).toBe(0);
        expect(await h.use.use('grass_gummi', 'bag', 'partner')).toEqual({ kind: 'refused', reason: 'missing' });
        expect(h.rosterRow('partner').iq).toBe(40);
        expect(h.qty('pmdBag', 'grass_gummi')).toBe(1);
        expect(h.markDirty).not.toHaveBeenCalled();
    });

    it('a Pokémon no longer on the roster spends nothing', async () => {
        const h = setup({ bag: [{ itemId: 'grass_gummi', qty: 1 }] });
        expect(await h.use.use('grass_gummi', 'bag', 'gone')).toEqual({ kind: 'refused', reason: 'no-member' });
        expect(h.qty('pmdBag', 'grass_gummi')).toBe(1);
    });

    it('an item with no town use is refused and spent nowhere', async () => {
        const h = setup({ bag: [{ itemId: 'oran_berry', qty: 1 }] });
        expect(await h.use.use('oran_berry', 'bag', 'leader')).toEqual({ kind: 'refused', reason: 'unusable' });
        expect(h.qty('pmdBag', 'oran_berry')).toBe(1);
    });
});

describe('TownItemUseService — TMs', () => {
    it('a free slot learns the move: appended, links trimmed, one disc spent', async () => {
        const h = setup({ bag: [{ itemId: TM, qty: 1 }] });
        const outcome = await h.use.use(TM, 'bag', 'partner');
        expect(outcome).toEqual({ kind: 'learned', name: 'Bulbasaur', move: MOVE, forgot: null });
        expect(h.rosterRow('partner').moves).toEqual(['Tackle', 'Growl', MOVE]);
        expect(h.rosterRow('partner').moveLinks).toEqual([false, false]);
        expect(h.qty('pmdBag', TM)).toBe(0);
        // No keep-4 prompt with room to spare.
        expect(h.opened).toEqual([]);
    });

    it('a full moveset opens the keep-4 prompt and swaps the chosen slot in place', async () => {
        const four = ['Tackle', 'Growl', 'Vine Whip', 'Razor Leaf'];
        const h = setup({
            roster: [member('partner', 'Bulbasaur', 1, { moves: four, pp: [30, 2, 20, 21], moveLinks: [true, false, false] })],
            storage: [{ itemId: TM, qty: 1, lockedQty: 0 }],
        });
        h.forgetAnswer.value = 'Growl';
        const outcome = await h.use.use(TM, 'storage', 'partner');
        expect(outcome).toEqual({ kind: 'learned', name: 'Bulbasaur', move: MOVE, forgot: 'Growl' });
        expect(h.opened).toEqual([
            {
                key: MOVE_REPLACE_DIALOG,
                data: { speciesName: 'Bulbasaur', newMove: MOVE, currentMoves: four },
                options: { prompt: true },
            },
        ]);
        const after = h.rosterRow('partner');
        expect(after.moves).toEqual(['Tackle', MOVE, 'Vine Whip', 'Razor Leaf']);
        // The link the player set on the first gap stays on it.
        expect(after.moveLinks).toEqual([true, false, false]);
        expect(after.pp).toEqual([30, getPMDMove(MOVE).pp, 20, 21]);
        expect(h.qty('pmdStorage', TM)).toBe(0);
    });

    it('keeping the moveset keeps the disc', async () => {
        const four = ['Tackle', 'Growl', 'Vine Whip', 'Razor Leaf'];
        const h = setup({ roster: [member('partner', 'Bulbasaur', 1, { moves: four })], bag: [{ itemId: TM, qty: 1 }] });
        h.forgetAnswer.value = null;
        expect(await h.use.use(TM, 'bag', 'partner')).toEqual({ kind: 'refused', reason: 'kept' });
        expect(h.rosterRow('partner').moves).toEqual(four);
        expect(h.qty('pmdBag', TM)).toBe(1);
        expect(h.markDirty).not.toHaveBeenCalled();
    });

    it("a species that can't learn it, or one that knows it, keeps the disc", async () => {
        const h = setup({
            roster: [member('leader', 'Charmander', 0), member('partner', 'Bulbasaur', 1, { moves: [MOVE] })],
            bag: [{ itemId: TM, qty: 1 }],
        });
        expect(await h.use.use(TM, 'bag', 'leader')).toEqual({ kind: 'refused', reason: 'cannot' });
        expect(await h.use.use(TM, 'bag', 'partner')).toEqual({ kind: 'refused', reason: 'knows' });
        expect(h.qty('pmdBag', TM)).toBe(1);
    });

    it('moves that changed while the prompt was up spend nothing', async () => {
        const four = ['Tackle', 'Growl', 'Vine Whip', 'Razor Leaf'];
        const h = setup({ roster: [member('partner', 'Bulbasaur', 1, { moves: four })], bag: [{ itemId: TM, qty: 1 }] });
        const save = TestBed.inject(SaveService);
        const outcome = await h.use.use(TM, 'bag', 'partner', async () => {
            // Another tab (or the relearner) rewrote the set meanwhile.
            await save.updateRosterEntry('partner', { moves: ['Tackle', 'Leech Seed', 'Vine Whip', 'Razor Leaf'] });
            return 'Growl';
        });
        expect(outcome).toEqual({ kind: 'refused', reason: 'stale' });
        expect(h.rosterRow('partner').moves).toEqual(['Tackle', 'Leech Seed', 'Vine Whip', 'Razor Leaf']);
        expect(h.qty('pmdBag', TM)).toBe(1);
    });

    it('no disc where it was taken from asks nothing and spends nothing', async () => {
        const h = setup({ roster: [member('partner', 'Bulbasaur', 1, { moves: ['Tackle', 'Growl', 'Vine Whip', 'Razor Leaf'] })] });
        const ask = vi.fn(async () => 'Growl');
        expect(await h.use.use(TM, 'bag', 'partner', ask)).toEqual({ kind: 'refused', reason: 'missing' });
        expect(ask).not.toHaveBeenCalled();
    });

    it('learnability is read once per species', async () => {
        const h = setup({
            roster: [
                member('a', 'Bulbasaur', 0),
                member('b', 'Bulbasaur', -1),
                member('c', 'Geodude', -1),
            ],
        });
        const save = TestBed.inject(SaveService);
        const def = getItemDef(TM);
        if (!def) throw new Error('no TM');
        const answers = await h.use.learnability(def, await save.getRoster());
        expect(answers).toEqual({ a: true, b: true, c: false });
    });
});
