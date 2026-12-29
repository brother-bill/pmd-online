import { enInstant } from '../../../../testing/en-pack';
import { EXCLUSIVE_ITEMS_TABLE } from '../../config/exclusive-items/exclusive-item-additions';
import { exclusiveItemId } from '../../config/exclusive-items/exclusive-item-id';
import { exclusiveItemHelps } from './exclusive-item-helps';
import { exclusiveItemWho, exclusiveWhoLine } from './exclusive-item-who';
import { pmdGenerations } from '../pokemon-data/pmd-generations';

const line = (itemId: string) => exclusiveWhoLine(itemId, enInstant, 'en');
const idOf = (group: string) => exclusiveItemId(EXCLUSIVE_ITEMS_TABLE.find(row => row.group === group)!.name);

describe('exclusiveWhoLine: who can use an exclusive item, in one sentence', () => {
    it('names only the base Pokémon of a family (owner 2026-12-22)', () => {
        expect(line('blaze_torc')).toBe('Torchic and its evolutions can use it.');
        expect(line('straw_cape')).toBe('Burmy and its evolutions can use it.');
    });

    it('names the one species, the hatched one and the type', () => {
        expect(line('mystic_scarf')).toBe('Only Lapras can use it.');
        expect(line('yellow_jewel')).toBe('Only the Elekid that hatched with it can use it.');
        expect(line('aqua_gem')).toBe('Any Water-type Pokémon can use it.');
        expect(exclusiveItemWho(idOf('legend'))!.kind).toBe('one');
    });

    it('names an evolution the item does not help, which Explorers of Sky never had', () => {
        expect(line('eevee_card')).toBe('Eevee and its evolutions can use it, except Sylveon.');
    });

    it('is never false: what it claims for every item is the bag hook’s own answer', () => {
        const dex = pmdGenerations.get(9).species;
        const family = (name: string): string[] => [name, ...(dex.get(name)?.evos ?? []).flatMap(family)];
        for (const row of EXCLUSIVE_ITEMS_TABLE) {
            const who = exclusiveItemWho(exclusiveItemId(row.name))!;
            if (who.kind === 'type') continue;
            if (who.kind === 'family') {
                for (const name of family(who.base)) {
                    expect(exclusiveItemHelps(row, name), `${row.name}: ${name}`).toBe(!who.except.includes(name));
                }
                continue;
            }
            const named = who.kind === 'named' ? who.species : [who.species];
            for (const name of named) expect(exclusiveItemHelps(row, name), `${row.name}: ${name}`).toBe(true);
        }
    });

    it('names the first stage of the two lines the source table had wrong', () => {
        expect(line('impact_torc')).toBe('Nidoran-F and its evolutions can use it.');
        expect(line('hail_scarf')).toBe('Snorunt and its evolutions can use it.');
    });

    it('needs no list of names: every item is for one Pokémon, one line or one type', () => {
        const named = EXCLUSIVE_ITEMS_TABLE.map(row => exclusiveItemId(row.name)).filter(id => exclusiveItemWho(id)!.kind === 'named');
        expect(named).toEqual([]);
    });

    it('is nothing for an item that is not exclusive', () => {
        expect(line('oran_berry')).toBe('');
        expect(exclusiveItemWho('no_such_item')).toBeNull();
    });
});
