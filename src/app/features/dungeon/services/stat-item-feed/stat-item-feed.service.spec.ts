import { describe, expect, it, vi } from 'vitest';
import { TestBed } from '@angular/core/testing';
import { of } from 'rxjs';
import { TranslationService } from '@singularity/ngx-utils';
import { DatabaseService, type PmdRosterEntry } from '../../../../core/services/database/database.service';
import { fakeDatabaseService } from '../../../../core/services/database/database.testing';
import { levelCapPatch } from '../../../../core/services/database/level-cap-repair';
import { DialogService } from '../../../../core/services/dialog/dialog.service';
import { SaveService } from '../../../../core/services/save/save.service';
import { SyncService } from '../../../../core/services/sync/sync.service';
import { CrashReportService } from '../../../../core/services/crash-report/crash-report.service';
import { ItemGrantService } from '../../../../core/services/grant/item-grant.service';
import { MOVE_REPLACE_DIALOG } from '../../../../core/dialogs/move-replace.dialog';
import { BALANCE } from '../../../../shared/config/balance.config';
import { boostLimit } from '../../../../shared/lib/permanent-boosts/boost-limits';
import { getPMDMove } from '../../../../shared/lib/pokemon-data';
import { PartySessionService } from '../../../multiplayer/services/party-session.service';
import { xpForLevel } from '../../lib/progression';
import { StatItemFeedService } from './stat-item-feed.service';

/**
 * Spinda's juice bar (owner, 2026-12-09, #6030) over the REAL SaveService
 * on an in-memory save: what has to hold is the dungeon's rule applied to
 * the roster entry, the copies spent from exactly where they were taken,
 * once, and nothing spent when the feed did nothing.
 */

type Row = Record<string, unknown>;

const FOUR = ['Tackle', 'Growl', 'Vine Whip', 'Leech Seed'];

const member = (id: string, species: string, partySlot: number, extra: Partial<PmdRosterEntry> = {}): Row => ({
    id,
    species,
    dexNo: 1,
    level: 10,
    xp: xpForLevel(10),
    moves: ['Tackle', 'Growl'],
    partySlot,
    isBossRecruit: false,
    recruitedAt: '2026-12-09T00:00:00.000Z',
    ...extra,
});

function setup(seed: { roster?: Row[]; bag?: Row[]; storage?: Row[] } = {}) {
    const fake = fakeDatabaseService({
        profile: [{ id: 'main', rankPoints: 0, money: 0, storyFlags: {}, updatedAt: '' }],
        roster: seed.roster ?? [member('leader', 'Charmander', 0), member('partner', 'Bulbasaur', 1)],
        bag: seed.bag ?? [],
        storage: seed.storage ?? [],
        townRecords: [{ id: 'main' }],
    });
    const markDirty = vi.fn();
    const forgetAnswers: (string | null)[] = [];
    const opened: unknown[] = [];
    TestBed.configureTestingModule({
        providers: [
            { provide: DatabaseService, useValue: fake.service },
            { provide: TranslationService, useValue: { instant: (key: string) => key } },
            { provide: SyncService, useValue: { markDirty } },
            { provide: PartySessionService, useValue: { reannounceIdentity: vi.fn(async () => undefined) } },
            { provide: ItemGrantService, useValue: { offerRoomFor: vi.fn(async () => false) } },
            { provide: CrashReportService, useValue: { reportRejection: () => () => undefined } },
            {
                provide: DialogService,
                useValue: {
                    openDialog: (key: unknown, config: { data: unknown }, options: unknown) => {
                        opened.push({ key, data: config.data, options });
                        return { closed: of(forgetAnswers.shift() ?? null) };
                    },
                },
            },
        ],
    });
    const feeds = TestBed.inject(StatItemFeedService);
    const rosterRow = (id: string) => fake.collections.pmdRoster.rows.find(r => r['id'] === id) as unknown as PmdRosterEntry;
    const qty = (collection: 'pmdBag' | 'pmdStorage', itemId: string, field = 'qty') =>
        (fake.collections[collection].rows.find(r => r['itemId'] === itemId)?.[field] as number | undefined) ?? 0;
    return { feeds, markDirty, forgetAnswers, opened, rosterRow, qty };
}

