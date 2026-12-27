import { PIECE_HOME, type PieceHome } from './piece-home';
import { convertFurniture, usePacks } from '../../../shared/config/pack-assets';
import { TestBed } from '@angular/core/testing';
import { of } from 'rxjs';
import { TranslationService } from '@singularity/ngx-utils';
import { DatabaseService, type PmdPendingGrant } from '../database/database.service';
import { fakeDatabaseService, type FakeCollection } from '../database/database.testing';
import { DialogService } from '../dialog/dialog.service';
import { CrashReportService } from '../crash-report/crash-report.service';
import { ItemGrantService } from '../grant/item-grant.service';
import { PendingGrantStore } from '../grant/pending-grant.store';
import { SaveService } from '../save/save.service';
import { WardrobeOwnershipService } from '../wardrobe/wardrobe-ownership.service';
import { CraftingService } from './crafting.service';
import { CRAFT_TABLE_UPGRADES, RETIRED_STATION_LEVEL, starterCraftRecipeIds, type CraftRecipeDef } from '../../../shared/config/craft-recipes.config';
import { rankForRp } from '../../../features/dungeon/lib/progression';
import { RANK_TIERS } from '../../../shared/config/rank.config';
import { rankTierPaidFlag } from '../../../shared/lib/rank/rank-rewards';
import { BALANCE } from '../../../shared/config/balance.config';
import { FURNITURE_REGISTRY } from '../../../shared/config/furniture-registry';

/**
 * Doc 53 §3.4 and its ticket: refusals write nothing, the spend is the
 * resolver's plan written in one go, tools stay, and the output is owed
 * BEFORE the inputs leave — so a tab dying between spend and delivery (or in
 * the middle of the spend) never loses it. A "reload" here is a fresh set of
 * services over the SAME collections, which is what a page reload produces.
 */

type Row = Record<string, unknown>;

/** The known ids of a table at the top level: these crafts are about the spend, not the level. */
const TOP_TABLE = CRAFT_TABLE_UPGRADES.map(upgrade => upgrade.id);

interface Seed {
    /** Over the fresh profile: its beats, rank points and flags. */
    profile?: Row;
    bag?: Row[];
    storage?: Row[];
    townRecords?: Row[];
}

function setup(seed: Seed = {}, pieceHome?: PieceHome) {
    const fake = fakeDatabaseService({
        profile: [{ id: 'main', rankPoints: 0, money: 0, storyFlags: {}, updatedAt: '', ...seed.profile }],
        bag: seed.bag ?? [],
        storage: seed.storage ?? [],
        // The doc exists, so a refusal's read cannot be a first-use create.
        townRecords: seed.townRecords ?? [{ id: 'main' }],
    });
    const reported: { where: string; error: unknown }[] = [];
    const build = () => {
        TestBed.resetTestingModule();
        TestBed.configureTestingModule({
            providers: [
                { provide: DatabaseService, useValue: fake.service },
                ...(pieceHome ? [{ provide: PIECE_HOME, useValue: pieceHome }] : []),
                { provide: TranslationService, useValue: { instant: (key: string) => key } },
                // Dismissed: an interactive grant with no room stays owed.
                { provide: DialogService, useValue: { open: () => ({ closed: of(undefined) }) } },
                {
                    provide: CrashReportService,
                    useValue: {
                        reportRejection: (where: string) => (error: unknown) => reported.push({ where, error }),
                    },
                },
            ],
        });
        return {
            crafting: TestBed.inject(CraftingService),
            grants: TestBed.inject(ItemGrantService),
            save: TestBed.inject(SaveService),
            wardrobe: TestBed.inject(WardrobeOwnershipService),
            ledger: TestBed.inject(PendingGrantStore),
        };
    };
    return { ...build(), collections: fake.collections, reported, reload: build };
}

type Collections = ReturnType<typeof setup>['collections'];

const bagOf = (c: Collections) => c.pmdBag.rows as { itemId: string; qty: number; stickyQty?: number }[];
const storageOf = (c: Collections) => c.pmdStorage.rows as { itemId: string; qty: number; lockedQty?: number }[];
const ledgerOf = (c: Collections) => c.pmdPendingGrants.rows as unknown as PmdPendingGrant[];
const qtyIn = (rows: { itemId: string; qty: number }[], itemId: string) => rows.find(r => r.itemId === itemId)?.qty ?? 0;

