import { TestBed } from '@angular/core/testing';
import type { PmdSaveBlob } from '@singularity/pmd-contracts';
import { HubWorldScene } from '../../../features/town/scenes/hub-world/hub-world.scene';
import { SaveService } from './save.service';
import { DatabaseService, type PmdRunState } from '../database/database.service';
import { FakeCollection, fakeDatabaseService } from '../database/database.testing';
import { BALANCE } from '../../../shared/config/balance.config';
import { ITEM_REGISTRY, isEggItem } from '../../../shared/config/item-registry';
import { RANK_TIERS } from '../../../shared/config/rank.config';
import { isStackable } from '../../../shared/lib/items/item-stacking';
import { storagePoolFor } from '../../../shared/lib/items/storage-pools';
import { ItemGrantService } from '../grant/item-grant.service';
import { treasureBoxIdFrom } from '../../../shared/config/treasure-box.config';
import { rankForRp } from '../../../features/dungeon/lib/progression';

/**
 * The four storage limits as the save service keeps them (doc 57, ticket
 * #1580 part 2): every deposit and grant is charged `storageCost` against
 * the item's OWN limit, and the balancer settles each limit on its own.
 *
 * The rule under every case here: nothing a player owns is lost. A row's
 * `qty + lockedQty` is the same after every step, which `totals` checks.
 */
