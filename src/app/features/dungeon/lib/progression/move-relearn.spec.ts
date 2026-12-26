import { describe, expect, it } from 'vitest';
import { eggMoveBaseSpecies, eggMovesFor, hatchEggMovesFor, relearnableMoves } from './move-learn';
import { isMoveImplemented } from '../turn-system/move-support';
import { EGG_MOVE_POOL, pmdGenerations } from '../../../../shared/lib/pokemon-data';

/**
 * The relearner's and the egg tutor's stock (doc 30 §1.5).
 *
 * Both read real dex data, so these assert the RULES rather than exact
 * lists: "nothing above the level", "no duplicates", "nothing the engine
 * can't perform", "an evolved Pokémon is asked about its base form". A
 * learnset revision in @pkmn must not turn this file red.
 */
describe('relearnableMoves', () => {
    it('offers moves at or below the level and nothing above it', async () => {
        const early = await relearnableMoves('Charmander', 7);
        const later = await relearnableMoves('Charmander', 40);
        expect(early.length).toBeGreaterThan(0);
        expect(later.length).toBeGreaterThan(early.length);
        // Everything the level-7 list knows, the level-40 list also knows:
        // the stock only ever grows as the Pokémon does.
        for (const move of early) expect(later).toContain(move);
    });

    it('includes a move the Pokémon has already learned by that level', async () => {
        // Ember is Charmander's level-4 move on its modern list (#6785) —
        // the whole point of a relearner is giving back exactly this.
        expect(await relearnableMoves('Charmander', 4)).toContain('Ember');
    });

    it('is empty at a level the species has learned nothing by', async () => {
        // Level 0 is below every entry in every table.
        expect(await relearnableMoves('Charmander', 0)).toEqual([]);
    });

    it('never lists the same move twice', async () => {
        // A list can relist a move a species already knows (the dex lists
        // Walking Wake's Bite at 7 twice) — that must not eat two rows.
        const moves = await relearnableMoves('Walking Wake', 40);
        expect(moves.filter(move => move === 'Bite')).toEqual(['Bite']);
        expect(new Set(moves).size).toBe(moves.length);
    });

    it('only offers moves the engine can actually perform', async () => {
        for (const move of await relearnableMoves('Charmander', 60)) {
            expect(isMoveImplemented(move), move).toBe(true);
        }
    });

    it('reads a gen-5+ species from the same modern lists', async () => {
        // Snivy was never in the Explorers table (doc 16).
        const moves = await relearnableMoves('Snivy', 30);
        expect(moves.length).toBeGreaterThan(0);
        expect(new Set(moves).size).toBe(moves.length);
    });

    it('answers an unknown species with an empty stock, not a throw', async () => {
        await expect(relearnableMoves('Notamon', 50)).resolves.toEqual([]);
    });
});

describe('eggMoveBaseSpecies', () => {
    it('walks an evolved Pokémon back to the form the dex files egg moves on', () => {
        expect(eggMoveBaseSpecies('Charizard')).toBe('Charmander');
        expect(eggMoveBaseSpecies('Charmeleon')).toBe('Charmander');
    });

    it('leaves a base form, and an unknown name, exactly where they are', () => {
        expect(eggMoveBaseSpecies('Charmander')).toBe('Charmander');
        expect(eggMoveBaseSpecies('Notamon')).toBe('Notamon');
    });
});

