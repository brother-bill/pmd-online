import { afterEach, describe, expect, it, vi } from 'vitest';

/** The registry is built when it loads, so each case loads its own. */
async function load(converts: boolean) {
    vi.resetModules();
    const packs = await import('./pack-assets');
    packs.usePacks(converts);
    packs.convertFurniture(converts);
    return {
        items: (await import('./item-registry')).ITEM_REGISTRY,
        swaps: await import('./furniture-swaps.config'),
        fishing: await import('./fishing/fishing.config'),
    };
}

describe('the old furniture, once it is converted', () => {
    afterEach(() => vi.resetModules());

    it('stands in no shop and sells for nothing', async () => {
        const { items, swaps } = await load(true);
        const old = Object.values(items).filter(({ id }) => swaps.isConvertedFurniture(id));
        expect(old.length).toBe(swaps.FURNITURE_SWAPS.length + swaps.FURNITURE_REFUNDS.length);
        expect(old.filter(item => item.shopWeight || item.sellPrice || item.stallWeight || !item.retired).map(({ id }) => id)).toEqual([]);
    });

    it('leaves the pond wall when nothing takes its place, and stays in its table for whoever is owed one', async () => {
        const { fishing } = await load(true);
        expect(fishing.fishingPrizesOffered().map(({ id }) => id)).not.toContain('aquarium');
        expect(fishing.FISHING_PRIZES.map(({ id }) => id)).toContain('aquarium');
        expect((await load(false)).fishing.fishingPrizesOffered()).toEqual((await load(false)).fishing.FISHING_PRIZES);
    });
});
