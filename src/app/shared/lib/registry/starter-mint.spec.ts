import { NATURE_STARTERS } from '@singularity/pmd-contracts';
import { mintSpecies, starterMintNatures } from './starter-mint';

describe('starter-mint (#5850)', () => {
    const quizStarters = [...new Set(Object.values(NATURE_STARTERS).flat())];

    it('has a nature for every one of the nineteen quiz starters, and none for Klefki', () => {
        expect(quizStarters).toHaveLength(19);
        for (const species of quizStarters) expect(starterMintNatures(species, []), species).not.toEqual([]);
        expect(starterMintNatures('Klefki', ['Hardy'])).toEqual([]);
        expect(mintSpecies('Klefki', 'starter')).toBeNull();
    });

    it('puts a suiting preferred nature first, skips one that does not suit, and leaves out the taken', () => {
        expect(starterMintNatures('Pikachu', [])).toEqual(['Brave', 'Hasty']);
        expect(starterMintNatures('Pikachu', ['Hasty'])).toEqual(['Hasty', 'Brave']);
        expect(starterMintNatures('Pikachu', ['Sassy', null, undefined])).toEqual(['Brave', 'Hasty']);
        expect(starterMintNatures('Pikachu', ['Hasty'], ['Hasty'])).toEqual(['Brave']);
        expect(starterMintNatures('Pikachu', [], ['Brave', 'Hasty'])).toEqual([]);
    });

    it('asks for an evolved Pokémon as its line\'s starter or partner candidate', () => {
        expect(mintSpecies('Raichu', 'starter')).toEqual({ species: 'Pikachu', dexNo: 25 });
        expect(mintSpecies('Sceptile', 'starter')).toEqual({ species: 'Treecko', dexNo: 252 });
        expect(mintSpecies('Riolu', 'starter')).toEqual({ species: 'Riolu', dexNo: 447 });
        expect(mintSpecies('Vaporeon', 'partner')).toEqual({ species: 'Eevee', dexNo: 133 });
    });
});
