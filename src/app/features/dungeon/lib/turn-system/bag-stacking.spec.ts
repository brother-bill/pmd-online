import { useBagLimits } from '../../../../../testing/bag-limits-switch';
import { vi } from 'vitest';

// EventBus wraps a Phaser EventEmitter; the real bundle can't boot under
// jsdom, so the package comes from the ONE shared factory (see
// `src/testing/phaser.mock.ts` for why an inert stub is dangerous).
vi.mock('phaser', async () =>
    (await import('../../../../../testing/phaser.mock')).phaserModuleMock(),
);

import { TestBed } from '@angular/core/testing';
import { DungeonTurnStore } from './dungeon-turn.store';
import { BALANCE } from '../../../../shared/config/balance.config';

// The rule while the switch is off: 99 to a slot. With it on: `bag-limits.spec.ts` (doc 104 §8).
useBagLimits(false);

/**
 * Bag pressure in the run store (doc 30 §1.4). The old `addToInventory`
 * merged everything by id with no cap, so a stack of 300 Oran Berries and a
 * single slot holding four Power Bands were both legal, and the rank bag cap
 * meant nothing. These are the rules that replaced it, plus the sticky flag
 * that makes a Sticky Trap (G1) and the Cleanse Orb possible.
 */
describe('run bag — stacking + sticky (doc 30 §1.4)', () => {
    const CAP = BALANCE.itemStackCap;
    let store: InstanceType<typeof DungeonTurnStore>;

    beforeEach(() => {
        TestBed.resetTestingModule();
        TestBed.configureTestingModule({});
        store = TestBed.inject(DungeonTurnStore);
        store.startDungeon();
        store.setBagCap(16);
    });

    describe('stacking', () => {
        it('merges repeated Escape Orb pickups, then opens an overflow slot', () => {
            for (let i = 0; i < CAP; i++) {
                expect(store.addToInventory('escape_orb', 1)).toBe(true);
            }

            expect(store.inventory().map(i => i.count)).toEqual([CAP]);
            expect(store.addToInventory('escape_orb', 1)).toBe(true);
            expect(store.inventory().map(i => i.count)).toEqual([CAP, 1]);
            expect(store.inventorySlots()).toBe(2);
            expect(store.inventoryCount()).toBe(CAP + 1);
        });

        it('overflows past the cap into a NEW stack, which costs a slot', () => {
            expect(store.addToInventory('oran_berry', 120)).toBe(true);
            expect(store.inventory().map(i => i.count)).toEqual([CAP, 120 - CAP]);
            expect(store.inventorySlots()).toBe(2);
            // The total is untouched — overflow splits, it doesn't drop
            expect(store.inventoryCount()).toBe(120);
        });

        it('tops up the partial stack before opening another', () => {
            store.addToInventory('oran_berry', 90);
            store.addToInventory('oran_berry', 5);
            expect(store.inventory().map(i => i.count)).toEqual([95]);
            expect(store.inventorySlots()).toBe(1);
        });

        it('gives a non-stackable held item one slot per copy', () => {
            store.addToInventory('power_band', 1);
            store.addToInventory('power_band', 1);
            expect(store.inventory()).toHaveLength(2);
            expect(store.inventorySlots()).toBe(2);
        });

        it('refuses the pickup when the overflow has no slot, for the swap prompt', () => {
            store.setBagCap(1);
            expect(store.addToInventory('oran_berry', CAP)).toBe(true);
            // The 100th berry needs a second slot the bag hasn't got. False
            // is what sends the step-over through the full-bag swap path.
            expect(store.addToInventory('oran_berry', 1)).toBe(false);
            expect(store.inventoryCount()).toBe(CAP);
        });

        it('is all-or-nothing: a refused pickup leaves the bag untouched', () => {
            store.setBagCap(2);
            store.addToInventory('oran_berry', CAP);
            expect(store.addToInventory('gravelerock', CAP * 2)).toBe(false);
            expect(store.inventory().map(i => i.itemKey)).toEqual(['oran_berry']);
        });
    });

    describe('sticky items', () => {
        beforeEach(() => {
            store.addToInventory('oran_berry', 5);
            store.addToInventory('reviver_seed', 2);
        });

        it('sticks one pile and reports which item it ruined', () => {
            const stuck = store.makeRandomItemSticky();
            expect(['oran_berry', 'reviver_seed']).toContain(stuck);
            expect(store.hasStickyItems()).toBe(true);
            expect(store.inventory().filter(i => i.sticky)).toHaveLength(1);
        });

        it('never spends a sticky pile', () => {
            // Stick the berries specifically, then try to eat one
            store.makeRandomItemSticky();
            const stuckKey = store.inventory().find(i => i.sticky)!.itemKey;
            const before = store.inventory().find(i => i.itemKey === stuckKey)!.count;
            store.removeFromInventory(stuckKey, 1);
            expect(store.inventory().find(i => i.itemKey === stuckKey)!.count).toBe(before);
        });

        it('spends the LOOSE pile when a sticky one shares the item', () => {
            store.makeRandomItemSticky();
            const stuckKey = store.inventory().find(i => i.sticky)!.itemKey;
            store.addToInventory(stuckKey, 3);
            store.removeFromInventory(stuckKey, 2);
            const piles = store.inventory().filter(i => i.itemKey === stuckKey);
            expect(piles.find(p => p.sticky)?.count).toBe(
                stuckKey === 'oran_berry' ? 5 : 2,
            );
            expect(piles.find(p => !p.sticky)?.count).toBe(1);
        });

        it('never drops a sticky pile to a Trip trap', () => {
            // Everything is stuck, so the trap has nothing to scatter
            store.makeRandomItemSticky();
            store.makeRandomItemSticky();
            expect(store.makeRandomItemSticky()).toBeNull();
            expect(store.dropRandomItem()).toBeNull();
        });

        it('refuses a sticky slot to the full-bag swap', () => {
            store.makeRandomItemSticky();
            const index = store.inventory().findIndex(i => i.sticky);
            expect(store.removeInventorySlot(index)).toBeNull();
            expect(store.inventory()).toHaveLength(2);
        });

        it('keeps a fresh pickup loose rather than merging it into the stuck pile', () => {
            store.makeRandomItemSticky();
            const stuckKey = store.inventory().find(i => i.sticky)!.itemKey;
            store.addToInventory(stuckKey, 1);
            const piles = store.inventory().filter(i => i.itemKey === stuckKey);
            expect(piles).toHaveLength(2);
            expect(piles.filter(p => p.sticky)).toHaveLength(1);
        });
    });

    describe('a Sticky Trap on a split item', () => {
        // The e2e this replaced (bag-stacking.spec.ts) sprang the trap on
        // a bag holding nothing but a 99 + 21 berry split: stickiness is a
        // property of a SLOT, so exactly one of the two piles is glued and
        // the other stays spendable.
        it('glues exactly one of the two stacks, not the item id', () => {
            store.addToInventory('oran_berry', 120);
            expect(store.makeRandomItemSticky()).toBe('oran_berry');
            const stacks = store.inventory();
            expect(stacks.filter(i => i.sticky)).toHaveLength(1);
            expect(stacks.filter(i => !i.sticky)).toHaveLength(1);
            // Nothing merged, nothing lost: still two slots, still 120
            expect(store.inventorySlots()).toBe(2);
            expect(store.inventoryCount()).toBe(120);
        });
    });

    describe('Cleanse Orb', () => {
        it('unsticks the whole bag and re-merges the split piles', () => {
            store.addToInventory('oran_berry', 40);
            store.makeRandomItemSticky();
            store.addToInventory('oran_berry', 20);
            expect(store.inventory()).toHaveLength(2);

            expect(store.cleanseStickyItems()).toBe(1);

            expect(store.hasStickyItems()).toBe(false);
            // 40 stuck + 20 loose become one 60 stack, not two slots
            expect(store.inventory()).toEqual([{ itemKey: 'oran_berry', count: 60 }]);
            expect(store.inventorySlots()).toBe(1);
        });

        it('re-merges only up to the stack cap', () => {
            store.addToInventory('oran_berry', 80);
            store.makeRandomItemSticky();
            store.addToInventory('oran_berry', 80);
            store.cleanseStickyItems();
            expect(store.inventory().map(i => i.count)).toEqual([CAP, 160 - CAP]);
        });

        it('reports nothing cleansed on a bag that was never stuck', () => {
            store.addToInventory('oran_berry', 3);
            expect(store.cleanseStickyItems()).toBe(0);
        });
    });

    describe('carrying a saved bag in', () => {
        it('places a prepared sticky stack in its own slot', () => {
            expect(store.addInventoryStack('oran_berry', 10, true)).toBe(true);
            expect(store.addInventoryStack('oran_berry', 5)).toBe(true);
            expect(store.inventory()).toEqual([
                { itemKey: 'oran_berry', count: 10, sticky: true },
                { itemKey: 'oran_berry', count: 5 },
            ]);
        });

        it('refuses a stack the slot cap has no room for', () => {
            store.setBagCap(1);
            store.addInventoryStack('oran_berry', 10);
            expect(store.addInventoryStack('reviver_seed', 1, true)).toBe(false);
        });
    });

    describe('the stack picked is the stack spent (player report 2026-12-17)', () => {
        it('spends the picked x1 of 100 Oran Berries, leaving one x99', () => {
            store.addToInventory('oran_berry', 100);
            expect(store.inventory().map(i => i.count)).toEqual([CAP, 1]);
            store.chooseStack('oran_berry', 1);
            expect(store.removeFromInventory('oran_berry')).toBe(1);
            expect(store.inventory()).toEqual([{ itemKey: 'oran_berry', count: CAP }]);
            expect(store.inventorySlots()).toBe(1);
        });

        it('with no pick, takes the smaller stack, not the first', () => {
            store.addToInventory('oran_berry', 100);
            store.removeFromInventory('oran_berry');
            expect(store.inventory()).toEqual([{ itemKey: 'oran_berry', count: CAP }]);
        });

        it('a pick serves one spend of its own item, and clearing it ends it', () => {
            store.addToInventory('power_band', 1);
            store.addToInventory('apple', 1);
            store.addToInventory('power_band', 1);
            store.chooseStack('power_band', 0);
            // Another item's spend leaves the pick alone…
            store.removeFromInventory('apple');
            expect(store.peekChosenStack('power_band')).toBe(0);
            // …and the band's spend uses it up
            store.removeFromInventory('power_band');
            expect(store.peekChosenStack('power_band')).toBeUndefined();
            expect(store.inventory()).toEqual([{ itemKey: 'power_band', count: 1 }]);

            store.addToInventory('power_band', 1);
            store.chooseStack('power_band', 0);
            store.clearChosenStack();
            expect(store.takeChosenStack('power_band')).toBeUndefined();
        });

        it('removing part of one slot merges what is left of the item', () => {
            store.addToInventory('oran_berry', 120);
            expect(store.removeInventorySlot(0, 1)).toEqual({ itemKey: 'oran_berry', count: 1 });
            expect(store.inventory()).toEqual([{ itemKey: 'oran_berry', count: CAP }, { itemKey: 'oran_berry', count: 20 }]);
            store.restoreInventory([
                { itemKey: 'oran_berry', count: 98 },
                { itemKey: 'oran_berry', count: 2 },
            ]);
            store.removeInventorySlot(1, 1);
            expect(store.inventory()).toEqual([{ itemKey: 'oran_berry', count: CAP }]);
        });
    });
});
