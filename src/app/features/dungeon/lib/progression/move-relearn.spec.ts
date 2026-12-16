import { describe, expect, it } from 'vitest';
import { eggMoveBaseSpecies, eggMovesFor, relearnableMoves } from './move-learn';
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

    it('reads Explorers of Sky’s list, not the mainline one (doc 91 §5.1)', () => {
        // EoS Pichu can hatch with Volt Tackle; the mainline Gen 8 list has
        // Electric Terrain instead.
        expect(EGG_MOVE_POOL['pichu']).toContain('Volt Tackle');
        expect(EGG_MOVE_POOL['pichu']).not.toContain('Electric Terrain');
        // A Pikachu is asked about Pichu, and only implemented moves come out.
        const implemented = EGG_MOVE_POOL['pichu'].filter(move => isMoveImplemented(move));
        expect(eggMovesFor('Pikachu')).toEqual([...implemented].sort((a, b) => a.localeCompare(b)));
    });

    it('spells every source name the game’s way', () => {
        // The sheet writes Hi Jump Kick, Faint Attack and GrassWhistle.
        expect(EGG_MOVE_POOL['riolu']).toContain('High Jump Kick');
        expect(EGG_MOVE_POOL['vulpix']).toContain('Feint Attack');
        expect(EGG_MOVE_POOL['bulbasaur']).toContain('Grass Whistle');
        const known = new Set<string>([...pmdGenerations.get(9).moves].map(move => move.name));
        for (const [species, moves] of Object.entries(EGG_MOVE_POOL)) {
            for (const move of moves) expect(known.has(move), `${species}: ${move}`).toBe(true);
        }
    });

    it('reads the owner’s list for species newer than EoS and regional forms', () => {
        expect(EGG_MOVE_POOL['grookey']).toContain('Fake Out');
        // An Alolan Ninetales is asked about Alolan Vulpix, never plain Vulpix.
        expect(eggMoveBaseSpecies('Ninetales-Alola')).toBe('Vulpix-Alola');
        expect(EGG_MOVE_POOL['vulpixalola']).toContain('Freeze-Dry');
        expect(EGG_MOVE_POOL['vulpix']).not.toContain('Freeze-Dry');
        // EoS's list wins for a species EoS has: the owner's Pichu row is not read.
        expect(EGG_MOVE_POOL['pichu']).toContain('Volt Tackle');
    });

    it('gives a species with no egg moves in EoS none', () => {
        // EoS's list leaves Magikarp and Ditto off: they hatch with nothing.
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
