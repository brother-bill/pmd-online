import { describe, expect, it } from 'vitest';
import { FORME_MOVES } from '../../../../testing/forme-move-cases';
import { fallbackBeamKeyForType, fallbackParticleKeyForType } from '../../config/type-particle-fallback';
import { bodyMoveUser, entryMoveUser, explainPMDDamage, getPMDMove, moveDetails, userMoveDetails, userMoveEffect } from './index';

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

    it('with no floor to ask, a move shows what its user alone decides: a breed, a first type', () => {
        const type = (species: string, move: string) => userMoveDetails(move, entryMoveUser({ species, moves: [move] })).type;
        expect(['Tauros', 'Tauros-Paldea-Combat', 'Tauros-Paldea-Blaze', 'Tauros-Paldea-Aqua'].map(s => type(s, 'Raging Bull')))
            .toEqual(['Normal', 'Fighting', 'Fire', 'Water']);
        expect(['Oricorio', 'Oricorio-Sensu', 'Mew'].map(s => type(s, 'Revelation Dance'))).toEqual(['Fire', 'Ghost', 'Psychic']);
        expect(['Weather Ball', 'Terrain Pulse'].map(move => type('Castform', move))).toEqual(['Normal', 'Normal']);
    });

    it('the floor’s answer comes first, and where it has none the user’s own stands', () => {
        const typeNow = (move: string) => (move === 'Weather Ball' ? ('Water' as const) : undefined);
        expect(userMoveDetails('Weather Ball', { species: 'Castform', typeNow }).type).toBe('Water');
        expect(userMoveDetails('Raging Bull', { species: 'Tauros-Paldea-Blaze', typeNow }).type).toBe('Fire');
    });
});

/** The effect drawn when a move has no sheet of its own, which is its type's: the type its user's form gives it. */
describe('userMoveEffect', () => {
    it.each(FORME_MOVES)('$move in $forme draws the $type effect, and $plain without the item', c => {
        const move = getPMDMove(c.move);
        const masked = { ...move, particleFallbackKey: fallbackParticleKeyForType(c.type), beamFallbackKey: fallbackBeamKeyForType(c.type) };
        expect(userMoveEffect(move, { species: c.species, formeSpecies: c.forme })).toEqual(masked);
        expect(userMoveEffect(move, { species: c.forme })).toEqual(masked);
        expect(masked.particleFallbackKey).not.toBe(move.particleFallbackKey);
        expect(userMoveEffect(move, { species: c.species })).toBe(move);
        expect(userMoveEffect(move)).toBe(move);
    });

    it('Aura Wheel is a bolt in Full Belly Mode and a Dark burst, with no bolt, in Hangry Mode', () => {
        const wheel = getPMDMove('Aura Wheel');
        expect(userMoveEffect(wheel, { species: 'Morpeko' }).beamFallbackKey).toBe('Lightning');
        const hangry = userMoveEffect(wheel, { species: 'Morpeko', formeSpecies: 'Morpeko-Hangry' });
        expect(hangry.particleFallbackKey).toBe(fallbackParticleKeyForType('Dark'));
        expect(hangry.beamFallbackKey).toBeUndefined();
    });

    it('a Morpeko whose species is its Hangry Mode draws Dark, as its damage rolls', () => {
        const hangry = userMoveEffect(getPMDMove('Aura Wheel'), { species: 'Morpeko-Hangry' });
        expect([hangry.particleFallbackKey, hangry.beamFallbackKey]).toEqual([fallbackParticleKeyForType('Dark'), undefined]);
    });

    it.each([
        ['Tauros-Paldea-Combat', 'Fighting'], ['Tauros-Paldea-Blaze', 'Fire'], ['Tauros-Paldea-Aqua', 'Water'],
    ])('Raging Bull of %s draws the type its damage rolls as', (species, type) => {
        expect(explainPMDDamage(species, 'Snorlax', 'Raging Bull', { attackerLevel: 30, defenderLevel: 30 }).trace.moveType).toBe(type);
        expect(userMoveEffect(getPMDMove('Raging Bull'), { species }).particleFallbackKey).toBe(fallbackParticleKeyForType(type));
    });

    it('Revelation Dance is its user’s first type with no floor to ask, and the strike’s where there is one', () => {
        const dance = getPMDMove('Revelation Dance');
        expect(userMoveEffect(dance, { species: 'Oricorio-Sensu' }).particleFallbackKey).toBe(fallbackParticleKeyForType('Ghost'));
        expect(userMoveEffect(dance, { species: 'Oricorio', strikeType: 'Water' }).particleFallbackKey).toBe(fallbackParticleKeyForType('Water'));
    });

    it('a retyped bolt is no bolt, and a move’s own sheet stays', () => {
        const shock = getPMDMove('Thunder Shock');
        const normal = userMoveEffect(shock, { species: 'Delcatty', strikeType: 'Normal' });
        expect([shock.beamFallbackKey, normal.beamFallbackKey, normal.particleKey]).toEqual(['Lightning', undefined, shock.particleKey]);
    });
});
