import { describe, expect, it } from 'vitest';
import { FORME_MOVES } from '../../../../testing/forme-move-cases';
import { bodyMoveUser, entryMoveUser, moveDetails, userMoveDetails } from './index';

/** A move as one Pokémon uses it (doc 109 §11): the same facts, and the type its form gives the move. */
describe('userMoveDetails', () => {
    it('has the masks to read', () => {
        expect(FORME_MOVES.map(({ move, type }) => [move, type])).toEqual(
            expect.arrayContaining([['Ivy Cudgel', 'Water'], ['Ivy Cudgel', 'Fire'], ['Ivy Cudgel', 'Rock']]),
        );
    });

    it.each(FORME_MOVES)('$move in $forme is $type: a dungeon body, a saved Pokémon and one stored in the form', c => {
        const { species, forme, itemId, move, type, plain } = c;
        const shown = { ...moveDetails(move), type };
        expect(userMoveDetails(move, bodyMoveUser({ speciesName: species, formeSpecies: forme }))).toEqual(shown);
        expect(userMoveDetails(move, entryMoveUser({ species, moves: [move], heldItem: itemId }))).toEqual(shown);
        expect(userMoveDetails(move, entryMoveUser({ species: forme, moves: [move] }))).toEqual(shown);
        // Without the item, in another's hands, and for nobody in particular: its own.
        expect(userMoveDetails(move, entryMoveUser({ species, moves: [move] })).type).toBe(plain);
        expect(userMoveDetails(move, entryMoveUser({ species: 'Mew', moves: [move], heldItem: itemId })).type).toBe(plain);
        expect(userMoveDetails(move, bodyMoveUser(null))).toEqual(moveDetails(move));
        expect(userMoveDetails(move)).toEqual(moveDetails(move));
        // And no other move changes.
        expect(userMoveDetails('Wood Hammer', { species, formeSpecies: forme })).toEqual(moveDetails('Wood Hammer'));
    });

    it('follows an ability’s form too: Aura Wheel is Dark in Hangry Mode', () => {
        expect(userMoveDetails('Aura Wheel', { species: 'Morpeko', formeSpecies: 'Morpeko-Hangry' }).type).toBe('Dark');
        expect(userMoveDetails('Aura Wheel', { species: 'Morpeko' }).type).toBe('Electric');
    });
});
