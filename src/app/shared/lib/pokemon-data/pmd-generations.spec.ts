import { pmdGenerations } from './pmd-generations';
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