/** Every collection a craft could write, as plain data. */
function snapshot(c: Collections): string {
    return JSON.stringify([c.pmdBag.rows, c.pmdStorage.rows, c.pmdPendingGrants.rows, c.pmdTownRecords.rows]);
}

/** A collection whose writes throw from now on — a tab dying mid-spend. */
function failWrites(collection: FakeCollection<Row>): void {
    const findOne = collection.findOne.bind(collection);
    collection.findOne = (id: string) => ({
        ...findOne(id),
        exec: async () => {
            const doc = await findOne(id).exec();
            if (!doc) return doc;
            return new Proxy(doc, {
                get: (target, prop: string) =>
                    prop === 'remove' || prop === 'incrementalPatch'
                        ? async () => {
                              throw new Error('tab died');
                          }
                        : Reflect.get(target, prop),
            });
        },
    });
}

/** Wood ×2 + iron ore ×1 → a Hammer: a starter with no tools. */
const HAMMER_STOCK = [
    { itemId: 'wood', qty: 2 },
    { itemId: 'iron_ore', qty: 1 },
];

afterEach(() => TestBed.resetTestingModule());

describe('CraftingService — known recipes', () => {
    it('knows the starter set before anything is stored, plus what the save records', async () => {
        const h = setup({ townRecords: [{ id: 'main', crafting: { v: 1, known: ['iron_ingot', 'from_a_newer_build'] } }] });
        expect([...h.crafting.known()]).toEqual(starterCraftRecipeIds());
        const known = await h.crafting.load();
        expect(known.has('iron_ingot')).toBe(true);
        expect(known.has('plank')).toBe(true);
        // Kept, as the record keeps it; the table filters on display.
        expect(known.has('from_a_newer_build')).toBe(true);
    });

    it('learns through mutateTownRecords, once, keeping sibling keys, and survives a reload', async () => {
        const h = setup({ townRecords: [{ id: 'main', restaurant: { v: 1, xp: 4 } }] });
        expect(await h.crafting.learn(['iron_ingot', 'not_a_recipe', 'iron_ingot'])).toEqual(['iron_ingot']);
        expect(h.crafting.known().has('iron_ingot')).toBe(true);
        expect(h.collections.pmdTownRecords.rows[0]['crafting']).toEqual({ v: 1, known: ['iron_ingot'] });
        expect(h.collections.pmdTownRecords.rows[0]['restaurant']).toEqual({ v: 1, xp: 4 });

        const upsert = vi.spyOn(h.collections.pmdTownRecords, 'upsert');
        expect(await h.crafting.learn(['iron_ingot'])).toEqual([]);
        expect(upsert).not.toHaveBeenCalled();

        expect((await h.reload().crafting.load()).has('iron_ingot')).toBe(true);
    });
});

describe('CraftingService.learnTaught — the story and the ranks (doc 53 §15)', () => {
    const TAUGHT_PROFILE = {
        // Bronze today, Silver before a theft: the paid flags remember it.
        rankPoints: RANK_TIERS[1].rpNeeded,
        storyFlags: { [rankTierPaidFlag(2)]: true, [rankTierPaidFlag(3)]: true },
        story: { beats: { 'spine.act1.lugia': true, 'spine.act2.groudon': false }, choices: {} },
    };

    it('teaches a save what it already passed, writes once, then nothing', async () => {
        const h = setup({ profile: TAUGHT_PROFILE, townRecords: [{ id: 'main', crafting: { v: 1, known: ['iron_ingot'] } }] });
        const upsert = vi.spyOn(h.collections.pmdTownRecords, 'upsert');
        expect((await h.crafting.learnTaught()).sort()).toEqual(['statue_lugia', 'trophy_bronze', 'trophy_silver']);
        expect(upsert).toHaveBeenCalledTimes(1);
        expect(h.collections.pmdTownRecords.rows[0]['crafting']).toEqual({
            v: 1, known: ['iron_ingot', 'statue_lugia', 'trophy_bronze', 'trophy_silver'],
        });
        expect(h.crafting.known().has('trophy_silver')).toBe(true);

        expect(await h.crafting.learnTaught()).toEqual([]);
        expect(upsert).toHaveBeenCalledTimes(1);
        expect((await h.reload().crafting.load()).has('statue_lugia')).toBe(true);
    });

    it('teaches a new save nothing and writes nothing', async () => {
        const h = setup();
        const upsert = vi.spyOn(h.collections.pmdTownRecords, 'upsert');
        expect(await h.crafting.learnTaught()).toEqual([]);
        expect(upsert).not.toHaveBeenCalled();
    });
});

