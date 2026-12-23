import { EXCLUSIVE_ITEMS_TABLE } from '../../config/exclusive-items/exclusive-item-additions';
import { exclusiveItemId } from '../../config/exclusive-items/exclusive-item-id';
import { exclusiveItemHelps, gameSpeciesName } from './exclusive-item-helps';
import { exclusiveItemWho } from './exclusive-item-who';

describe('exclusiveItemWho', () => {
    it('lists a whole family, first stages first', () => {
        expect(exclusiveItemWho('cruel_ring')).toEqual({ kind: 'line', species: ['Sneasel', 'Weavile'] });
        expect(exclusiveItemWho('blaze_torc')).toEqual({ kind: 'line', species: ['Torchic', 'Combusken', 'Blaziken'] });
    });

    it('says one species, a hatched one and a type apart', () => {
        const kinds = new Map(EXCLUSIVE_ITEMS_TABLE.map(row => [row.name, exclusiveItemWho(exclusiveItemId(row.name))!]));
        const one = EXCLUSIVE_ITEMS_TABLE.find(row => row.group === 'legend')!;
        const egg = EXCLUSIVE_ITEMS_TABLE.find(row => row.group === 'egg')!;
        expect(kinds.get(one.name)!.kind).toBe('one');
        expect(kinds.get(egg.name)!.kind).toBe('egg');
        expect(exclusiveItemWho('aqua_gem')).toEqual({ kind: 'type', type: 'Water' });
    });

    it('names a species once, whatever formes the source lists (Burmy’s cloaks)', () => {
        expect(exclusiveItemWho('straw_cape')).toEqual({ kind: 'line', species: ['Burmy', 'Wormadam', 'Mothim'] });
    });

    it('lists only Pokémon the item helps, by the bag hook’s own test, and leaves none out', () => {
        for (const row of EXCLUSIVE_ITEMS_TABLE) {
            const who = exclusiveItemWho(exclusiveItemId(row.name))!;
            if (who.kind === 'type') continue;
            expect(who.species.length, row.name).toBeGreaterThan(0);
            for (const species of who.species) expect(exclusiveItemHelps(row, species), `${row.name}: ${species}`).toBe(true);
            const listed = { appliesTo: { species: who.species } };
            const source = 'species' in row.appliesTo ? row.appliesTo.species : [];
            for (const name of source) expect(exclusiveItemHelps(listed, gameSpeciesName(name)), `${row.name}: ${name}`).toBe(true);
        }
    });

    it('is null for an item that is not exclusive', () => {
        expect(exclusiveItemWho('oran_berry')).toBeNull();
        expect(exclusiveItemWho('no_such_item')).toBeNull();
    });
});
