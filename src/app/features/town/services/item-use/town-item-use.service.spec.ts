import { boostLimit } from '../../../../shared/lib/permanent-boosts/boost-limits';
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
import { MIRROR_RIBBON_ID, getItemDef, tmItemId } from '../../../../shared/config/item-registry';
import { getPMDMove } from '../../../../shared/lib/pokemon-data';
import { TownItemUseService } from './town-item-use.service';
import { FusionService } from '../../../dungeon/services/fusion/fusion.service';
import { GenderItemService } from './gender-item.service';
import { ItemGrantService } from '../../../../core/services/grant/item-grant.service';
import { PartySessionService } from '../../../multiplayer/services/party-session.service';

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
    const reannounceIdentity = vi.fn(async () => undefined);
    const offerRoomFor = vi.fn(async () => false);
    const genderUse = vi.fn(async () => ({ kind: 'gender-changed' as const, name: 'Charmander', gender: 'F' as const }));
    const fusion = {
        fuse: vi.fn(async () => ({ kind: 'fused' as const, name: 'Kyurem', partner: 'Zekrom', form: 'Black Kyurem' })),
        separate: vi.fn(async () => ({ kind: 'refused' as const, reason: 'no-member' as const })),
        team: vi.fn(async () => 'the team'),
    };
    const forgetAnswer = { value: null as string | null };
    const opened: unknown[] = [];
    TestBed.configureTestingModule({
        providers: [
            { provide: DatabaseService, useValue: fake.service },
            { provide: TranslationService, useValue: { instant: (key: string) => key } },
            { provide: SyncService, useValue: { markDirty } },
            { provide: PartySessionService, useValue: { reannounceIdentity } },
            { provide: ItemGrantService, useValue: { offerRoomFor } },
            // Its own rules are `gender-item.service.spec.ts`'s.
            { provide: GenderItemService, useValue: { use: genderUse, blocks: async () => ({ boxed: 'away' }), asking: () => false } },
            // Its own rules are `fusion.service.spec.ts`'s.
            { provide: FusionService, useValue: fusion },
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
    return { use, fake, fusion, genderUse, markDirty, reannounceIdentity, offerRoomFor, forgetAnswer, opened, rosterRow, qty };
}

describe('TownItemUseService — the Mirror Ribbon (doc 111)', () => {
    it('is GenderItemService’s to use, from where it was opened', async () => {
        const h = setup({ storage: [{ itemId: MIRROR_RIBBON_ID, qty: 1, lockedQty: 0 }] });
        expect(await h.use.use(MIRROR_RIBBON_ID, 'storage', 'leader')).toMatchObject({ kind: 'gender-changed' });
        expect(h.genderUse).toHaveBeenCalledWith(MIRROR_RIBBON_ID, 'storage', 'leader');
        // Never given to hold.
        expect(h.rosterRow('leader').heldItem).toBeUndefined();
    });

    it('asks who cannot change for the ribbon alone', async () => {
        const h = setup();
        expect(await h.use.genderBlocks(getItemDef(MIRROR_RIBBON_ID)!, [])).toEqual({ boxed: 'away' });
        expect(await h.use.genderBlocks(getItemDef('power_band')!, [])).toEqual({});
    });
});

describe('TownItemUseService — the fusion tools (doc 113 §3)', () => {
    const bag = [{ itemId: 'dna_splicers', qty: 1 }];

    it('are FusionService’s to use: two named fuse, one named separates, and nobody is given one to hold', async () => {
        const h = setup({ bag });
        expect(await h.use.fuse('dna_splicers', 'storage', 'leader', 'boxed')).toMatchObject({ kind: 'fused', form: 'Black Kyurem' });
        expect(h.fusion.fuse).toHaveBeenCalledWith('dna_splicers', 'storage', 'leader', 'boxed');
        expect(await h.use.use('dna_splicers', 'bag', 'leader')).toEqual({ kind: 'refused', reason: 'no-member' });
        expect(h.fusion.separate).toHaveBeenCalledWith('leader');
        expect(h.rosterRow('leader').heldItem).toBeUndefined();
        expect(h.qty('pmdBag', 'dna_splicers')).toBe(1);
    });

    it('have a team to ask, and no other item has', async () => {
        const h = setup();
        expect(await h.use.fusionTeam(getItemDef('dna_splicers')!, [])).toBe('the team');
        expect(await h.use.fusionTeam(getItemDef('power_band')!, [])).toBeNull();
    });

    it('a held item is neither given to the partner inside nor taken for it', async () => {
        const h = setup({
            bag: [{ itemId: 'power_band', qty: 1 }],
            roster: [member('k', 'Kyurem', 0, { nickname: 'Frost', fusedWith: { id: 'z', species: 'Zekrom' } }), member('z', 'Zekrom', -1, { heldItem: 'special_band' })],
        });
        expect(await h.use.use('power_band', 'bag', 'z')).toEqual({ kind: 'refused', reason: 'fused', name: 'Zekrom', held: 'special_band', into: 'Frost' });
        expect([h.rosterRow('z').heldItem, h.qty('pmdBag', 'power_band')]).toEqual(['special_band', 1]);
        // The fused one may hold anything: it is a Kyurem like any other.
        expect(await h.use.use('power_band', 'bag', 'k')).toMatchObject({ kind: 'given', name: 'Frost' });
    });
});

describe('TownItemUseService — Gummis', () => {
    it('a Gummi from the bag raises IQ by the type rule and spends one copy', async () => {
        const h = setup({ bag: [{ itemId: 'grass_gummi', qty: 3 }] });
        // Bulbasaur is Grass: its favourite, +5 (pmd-gummi.ts).
        const outcome = await h.use.use('grass_gummi', 'bag', 'partner');
        expect(outcome).toEqual({
            kind: 'fed',
            name: 'Bulbasaur',
            eaten: 1,
            asked: 1,
            gain: 5,
            iq: 45,
            atCap: false,
            skills: [],
        });
        expect(h.rosterRow('partner').iq).toBe(45);
        expect(h.qty('pmdBag', 'grass_gummi')).toBe(2);
        expect(h.markDirty).toHaveBeenCalledTimes(1);
    });

    it('the gain is the same number the dungeon and the team desk use', async () => {
        const h = setup({ bag: [{ itemId: 'water_gummi', qty: 1 }] });
        const partner = h.rosterRow('partner');
        const expected = h.use.gainFor(partner, 'water_gummi');
        const outcome = await h.use.use('water_gummi', 'bag', 'partner');
        expect(outcome).toMatchObject({ kind: 'fed', gain: expected });
    });

    it('any roster member, not only the party: a boxed Pokémon eats from storage', async () => {
        const h = setup({ storage: [{ itemId: 'wonder_gummi', qty: 2, lockedQty: 0 }] });
        const outcome = await h.use.use('wonder_gummi', 'storage', 'boxed');
        expect(outcome).toMatchObject({ kind: 'fed', gain: 15, iq: 15 });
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

    /** Gummis by the handful (owner, 2026-12-06): one spend, one roster write, one outcome. */
    it('feeds a count in one go and names the IQ skills it unlocked', async () => {
        const h = setup({ bag: [{ itemId: 'grass_gummi', qty: 30 }] });
        const outcome = await h.use.use('grass_gummi', 'bag', 'partner', undefined, 12);
        // Bulbasaur (group F) from IQ 40: +5 a Gummi, twelve of them.
        expect(outcome).toEqual({
            kind: 'fed',
            name: 'Bulbasaur',
            eaten: 12,
            asked: 12,
            gain: 60,
            iq: 100,
            atCap: false,
            skills: ['PP Saver', 'Self-Curer'],
        });
        expect(h.rosterRow('partner').iq).toBe(100);
        expect(h.qty('pmdBag', 'grass_gummi')).toBe(18);
        expect(h.markDirty).toHaveBeenCalledTimes(1);
    });

    it('stops at the IQ cap and spends only what it ate', async () => {
        const h = setup({
            roster: [member('partner', 'Bulbasaur', 1, { iq: 990 })],
            storage: [{ itemId: 'grass_gummi', qty: 40, lockedQty: 0 }],
        });
        const outcome = await h.use.use('grass_gummi', 'storage', 'partner', undefined, 40);
        expect(outcome).toMatchObject({ kind: 'fed', eaten: 2, asked: 40, gain: 9, iq: 999, atCap: true });
        expect(h.qty('pmdStorage', 'grass_gummi')).toBe(38);
    });

    it('a count above the copies on hand spends nothing', async () => {
        const h = setup({ bag: [{ itemId: 'grass_gummi', qty: 3 }] });
        expect(await h.use.use('grass_gummi', 'bag', 'partner', undefined, 5)).toEqual({ kind: 'refused', reason: 'missing' });
        expect(h.rosterRow('partner').iq).toBe(40);
        expect(h.qty('pmdBag', 'grass_gummi')).toBe(3);
    });

    it('an item with no town use is refused and spent nowhere', async () => {
        const h = setup({ bag: [{ itemId: 'oran_berry', qty: 1 }] });
        expect(await h.use.use('oran_berry', 'bag', 'leader')).toEqual({ kind: 'refused', reason: 'unusable' });
        expect(h.qty('pmdBag', 'oran_berry')).toBe(1);
    });
});

/** Vitamins from the bag in town, as Gummis are (owner, 2026-12-22). */
describe('TownItemUseService — vitamins', () => {
    it('a Zinc from the bag raises Sp. Def for good and spends one copy', async () => {
        const h = setup({
            roster: [member('partner', 'Bulbasaur', 1, { iq: 40, statBoosts: { spDef: 2, atk: 1 } })],
            bag: [{ itemId: 'zinc', qty: 3 }],
        });
        expect(await h.use.use('zinc', 'bag', 'partner')).toEqual({
            kind: 'boosted',
            name: 'Bulbasaur',
            itemId: 'zinc',
            stat: 'spDef',
            asked: 1,
            eaten: 1,
            amount: 1,
        });
        expect(h.rosterRow('partner').statBoosts).toEqual({ spDef: 3, atk: 1 });
        expect(h.rosterRow('partner').iq).toBe(40);
        expect(h.qty('pmdBag', 'zinc')).toBe(2);
        expect(h.markDirty).toHaveBeenCalledTimes(1);
    });

    it('a handful goes in one spend, from storage and to a boxed Pokémon too', async () => {
        const h = setup({ storage: [{ itemId: 'protein', qty: 5, lockedQty: 0 }] });
        const outcome = await h.use.use('protein', 'storage', 'boxed', undefined, 4);
        expect(outcome).toMatchObject({ kind: 'boosted', stat: 'atk', eaten: 4, amount: 4 });
        expect(h.rosterRow('boxed').statBoosts).toEqual({ atk: 4 });
        expect(h.qty('pmdStorage', 'protein')).toBe(1);
        expect(h.markDirty).toHaveBeenCalledTimes(1);
    });

    it('at the limit it is refused by name, nothing spent', async () => {
        const h = setup({
            roster: [member('partner', 'Bulbasaur', 1, { statBoosts: { spDef: boostLimit('Bulbasaur', 'spDef') } })],
            bag: [{ itemId: 'zinc', qty: 2 }],
        });
        expect(await h.use.use('zinc', 'bag', 'partner')).toEqual({ kind: 'refused', reason: 'stat-max', name: 'Bulbasaur' });
        expect(h.qty('pmdBag', 'zinc')).toBe(2);
    });

    it('a stuck copy, too few copies or a Pokémon gone spends nothing', async () => {
        const h = setup({ bag: [{ itemId: 'iron', qty: 1, stickyQty: 1 }, { itemId: 'zinc', qty: 2 }] });
        expect(await h.use.use('iron', 'bag', 'partner')).toEqual({ kind: 'refused', reason: 'missing' });
        expect(await h.use.use('zinc', 'bag', 'partner', undefined, 3)).toEqual({ kind: 'refused', reason: 'missing' });
        expect(await h.use.use('zinc', 'bag', 'gone')).toEqual({ kind: 'refused', reason: 'no-member' });
        expect(h.rosterRow('partner').statBoosts).toBeUndefined();
        expect(h.qty('pmdBag', 'iron')).toBe(1);
        expect(h.qty('pmdBag', 'zinc')).toBe(2);
        expect(h.markDirty).not.toHaveBeenCalled();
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
                data: { speciesName: 'Bulbasaur', newMove: MOVE, currentMoves: four, user: { species: 'Bulbasaur' } },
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

/** Give from the Bag and from Kangaskhan's counter (owner, 2026-12-06): Chansey's swap. */
describe('TownItemUseService — held items', () => {
    it('gives one from the bag to a Pokémon holding nothing', async () => {
        const h = setup({ bag: [{ itemId: 'power_band', qty: 2 }] });
        expect(await h.use.use('power_band', 'bag', 'boxed')).toEqual({
            kind: 'given',
            name: 'Geodude',
            itemId: 'power_band',
            swapped: null,
        });
        expect(h.rosterRow('boxed').heldItem).toBe('power_band');
        expect(h.qty('pmdBag', 'power_band')).toBe(1);
        expect(h.markDirty).toHaveBeenCalled();
        // Not the leader: presence is untouched.
        expect(h.reannounceIdentity).not.toHaveBeenCalled();
    });

    it('swaps from storage: what it held goes into the bag, and the leader re-announces', async () => {
        const h = setup({
            roster: [member('leader', 'Charmander', 0, { heldItem: 'power_band' })],
            storage: [{ itemId: 'special_band', qty: 1, lockedQty: 0 }],
        });
        expect(await h.use.use('special_band', 'storage', 'leader')).toMatchObject({
            kind: 'given',
            swapped: 'power_band',
        });
        expect(h.rosterRow('leader').heldItem).toBe('special_band');
        expect(h.qty('pmdStorage', 'special_band')).toBe(0);
        expect(h.qty('pmdBag', 'power_band')).toBe(1);
        expect(h.reannounceIdentity).toHaveBeenCalledTimes(1);
    });

    it('a stuck held item does not come off: nothing moves', async () => {
        const h = setup({
            roster: [member('boxed', 'Geodude', -1, { heldItem: 'power_band', heldItemSticky: true })],
            bag: [{ itemId: 'special_band', qty: 1 }],
        });
        expect(await h.use.use('special_band', 'bag', 'boxed')).toMatchObject({ kind: 'refused', reason: 'stuck', held: 'power_band' });
        expect(h.rosterRow('boxed').heldItem).toBe('power_band');
        expect(h.qty('pmdBag', 'special_band')).toBe(1);
    });

    it('the same item it already holds is refused, and nothing is spent', async () => {
        const h = setup({
            roster: [member('boxed', 'Geodude', -1, { heldItem: 'power_band' })],
            bag: [{ itemId: 'power_band', qty: 1 }],
        });
        expect(await h.use.use('power_band', 'bag', 'boxed')).toMatchObject({ kind: 'refused', reason: 'same' });
        expect(h.qty('pmdBag', 'power_band')).toBe(1);
    });

    it('no copy left in storage spends nothing and puts nothing in the bag', async () => {
        const h = setup({ roster: [member('boxed', 'Geodude', -1, { heldItem: 'power_band' })] });
        expect(await h.use.use('special_band', 'storage', 'boxed')).toMatchObject({ kind: 'refused', reason: 'missing' });
        expect(h.rosterRow('boxed').heldItem).toBe('power_band');
        expect(h.qty('pmdBag', 'power_band')).toBe(0);
    });
});
