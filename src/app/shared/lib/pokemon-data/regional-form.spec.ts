import { pmdGenerations } from './pmd-generations';
import { FORM_REGIONS, regionalFormOf, regionalFormOfSpecies } from './regional-form';

describe('regionalFormOf', () => {
    it('reads the region and base species off a regional forme', () => {
        expect(regionalFormOf('Raichu-Alola')).toEqual({ region: 'Alola', base: 'Raichu' });
        expect(regionalFormOf('Linoone-Galar')).toEqual({ region: 'Galar', base: 'Linoone' });
        expect(regionalFormOf('Typhlosion-Hisui')).toEqual({ region: 'Hisui', base: 'Typhlosion' });
        expect(regionalFormOf('Tauros-Paldea-Combat')).toEqual({ region: 'Paldea', base: 'Tauros' });
    });

    it('is null for a usual form, another forme, or a name the dex does not know', () => {
        expect(regionalFormOf('Raichu')).toBeNull();
        expect(regionalFormOf('Meowstic-F')).toBeNull();
        expect(regionalFormOf('Missingno-Alola')).toBeNull();
    });

    it('never counts a battle state, a Totem or the Alola cap Pikachu', () => {
        expect(regionalFormOf('Darmanitan-Galar-Zen')).toBeNull();
        expect(regionalFormOf('Pikachu-Alola')).toBeNull();
        const totem = pmdGenerations.get(9).species.get('Raticate-Alola-Totem');
        if (totem) expect(regionalFormOfSpecies(totem)).toBeNull();
        expect(regionalFormOfSpecies({ name: 'Raticate-Alola-Totem', baseSpecies: 'Raticate', forme: 'Alola-Totem', num: 20 }))
            .toBeNull();
    });

    it('finds a form in every region, and every form keeps its base species in the dex', () => {
        const seen = new Set<string>();
        for (const species of pmdGenerations.get(9).species) {
            const form = regionalFormOf(species.name);
            if (!form) continue;
            seen.add(form.region);
            expect(pmdGenerations.get(9).species.get(form.base)?.forme, species.name).toBeFalsy();
        }
        expect([...seen].sort()).toEqual([...FORM_REGIONS].sort());
    });
});
