import { describe, expect, it, vi } from 'vitest';
import type { StoryCastMember } from '../../story/services/story-state.service';
import { leadsOf } from './scene-pack-player.service';

// The service reaches the map stages, which extend Phaser's scene.
vi.mock('phaser', async () =>
    (await import('../../../../testing/phaser.mock')).phaserModuleMock(),
);

/** A pack's stage draws the reader's own leads in the look they have everywhere else. */

const member = (look: Partial<StoryCastMember>): StoryCastMember => ({
    rosterId: 'r', species: 'Bulbasaur', dexNo: 1, name: 'Lead', shiny: false, ...look,
});

describe('leadsOf', () => {
    it.each<[string, Partial<StoryCastMember>, object]>([
        ['Marowak-Alola', { species: 'Marowak-Alola', dexNo: 105 }, { form: '0001' }],
        ['an arrived Unown-B', { species: 'Unown', dexNo: 201, arrivedAs: { name: 'Unown-B' } }, { form: '0001' }],
        ['alternate colors', { look: 1 }, { look: '0001' }],
        ['a shiny in alternate colors', { look: 1, shiny: true }, { shiny: true, look: '0001' }],
        ['a Spinda', { species: 'Spinda', dexNo: 327, spotSeed: 7 }, { spots: 7 }],
        ['the usual look', {}, {}],
    ])('%s: either lead is drawn in it', (_name, look, variant) => {
        const own = member(look);
        const other = member({ species: 'Eevee', dexNo: 133 });
        expect(leadsOf({ leads: { hero: own, partner: other } })).toEqual({
            hero: { species: own.species, variant },
            partner: { species: 'Eevee', variant: {} },
        });
        expect(leadsOf({ leads: { hero: other, partner: own } }).partner).toEqual({ species: own.species, variant });
    });
});