describe('storage limits in the save (doc 57)', () => {
    /** Rank 1: Kangaskhan's limit, in stacks. */
    const KANGASKHAN = rankForRp(0).storageCap;
    const HOME_BY_TIER = BALANCE.homeStorageStacksByTier;
    /** The materials shelf: one flat number of stacks (doc 57 §7). */
    const SHELF = BALANCE.materialShelfStacks;
    /** The exclusive items' shelf: one flat number of spaces, a copy each (doc 57 §10). */
    const EXCLUSIVES = BALANCE.exclusiveShelfSpaces;
    const STACK = BALANCE.itemStackCap;
    /** A piece of furniture: not stackable, so every piece is one stack. */
    const CHAIR = Object.values(ITEM_REGISTRY).find(d => d.category === 'furniture' && !d.stackable)!.id;

    const PROFILE = { id: 'main', rankPoints: 0, money: 0, storyFlags: {}, updatedAt: '' };

    function harness(seed: Parameters<typeof fakeDatabaseService>[0] = {}) {
        const db = fakeDatabaseService({ profile: [PROFILE], ...seed });
        // `importBlob` reaches for the progress row and the opaque extras
        // (home, town records), which the shared double does not carry.
        const collections = { ...db.collections, pmdProgress: new FakeCollection('id', []) };
        const service = {
            ...db.service,
            collections: async () => collections,
            optionalCollection: async (name: string) =>
                (collections as Record<string, unknown>)[name] ?? null,
        };
        Object.setPrototypeOf(service, DatabaseService.prototype);
        TestBed.resetTestingModule();
        TestBed.configureTestingModule({
            providers: [SaveService, { provide: DatabaseService, useValue: service }],
        });
        return { save: TestBed.inject(SaveService), db, service };
    }

    /** `qty + lockedQty` per item: what the player owns in storage. */
    async function totals(save: SaveService): Promise<Record<string, number>> {
        const out: Record<string, number> = {};
        for (const row of await save.getStorage()) out[row.itemId] = row.qty + row.lockedQty;
        return out;
    }

    it("charges 22 Gravelerocks as ONE against Kangaskhan's limit", async () => {
        const { save } = harness({
            bag: [
                { itemId: 'gravelerock', qty: 22 + 77 },
                { itemId: 'power_band', qty: 1 },
            ],
            // Each TM is a space of its own: TMs do not stack
            storage: [{ itemId: 'tm_dig', qty: KANGASKHAN - 1 }],
        });

        expect(await save.depositToStorage('gravelerock', 22)).toBe(true);
        expect((await save.getStorageUsage()).kangaskhan).toEqual({ used: KANGASKHAN, cap: KANGASKHAN, locked: 0 });

        // At the limit, the pile's partial stack still has room for 77 more…
        expect(await save.depositToStorage('gravelerock', 77)).toBe(true);
        expect((await save.getStorageUsage()).kangaskhan.used).toBe(KANGASKHAN);
        // …and a Power Band, which does not stack, has none.
        expect(await save.depositToStorage('power_band', 1)).toBe(false);
        expect(await save.getBag()).toEqual([{ itemId: 'power_band', qty: 1, stickyQty: 0 }]);
    });

    it("charges 18 Apples as ONE, as the bag does, and each Power Band as one (owner 2026-12-06)", async () => {
        const { save } = harness({
            bag: [
                { itemId: 'apple_red', qty: 18 },
                { itemId: 'power_band', qty: 3 },
            ],
        });
        expect(await save.depositToStorage('apple_red', 18)).toBe(true);
        expect(await save.depositToStorage('power_band', 3)).toBe(true);
        expect((await save.getStorageUsage()).kangaskhan).toEqual({ used: 1 + 3, cap: KANGASKHAN, locked: 0 });
    });

    describe('vitamins stack in storage, and only there (owner 2026-12-27)', () => {
        it('20 Irons go into one space, and come out one to a bag slot', async () => {
            const { save } = harness({ bag: [{ itemId: 'iron', qty: 20 }] });
            expect(await save.depositToStorage('iron', 20)).toBe(true);
            expect((await save.getStorageUsage()).kangaskhan.used).toBe(1);

            const slots = await save.getBagCap();
            expect(await save.addToBag('power_band', slots - 19, { enforceCap: true })).toBe(true);
            // 19 free slots: 20 do not fit, 19 do
            expect(await save.withdrawFromStorage('iron', 20)).toBe(false);
            expect(await totals(save)).toEqual({ iron: 20 });
            expect(await save.withdrawFromStorage('iron', 19)).toBe(true);
            expect(await totals(save)).toEqual({ iron: 1 });
            expect((await save.getStorageUsage()).kangaskhan.used).toBe(1);
        });

        it('lets waiting copies in by themselves, none lost and none doubled', async () => {
            const { save } = harness({
                storage: [
                    { itemId: 'calcium', qty: KANGASKHAN - 1, lockedQty: 40 },
                    { itemId: 'zinc', qty: 1, lockedQty: 120 },
                ],
            });
            await save.normalizeStorageOverflow();
            expect(await totals(save)).toEqual({ calcium: KANGASKHAN + 39, zinc: 121 });
            expect((await save.getStorageUsage()).kangaskhan).toEqual({
                used: Math.ceil((KANGASKHAN + 39) / STACK) + 2, cap: KANGASKHAN, locked: 0,
            });
            const settled = await save.getStorage();
            await save.normalizeStorageOverflow();
            expect(await save.getStorage()).toEqual(settled);
        });
    });

    it("moves furniture and materials off Kangaskhan's limit, each counted in stacks on its own", async () => {
        const { save } = harness({
            storage: [
                { itemId: 'power_band', qty: KANGASKHAN },
                { itemId: 'wood', qty: STACK + 51 },
                { itemId: CHAIR, qty: 3 },
            ],
        });

        expect(await save.getStorageUsage()).toEqual({
            kangaskhan: { used: KANGASKHAN, cap: KANGASKHAN, locked: 0 },
            // Three chairs are three stacks at home; 150 Wood is two on the shelf
            home: { used: 3, cap: HOME_BY_TIER[0], locked: 0 },
            materials: { used: 2, cap: SHELF, locked: 0 },
            exclusive: { used: 0, cap: EXCLUSIVES, locked: 0 },
        });
        // A full Kangaskhan turns a Power Band away and takes a whole stack of wood.
        expect(await save.storeGranted('power_band', 1)).toBe(false);
        expect(await save.storeGranted('wood', STACK)).toBe(true);
        expect(await save.storeGranted(CHAIR, 1)).toBe(true);
        const usage = await save.getStorageUsage();
        expect(usage.home.used).toBe(4);
        expect(usage.materials.used).toBe(3);
    });

    it('gives the materials shelf one flat cap, whatever the rank or home tier', async () => {
        expect((await harness().save.getStorageCaps()).materials).toBe(SHELF);
        expect((await harness({ home: [{ id: 'main', tier: 4 }] }).save.getStorageCaps()).materials).toBe(SHELF);
        const master = harness({ profile: [{ ...PROFILE, rankPoints: 1_000_000 }] });
        expect((await master.save.getStorageCaps()).materials).toBe(SHELF);
    });

    it('a full home still takes materials, and a full shelf still takes a chair', async () => {
        const { save } = harness({
            storage: [
                { itemId: CHAIR, qty: HOME_BY_TIER[0] },
                { itemId: 'stone', qty: SHELF * STACK },
            ],
        });
        expect(await save.storeGranted(CHAIR, 1)).toBe(false);
        expect(await save.storeGranted('wood', 1)).toBe(false);
        expect(await save.storeGranted('oran_berry', 1)).toBe(true);

        const roomyHome = harness({ storage: [{ itemId: CHAIR, qty: HOME_BY_TIER[0] }] });
        expect(await roomyHome.save.storeGranted('wood', STACK)).toBe(true);
        const roomyShelf = harness({ storage: [{ itemId: 'stone', qty: SHELF * STACK }] });
        expect(await roomyShelf.save.storeGranted(CHAIR, 1)).toBe(true);
    });

    describe('the home limit follows the tier', () => {
        it('reads the campsite number, 500, with no home at all', async () => {
            const { save } = harness();
            expect(HOME_BY_TIER[0]).toBe(500);
            expect((await save.getStorageCaps()).home).toBe(500);
        });

        it('reads the campsite number for a home row with no tier, or tier -1', async () => {
            expect((await harness({ home: [{ id: 'main' }] }).save.getStorageCaps()).home).toBe(500);
            expect((await harness({ home: [{ id: 'main', tier: -1 }] }).save.getStorageCaps()).home).toBe(500);
        });

        it('grows with every tier the home is at', async () => {
            for (const [tier, cap] of HOME_BY_TIER.entries()) {
                const { save } = harness({ home: [{ id: 'main', tier }] });
                expect((await save.getStorageCaps()).home, `tier ${tier}`).toBe(cap);
            }
        });

        it("leaves Kangaskhan's limit to the rank", async () => {
            const { save } = harness({ home: [{ id: 'main', tier: 4 }] });
            expect((await save.getStorageCaps()).kangaskhan).toBe(KANGASKHAN);
        });
    });

    describe('balancing an old save', () => {
        it("moves each limit's overflow down into lockedQty, by itemId, and keeps every total", async () => {
            const { save } = harness({
                storage: [
                    { itemId: 'oran_berry', qty: 66 },
                    { itemId: 'power_band', qty: KANGASKHAN - 8 },
                    { itemId: 'tm_dig', qty: 10, lockedQty: 2 },
                    { itemId: 'gravelerock', qty: 120 },
                    { itemId: CHAIR, qty: HOME_BY_TIER[0] + 5 },
                ],
            });
            const before = await totals(save);

            await save.normalizeStorageOverflow();

            expect(await totals(save)).toEqual(before);
            const usage = await save.getStorageUsage();
            expect(usage.kangaskhan.used).toBe(KANGASKHAN);
            expect(usage.home.used).toBe(HOME_BY_TIER[0]);
            const rows = Object.fromEntries((await save.getStorage()).map(r => [r.itemId, r]));
            // 2 + 1 + (K - 8) + 10 = K + 5: the 5 come off in itemId order —
            // the Gravelerocks' two stacks, the berries' one, then 2 Power Bands.
            expect(rows['gravelerock']).toEqual({ itemId: 'gravelerock', qty: 0, lockedQty: 120 });
            expect(rows['oran_berry']).toEqual({ itemId: 'oran_berry', qty: 0, lockedQty: 66 });
            expect(rows['power_band']).toEqual({ itemId: 'power_band', qty: KANGASKHAN - 10, lockedQty: 2 });
            expect(rows['tm_dig']).toEqual({ itemId: 'tm_dig', qty: 10, lockedQty: 2 });
            // The chairs are home storage's, and only home storage's overflow.
            expect(rows[CHAIR]).toEqual({ itemId: CHAIR, qty: HOME_BY_TIER[0], lockedQty: 5 });
        });

        it('locks the fewest copies of a stacked pile: what makes a whole stack', async () => {
            // A full shelf of Wood and 51 over: one stack more than the shelf holds
            const wood = SHELF * STACK + 51;
            const { save } = harness({ storage: [{ itemId: 'wood', qty: wood }] });
            await save.normalizeStorageOverflow();
            expect(await save.getStorage()).toEqual([
                { itemId: 'wood', qty: wood - 51, lockedQty: 51 },
            ]);
        });

        it('moves locked copies back up once the new rule frees the room', async () => {
            // Before doc 57 the chairs and the Gravelerocks took 60 of
            // Kangaskhan's room and the berries waited over the limit. Now the
            // chairs count at home, and the stones and the berries are one
            // stack each (2026-12-06), so the berries come up.
            const { save } = harness({
                storage: [
                    { itemId: CHAIR, qty: 30 },
                    { itemId: 'gravelerock', qty: 30 },
                    { itemId: 'oran_berry', qty: 0, lockedQty: 40 },
                ],
            });
            const before = await totals(save);

            await save.normalizeStorageOverflow();

            expect(await totals(save)).toEqual(before);
            const rows = Object.fromEntries((await save.getStorage()).map(r => [r.itemId, r]));
            expect(rows['oran_berry']).toEqual({ itemId: 'oran_berry', qty: 40, lockedQty: 0 });
            expect(await save.getStorageUsage()).toEqual({
                kangaskhan: { used: 1 + 1, cap: KANGASKHAN, locked: 0 },
                home: { used: 30, cap: HOME_BY_TIER[0], locked: 0 },
                materials: { used: 0, cap: SHELF, locked: 0 },
                exclusive: { used: 0, cap: EXCLUSIVES, locked: 0 },
            });
        });

        it("gives a returning save's materials the shelf, and the room they took at home back", async () => {
            // Before §7 the wood and the chairs shared home's 500 stacks, and
            // 20 chairs waited over it. The wood leaves for the shelf.
            const { save } = harness({
                storage: [
                    { itemId: CHAIR, qty: HOME_BY_TIER[0] - 100, lockedQty: 20 },
                    { itemId: 'wood', qty: 100 * STACK },
                ],
            });
            const before = await totals(save);

            await save.normalizeStorageOverflow();

            expect(await totals(save)).toEqual(before);
            expect(await save.getStorageUsage()).toEqual({
                kangaskhan: { used: 0, cap: KANGASKHAN, locked: 0 },
                home: { used: HOME_BY_TIER[0] - 80, cap: HOME_BY_TIER[0], locked: 0 },
                materials: { used: 100, cap: SHELF, locked: 0 },
                exclusive: { used: 0, cap: EXCLUSIVES, locked: 0 },
            });
        });

        it('promotes only as far as the limit, and a second run changes nothing', async () => {
            const { save } = harness({
                storage: [
                    { itemId: 'power_band', qty: KANGASKHAN - 10, lockedQty: 25 },
                    { itemId: 'wood', qty: 0, lockedQty: 7 },
                ],
            });
            await save.normalizeStorageOverflow();
            const once = await save.getStorage();
            expect(once.find(r => r.itemId === 'power_band')).toEqual({
                itemId: 'power_band',
                qty: KANGASKHAN,
                lockedQty: 15,
            });
            // A full Kangaskhan does not hold back the materials shelf.
            expect(once.find(r => r.itemId === 'wood')).toEqual({ itemId: 'wood', qty: 7, lockedQty: 0 });

            await save.normalizeStorageOverflow();
            expect(await save.getStorage()).toEqual(once);
        });
    });

    describe('the first visit after the ladder went up (2026-12-27)', () => {
        /** Kangaskhan's limits until that release, and since. */
        const LADDER = [
            [64, 200], [80, 250], [96, 300], [128, 350], [160, 400],
            [192, 500], [224, 600], [256, 700], [288, 850], [320, 1000],
        ] as const;
        const HERS = Object.keys(ITEM_REGISTRY).filter(id => storagePoolFor(id) === 'kangaskhan' && !isEggItem(id));

        /** Three of every kind she takes, a stack where it stacks: more than any limit, old or new. */
        const everything = () => HERS.map(itemId => ({ itemId, qty: isStackable(itemId) ? STACK : 3 }));

        it.each(LADDER.map(([before, after], i) => [RANK_TIERS[i].name, before, after, RANK_TIERS[i].rpNeeded] as const))(
            '%s: %i spaces become %i, the waiting items come in by themselves, and no copy is lost or doubled',
            async (_rank, before, after, rankPoints) => {
                const { save } = harness({ profile: [{ ...PROFILE, rankPoints }], storage: everything() });
                const owned = await totals(save);
                const caps = await save.getStorageCaps();
                expect(caps.kangaskhan).toBe(after);

                // The save as the last release left it: full, and the rest waiting.
                const old = vi.spyOn(save, 'getStorageCaps').mockResolvedValue({ ...caps, kangaskhan: before });
                await save.normalizeStorageOverflow();
                const waiting = (await save.getStorageUsage()).kangaskhan;
                expect(waiting.used).toBe(before);
                expect(waiting.locked).toBeGreaterThan(after - before);
                expect(await totals(save)).toEqual(owned);
                old.mockRestore();

                // The next visit: every new space is taken, and what still does not fit waits on.
                await TestBed.inject(ItemGrantService).drain();
                const visited = await save.getStorage();
                const now = (await save.getStorageUsage()).kangaskhan;
                expect(now.used).toBe(after);
                expect(now.locked).toBeGreaterThan(0);
                expect(now.locked).toBeLessThan(waiting.locked);
                expect(await totals(save)).toEqual(owned);

                await TestBed.inject(ItemGrantService).drain();
                expect(await save.getStorage()).toEqual(visited);
            },
        );

        it('lets everything in when it all fits, and a waiting copy can then be taken out as any other', async () => {
            const some = HERS.filter(id => !isStackable(id)).slice(0, KANGASKHAN);
            const { save } = harness({
                storage: some.map((itemId, i) => (i < 64 ? { itemId, qty: 1 } : { itemId, qty: 0, lockedQty: 1 })),
            });
            const owned = await totals(save);
            await TestBed.inject(ItemGrantService).drain();
            expect((await save.getStorageUsage()).kangaskhan).toEqual({ used: KANGASKHAN, cap: KANGASKHAN, locked: 0 });
            expect(await totals(save)).toEqual(owned);
            expect(await save.withdrawFromStorage(some[KANGASKHAN - 1], 1)).toBe(true);
        });

        it('a row that cannot be written stays as it was, the others move, and the next visit finishes', async () => {
            const some = HERS.filter(id => !isStackable(id)).slice(0, 20);
            const { save, db } = harness({ storage: some.map(itemId => ({ itemId, qty: 0, lockedQty: 1 })) });
            const owned = await totals(save);
            const find = db.collections.pmdStorage.find.bind(db.collections.pmdStorage);
            const broken = vi.spyOn(db.collections.pmdStorage, 'find').mockImplementation((...args: Parameters<typeof find>) => {
                const query = find(...args);
                return {
                    ...query,
                    exec: async () => {
                        const docs = await query.exec();
                        return docs.map((doc, i) => (i !== 7 ? doc : new Proxy(doc, {
                            get: (target, key, receiver) => (key === 'incrementalPatch'
                                ? () => Promise.reject(new Error('disk full'))
                                : Reflect.get(target, key, receiver) as unknown),
                        })));
                    },
                };
            });
            await expect(save.normalizeStorageOverflow()).rejects.toThrow('disk full');
            broken.mockRestore();

            expect(await totals(save)).toEqual(owned);
            expect((await save.getStorageUsage()).kangaskhan).toMatchObject({ used: 19, locked: 1 });
            await save.normalizeStorageOverflow();
            expect(await totals(save)).toEqual(owned);
            expect((await save.getStorageUsage()).kangaskhan).toMatchObject({ used: 20, locked: 0 });
        });
    });

    describe("the first visit after exclusive items got their shelf (2026-12-30)", () => {
        const EXCLUSIVE = Object.values(ITEM_REGISTRY).filter(def => def.category === 'exclusive').map(def => def.id);
        /** The limits as they were: no shelf, so an exclusive item waited over Kangaskhan's. */
        const waitingExclusives = EXCLUSIVE.map(itemId => ({ itemId, qty: 0, lockedQty: 1 }));

        it('a full save gets every waiting item back by itself, and no copy is lost or doubled', async () => {
            const third = Math.floor(KANGASKHAN / 3);
            const { save } = harness({
                storage: [
                    // As the last release left it: the spaces full, a third of them with exclusive items
                    ...waitingExclusives.map((row, i) => (i < third ? { ...row, qty: 1, lockedQty: 0 } : row)),
                    { itemId: 'tm_dig', qty: KANGASKHAN - third, lockedQty: third },
                ],
            });
            const owned = await totals(save);

            await TestBed.inject(ItemGrantService).drain();

            expect(await totals(save)).toEqual(owned);
            expect((await save.getStorage()).every(row => row.lockedQty === 0)).toBe(true);
            const usage = await save.getStorageUsage();
            expect(usage.exclusive).toEqual({ used: EXCLUSIVE.length, cap: EXCLUSIVES, locked: 0 });
            // The third of her spaces they held went to the TMs that waited
            expect(usage.kangaskhan).toEqual({ used: KANGASKHAN, cap: KANGASKHAN, locked: 0 });

            const settled = await save.getStorage();
            await TestBed.inject(ItemGrantService).drain();
            expect(await save.getStorage()).toEqual(settled);
        });

        it('a save over the shelf keeps every copy, the rest waiting, and room lets them in', async () => {
            const [first, second] = EXCLUSIVE;
            const { save } = harness({ storage: [{ itemId: first, qty: EXCLUSIVES }, { itemId: second, qty: 5 }] });
            const owned = await totals(save);
            await save.normalizeStorageOverflow();
            expect(await totals(save)).toEqual(owned);
            expect((await save.getStorageUsage()).exclusive).toEqual({ used: EXCLUSIVES, cap: EXCLUSIVES, locked: 5 });
            // A full shelf turns away one more, and nothing of Kangaskhan's
            expect(await save.storeGranted(second, 1)).toBe(false);
            expect(await save.storeGranted('power_band', 1)).toBe(true);

            expect(await save.withdrawFromStorage(first, 5)).toBe(true);
            await save.normalizeStorageOverflow();
            expect((await save.getStorageUsage()).exclusive).toEqual({ used: EXCLUSIVES, cap: EXCLUSIVES, locked: 0 });
        });

        it('a full Kangaskhan still stores one, at every rank', async () => {
            const { save } = harness({
                bag: [{ itemId: EXCLUSIVE[0], qty: 1 }],
                storage: [{ itemId: 'tm_dig', qty: KANGASKHAN }],
            });
            expect(await save.depositToStorage(EXCLUSIVE[0], 1)).toBe(true);
            const master = harness({ profile: [{ ...PROFILE, rankPoints: 1_000_000 }] });
            expect((await master.save.getStorageCaps()).exclusive).toBe(EXCLUSIVES);
        });
    });

    describe('depositing the whole bag', () => {
        it('fills each limit on its own: a full Kangaskhan still takes the wood home', async () => {
            const { save } = harness({
                bag: [
                    { itemId: 'power_band', qty: 5 },
                    { itemId: 'wood', qty: 40 },
                    { itemId: 'gravelerock', qty: 22 },
                ],
                storage: [{ itemId: 'tm_dig', qty: KANGASKHAN - 1 }],
            });
            const result = await save.depositBagToStorage();
            expect(result).toEqual({
                moves: [
                    { itemId: 'power_band', qty: 1 },
                    { itemId: 'wood', qty: 40 },
                ],
                leftover: { kangaskhan: 4 + 22, home: 0, materials: 0, exclusive: 0 },
                sticky: 0,
                kept: 0,
            });
            expect(await save.getBag()).toEqual([
                { itemId: 'power_band', qty: 4, stickyQty: 0 },
                { itemId: 'gravelerock', qty: 22, stickyQty: 0 },
            ]);
        });

        it('leaves the starred items in the bag when asked, whole, and stores them when not (owner 2026-12-29)', async () => {
            const { save } = harness({
                bag: [{ itemId: 'power_band', qty: 2 }, { itemId: 'gravelerock', qty: 22 }, { itemId: 'wood', qty: 4 }],
            });
            await save.setFavoriteItem('gravelerock', true);
            await save.setFavoriteItem('wood', true);
            const kept = await save.depositBagToStorage(undefined, { keepFavorites: true });
            expect([kept.moves, kept.kept]).toEqual([[{ itemId: 'power_band', qty: 2 }], 26]);
            expect((await save.getBag()).map(row => [row.itemId, row.qty])).toEqual([['gravelerock', 22], ['wood', 4]]);

            // The chest counts only what it would have taken
            expect((await save.depositBagToStorage(['home', 'materials'], { keepFavorites: true })).kept).toBe(4);
            await save.depositBagToStorage();
            expect(await save.getBag()).toEqual([]);
            expect(await totals(save)).toEqual({ power_band: 2, gravelerock: 22, wood: 4 });
        });

        it("the home chest's unpack moves home items and materials and counts no dungeon item as left over", async () => {
            const { save } = harness({
                bag: [
                    { itemId: 'oran_berry', qty: 5 },
                    { itemId: 'wood', qty: 40 },
                    { itemId: CHAIR, qty: 1 },
                    { itemId: 'gravelerock', qty: 22 },
                ],
            });
            const result = await save.depositBagToStorage(['home', 'materials']);
            expect(result).toEqual({
                moves: [
                    { itemId: 'wood', qty: 40 },
                    { itemId: CHAIR, qty: 1 },
                ],
                leftover: { kangaskhan: 0, home: 0, materials: 0, exclusive: 0 },
                sticky: 0,
                kept: 0,
            });
            expect(await save.getBag()).toEqual([
                { itemId: 'oran_berry', qty: 5, stickyQty: 0 },
                { itemId: 'gravelerock', qty: 22, stickyQty: 0 },
            ]);
        });
    });

    it('banks run loot against its own limit, the rest in the locked bin', async () => {
        const { save } = harness({ storage: [{ itemId: 'tm_dig', qty: KANGASKHAN - 2 }] });
        await save.bankToStorage('power_band', 5);
        await save.bankToStorage('wood', 300);
        const rows = Object.fromEntries((await save.getStorage()).map(r => [r.itemId, r]));
        expect(rows['power_band']).toEqual({ itemId: 'power_band', qty: 2, lockedQty: 3 });
        expect(rows['wood']).toEqual({ itemId: 'wood', qty: 300, lockedQty: 0 });
    });

    describe('importBlob', () => {
        function blob(storage: PmdSaveBlob['storage'], home?: unknown): PmdSaveBlob {
            return {
                profile: { ...PROFILE, teamName: 'Fixture team' },
                roster: [],
                bag: [],
                storage,
                progress: { id: 'main', highestUnlockedIndex: 1, clearedIds: [], updatedAt: '' },
                missions: [],
                ...(home === undefined ? {} : { home }),
                savedAt: '2026-10-06T00:00:00.000Z', schemaVersion: 2,
            } as unknown as PmdSaveBlob;
        }

        it('refuses malformed replacement before invalidating the existing save and frozen run', async () => {
            const state = { id: 'tiny-woods', dungeonId: 'tiny-woods', status: 'awaiting-rescue', runSeed: 42 };
            const { save, db } = harness({ profile: [{ ...PROFILE, money: 200 }], runStates: [state] });
            await expect(save.importBlob({} as PmdSaveBlob)).rejects.toThrow();
            expect(db.collections.pmdRunState.rows).toEqual([state]);
            expect((await save.getProfile()).money).toBe(200);
        });

        it('rebalances a restored snapshot that is over a limit', async () => {
            const { save } = harness();
            await save.importBlob(blob([{ itemId: 'power_band', qty: KANGASKHAN + 16 }]));
            expect(await save.getStorage()).toEqual([
                { itemId: 'power_band', qty: KANGASKHAN, lockedQty: 16 },
            ]);
        });

        it('restores a Treasure Box with the foe that left it, from the bag and from storage (doc 88 EX-4d)', async () => {
            const { save } = harness();
            const [mine, stored] = [treasureBoxIdFrom('pikachu'), treasureBoxIdFrom('rattata')];
            await save.importBlob({ ...blob([{ itemId: stored, qty: 1 }]), bag: [{ itemId: mine, qty: 1 }, { itemId: 'treasure_box', qty: 2 }] });
            expect((await save.getBag()).map(row => [row.itemId, row.qty])).toEqual([[mine, 1], ['treasure_box', 2]]);
            expect((await save.getStorage()).map(row => [row.itemId, row.qty])).toEqual([[stored, 1]]);
        });

        it("holds home storage to the RESTORED home's tier", async () => {
            const { save } = harness({ home: [{ id: 'main', tier: 0 }] });
            const big = HOME_BY_TIER[2];
            await save.importBlob(
                blob([{ itemId: CHAIR, qty: big - 100, lockedQty: 100 }], { id: 'main', tier: 2 }),
            );
            expect(await save.getStorage()).toEqual([{ itemId: CHAIR, qty: big, lockedQty: 0 }]);
        });
        it.each(['import', 'reset'] as const)('finishes a committed old debit before %s and rejects its later goods writes', async replacement => {
            const state = { id: 'tiny-woods', dungeonId: 'tiny-woods', runSeed: 42, updatedAt: 'frozen',
                status: 'awaiting-rescue', inventory: [{ itemKey: 'oran_berry', count: 4 }], rescueRewardItem: 'joy_seed' };
            const { save, db, service } = harness({ profile: [{ ...PROFILE, money: 200 }], runStates: [state] });
            let release!: () => void;
            const gate = new Promise<void>(resolve => { release = resolve; });
            const upsert = db.collections.pmdProfile.upsert.bind(db.collections.pmdProfile);
            let writes = 0;
            vi.spyOn(db.collections.pmdProfile, 'upsert').mockImplementation(async row => {
                await upsert(row);
                if (++writes === 1) await gate;
            });
            const settling = save.settleFrozenCollapse(state as PmdRunState, () => true);
            await new Promise(resolve => setTimeout(resolve, 0));
            expect(db.collections.pmdProfile.rows[0]['money']).toBe(0);
            const incoming = blob([{ itemId: 'oran_berry', qty: 9 }]);
            incoming.profile.money = 700;
            const replacing = replacement === 'import' ? save.importBlob(incoming) : save.resetSave();
            release();
            expect(await settling).toBe(false);
            await replacing;
            expect((await save.getProfile()).money).toBe(replacement === 'import' ? 700 : 0);
            expect(await save.getStorage()).toEqual(replacement === 'import' ? [{ itemId: 'oran_berry', qty: 9, lockedQty: 0 }] : []);
            expect(Object.keys((await save.getProfile()).storyFlags)).toHaveLength(0);
            expect(db.collections.pmdRunState.rows).toHaveLength(0);
            expect(await save.settleFrozenCollapse(state as PmdRunState, () => true)).toBe(false);
            const open = vi.fn();
            const hub = Object.assign(Object.create(HubWorldScene.prototype), {
                hubVisitId: 2, auth: { accountVersion: 2 }, scene: { isActive: () => true },
                run: { isActive: () => false }, awaitRejoinFollow: async () => {}, rescueOffers: { reconcile: async () => {} }, db: service, save, dialogService: { open },
            }) as HubWorldScene;
            await HubWorldScene.prototype['resolveFrozenRun'].call(hub);
            expect(open).not.toHaveBeenCalled();
        });

    });
    it.each(['usable', 'locked', 'spend', 'consume', 'normalize'] as const)('retains pending collapse receipts when %s empties a row', async operation => {
        const receipts = { 'frozen-a': true };
        const { save, db } = harness({ storage: [{ itemId: 'oran_berry', qty: operation === 'locked' || operation === 'normalize' ? 0 : 2,
            lockedQty: operation === 'locked' ? 2 : 0, collapseReceipts: receipts }] });
        if (operation === 'usable') expect(await save.withdrawFromStorage('oran_berry', 2)).toBe(true);
        else if (operation === 'locked') expect(await save.withdrawLockedFromStorage('oran_berry', 2)).toBe(true);
        else if (operation === 'spend') expect(await save.spendItems([{ itemId: 'oran_berry', qty: 2, from: 'storage' }])).toBe(true);
        else if (operation === 'consume') expect(await save.consumeFromStorage('oran_berry', 2)).toBe(true);
        else await save.normalizeStorageOverflow();
        expect(await save.getStorage()).toEqual([]);
        expect(db.collections.pmdStorage.rows[0]).toMatchObject({ itemId: 'oran_berry', qty: 0, collapseReceipts: receipts });
    });

});
