import { NATURE_NEWCOMERS, NATURE_STARTERS, QUIZ_NATURES, registerDexNo } from '@singularity/pmd-contracts';
import { evolutionTargets } from '../../../features/dungeon/lib/progression/evolution';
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

    it('files each newcomer, and anything evolved from it, under the natures that offer it (owner 2026-12-22)', () => {
        const line = (name: string): string[] => [name, ...evolutionTargets(name).flatMap(({ toSpecies }) => line(toSpecies))];
        const newcomers = [...new Set(Object.values(NATURE_NEWCOMERS).map(({ species }) => species))];
        expect(newcomers).toHaveLength(15);
        for (const species of newcomers) {
            const natures = QUIZ_NATURES.filter(nature => NATURE_NEWCOMERS[nature].species === species);
            expect(starterMintNatures(species, []), species).toEqual(natures);
            // One row per nature: with each of them taken, nothing is left to file it under.
            expect(starterMintNatures(species, [], natures), species).toEqual([]);
            const stages = line(species);
            expect(stages.length, species).toBeGreaterThanOrEqual(3);
            for (const stage of stages) {
                expect(mintSpecies(stage, 'starter'), stage).toEqual({ species, dexNo: registerDexNo(species) });
            }
        }
        expect(starterMintNatures('Grookey', ['Naive'])).toEqual(['Naive', 'Jolly']);
        expect(starterMintNatures('Grookey', ['Naive'], ['Naive'])).toEqual(['Jolly']);
    });

    it('asks for an evolved Pokémon as its line\'s starter or partner candidate', () => {
        expect(mintSpecies('Raichu', 'starter')).toEqual({ species: 'Pikachu', dexNo: 25 });
        expect(mintSpecies('Sceptile', 'starter')).toEqual({ species: 'Treecko', dexNo: 252 });
        expect(mintSpecies('Riolu', 'starter')).toEqual({ species: 'Riolu', dexNo: 447 });
        expect(mintSpecies('Vaporeon', 'partner')).toEqual({ species: 'Eevee', dexNo: 133 });
    });
});
