import { useBagLimits } from '../../../../testing/bag-limits-switch';
import { TestBed } from '@angular/core/testing';
import { SaveService } from './save.service';
import { DatabaseService } from '../database/database.service';
import { fakeDatabaseService } from '../database/database.testing';
import { pmdBagMigrations, pmdBagSchema } from '../database/database.schema';
import { BALANCE } from '../../../shared/config/balance.config';
import { splitIntoStacks } from '../../../shared/lib/items/item-stacking';

// The rule while the switch is off: 99 to a slot. With it on: `bag-limits.spec.ts` (doc 104 §8).
useBagLimits(false);

/**
 * The saved bag under the stacking rules (doc 30 §1.4).
 *
 * The design in one line: a row is a MULTISET (`{itemId, qty, stickyQty}`)
 * and the stack layout is derived. That is what makes the rank slot cap
 * mean something without a save rewrite — and what these assert, both on
 * the cap side (a 120-berry row costs two slots, not one) and on the
 * migration side (a v0 row still reads correctly, and splits into legal
 * stacks).
 */
describe('saved bag — stacking + sticky (doc 30 §1.4)', () => {
    const CAP = BALANCE.itemStackCap;

    function harness(seed: Parameters<typeof fakeDatabaseService>[0] = {}) {
        const db = fakeDatabaseService(seed);
        TestBed.resetTestingModule();
        TestBed.configureTestingModule({
            providers: [SaveService, { provide: DatabaseService, useValue: db.service }],
        });
        return { save: TestBed.inject(SaveService), db };
    }

    describe('slot cap', () => {
        it('saves and restores Escape Orb counts across the stack cap', async () => {
            const first = harness({ bag: [] });
            for (let i = 0; i < CAP + 1; i++) {
                expect(await first.save.addToBag('escape_orb', 1)).toBe(true);
            }

            const savedBag = await first.save.getBag();
            expect(savedBag).toEqual([
                { itemId: 'escape_orb', qty: CAP + 1, stickyQty: 0 },
            ]);

            const restored = harness({ bag: savedBag.map(row => ({ ...row })) });
            expect(await restored.save.getBag()).toEqual(savedBag);
            expect(splitIntoStacks('escape_orb', savedBag[0].qty).map(s => s.count)).toEqual([
                CAP,
                1,
            ]);
        });

        it('charges a 120-berry row two slots, not one', async () => {
            const { save } = harness({ bag: [{ itemId: 'oran_berry', qty: 120 }] });
            const cap = await save.getBagCap();
            // The rank-1 cap has room beyond the split at all — without this
            // a cap of 2 would pass the loop below vacuously (zero fillers)
            expect(cap).toBeGreaterThan(2);
            // 120 berries = 99 + 21 = two of the rank-1 slots, so
            // there is room for cap-2 more distinct items and no more
            const fillers = cap - 2;
            for (let i = 0; i < fillers; i++) {
                expect(await save.addToBag(`filler_${i}`, 1, { enforceCap: true })).toBe(true);
            }
            expect(await save.addToBag('one_too_many', 1, { enforceCap: true })).toBe(false);
        });

        it('lets a partial stack absorb a purchase for free', async () => {
            const { save } = harness({ bag: [{ itemId: 'oran_berry', qty: 90 }] });
            const cap = await save.getBagCap();
            for (let i = 0; i < cap - 1; i++) {
                await save.addToBag(`filler_${i}`, 1, { enforceCap: true });
            }
            // Every slot is taken, but the berry stack has room for nine more
            expect(await save.canAddToBag('oran_berry')).toBe(true);
            expect(await save.addToBag('oran_berry', 9, { enforceCap: true })).toBe(true);
            // The tenth needs a slot that isn't there
            expect(await save.addToBag('oran_berry', 1, { enforceCap: true })).toBe(false);
        });

        it('charges a non-stackable held item a slot per copy', async () => {
            const { save } = harness({ bag: [] });
            const cap = await save.getBagCap();
            expect(await save.addToBag('power_band', cap, { enforceCap: true })).toBe(true);
            expect(await save.addToBag('defense_scarf', 1, { enforceCap: true })).toBe(false);
        });
    });

    describe('sticky copies', () => {
        it('refuses to spend, sell or deposit a stuck copy', async () => {
            const { save } = harness({ bag: [{ itemId: 'oran_berry', qty: 2, stickyQty: 2 }] });
            expect(await save.removeFromBag('oran_berry', 1)).toBe(false);
            expect(await save.depositToStorage('oran_berry', 1)).toBe(false);
            expect(await save.getBag()).toEqual([
                { itemId: 'oran_berry', qty: 2, stickyQty: 2 },
            ]);
        });

        it('spends the loose copies and leaves the stuck ones stuck', async () => {
            const { save } = harness({ bag: [{ itemId: 'oran_berry', qty: 5, stickyQty: 2 }] });
            expect(await save.removeFromBag('oran_berry', 3)).toBe(true);
            expect(await save.getBag()).toEqual([
                { itemId: 'oran_berry', qty: 2, stickyQty: 2 },
            ]);
            // Nothing loose left to spend
            expect(await save.removeFromBag('oran_berry', 1)).toBe(false);
        });

        it('carries the whole bag into a run, stuck copies included', async () => {
            const { save } = harness({ bag: [{ itemId: 'oran_berry', qty: 5, stickyQty: 2 }] });
            expect(
                await save.removeFromBag('oran_berry', 5, { includeSticky: true }),
            ).toBe(true);
            expect(await save.getBag()).toEqual([]);
        });

        it('marks copies stuck additively, never un-sticking what already was', async () => {
            const { save } = harness({ bag: [{ itemId: 'oran_berry', qty: 5, stickyQty: 2 }] });
            await save.markBagSticky('oran_berry', 1);
            expect(await save.getBag()).toEqual([
                { itemId: 'oran_berry', qty: 5, stickyQty: 3 },
            ]);
            // And never past what is owned
            await save.markBagSticky('oran_berry', 99);
            expect((await save.getBag())[0].stickyQty).toBe(5);
        });

        it('returns a collapsed run haul to the bag with its stickiness intact', async () => {
            const { save } = harness({ bag: [] });
            const split = await save.returnLootToBag(
                [{ itemId: 'oran_berry', qty: 6, stickyQty: 4 }],
                'run-1',
            );
            expect(await save.getBag()).toEqual([
                { itemId: 'oran_berry', qty: 6, stickyQty: 4 },
            ]);
            expect(split.toBag).toEqual([
                { itemId: 'oran_berry', qty: 4 },
                { itemId: 'oran_berry', qty: 2 },
            ]);
        });
    });

    describe('migration from the previous schema version', () => {
        it('declares stickyQty without requiring it', () => {
            expect(pmdBagSchema.version).toBe(2);
            expect(pmdBagSchema.required).toEqual(['itemId', 'qty']);
            expect(pmdBagSchema.properties.stickyQty).toEqual({ type: 'number' });
        });

        it('passes a v0 document through unchanged', () => {
            const v0 = { itemId: 'oran_berry', qty: 300 };
            expect(pmdBagMigrations[1](v0)).toEqual(v0);
        });

        it('reads a migrated v0 row as a legal, unstuck stack layout', async () => {
            // A pre-v1 save: no stickyQty field at all, and a quantity the
            // old "one slot per item id" model happily allowed
            const migrated = pmdBagMigrations[1]({ itemId: 'oran_berry', qty: 300 }) as {
                itemId: string;
                qty: number;
            };
            const { save } = harness({ bag: [migrated] });

            expect(await save.getBag()).toEqual([
                { itemId: 'oran_berry', qty: 300, stickyQty: 0 },
            ]);

            const stacks = splitIntoStacks(migrated.itemId, migrated.qty, 0);
            expect(stacks.map(s => s.count)).toEqual([CAP, CAP, CAP, 300 - CAP * 3]);
            expect(stacks.every(s => s.count <= CAP && !s.sticky)).toBe(true);

            // …and the old hoard now costs what it should: four of the
            // rank's slots, so it is felt rather than free
            const cap = await save.getBagCap();
            for (let i = 0; i < cap - 4; i++) {
                expect(await save.addToBag(`filler_${i}`, 1, { enforceCap: true })).toBe(true);
            }
            expect(await save.addToBag('one_too_many', 1, { enforceCap: true })).toBe(false);
        });
    });

    describe('storage', () => {
        it('never leaves the locked-bin normaliser holding an over-cap stack', async () => {
            // The bin is cap-exempt on the way in (run loot), so a row CAN
            // hold more than one stack's worth. It is still not an over-cap
            // stack: stacks are derived, and the derivation has no way to
            // emit one. Assert that on the row the normaliser produces.
            const { save } = harness({
                profile: [
                    {
                        id: 'main',
                        rankPoints: 0,
                        money: 0,
                        quizCompleted: true,
                        updatedAt: '2026-09-14T00:00:00.000Z',
                    },
                ],
                storage: [{ itemId: 'oran_berry', qty: 0, lockedQty: 300 }],
            });
            await save.normalizeStorageOverflow();
            const [row] = await save.getStorage();
            expect(row.qty + row.lockedQty).toBe(300);
            for (const stack of splitIntoStacks(row.itemId, row.qty)) {
                expect(stack.count).toBeLessThanOrEqual(CAP);
            }
            for (const stack of splitIntoStacks(row.itemId, row.lockedQty)) {
                expect(stack.count).toBeLessThanOrEqual(CAP);
            }
        });

        it('withdraws under the bag SLOT cap, not one slot per item id', async () => {
            const { save } = harness({
                bag: [{ itemId: 'oran_berry', qty: 99 }],
                storage: [{ itemId: 'oran_berry', qty: 50, lockedQty: 0 }],
            });
            const cap = await save.getBagCap();
            // Fill the bag to exactly its slot cap: the berry stack is full,
            // so a withdrawal needs a slot nobody has
            for (let i = 0; i < cap - 1; i++) {
                await save.addToBag(`filler_${i}`, 1, { enforceCap: true });
            }
            expect(await save.withdrawFromStorage('oran_berry', 1)).toBe(false);
        });

        describe('deposit whole bag (owner playtest 2026-09-27)', () => {
            it('moves every loose copy and leaves the stuck ones in the bag', async () => {
                const { save } = harness({
                    bag: [
                        { itemId: 'oran_berry', qty: 12, stickyQty: 2 },
                        { itemId: 'apple', qty: 3, stickyQty: 3 },
                        { itemId: 'power_band', qty: 1 },
                    ],
                    storage: [{ itemId: 'oran_berry', qty: 5, lockedQty: 0 }],
                });
                const result = await save.depositBagToStorage();
                expect(result).toEqual({
                    moves: [
                        { itemId: 'oran_berry', qty: 10 },
                        { itemId: 'power_band', qty: 1 },
                    ],
                    leftover: { kangaskhan: 0, home: 0, materials: 0, exclusive: 0 },
                    sticky: 5,
                    kept: 0,
                });
                expect(await save.getBag()).toEqual([
                    { itemId: 'oran_berry', qty: 2, stickyQty: 2 },
                    { itemId: 'apple', qty: 3, stickyQty: 3 },
                ]);
                const stored = await save.getStorage();
                expect(stored.find(s => s.itemId === 'oran_berry')).toEqual({
                    itemId: 'oran_berry',
                    qty: 15,
                    lockedQty: 0,
                });
                expect(stored.find(s => s.itemId === 'power_band')?.qty).toBe(1);
            });

            it('stops at the rank cap, says what did not fit, and never touches the locked bin', async () => {
                const { save } = harness({
                    bag: [
                        { itemId: 'tm_dig', qty: 12 },
                        { itemId: 'escape_orb', qty: 5 },
                    ],
                    storage: [{ itemId: 'reviver_seed', qty: 0, lockedQty: 7 }],
                });
                const { cap } = (await save.getStorageUsage()).kangaskhan;
                // Fill the vault to three short of the cap, one space per Power Band
                await save.storeGranted('power_band', cap - 3);
                const result = await save.depositBagToStorage();
                expect(result.moves).toEqual([{ itemId: 'tm_dig', qty: 3 }]);
                expect(result.leftover).toEqual({ kangaskhan: 9 + 5, home: 0, materials: 0, exclusive: 0 });
                const usage = (await save.getStorageUsage()).kangaskhan;
                expect(usage.used).toBe(cap);
                expect(usage.locked).toBe(7);
                expect(await save.getBag()).toEqual([
                    { itemId: 'tm_dig', qty: 9, stickyQty: 0 },
                    { itemId: 'escape_orb', qty: 5, stickyQty: 0 },
                ]);
            });
        });
    });
});
