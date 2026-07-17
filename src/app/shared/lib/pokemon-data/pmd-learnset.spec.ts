import { PMD_LEARNSET } from './pmd-learnset.generated';
import { pmdLevelUpMoves, pmdMovesLearnedAt, pmdDefaultMoveset } from './pmd-learnset';

describe('pmd-learnset (generated EoS import)', () => {
    it('imported broadly with ordered [level, move] pairs', () => {
        expect(Object.keys(PMD_LEARNSET).length).toBeGreaterThanOrEqual(480);
        expect(PMD_LEARNSET['bulbasaur'][0]).toEqual([1, 'Tackle']);
        // levels are non-decreasing
        for (const id of ['bulbasaur', 'charmander', 'pikachu']) {
            const levels = PMD_LEARNSET[id].map(([lv]) => lv);
            expect(levels).toEqual([...levels].sort((a, b) => a - b));
        }
    });

    it('resolves the PMD-authentic Charmander learnset', () => {
        expect(pmdMovesLearnedAt('Charmander', 7)).toEqual(['Ember']);
        expect(pmdMovesLearnedAt('Charmander', 25)).toEqual(['Fire Fang']); // PMD-specific
        expect(pmdMovesLearnedAt('Charmander', 4)).toEqual([]); // in-table but nothing at 4
    });

    it('default moveset = most-recent 4 level-up moves at or below the level', () => {
        // Charmander ≤20: Growl,Scratch(1),Ember(7),Smokescreen(10),Dragon Rage(16),Scary Face(19)
        expect(pmdDefaultMoveset('Charmander', 20)).toEqual([
            'Ember',
            'Smokescreen',
            'Dragon Rage',
            'Scary Face',
        ]);
    });

    it('gen 5+ / unknown species return null → caller falls back to @pkmn', () => {
        expect(pmdLevelUpMoves('Snivy')).toBeNull(); // gen 5, not in EoS table
        expect(pmdMovesLearnedAt('Snivy', 5)).toBeNull();
        expect(pmdDefaultMoveset('Snivy', 5)).toBeNull();
        expect(pmdLevelUpMoves('NotARealPokemon')).toBeNull();
    });
});
