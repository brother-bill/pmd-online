import { allPokemonList, availablePokemon } from './pokemon.config';
import { speciesFormVariant } from '../lib/sprites/sprite-variant';

/**
 * The dex lists name each number by its BASE species. A name here is a
 * sprite form to the loader (`PokemonLoaderService.loadPokemon` reads
 * `speciesFormVariant(name)` when the caller names no form), and the
 * dungeon's leader rebuild loads through `allPokemonList`: when dex 0724
 * was named 'Decidueye-Hisui' (the last forme under its number), a leader
 * switch to a plain Decidueye drew the Hisuian sprite (Discord #bugs
 * 2026-12-08).
 */
describe('pokemon.config dex lists', () => {
    it('names Decidueye, not its Hisuian forme, at 0724', () => {
        expect(allPokemonList.find(p => p.id === '0724')?.name).toBe('Decidueye');
    });

    it('names no number by a forme that draws another sprite form', () => {
        const formes = [...allPokemonList, ...availablePokemon]
            .filter(p => speciesFormVariant(p.name) !== null)
            .map(p => `${p.id} ${p.name} → form ${speciesFormVariant(p.name)}`);
        expect(formes).toEqual([]);
    });

    it('has one entry per number, every one named', () => {
        const ids = allPokemonList.map(p => p.id);
        expect(new Set(ids).size).toBe(ids.length);
        expect(allPokemonList.filter(p => p.name === 'Unknown')).toEqual([]);
    });
});
