import { describe, expect, it } from 'vitest';
import { eggMoveBaseSpecies, eggMovesFor, relearnableMoves } from './move-learn';
import { isMoveImplemented } from '../turn-system/move-support';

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
        // Ember is Charmander's level-7 move in the EoS table — the whole
        // point of a relearner is giving back exactly this.
        expect(await relearnableMoves('Charmander', 7)).toContain('Ember');
    });

    it('is empty at a level the species has learned nothing by', async () => {
        // Level 0 is below every entry in every table.
        expect(await relearnableMoves('Charmander', 0)).toEqual([]);
    });

    it('never lists the same move twice', async () => {
        // The EoS table relists moves a species already knows (Cascoon
        // learns Harden four times) — those must not eat four rows.
        const moves = await relearnableMoves('Cascoon', 40);
        expect(new Set(moves).size).toBe(moves.length);
    });

    it('only offers moves the engine can actually perform', async () => {
        for (const move of await relearnableMoves('Charmander', 60)) {
            expect(isMoveImplemented(move), move).toBe(true);
        }
    });

    it('falls back to the @pkmn learnset for a gen-5+ species', async () => {
        // Snivy is outside the PMD-authentic table entirely (doc 16).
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
    it('reads the base form’s egg learnset for every stage of a line', async () => {
        const base = await eggMovesFor('Charmander');
        expect(base.length).toBeGreaterThan(0);
        // Charizard has no egg learnset of its own; asking it must not
        // answer "no egg moves" — it answers Charmander's list.
        expect(await eggMovesFor('Charizard')).toEqual(base);
    });

    it('offers moves the level-up table never will', async () => {
        const egg = await eggMovesFor('Charmander');
        const levelUp = await relearnableMoves('Charmander', 100);
        expect(egg.some(move => !levelUp.includes(move))).toBe(true);
    });

    it('only offers moves the engine can actually perform', async () => {
        for (const move of await eggMovesFor('Charmander')) {
            expect(isMoveImplemented(move), move).toBe(true);
        }
    });

    it('answers an unknown species with an empty stock, not a throw', async () => {
        await expect(eggMovesFor('Notamon')).resolves.toEqual([]);
    });
});
