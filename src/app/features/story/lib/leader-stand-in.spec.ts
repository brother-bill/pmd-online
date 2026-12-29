import { describe, expect, it } from 'vitest';
import { spriteVariantFor } from '../../../shared/lib/sprites/sprite-variant';
import { leaderStandIn, type StandInSource } from './leader-stand-in';
import { speakerOf } from './story-script';

/**
 * The leader standing in for both story leads (a save with no Partner) keeps
 * its look: the body a scene stages and the face in the box are the ones its
 * roster entry draws.
 */

const LEADER: StandInSource = { id: 'lead', species: 'Charmander', dexNo: 4, moves: [] };

describe('leaderStandIn', () => {
    it.each<[string, Partial<StandInSource>, object | undefined]>([
        ['Marowak-Alola', { species: 'Marowak-Alola', dexNo: 105 }, { variantId: '0001' }],
        ['an arrived Unown-B', { species: 'Unown', dexNo: 201, arrivedAs: { id: 'unownb', name: 'Unown-B' } }, { variantId: '0001' }],
        ['alternate colors', { species: 'Bulbasaur', dexNo: 1, look: 1 }, { variantId: '0001' }],
        ['a shiny in alternate colors', { species: 'Bulbasaur', dexNo: 1, look: 1, shiny: true }, { shiny: true, variantId: '0001' }],
        ['a kept forme', { species: 'Meloetta', dexNo: 648, forme: 'Pirouette', moves: ['Relic Song'] }, { variantId: '0001' }],
        // Spots are painted on the body; the portrait has no say in them.
        ['a seeded Spinda', { species: 'Spinda', dexNo: 327, spotSeed: 0x2c5e91a7 }, undefined],
        ['a female', { species: 'Combusken', dexNo: 256, gender: 'F' }, { female: true }],
        ['a Spinda saved before seeds', { species: 'Spinda', dexNo: 327 }, undefined],
    ])('%s keeps its body and its face', (_name, look, face) => {
        const leader = { ...LEADER, ...look };
        const drawn = spriteVariantFor(leader);
        expect(drawn).not.toEqual({});
        const stand = leaderStandIn(leader, 'Lead');
        expect(spriteVariantFor(stand)).toEqual(drawn);
        expect(speakerOf(stand, 'Happy').variant).toEqual(face);
    });

    it('a leader in its usual look adds nothing', () => {
        expect(leaderStandIn(LEADER, 'Lead')).toEqual({ rosterId: 'lead', species: 'Charmander', dexNo: 4, name: 'Lead', shiny: false });
    });
});