describe('eggMovesFor', () => {
    it('reads the base form’s egg-move list for every stage of a line', () => {
        const base = eggMovesFor('Charmander');
        expect(base.length).toBeGreaterThan(0);
        // Charizard has no egg-move list of its own; asking it must not
        // answer "no egg moves": it answers Charmander's list.
        expect(eggMovesFor('Charizard')).toEqual(base);
    });

    it('teaches Eevee and its evolutions Double Kick again (Discord, 2026-12-25)', () => {
        // Explorers of Sky's list for Eevee lacks it; the main series' has it.
        expect(EGG_MOVE_POOL['eevee'].hatch).not.toContain('Double Kick');
        for (const species of ['Eevee', 'Vaporeon', 'Umbreon', 'Sylveon']) {
            expect(eggMovesFor(species), species).toContain('Double Kick');
        }
    });

    it('is Explorers of Sky’s list and the main series’ together (doc 91 §5.1)', () => {
        const pichu = eggMovesFor('Pikachu');
        // Present is only on EoS's Pichu list here; Electric Terrain only on the main series'.
        expect(EGG_MOVE_POOL['pichu'].hatch).toContain('Present');
        expect(EGG_MOVE_POOL['pichu'].taught).toContain('Electric Terrain');
        const both = [...EGG_MOVE_POOL['pichu'].hatch, ...EGG_MOVE_POOL['pichu'].taught];
        expect(pichu).toEqual(both.filter(move => isMoveImplemented(move)).sort((a, b) => a.localeCompare(b)));
    });

    it('names no move twice for a species on both lists', async () => {
        // Wish and Charm are egg moves of Eevee's in both games.
        const mainline = (await pmdGenerations.get(9).learnsets.get('Eevee'))?.learnset ?? {};
        for (const move of ['wish', 'charm']) expect(mainline[move]?.some(source => /^\d+E$/.test(source)), move).toBe(true);
        expect(eggMovesFor('Eevee').filter(move => move === 'Wish' || move === 'Charm')).toEqual(['Charm', 'Wish']);
        for (const [species, { hatch, taught }] of Object.entries(EGG_MOVE_POOL)) {
            expect(new Set([...hatch, ...taught]).size, species).toBe(hatch.length + taught.length);
        }
    });

    it('has every egg move the dex gives a base form in any generation', async () => {
        const gen = pmdGenerations.get(9);
        for (const species of gen.species) {
            if (species.prevo) continue;
            const learnset = (await gen.learnsets.get(species.name))?.learnset ?? {};
            const mainline = Object.entries(learnset)
                .filter(([, sources]) => sources.some(source => /^\d+E$/.test(source)))
                .map(([id]) => gen.moves.get(id)?.name)
                .filter((name): name is NonNullable<typeof name> => name !== undefined && isMoveImplemented(name));
            const mine = new Set(eggMovesFor(species.name));
            expect(mainline.filter(name => !mine.has(name)), species.name).toEqual([]);
        }
    });

    it('spells every source name the game’s way', () => {
        // The sheet writes Hi Jump Kick, Faint Attack and GrassWhistle.
        expect(EGG_MOVE_POOL['riolu'].hatch).toContain('High Jump Kick');
        expect(EGG_MOVE_POOL['vulpix'].hatch).toContain('Feint Attack');
        expect(EGG_MOVE_POOL['bulbasaur'].hatch).toContain('Grass Whistle');
        const known = new Set<string>([...pmdGenerations.get(9).moves].map(move => move.name));
        for (const [species, { hatch, taught }] of Object.entries(EGG_MOVE_POOL)) {
            for (const move of [...hatch, ...taught]) expect(known.has(move), `${species}: ${move}`).toBe(true);
        }
    });

    it('reads the owner’s list for species newer than EoS and regional forms', () => {
        expect(EGG_MOVE_POOL['grookey'].hatch).toContain('Fake Out');
        // An Alolan Ninetales is asked about Alolan Vulpix, never plain Vulpix.
        expect(eggMoveBaseSpecies('Ninetales-Alola')).toBe('Vulpix-Alola');
        expect(eggMovesFor('Ninetales-Alola')).toContain('Freeze-Dry');
        expect(eggMovesFor('Ninetales')).not.toContain('Freeze-Dry');
    });

    it('gives a species with no egg moves in either game none', () => {
        expect(eggMovesFor('Magikarp')).toEqual([]);
        expect(eggMovesFor('Ditto')).toEqual([]);
    });

    it('offers moves the level-up table never will', async () => {
        const egg = eggMovesFor('Charmander');
        const levelUp = await relearnableMoves('Charmander', 100);
        expect(egg.some(move => !levelUp.includes(move))).toBe(true);
    });

    it('only offers moves the engine can actually perform', () => {
        for (const move of eggMovesFor('Charmander')) {
            expect(isMoveImplemented(move), move).toBe(true);
        }
    });

    it('answers an unknown species with an empty stock, not a throw', () => {
        expect(eggMovesFor('Notamon')).toEqual([]);
    });
});

describe('hatchEggMovesFor', () => {
    it('hatches with Explorers of Sky’s list alone, for a species it has', () => {
        const hatch = hatchEggMovesFor('Eevee');
        expect(hatch).toEqual(EGG_MOVE_POOL['eevee'].hatch.filter(move => isMoveImplemented(move)).sort((a, b) => a.localeCompare(b)));
        expect(hatch).not.toContain('Double Kick');
    });

    it('is always part of what the line can be taught', () => {
        for (const species of ['Eevee', 'Pichu', 'Grookey', 'Vulpix-Alola']) {
            const taught = eggMovesFor(species);
            const hatch = hatchEggMovesFor(species);
            expect(hatch.length, species).toBeGreaterThan(0);
            expect(hatch.filter(move => !taught.includes(move)), species).toEqual([]);
        }
        expect(hatchEggMovesFor('Notamon')).toEqual([]);
    });
});
