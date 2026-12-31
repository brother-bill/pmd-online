import { BALANCE } from '../../../shared/config/balance.config';
import { ITEM_REGISTRY } from '../../../shared/config/item-registry';
import {
    afterPlacing,
    grantDestination,
    planGrants,
    storageShortfall,
    storageUsed,
    type GrantSpace,
} from './grant-space';

/**
 * Grant routing against the three storage limits (doc 57): a base item (a
 * chair, a tool, or wood for the materials shelf) tries its storage limit
 * first and the bag second (doc 53 §1.5); everything else tries the bag
 * first and its OWN storage limit second. A full Kangaskhan never turns
 * away a chair, a full home never turns away a berry or a plank, and what
 * each limit is short by is counted in that limit's unit.
 */
describe('grant space — routing per storage limit (doc 57)', () => {
    const STACK = BALANCE.itemStackCap;
    /** A piece of furniture: not stackable, so every piece is one stack. */
    const CHAIR = Object.values(ITEM_REGISTRY).find(d => d.category === 'furniture' && !d.stackable)!.id;
    /** A crafting tool: base & garden, so home storage first like the chair. */
    const TOOL = Object.values(ITEM_REGISTRY).find(d => d.category === 'tool')!.id;

    /** A bag with no free slot (16 rank-1 slots of filler). */
    const FULL_BAG = Array.from({ length: 16 }, (_, i) => ({ itemId: `filler_${i}`, qty: 1 }));

    function space(storage: GrantSpace['storage'], caps = { kangaskhan: 10, home: 3, materials: 3, exclusive: 3 }): GrantSpace {
        return { bag: FULL_BAG, bagCap: FULL_BAG.length, storage, storageCaps: caps };
    }

    describe('grantDestination', () => {
        it('still puts a berry in the bag first while it has room', () => {
            const roomy = { ...space([]), bagCap: FULL_BAG.length + 1 };
            expect(grantDestination(roomy, 'oran_berry', 1)).toBe('bag');
            expect(grantDestination(roomy, 'reviver_seed', 1)).toBe('bag');
        });

        it('sends a material, a chair and a tool to home storage while the bag has room', () => {
            const roomy = { ...space([]), bagCap: FULL_BAG.length + 5 };
            expect(grantDestination(roomy, 'wood', 30)).toBe('storage');
            expect(grantDestination(roomy, CHAIR, 1)).toBe('storage');
            expect(grantDestination(roomy, TOOL, 1)).toBe('storage');
        });

        it('falls back to the bag when home storage is full', () => {
            const roomy = { ...space([{ itemId: CHAIR, qty: 3 }]), bagCap: FULL_BAG.length + 1 };
            expect(grantDestination(roomy, CHAIR, 1)).toBe('bag');
            // The shelf is its own limit: a full home still takes wood
            expect(grantDestination(roomy, 'wood', 30)).toBe('storage');
        });

        it('sends an exclusive item to the bag first, then to its own shelf, however full Kangaskhan is (§10)', () => {
            const herFull = space([{ itemId: 'tm_dig', qty: 10 }]);
            expect(grantDestination({ ...herFull, bagCap: FULL_BAG.length + 1 }, 'joy_globe', 1)).toBe('bag');
            expect(grantDestination(herFull, 'joy_globe', 3)).toBe('storage');
            expect(grantDestination(herFull, 'power_band', 1)).toBeNull();
            expect(storageShortfall(herFull, [{ itemId: 'joy_globe', qty: 5 }]))
                .toEqual({ kangaskhan: 0, home: 0, materials: 0, exclusive: 2 });
        });

        it('falls back to the bag when the materials shelf is full', () => {
            const roomy = { ...space([{ itemId: 'stone', qty: 3 * STACK }]), bagCap: FULL_BAG.length + 1 };
            expect(grantDestination(roomy, 'wood', 30)).toBe('bag');
            expect(grantDestination(roomy, CHAIR, 1)).toBe('storage');
        });

        it('sends a chair to home storage when Kangaskhan is full', () => {
            const full = space([{ itemId: 'power_band', qty: 10 }]);
            expect(grantDestination(full, CHAIR, 1)).toBe('storage');
            expect(grantDestination(full, 'tm_dig', 1)).toBeNull();
        });

        it('turns a chair away when home storage is full, and still takes a Power Band', () => {
            const full = space([{ itemId: CHAIR, qty: 3 }]);
            expect(grantDestination(full, CHAIR, 1)).toBeNull();
            expect(grantDestination(full, 'power_band', 10)).toBe('storage');
            expect(grantDestination(full, 'power_band', 11)).toBeNull();
        });

        it('charges Gravelerocks by the stack: a partial stack has room at the limit', () => {
            const full = space([
                { itemId: 'power_band', qty: 9 },
                { itemId: 'gravelerock', qty: 22 },
            ]);
            expect(storageUsed(full, 'kangaskhan')).toBe(10);
            expect(grantDestination(full, 'gravelerock', STACK - 22)).toBe('storage');
            expect(grantDestination(full, 'gravelerock', STACK - 21)).toBeNull();
        });

        it('charges vitamins by the stack in storage, and a slot each in the bag', () => {
            const full = space([
                { itemId: 'power_band', qty: 9 },
                { itemId: 'iron', qty: 20 },
            ]);
            expect(storageUsed(full, 'kangaskhan')).toBe(10);
            expect(grantDestination(full, 'iron', STACK - 20)).toBe('storage');
            expect(grantDestination(full, 'iron', STACK - 19)).toBeNull();
            const roomy = { ...space([]), bag: [], bagCap: 3 };
            expect(grantDestination(roomy, 'iron', 3)).toBe('bag');
            expect(grantDestination(roomy, 'iron', 4)).toBe('storage');
            // Four homeless Zincs are one space short, not four
            expect(storageShortfall(full, [{ itemId: 'zinc', qty: 4 }]).kangaskhan).toBe(1);
        });

        it('ignores the locked bin: waiting copies take no room', () => {
            const waiting = space([{ itemId: 'oran_berry', qty: 0, lockedQty: 50 }]);
            expect(grantDestination(waiting, 'oran_berry', 10)).toBe('storage');
        });
    });

    describe('afterPlacing', () => {
        it('merges into the storage row it lands on', () => {
            const placed = afterPlacing(space([{ itemId: 'wood', qty: 50 }]), 'wood', 60, 'storage');
            expect(placed.storage).toEqual([{ itemId: 'wood', qty: 110 }]);
            expect(storageUsed(placed, 'materials')).toBe(2);
            expect(storageUsed(placed, 'home')).toBe(0);
        });
    });

    describe('planGrants', () => {
        it('plans each limit on its own, cumulatively', () => {
            const plan = planGrants(space([{ itemId: CHAIR, qty: 2 }], { kangaskhan: 1, home: 3, materials: 1, exclusive: 1 }), [
                { itemId: CHAIR, qty: 1 },
                { itemId: CHAIR, qty: 1 },
                { itemId: 'oran_berry', qty: 1 },
                { itemId: 'reviver_seed', qty: 1 },
                { itemId: 'wood', qty: 5 },
                { itemId: 'stone', qty: 5 },
            ]);
            // Wood takes the shelf's one stack whatever home holds; stone finds none
            expect(plan).toEqual(['storage', null, 'storage', null, 'storage', null]);
        });

        it('fills home storage first with a roomy bag, then spills base items into the bag', () => {
            const roomy = { ...space([{ itemId: CHAIR, qty: 2 }]), bagCap: FULL_BAG.length + 1 };
            const plan = planGrants(roomy, [
                { itemId: CHAIR, qty: 1 },
                { itemId: CHAIR, qty: 1 },
                { itemId: 'oran_berry', qty: 1 },
            ]);
            // The third home stack has no room, so the second chair takes the
            // one bag slot and the berry, bag-first, falls back to Kangaskhan.
            expect(plan).toEqual(['storage', 'bag', 'storage']);
        });
    });

    describe('storageShortfall', () => {
        it('names each limit\'s shortfall in its own unit, and 0 for a limit nothing needs', () => {
            const full = space([
                { itemId: 'power_band', qty: 10 },
                { itemId: CHAIR, qty: 3 },
            ]);
            expect(storageShortfall(full, [{ itemId: 'tm_dig', qty: 4 }])).toEqual({
                kangaskhan: 4,
                home: 0,
                materials: 0,
                exclusive: 0,
            });
            // 450 Wood is two stacks over the shelf's three, home untouched
            expect(storageShortfall(full, [{ itemId: 'wood', qty: 4 * STACK + 54 }])).toEqual({
                kangaskhan: 0,
                home: 0,
                materials: 2,
                exclusive: 0,
            });
            expect(
                storageShortfall(full, [
                    { itemId: 'tm_dig', qty: 1 },
                    { itemId: CHAIR, qty: 1 },
                ]),
            ).toEqual({ kangaskhan: 1, home: 1, materials: 0, exclusive: 0 });
        });

        it('counts what the plan already placed in storage', () => {
            // Room for 2 Power Bands: the first arrival takes it, so the
            // second (homeless) one needs 3 freed, not 1.
            const roomy = space([{ itemId: 'power_band', qty: 8 }]);
            expect(
                storageShortfall(roomy, [
                    { itemId: 'power_band', qty: 2 },
                    { itemId: 'tm_dig', qty: 3 },
                ]),
            ).toEqual({ kangaskhan: 3, home: 0, materials: 0, exclusive: 0 });
        });

        it('is nothing once the batch fits', () => {
            expect(storageShortfall(space([]), [{ itemId: CHAIR, qty: 3 }])).toEqual({ kangaskhan: 0, home: 0, materials: 0, exclusive: 0 });
        });
    });
});