describe('StatItemFeedService — vitamins and the Life Seed', () => {
    it('a vitamin by the handful: one spend, the stat raised once per copy', async () => {
        const h = setup({
            roster: [member('partner', 'Bulbasaur', 1, { statBoosts: { atk: 2 } })],
            bag: [{ itemId: 'protein', qty: 10 }],
        });
        const outcome = await h.feeds.feed('partner', 'protein', 'bag', { qty: 6 });
        expect(outcome).toEqual({ kind: 'boosted', name: 'Bulbasaur', itemId: 'protein', stat: 'atk', asked: 6, eaten: 6, amount: 6 });
        expect(h.rosterRow('partner').statBoosts).toEqual({ atk: 8 });
        expect(h.qty('pmdBag', 'protein')).toBe(4);
        expect(h.markDirty).toHaveBeenCalledTimes(1);
    });

    it("the Life Seed raises max HP by the registry's amount, from storage's locked bin", async () => {
        const h = setup({ storage: [{ itemId: 'life_seed', qty: 1, lockedQty: 2 }] });
        const outcome = await h.feeds.feed('leader', 'life_seed', 'storageLocked');
        expect(outcome).toEqual({
            kind: 'boosted',
            name: 'Charmander',
            itemId: 'life_seed',
            stat: 'maxHp',
            asked: 1,
            eaten: 1,
            amount: BALANCE.lifeSeedMaxHp,
        });
        expect(h.rosterRow('leader').statBoosts).toEqual({ maxHp: BALANCE.lifeSeedMaxHp });
        expect(h.qty('pmdStorage', 'life_seed')).toBe(1);
        expect(h.qty('pmdStorage', 'life_seed', 'lockedQty')).toBe(1);
    });

    it('a handful stops at the limit, and spends only what counted', async () => {
        const limit = boostLimit('Bulbasaur', 'atk');
        const h = setup({
            roster: [member('partner', 'Bulbasaur', 1, { statBoosts: { atk: limit - 2 } })],
            bag: [{ itemId: 'protein', qty: 10 }],
        });
        expect(await h.feeds.feed('partner', 'protein', 'bag', { qty: 6 })).toMatchObject({ kind: 'boosted', asked: 6, eaten: 2, amount: 2 });
        expect(h.rosterRow('partner').statBoosts).toEqual({ atk: limit });
        expect(h.qty('pmdBag', 'protein')).toBe(8);
    });

    it('at the limit a vitamin and a Life Seed are refused, nothing spent', async () => {
        const hp = Math.ceil(boostLimit('Bulbasaur', 'maxHp') / BALANCE.lifeSeedMaxHp) * BALANCE.lifeSeedMaxHp;
        const full = { def: boostLimit('Bulbasaur', 'def'), maxHp: hp };
        const h = setup({
            roster: [member('partner', 'Bulbasaur', 1, { statBoosts: full })],
            bag: [{ itemId: 'iron', qty: 1 }, { itemId: 'life_seed', qty: 1 }],
        });
        for (const itemId of ['iron', 'life_seed']) {
            expect(await h.feeds.feed('partner', itemId, 'bag')).toEqual({ kind: 'refused', reason: 'stat-max' });
            expect(h.qty('pmdBag', itemId)).toBe(1);
        }
        expect(h.rosterRow('partner').statBoosts).toEqual(full);
        expect(h.markDirty).not.toHaveBeenCalled();
    });

    it('a Life Seed that would still add a point is drunk, and says what it added', async () => {
        const limit = boostLimit('Bulbasaur', 'maxHp');
        const before = Math.floor(limit / 5) * 5;
        const h = setup({
            roster: [member('partner', 'Bulbasaur', 1, { statBoosts: { maxHp: before } })],
            bag: [{ itemId: 'life_seed', qty: 1 }],
        });
        expect(await h.feeds.feed('partner', 'life_seed', 'bag')).toMatchObject({ kind: 'boosted', eaten: 1, amount: limit - before });
        expect(h.rosterRow('partner').statBoosts).toEqual({ maxHp: before + 5 });
    });

    it('more copies asked than are on hand spends nothing (missing)', async () => {
        const h = setup({ bag: [{ itemId: 'zinc', qty: 2 }] });
        expect(await h.feeds.feed('partner', 'zinc', 'bag', { qty: 3 })).toEqual({ kind: 'refused', reason: 'missing' });
        expect(h.rosterRow('partner').statBoosts).toBeUndefined();
        expect(h.qty('pmdBag', 'zinc')).toBe(2);
        expect(h.markDirty).not.toHaveBeenCalled();
    });

    it('a stuck bag copy is gone as far as a feed goes', async () => {
        const h = setup({ bag: [{ itemId: 'iron', qty: 1, stickyQty: 1 }] });
        expect(await h.feeds.feed('partner', 'iron', 'bag')).toEqual({ kind: 'refused', reason: 'missing' });
        expect(h.qty('pmdBag', 'iron')).toBe(1);
    });

    it('a Pokémon no longer on the roster spends nothing', async () => {
        const h = setup({ bag: [{ itemId: 'calcium', qty: 1 }] });
        expect(await h.feeds.feed('gone', 'calcium', 'bag')).toEqual({ kind: 'refused', reason: 'no-member' });
        expect(h.qty('pmdBag', 'calcium')).toBe(1);
    });

    it('the Doom Seed and anything else off the menu are unusable', async () => {
        const h = setup({ bag: [{ itemId: 'doom_seed', qty: 1 }, { itemId: 'oran_berry', qty: 1 }] });
        expect(await h.feeds.feed('partner', 'doom_seed', 'bag')).toEqual({ kind: 'refused', reason: 'unusable' });
        expect(await h.feeds.feed('partner', 'oran_berry', 'bag')).toEqual({ kind: 'refused', reason: 'unusable' });
        expect(h.rosterRow('partner').level).toBe(10);
        expect(h.qty('pmdBag', 'doom_seed')).toBe(1);
        expect(h.qty('pmdBag', 'oran_berry')).toBe(1);
    });
});