describe('CraftingService.craft — refusals write nothing', () => {
    it('refuses a recipe this build does not have', async () => {
        const h = setup({ bag: HAMMER_STOCK });
        const before = snapshot(h.collections);
        expect(await h.crafting.craft('no_such_recipe')).toEqual({ ok: false, reason: 'unknown' });
        expect(snapshot(h.collections)).toBe(before);
    });

    it('refuses a recipe the player has not learned', async () => {
        const h = setup({
            bag: [{ itemId: 'plank', qty: 3 }, { itemId: 'nails', qty: 2 }, { itemId: 'saw', qty: 1 }, { itemId: 'hammer', qty: 1 }],
            townRecords: [{ id: 'main', crafting: { v: 1, known: TOP_TABLE } }],
        });
        const before = snapshot(h.collections);
        const result = await h.crafting.craft('plank_shelf');
        expect(result).toMatchObject({ ok: false, reason: 'not-known' });
        expect(snapshot(h.collections)).toBe(before);
    });

    it('refuses a short input, and says which', async () => {
        const h = setup({ bag: [{ itemId: 'wood', qty: 1 }, { itemId: 'iron_ore', qty: 1 }] });
        const before = snapshot(h.collections);
        const result = await h.crafting.craft('hammer');
        expect(result).toMatchObject({
            ok: false,
            reason: 'short',
            craftability: { missingInputs: [{ itemId: 'wood', need: 2, have: 1 }], missingTools: [] },
        });
        expect(snapshot(h.collections)).toBe(before);
    });

    it('refuses a missing tool', async () => {
        const h = setup({ bag: HAMMER_STOCK });
        const before = snapshot(h.collections);
        expect(await h.crafting.craft('saw')).toMatchObject({
            ok: false,
            reason: 'short',
            craftability: { missingInputs: [], missingTools: ['hammer'] },
        });
        expect(snapshot(h.collections)).toBe(before);
    });

    it('does not count stuck bag copies as "have"', async () => {
        const h = setup({ bag: [{ itemId: 'wood', qty: 2, stickyQty: 1 }, { itemId: 'iron_ore', qty: 1 }] });
        const before = snapshot(h.collections);
        expect(await h.crafting.craft('hammer')).toMatchObject({ ok: false, reason: 'short' });
        expect(snapshot(h.collections)).toBe(before);
    });
});

