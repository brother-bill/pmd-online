import { describe, expect, it } from 'vitest';
import { portraitOf, portraitSubjectKey } from '../../../../shared/lib/portraits/species-portrait';
import type { DungeonEntitySnapshot } from '../../lib/turn-system/entity-types';
import { heldBagRows } from './bag-held-rows';

/** Each held row's face is its holder's own: its forme, coat, arrived form and look. */
describe('heldBagRows: the holder’s face', () => {
    const holder = (id: string, speciesName: string, more: Partial<DungeonEntitySnapshot> = {}) =>
        ({ id, speciesName, heldItem: 'oran_berry', ...more }) as DungeonEntitySnapshot;
    const faces = (...team: DungeonEntitySnapshot[]) =>
        heldBagRows({ playerEntity: () => team[0], allyEntities: () => team.slice(1) })
            .map(row => row.heldBy && row.heldBy.portrait && portraitSubjectKey(row.heldBy.portrait));

    it('carries the arrived form, the alternate colors and the female forme', () => {
        expect(faces(
            holder('player', 'Unown', { looks: { arrivedAs: { name: 'Unown-B' } }, isShiny: true }),
            holder('a', 'Bulbasaur', { looks: { look: 1 } }),
            holder('b', 'Meowstic-F'),
            holder('c', 'Meloetta', { formeSpecies: 'Meloetta-Pirouette' }),
        )).toEqual([
            portraitSubjectKey(portraitOf({ species: 'Unown', shiny: true, arrivedAs: { name: 'Unown-B' } })),
            'Bulbasaur:look:0001',
            'Meowstic-F',
            'Meloetta-Pirouette',
        ]);
    });
});