describe('StatItemFeedService — Joy and Golden Seeds', () => {
    it('a Joy Seed raises one level, sets its XP, and learns into a free slot', async () => {
        // Charmander learns Ember at 4 (its modern list, #6785).
        const h = setup({
            roster: [member('leader', 'Charmander', 0, { level: 3, xp: xpForLevel(3) + 5, pp: [30, 1], moveLinks: [true] })],
            bag: [{ itemId: 'joy_seed', qty: 2 }],
        });
        const outcome = await h.feeds.feed('leader', 'joy_seed', 'bag', { qty: 5 });
        expect(outcome).toEqual({
            kind: 'leveled',
            name: 'Charmander',
            itemId: 'joy_seed',
            levelBefore: 3,
            levelAfter: 4,
            learned: ['Ember'],
            replaced: [],
            kept: [],
        });
        const after = h.rosterRow('leader');
        expect(after.level).toBe(4);
        expect(after.xp).toBe(xpForLevel(4));
        expect(after.moves).toEqual(['Tackle', 'Growl', 'Ember']);
        // The appended slot is left off the PP (full); the link stays on its gap.
        expect(after.pp).toEqual([30, 1]);
        expect(after.moveLinks).toEqual([true, false]);
        // One copy per call, whatever `qty` says.
        expect(h.qty('pmdBag', 'joy_seed')).toBe(1);
        expect(h.opened).toEqual([]);
        expect(h.markDirty).toHaveBeenCalledTimes(1);
    });

    it('a Golden Seed at 98 stops at 100, with the XP the level-cap repair writes', async () => {
        const h = setup({
            roster: [member('leader', 'Charmander', 0, { level: 98, xp: xpForLevel(98) })],
            storage: [{ itemId: 'golden_seed', qty: 1, lockedQty: 0 }],
        });
        expect(BALANCE.goldenSeedLevels).toBeGreaterThan(2);
        const outcome = await h.feeds.feed('leader', 'golden_seed', 'storage');
        expect(outcome).toMatchObject({ kind: 'leveled', levelBefore: 98, levelAfter: 100 });
        const after = h.rosterRow('leader');
        expect({ level: after.level, xp: after.xp }).toEqual(levelCapPatch());
        expect(h.qty('pmdStorage', 'golden_seed')).toBe(0);
    });

    it('a seed at 100 is refused and nothing is spent', async () => {
        const h = setup({
            roster: [member('leader', 'Charmander', 0, levelCapPatch())],
            bag: [{ itemId: 'joy_seed', qty: 1 }, { itemId: 'golden_seed', qty: 1 }],
        });
        expect(await h.feeds.feed('leader', 'joy_seed', 'bag')).toEqual({ kind: 'refused', reason: 'level-max' });
        expect(await h.feeds.feed('leader', 'golden_seed', 'bag')).toEqual({ kind: 'refused', reason: 'level-max' });
        expect(h.rosterRow('leader').level).toBe(100);
        expect(h.qty('pmdBag', 'joy_seed')).toBe(1);
        expect(h.qty('pmdBag', 'golden_seed')).toBe(1);
        expect(h.markDirty).not.toHaveBeenCalled();
    });

    it('a full moveset asks the keep-4 prompt once per move: one replaced in place, one kept', async () => {
        // Bulbasaur learns Poison Powder and Sleep Powder at 15.
        const h = setup({
            roster: [member('partner', 'Bulbasaur', 1, { level: 14, moves: FOUR, pp: [30, 2, 20, 9], moveLinks: [false, true, false] })],
            bag: [{ itemId: 'joy_seed', qty: 1 }],
        });
        h.forgetAnswers.push('Growl', null);
        const outcome = await h.feeds.feed('partner', 'joy_seed', 'bag');
        expect(outcome).toEqual({
            kind: 'leveled',
            name: 'Bulbasaur',
            itemId: 'joy_seed',
            levelBefore: 14,
            levelAfter: 15,
            learned: [],
            replaced: [{ forgot: 'Growl', move: 'Poison Powder' }],
            kept: ['Sleep Powder'],
        });
        // The default prompt is the dungeon's, by key; the second sees the first's answer.
        expect(h.opened).toEqual([
            {
                key: MOVE_REPLACE_DIALOG,
                data: { speciesName: 'Bulbasaur', newMove: 'Poison Powder', currentMoves: FOUR, user: { species: 'Bulbasaur' } },
                options: { prompt: true },
            },
            {
                key: MOVE_REPLACE_DIALOG,
                data: {
                    speciesName: 'Bulbasaur',
                    newMove: 'Sleep Powder',
                    currentMoves: ['Tackle', 'Poison Powder', 'Vine Whip', 'Leech Seed'],
                    user: { species: 'Bulbasaur' },
                },
                options: { prompt: true },
            },
        ]);
        const after = h.rosterRow('partner');
        expect(after.level).toBe(15);
        expect(after.moves).toEqual(['Tackle', 'Poison Powder', 'Vine Whip', 'Leech Seed']);
        expect(after.pp).toEqual([30, getPMDMove('Poison Powder').pp, 20, 9]);
        expect(after.moveLinks).toEqual([false, true, false]);
        expect(h.qty('pmdBag', 'joy_seed')).toBe(0);
    });

    it('keeping every move still raises the level and spends the seed', async () => {
        const h = setup({
            roster: [member('partner', 'Bulbasaur', 1, { level: 14, moves: FOUR })],
            bag: [{ itemId: 'joy_seed', qty: 1 }],
        });
        const chooseForget = vi.fn(async () => null);
        const outcome = await h.feeds.feed('partner', 'joy_seed', 'bag', { chooseForget });
        expect(outcome).toMatchObject({ kind: 'leveled', levelAfter: 15, learned: [], replaced: [], kept: ['Poison Powder', 'Sleep Powder'] });
        expect(chooseForget).toHaveBeenCalledTimes(2);
        expect(h.rosterRow('partner').moves).toEqual(FOUR);
        expect(h.rosterRow('partner').level).toBe(15);
        expect(h.qty('pmdBag', 'joy_seed')).toBe(0);
        expect(h.opened).toEqual([]);
    });

    it('moves or level changed while the prompt was up: stale, nothing spent', async () => {
        const h = setup({
            roster: [member('partner', 'Bulbasaur', 1, { level: 14, moves: FOUR })],
            bag: [{ itemId: 'joy_seed', qty: 1 }],
        });
        const save = TestBed.inject(SaveService);
        const outcome = await h.feeds.feed('partner', 'joy_seed', 'bag', {
            chooseForget: async () => {
                // Another tab (or the relearner) rewrote the set meanwhile.
                await save.updateRosterEntry('partner', { moves: ['Tackle', 'Growl', 'Vine Whip', 'Razor Leaf'] });
                return 'Growl';
            },
        });
        expect(outcome).toEqual({ kind: 'refused', reason: 'stale' });
        expect(h.rosterRow('partner').moves).toEqual(['Tackle', 'Growl', 'Vine Whip', 'Razor Leaf']);
        expect(h.rosterRow('partner').level).toBe(14);
        expect(h.qty('pmdBag', 'joy_seed')).toBe(1);
        expect(h.markDirty).not.toHaveBeenCalled();

        const leveled = await h.feeds.feed('partner', 'joy_seed', 'bag', {
            chooseForget: async () => {
                await save.updateRosterEntry('partner', { level: 16, xp: xpForLevel(16) });
                return 'Growl';
            },
        });
        expect(leveled).toEqual({ kind: 'refused', reason: 'stale' });
        expect(h.rosterRow('partner').level).toBe(16);
        expect(h.qty('pmdBag', 'joy_seed')).toBe(1);
    });

    it('no copy where it was taken from asks nothing and spends nothing (missing)', async () => {
        const h = setup({ roster: [member('partner', 'Bulbasaur', 1, { level: 14, moves: FOUR })] });
        const chooseForget = vi.fn(async () => 'Growl');
        expect(await h.feeds.feed('partner', 'joy_seed', 'bag', { chooseForget })).toEqual({ kind: 'refused', reason: 'missing' });
        expect(chooseForget).not.toHaveBeenCalled();
        expect(h.rosterRow('partner').level).toBe(14);
    });

    it('a copy gone while the prompt was up spends nothing (missing)', async () => {
        const h = setup({
            roster: [member('partner', 'Bulbasaur', 1, { level: 14, moves: FOUR })],
            bag: [{ itemId: 'joy_seed', qty: 1 }],
        });
        const save = TestBed.inject(SaveService);
        const outcome = await h.feeds.feed('partner', 'joy_seed', 'bag', {
            chooseForget: async () => {
                await save.spendItems([{ itemId: 'joy_seed', from: 'bag', qty: 1 }]);
                return 'Growl';
            },
        });
        expect(outcome).toEqual({ kind: 'refused', reason: 'missing' });
        expect(h.rosterRow('partner').level).toBe(14);
        expect(h.rosterRow('partner').moves).toEqual(FOUR);
    });
});