describe('CraftingService.craft — spend and deliver', () => {
    it('spends the inputs and delivers the output to home storage through the ledger, under a craft: id', async () => {
        // A hammer is a tool, so it goes to storage first even with the bag
        // empty (doc 53 §1.5).
        const h = setup({ bag: HAMMER_STOCK });
        expect(await h.crafting.craft('hammer')).toMatchObject({ ok: true, delivery: 'storage' });
        expect(bagOf(h.collections)).toEqual([]);
        expect(qtyIn(storageOf(h.collections), 'hammer')).toBe(1);
        const [row] = ledgerOf(h.collections);
        expect(row.id).toMatch(/^craft:hammer:[0-9a-f-]{36}$/);
        expect(row).toMatchObject({ itemId: 'hammer', qty: 1, source: 'craft', status: 'settled', outcome: 'storage' });
    });

    it('never removes a tool', async () => {
        const h = setup({ bag: [...HAMMER_STOCK, { itemId: 'hammer', qty: 1 }] });
        expect(await h.crafting.craft('saw')).toMatchObject({ ok: true, delivery: 'storage' });
        expect(qtyIn(bagOf(h.collections), 'hammer')).toBe(1);
        expect(qtyIn(storageOf(h.collections), 'saw')).toBe(1);
        expect(qtyIn(bagOf(h.collections), 'wood')).toBe(0);
    });

    it('spends loose bag copies, then storage, then locked storage — and leaves stuck copies stuck', async () => {
        const h = setup({
            bag: [{ itemId: 'wood', qty: 2, stickyQty: 1 }],
            storage: [
                { itemId: 'wood', qty: 0, lockedQty: 3 },
                { itemId: 'iron_ore', qty: 2, lockedQty: 0 },
            ],
        });
        expect(await h.crafting.craft('hammer')).toMatchObject({ ok: true });
        expect(bagOf(h.collections).find(r => r.itemId === 'wood')).toEqual({ itemId: 'wood', qty: 1, stickyQty: 1 });
        expect(storageOf(h.collections).find(r => r.itemId === 'wood')).toEqual({ itemId: 'wood', qty: 0, lockedQty: 2 });
        expect(storageOf(h.collections).find(r => r.itemId === 'iron_ore')).toEqual({ itemId: 'iron_ore', qty: 1, lockedQty: 0 });
    });

    it('delivers a multi-copy output whole', async () => {
        const h = setup({
            bag: [{ itemId: 'wool_tuft', qty: 1 }],
            townRecords: [{ id: 'main', crafting: { v: 1, known: ['string', ...TOP_TABLE] } }],
        });
        expect(await h.crafting.craft('string')).toMatchObject({ ok: true, delivery: 'storage' });
        expect(qtyIn(storageOf(h.collections), 'string')).toBe(2);
    });

    it('crafts a batch as one spend and one owed row of the whole output (doc 53 §15)', async () => {
        const h = setup({
            bag: [{ itemId: 'wool_tuft', qty: 5 }],
            townRecords: [{ id: 'main', crafting: { v: 1, known: ['string', ...TOP_TABLE] } }],
        });
        expect(await h.crafting.craft('string', { count: 3 })).toMatchObject({ ok: true, delivery: 'storage', count: 3 });
        expect(qtyIn(bagOf(h.collections), 'wool_tuft')).toBe(2);
        expect(qtyIn(storageOf(h.collections), 'string')).toBe(6);
        const rows = ledgerOf(h.collections);
        expect(rows).toHaveLength(1);
        expect(rows[0]).toMatchObject({ itemId: 'string', qty: 6, status: 'settled' });
    });

    it('refuses a batch the stock cannot cover whole, writing nothing', async () => {
        const h = setup({
            bag: [{ itemId: 'wool_tuft', qty: 2 }],
            townRecords: [{ id: 'main', crafting: { v: 1, known: ['string', ...TOP_TABLE] } }],
        });
        const before = snapshot(h.collections);
        expect(await h.crafting.craft('string', { count: 3 })).toMatchObject({
            ok: false,
            reason: 'short',
            craftability: { missingInputs: [{ itemId: 'wool_tuft', need: 3, have: 2 }] },
        });
        expect(snapshot(h.collections)).toBe(before);
    });

    it('makes a Wardrobe piece once, whatever count is asked', async () => {
        const h = setup({
            bag: [{ itemId: 'cloth', qty: 3 }, { itemId: 'string', qty: 3 }],
            townRecords: [{ id: 'main', crafting: { v: 1, known: ['scarf_red', ...TOP_TABLE] } }],
        });
        expect(await h.crafting.craft('scarf_red', { count: 3 })).toMatchObject({ ok: true, delivery: 'wardrobe', count: 1 });
        expect(qtyIn(bagOf(h.collections), 'cloth')).toBe(2);
        expect((await h.wardrobe.load()).has('scarf-red')).toBe(true);
    });

    it('falls back to the bag when home storage is full, via the grant ledger', async () => {
        // 500 pieces of furniture are 500 stacks: home storage stays full
        // once the inputs leave, so the hammer spills into the bag.
        const h = setup({
            bag: HAMMER_STOCK,
            storage: [{ itemId: Object.keys(FURNITURE_REGISTRY)[0], qty: BALANCE.homeStorageStacksByTier[0] }],
        });
        expect(await h.crafting.craft('hammer')).toMatchObject({ ok: true, delivery: 'bag' });
        expect(bagOf(h.collections)).toMatchObject([{ itemId: 'hammer', qty: 1 }]);
        expect(qtyIn(storageOf(h.collections), 'hammer')).toBe(0);
        expect(ledgerOf(h.collections)[0]).toMatchObject({ status: 'settled', outcome: 'bag' });
    });

    it('leaves the output owed when neither side has room, and the drain hands it over once there is', async () => {
        const tier = rankForRp(0);
        const h = setup({
            bag: Array.from({ length: tier.bagSlots }, (_, i) => ({ itemId: `filler_${i}`, qty: 1 })),
            // Both limits full again once the three inputs leave: a hammer
            // is a tool, which counts toward home storage (doc 57), and 500
            // pieces of furniture are 500 stacks.
            storage: [
                ...HAMMER_STOCK,
                { itemId: 'pebble', qty: tier.storageCap },
                { itemId: Object.keys(FURNITURE_REGISTRY)[0], qty: BALANCE.homeStorageStacksByTier[0] },
            ],
        });
        expect(await h.crafting.craft('hammer', { interactive: true })).toMatchObject({ ok: true, delivery: 'owed' });
        expect(ledgerOf(h.collections)[0]).toMatchObject({ status: 'queued', itemId: 'hammer' });

        h.collections.pmdBag.rows = h.collections.pmdBag.rows.slice(1);
        expect(await h.grants.drain()).toMatchObject([{ itemId: 'hammer', destination: 'bag' }]);
    });

    it('lets only one of two racing crafts spend stock that covers one', async () => {
        const h = setup({ bag: HAMMER_STOCK });
        const [a, b] = await Promise.all([h.crafting.craft('hammer'), h.crafting.craft('hammer')]);
        expect([a.ok, b.ok].sort()).toEqual([false, true]);
        expect([a, b].find(r => !r.ok)).toMatchObject({ reason: 'short' });
        expect(qtyIn(storageOf(h.collections), 'hammer')).toBe(1);
        expect(ledgerOf(h.collections)).toHaveLength(1);
    });
});

