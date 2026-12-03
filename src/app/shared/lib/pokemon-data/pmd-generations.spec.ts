import { Dex } from '@pkmn/dex';
import { createPmdDexHolder, isPmdDexLoaded, loadPmdDex, pmdGenerations } from './pmd-generations';
import { getPMDSpecies } from './pmd-species-adapter';
import { calculatePMDDamage } from './pmd-damage';

describe('pmdGenerations existence filter', () => {
    const gen = pmdGenerations.get(9);

    it('includes past-gen species missing from the gen-9 game dex', () => {
        // Rattata is not in Scarlet/Violet; the @pkmn/data default filter
        // dropped it, silently breaking stats + damage for non-SV species.
        expect(gen.species.get('Rattata')).toBeDefined();
        expect(getPMDSpecies('Rattata')?.baseStats.hp).toBe(30);
    });

    it('excludes CAP and glitch species', () => {
        expect(gen.species.get('Syclant')).toBeUndefined();
        expect(gen.species.get('Missingno')).toBeUndefined();
    });

    it('calculates real damage for past-gen species instead of the fallback', () => {
        const result = calculatePMDDamage('Rattata', 'Pidgey', 'Tackle', {
            attackerLevel: 5,
            defenderLevel: 5,
            isCritical: false,
        });
        // The old broken path threw and callers fell back to a flat 3-5 roll
        expect(result.damageRolls).toHaveLength(16);
        expect(result.description).toContain('Rattata');
    });
});

describe('the dex holder (PMD-04: @pkmn/dex is a chunk off the boot path)', () => {
    /** A browser's holder: no synchronous path, the chunk fetched on request. */
    function browserHolder(fetchDex: () => Promise<typeof Dex> = () => Promise.resolve(Dex)) {
        const fetch = vi.fn(fetchDex);
        return { holder: createPmdDexHolder(fetch, () => undefined), fetch };
    }

    it('throws on a read before the load, naming the fix, and fetches nothing by itself', () => {
        const { holder, fetch } = browserHolder();
        expect(holder.isPmdDexLoaded()).toBe(false);
        expect(() => holder.pmdGenerations.get(9)).toThrow(/read before it loaded: await loadPmdDex\(\)/);
        expect(fetch).not.toHaveBeenCalled();
    });

    it('reads synchronously once loaded, from one fetch however many callers ask', async () => {
        const { holder, fetch } = browserHolder();
        await Promise.all([holder.loadPmdDex(), holder.loadPmdDex(), holder.loadPmdDex()]);
        expect(fetch).toHaveBeenCalledTimes(1);
        expect(holder.isPmdDexLoaded()).toBe(true);
        expect(holder.pmdGenerations.get(9).species.get('Rattata')?.baseStats.hp).toBe(30);
        await holder.loadPmdDex();
        expect(fetch).toHaveBeenCalledTimes(1);
    });

    it('keeps the PMD existence filter (past-gen species in, CAP out)', async () => {
        const { holder } = browserHolder();
        await holder.loadPmdDex();
        expect(holder.pmdGenerations.get(9).species.get('Rattata')).toBeDefined();
        expect(holder.pmdGenerations.get(9).species.get('Syclant')).toBeUndefined();
    });

    it('forgets a failed fetch, so the next door fetches again', async () => {
        let fail = true;
        const { holder, fetch } = browserHolder(() =>
            fail ? Promise.reject(new Error('chunk failed')) : Promise.resolve(Dex),
        );
        await expect(holder.loadPmdDex()).rejects.toThrow('chunk failed');
        expect(holder.isPmdDexLoaded()).toBe(false);
        fail = false;
        await holder.loadPmdDex();
        expect(fetch).toHaveBeenCalledTimes(2);
        expect(holder.isPmdDexLoaded()).toBe(true);
    });

    it('warms without ever rejecting', async () => {
        const { holder, fetch } = browserHolder(() => Promise.reject(new Error('offline')));
        expect(() => holder.warmPmdDex()).not.toThrow();
        await Promise.resolve();
        expect(fetch).toHaveBeenCalledTimes(1);
    });

    it('installs synchronously wherever a synchronous dex is at hand (Node: specs, scripts)', () => {
        const fetch = vi.fn(() => Promise.resolve(Dex));
        const holder = createPmdDexHolder(fetch, () => Dex);
        expect(holder.pmdGenerations.get(9).species.get('Pikachu')).toBeDefined();
        expect(fetch).not.toHaveBeenCalled();
    });

    it('is ready under Node for the module the game imports', async () => {
        await loadPmdDex();
        expect(isPmdDexLoaded()).toBe(true);
    });
});
