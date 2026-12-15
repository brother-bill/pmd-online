import { gummiIqGain, iqStars, iqLabel, clampIq, GUMMI_TYPES, speciesIqGain } from './pmd-gummi';
import { isOneOfSpecies } from './species-gate';

describe('pmd-gummi — type-derived IQ gain (all generations)', () => {
    it('grants +5 for a favourite (Gummi type == one of the mon types)', () => {
        expect(gummiIqGain('Fire', ['Fire'])).toBe(5);
        expect(gummiIqGain('Water', ['Water', 'Ground'])).toBe(5); // Swampert
        expect(gummiIqGain('Dark', ['Ghost', 'Dark'])).toBe(5); // Sableye
    });

    it('grants +4 super-effective, +3 neutral, +2 not-very, +1 immune', () => {
        // Fire vs Grass = super
        expect(gummiIqGain('Fire', ['Grass'])).toBe(4);
        // Normal vs Normal is favourite (+5); Normal vs Rock = not very (+2)
        expect(gummiIqGain('Normal', ['Rock'])).toBe(2);
        // Water vs Electric = neutral
        expect(gummiIqGain('Water', ['Electric'])).toBe(3);
        // Ground vs Flying = immune → +1
        expect(gummiIqGain('Ground', ['Flying'])).toBe(1);
    });

    it('dual types take the BEST of the two (not the multiplied effect)', () => {
        // Fire gummi vs Water/Ground: Fire nve vs Water (+2), Fire neutral vs Ground (+3) → best +3
        expect(gummiIqGain('Fire', ['Water', 'Ground'])).toBe(3);
        // Electric gummi vs Water/Flying: SE vs both → +4
        expect(gummiIqGain('Electric', ['Water', 'Flying'])).toBe(4);
    });

    it('works for a gen-9 mon with no per-species table (type-derived)', () => {
        // Fidough (Fairy): a Poison gummi is super-effective on Fairy → +4
        expect(gummiIqGain('Poison', ['Fairy'])).toBe(4);
        // Fairy gummi on a Fairy mon → favourite +5
        expect(gummiIqGain('Fairy', ['Fairy'])).toBe(5);
    });

    it('covers all 18 types', () => {
        expect(GUMMI_TYPES.length).toBe(18);
    });

    it('IQ stars scale ~120/★ and cap at 10, label reads sensibly', () => {
        expect(iqStars(0)).toBe(0);
        expect(iqStars(120)).toBe(1);
        expect(iqStars(1200)).toBe(10);
        expect(iqStars(9999)).toBe(10);
        expect(iqLabel(0)).toContain('0 IQ');
        expect(iqLabel(240)).toMatch(/★★ \(240 IQ\)/);
    });

    it('clampIq keeps totals in [0, 999]', () => {
        expect(clampIq(-5)).toBe(0);
        expect(clampIq(1500)).toBe(999);
        expect(clampIq(120.6)).toBe(121);
    });
});

describe('the species gate (a lookalike\'s, doc 06 §3.12)', () => {
    it('matches a species by its dex name, and a regional forme as its species', () => {
        expect(isOneOfSpecies('Linoone', ['Linoone'])).toBe(true);
        expect(isOneOfSpecies('Linoone-Galar', ['Linoone'])).toBe(true);
        expect(isOneOfSpecies('Zigzagoon', ['Linoone'])).toBe(false);
        expect(isOneOfSpecies('Linoonea', ['Linoone'])).toBe(false);
        expect(isOneOfSpecies('Bonsly', ['Sudowoodo', 'Bonsly'])).toBe(true);
        expect(isOneOfSpecies('Bonsly', [])).toBe(false);
    });

    it('speciesIqGain: the item\'s IQ for its species, 0 for anyone else', () => {
        const rock = { species: ['Sudowoodo', 'Bonsly'], iq: 10 };
        expect(speciesIqGain(rock, 'Sudowoodo')).toBe(10);
        expect(speciesIqGain(rock, 'Bonsly')).toBe(10);
        expect(speciesIqGain(rock, 'Onix')).toBe(0);
    });
});