describe('CraftingService.craft — a crash never loses the output', () => {
    it('a delivery that fails after the spend leaves the output owed, reported, and delivered after a reload', async () => {
        const h = setup({ bag: HAMMER_STOCK });
        vi.spyOn(h.grants, 'grant').mockRejectedValue(new Error('IndexedDB went away'));

        expect(await h.crafting.craft('hammer')).toMatchObject({ ok: true, delivery: 'owed' });
        expect(h.reported).toEqual([{ where: 'crafting', error: expect.any(Error) }]);
        // Inputs gone, output owed.
        expect(bagOf(h.collections)).toEqual([]);
        expect(ledgerOf(h.collections)[0]).toMatchObject({ itemId: 'hammer', status: 'queued', source: 'craft' });

        const reloaded = h.reload();
        expect(await reloaded.grants.drain()).toMatchObject([{ itemId: 'hammer', destination: 'storage' }]);
        expect(qtyIn(storageOf(h.collections), 'hammer')).toBe(1);
    });

    it('the ledger row is written before the spend completes: a tab dying mid-spend still owes the output', async () => {
        const h = setup({ bag: [{ itemId: 'wood', qty: 2 }], storage: [{ itemId: 'iron_ore', qty: 1 }] });
        failWrites(h.collections.pmdStorage);

        await expect(h.crafting.craft('hammer')).rejects.toThrow('tab died');
        // The bag half landed, the storage half did not — and the output is
        // owed anyway.
        expect(bagOf(h.collections)).toEqual([]);
        expect(ledgerOf(h.collections)).toHaveLength(1);
        expect(ledgerOf(h.collections)[0]).toMatchObject({ itemId: 'hammer', status: 'queued' });

        const reloaded = h.reload();
        expect(await reloaded.grants.drain()).toMatchObject([{ itemId: 'hammer', destination: 'storage' }]);
    });

    it('a ledger write that fails spends nothing', async () => {
        const h = setup({ bag: HAMMER_STOCK });
        vi.spyOn(h.ledger, 'enqueue').mockRejectedValue(new Error('quota'));

        await expect(h.crafting.craft('hammer')).rejects.toThrow('quota');
        expect(bagOf(h.collections)).toEqual(HAMMER_STOCK);
    });
});

