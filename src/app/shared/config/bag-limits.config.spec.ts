import { describe, expect, it } from 'vitest';
import { BALANCE } from './balance.config';
import { BAG_LIMIT_IDS, bagLimitFor } from './bag-limits.config';
import { ITEM_REGISTRY } from './item-registry';

/** The one table of bag limits (doc 103 §3), held to the item registry. */
describe('the bag limits table', () => {
    const items = Object.values(ITEM_REGISTRY);
    const copyOf = (item: (typeof items)[number]): string | undefined =>
        item.lookalike && 'of' in item.lookalike ? item.lookalike.of : undefined;

    it('has a limit for every item that stacks', () => {
        const without = items.filter(item => item.stackable && bagLimitFor(item.id) === undefined).map(item => item.id);
        expect(without, 'give each a row in bag-limits.config.ts').toEqual([]);
    });

    it('has a row only for an item that stacks', () => {
        const wrong = BAG_LIMIT_IDS.filter(id => ITEM_REGISTRY[id]?.stackable !== true);
        expect(wrong).toEqual([]);
        expect(bagLimitFor('power_band')).toBeUndefined();
        expect(bagLimitFor('no-such-item')).toBeUndefined();
    });

    it('gives a lookalike no row: it reads the limit of the item it copies', () => {
        const lookalikes = items.filter(item => item.stackable && item.lookalike);
        expect(lookalikes.length).toBeGreaterThan(0);
        for (const item of lookalikes) {
            const original = copyOf(item);
            expect(BAG_LIMIT_IDS, item.id).not.toContain(item.id);
            expect(original, item.id).toBeDefined();
            expect(bagLimitFor(item.id), item.id).toBe(bagLimitFor(original!));
        }
    });

    it('holds whole numbers from one to a full stack', () => {
        for (const id of BAG_LIMIT_IDS) {
            const limit = bagLimitFor(id)!;
            expect(Number.isInteger(limit) && limit >= 1 && limit <= BALANCE.itemStackCap, `${id}: ${limit}`).toBe(true);
        }
    });

    it('ships switched on (owner 2026-12-26)', () => {
        expect(BALANCE.bagLimits.enabled).toBe(true);
    });
});
