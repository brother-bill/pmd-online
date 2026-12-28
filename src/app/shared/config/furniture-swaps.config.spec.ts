import { afterEach, describe, expect, it, vi } from 'vitest';

/** The registry is built when it loads, so each case loads its own. */
async function load(converts: boolean) {
    vi.resetModules();
    const packs = await import('./pack-assets');
    packs.usePacks(converts);
    packs.convertFurniture(converts);
    return {
        items: (await import('./item-registry')).ITEM_REGISTRY,
        old: await import('./furniture-old.config'),
        swaps: await import('./furniture-swaps.config'),
        fishing: await import('./fishing/fishing.config'),
    };
}

describe('the old furniture, once it is converted', () => {
    afterEach(() => vi.resetModules());

    it('stands in no shop and sells for nothing', async () => {
        const { items, old: { isConvertedFurniture }, swaps } = await load(true);
        const old = Object.values(items).filter(({ id }) => isConvertedFurniture(id));
        expect(old.length).toBe(swaps.FURNITURE_SWAPS.length + swaps.FURNITURE_REFUNDS.length);
        expect(old.filter(item => item.shopWeight || item.sellPrice || item.stallWeight || !item.retired).map(({ id }) => id)).toEqual([]);
    });

    it('is the same furniture to the whole game as in the table of what each piece becomes', async () => {
        const { items, old, swaps } = await load(true);
        const furniture = Object.keys(items);
        const back = swaps.FURNITURE_REFUNDS.map(([id]) => id);
        expect(furniture.filter(id => old.isReplacedFurniture(id)).sort()).toEqual([...swaps.FURNITURE_SWAPS.map(([id]) => id), ...back].sort());
        expect(furniture.filter(id => old.isRefundedFurniture(id)).sort()).toEqual([...back].sort());
    });

    it('makes one tent of them all, worth what each was: the one every player starts in', async () => {
        const { swaps } = await load(true);
        const tents = swaps.FURNITURE_SWAPS.filter(([id]) => id === 'tent' || id.startsWith('tent_'));
        expect(tents).toHaveLength(19);
        expect(new Set(tents.map(([, ware, worth, price]) => `${ware} ${worth} ${price}`))).toEqual(new Set(['nature/cozy-winter-tent 2400 2400']));
    });

    it('pays a diary back at its full shop price, as nothing takes its place', async () => {
        const { items, swaps } = await load(false);
        for (const id of ['diary_green', 'diary_purple']) {
            expect(items[id].buyPrice).toBeGreaterThan(0);
            expect(swaps.FURNITURE_REFUNDS).toContainEqual([id, 'money', items[id].buyPrice]);
        }
    });

    it('leaves the pond wall when nothing takes its place, and stays in its table for whoever is owed one', async () => {
        const { fishing } = await load(true);
        expect(fishing.fishingPrizesOffered().map(({ id }) => id)).not.toContain('aquarium');
        expect(fishing.FISHING_PRIZES.map(({ id }) => id)).toContain('aquarium');
        expect(fishing.fishingPrizesOffered()[2]).toMatchObject({ id: 'pond-pack-telescope', costTickets: 100 });
        expect((await load(false)).fishing.fishingPrizesOffered()).toEqual((await load(false)).fishing.FISHING_PRIZES);
    });
});