describe('CraftingService.craft — an accessory output', () => {
    // No accessory row is in the table yet (doc 53 §10), so this one is
    // synthetic, known through the record (which keeps ids it cannot name).
    const TOQUE: CraftRecipeDef = {
        id: 'golden_toque',
        station: 'sewing',
        inputs: [{ itemId: 'cloth', qty: 1 }],
        output: { kind: 'accessory', id: 'golden-toque', qty: 1 },
        learn: 'scroll',
    };
    const KNOWN = [{ id: 'main', crafting: { v: 1, known: ['golden_toque', ...TOP_TABLE] } }];

    it('owns the piece through the wardrobe and writes no ledger row', async () => {
        const h = setup({ bag: [{ itemId: 'cloth', qty: 2 }], townRecords: KNOWN });
        expect(await h.crafting.craftRecipe(TOQUE)).toMatchObject({ ok: true, delivery: 'wardrobe' });
        expect(h.wardrobe.owned().has('golden-toque')).toBe(true);
        expect(qtyIn(bagOf(h.collections), 'cloth')).toBe(1);
        expect(ledgerOf(h.collections)).toEqual([]);
    });

    it('is idempotent: an owned piece refuses, and spends nothing', async () => {
        const h = setup({ bag: [{ itemId: 'cloth', qty: 2 }], townRecords: KNOWN });
        await h.crafting.craftRecipe(TOQUE);
        const before = snapshot(h.collections);
        expect(await h.crafting.craftRecipe(TOQUE)).toMatchObject({ ok: false, reason: 'owned' });
        expect(snapshot(h.collections)).toBe(before);
    });

    it('lets only one of two racing crafts of the same piece pay for it', async () => {
        const h = setup({ bag: [{ itemId: 'cloth', qty: 2 }], townRecords: KNOWN });
        const results = await Promise.all([h.crafting.craftRecipe(TOQUE), h.crafting.craftRecipe(TOQUE)]);
        expect(results.map(r => r.ok).sort()).toEqual([false, true]);
        expect(results.find(r => !r.ok)).toMatchObject({ reason: 'owned' });
        expect(qtyIn(bagOf(h.collections), 'cloth')).toBe(1);
    });

    it('refuses a piece the wardrobe could not own (not an earned catalogue row)', async () => {
        const h = setup({ bag: [{ itemId: 'cloth', qty: 1 }], townRecords: KNOWN });
        const before = snapshot(h.collections);
        const free = { ...TOQUE, output: { ...TOQUE.output, id: 'not-a-piece' } };
        expect(await h.crafting.craftRecipe(free)).toMatchObject({ ok: false, reason: 'unknown' });
        expect(snapshot(h.collections)).toBe(before);
    });
});

describe('CraftingService — the Crafting Table\'s level', () => {
    const [toTwo, toThree] = CRAFT_TABLE_UPGRADES;
    const stock = (recipe: CraftRecipeDef) => [
        ...recipe.inputs.map(input => ({ itemId: input.itemId, qty: input.qty })),
        ...(recipe.tools ?? []).map(itemId => ({ itemId, qty: 1 })),
    ];

    it('refuses a recipe above the level, writing nothing, even with everything on hand', async () => {
        const h = setup({
            bag: [{ itemId: 'iron_ore', qty: 3 }, { itemId: 'tongs', qty: 1 }],
            townRecords: [{ id: 'main', crafting: { v: 1, known: ['iron_ingot'] } }],
        });
        const before = snapshot(h.collections);
        expect(await h.crafting.craft('iron_ingot')).toMatchObject({ ok: false, reason: 'level' });
        expect(snapshot(h.collections)).toBe(before);
    });

    it('upgrades one level at a time, spends once, keeps the tools, and survives a reload', async () => {
        const h = setup({ bag: stock(toTwo) });
        expect(h.crafting.level()).toBe(1);
        expect(await h.crafting.craftRecipe(toThree)).toMatchObject({ ok: false, reason: 'level' });
        expect(await h.crafting.craftRecipe(toTwo)).toMatchObject({ ok: true, delivery: 'level' });
        expect(h.crafting.level()).toBe(2);
        expect(bagOf(h.collections).map(row => row.itemId).sort()).toEqual(['hammer', 'saw']);
        expect(ledgerOf(h.collections)).toEqual([]);
        expect(await h.crafting.craftRecipe(toTwo)).toMatchObject({ ok: false, reason: 'owned' });
        const again = h.reload();
        await again.crafting.load();
        expect(again.crafting.level()).toBe(2);
    });

    it('says what an upgrade is short of', async () => {
        const h = setup({ bag: stock(toTwo).filter(row => row.itemId !== 'clay') });
        const result = await h.crafting.craftRecipe(toTwo);
        expect(result).toMatchObject({ ok: false, reason: 'short' });
        expect(!result.ok && result.craftability?.missingInputs.map(input => input.itemId)).toEqual(['clay']);
        expect(h.crafting.level()).toBe(1);
    });

    it.each(Object.entries(RETIRED_STATION_LEVEL))('credits an owned %s with level %i, for good', async (id, level) => {
        const h = setup({ storage: [{ itemId: id, qty: 1, lockedQty: 0 }] });
        await h.crafting.load();
        expect(h.crafting.level()).toBe(level);
        // It stays when the station goes.
        h.collections.pmdStorage.rows.length = 0;
        const again = h.reload();
        await again.crafting.load();
        expect(again.crafting.level()).toBe(level);
    });
});

