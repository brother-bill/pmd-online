import { EVOLUTION_EDGES } from '@singularity/pmd-contracts';
import { regionalEvolutions, regionalSpringRows, registerTakesRegionalForms } from './regional-springs';

describe('regional Springs and the Guild Register (#6996)', () => {
    it('finds every regional evolution in the register\'s table, so a registered Pokémon takes one too', () => {
        expect(registerTakesRegionalForms()).toBe(true);
    });

    it('reads that off the table itself: the reported Cubone → Alolan Marowak is in it', () => {
        expect(regionalEvolutions()).toContainEqual({ from: 'Cubone', to: 'Marowak-Alola', regionId: 'the-sealed-coast' });
        expect(EVOLUTION_EDGES['Marowak-Alola']?.from).toContain('Cubone');
    });

    it('names a Spring for every region that has one', () => {
        expect(regionalSpringRows().map(row => row.place)).toEqual(['Saltlight', 'Skyreach Steps', 'Harrowfield']);
    });
});