describe('SaveService.spendItems', () => {
    it('is all-or-nothing: one short step refuses the whole spend, and record never runs', async () => {
        const h = setup({ bag: [{ itemId: 'wood', qty: 5 }], storage: [{ itemId: 'sand', qty: 1 }] });
        const before = snapshot(h.collections);
        const record = vi.fn(async () => true);
        const spent = await h.save.spendItems(
            [
                { itemId: 'wood', from: 'bag', qty: 2 },
                { itemId: 'sand', from: 'storage', qty: 2 },
            ],
            { record },
        );
        expect(spent).toBe(false);
        expect(record).not.toHaveBeenCalled();
        expect(snapshot(h.collections)).toBe(before);
    });

    it('a record that answers false spends nothing', async () => {
        const h = setup({ bag: [{ itemId: 'wood', qty: 5 }] });
        expect(await h.save.spendItems([{ itemId: 'wood', from: 'bag', qty: 2 }], { record: async () => false })).toBe(false);
        expect(bagOf(h.collections)).toEqual([{ itemId: 'wood', qty: 5 }]);
    });

    it('sums steps on the same row, and refuses a non-positive quantity', async () => {
        const h = setup({ storage: [{ itemId: 'sand', qty: 2, lockedQty: 2 }] });
        expect(await h.save.spendItems([{ itemId: 'sand', from: 'storage', qty: 0 }])).toBe(false);
        expect(
            await h.save.spendItems([
                { itemId: 'sand', from: 'storage', qty: 2 },
                { itemId: 'sand', from: 'storageLocked', qty: 2 },
            ]),
        ).toBe(true);
        expect(storageOf(h.collections)).toEqual([]);
    });
});

describe('CraftingService — furniture of the art packs', () => {
    const stock = () => ({ bag: [{ itemId: 'plank', qty: 25 }, { itemId: 'twigs', qty: 16 }, { itemId: 'saw', qty: 1 }] });
    beforeEach(() => {
        usePacks();
        convertFurniture();
    });
    afterEach(() => {
        usePacks(false);
        convertFurniture(false);
    });

    it('goes home, two of them at once, and is owed nowhere', async () => {
        const home: [string, number][] = [];
        const h = setup(stock(), { addPieces: async (ware, count) => home.push([ware, count]) > 0 });
        expect(await h.crafting.craft('pack_low_stool', { count: 2 })).toMatchObject({ ok: true, delivery: 'home', count: 2 });
        expect(home).toEqual([['268/R268_Stool_1', 2]]);
        expect(['plank', 'twigs', 'saw'].map(id => qtyIn(bagOf(h.collections), id))).toEqual([5, 0, 1]);
        expect(ledgerOf(h.collections)).toEqual([]);
    });

    it('spends nothing when the home is full, or could not be written', async () => {
        const full = setup(stock(), { addPieces: async () => false });
        const before = snapshot(full.collections);
        expect(await full.crafting.craft('pack_low_stool')).toMatchObject({ ok: false, reason: 'home-full' });
        expect(snapshot(full.collections)).toBe(before);
        const broken = setup(stock(), { addPieces: () => Promise.reject(new Error('no write')) });
        await expect(broken.crafting.craft('pack_low_stool')).rejects.toThrow('no write');
        expect(snapshot(broken.collections)).toBe(before);
    });

    it('is not made while the old furniture stands', async () => {
        convertFurniture(false);
        const h = setup(stock(), { addPieces: async () => true });
        expect(await h.crafting.craft('pack_low_stool')).toMatchObject({ ok: false, reason: 'unknown' });
    });
});
