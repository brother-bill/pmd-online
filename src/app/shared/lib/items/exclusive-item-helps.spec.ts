import { EXCLUSIVE_ITEMS_TABLE } from '../../config/exclusive-items/exclusive-item-additions';
import { getPMDSpecies } from '../pokemon-data/pmd-species-adapter';
import { exclusiveItemHelps, gameSpeciesName } from './exclusive-item-helps';

/** Who an exclusive item helps (doc 88 §2.4): the one test the bag hook and the bag UI share. */
describe('exclusiveItemHelps', () => {
    const row = (name: string) => {
        const found = EXCLUSIVE_ITEMS_TABLE.find(item => item.name === name);
        if (!found) throw new Error(`no source row ${name}`);
        return found;
    };

    it('resolves every species name the source table lists to one of this game\'s species', () => {
        const names = new Set(
            EXCLUSIVE_ITEMS_TABLE.flatMap(item => ('species' in item.appliesTo ? item.appliesTo.species : [])),
        );
        const unknown = [...names].filter(name => getPMDSpecies(gameSpeciesName(name))?.name !== gameSpeciesName(name));
        expect(unknown).toEqual([]);
        // The source's own spellings, each made this game's.
        expect(gameSpeciesName('Nidoran♀')).toBe('Nidoran-F');
        expect(gameSpeciesName('Nidoran♂')).toBe('Nidoran-M');
        expect(gameSpeciesName("Farfetch'd")).toBe('Farfetch’d');
        expect(gameSpeciesName('Mime Jr.')).toBe('Mime Jr.');
        expect(gameSpeciesName('Unown A')).toBe('Unown');
        expect(gameSpeciesName('Unown ?')).toBe('Unown');
        expect(gameSpeciesName('Burmy (Plant Cloak)')).toBe('Burmy');
        expect(gameSpeciesName('Wormadam (Sandy Cloak)')).toBe('Wormadam-Sandy');
        expect(gameSpeciesName('Shellos (West Sea)')).toBe('Shellos');
        expect(gameSpeciesName('Shellos (East Sea)')).toBe('Shellos-East');
    });

    it('helps a member whose species has the type in this game, either of its two', () => {
        const grassSilk = row('Grass Silk');
        expect(exclusiveItemHelps(grassSilk, 'Bulbasaur')).toBe(true); // Grass/Poison
        expect(exclusiveItemHelps(grassSilk, 'Oddish')).toBe(true);
        expect(exclusiveItemHelps(grassSilk, 'Charmander')).toBe(false);
        // A species EoS never had, helped by its type.
        expect(exclusiveItemHelps(grassSilk, 'Sprigatito')).toBe(true);
        // Clefairy is Fairy here (Normal in EoS).
        expect(exclusiveItemHelps(row('Pixie Silk'), 'Clefairy')).toBe(true);
        expect(exclusiveItemHelps(row('White Silk'), 'Clefairy')).toBe(false);
    });

    it('helps a listed species, a Mega or a move\'s forme as its base species', () => {
        const wing = row('Scizor Wing');
        expect(exclusiveItemHelps(wing, 'Scyther')).toBe(true);
        expect(exclusiveItemHelps(wing, 'Scizor')).toBe(true);
        expect(exclusiveItemHelps(wing, 'Scizor-Mega')).toBe(true);
        expect(exclusiveItemHelps(wing, 'Kleavor')).toBe(false);
        expect(exclusiveItemHelps(row('Leafy Tie'), 'Venusaur-Mega')).toBe(true);
    });

    it('reads the source\'s spellings: Nidoran, Farfetch\'d, Unown and the cloaks and seas', () => {
        const nidoranF = EXCLUSIVE_ITEMS_TABLE.find(
            item => 'species' in item.appliesTo && item.appliesTo.species.includes('Nidoran♀'),
        )!;
        expect(exclusiveItemHelps(nidoranF, 'Nidoran-F')).toBe(true);
        const farfetchd = EXCLUSIVE_ITEMS_TABLE.find(
            item => 'species' in item.appliesTo && item.appliesTo.species.includes("Farfetch'd"),
        )!;
        expect(exclusiveItemHelps(farfetchd, 'Farfetch’d')).toBe(true);
        expect(exclusiveItemHelps(row('Cryptic Sash'), 'Unown')).toBe(true);
        expect(exclusiveItemHelps(row('Worma-Bow'), 'Wormadam-Trash')).toBe(true);
        expect(exclusiveItemHelps(row('Worma-Bow'), 'Burmy')).toBe(true);
        expect(exclusiveItemHelps(row('Awake Bow'), 'Shellos-East')).toBe(true);
        expect(exclusiveItemHelps(row('Awake Bow'), 'Gastrodon')).toBe(true);
    });

    it('answers an egg item for its species alone (the binding is eggItemHelps\'s)', () => {
        expect(exclusiveItemHelps(row('Yellow Jewel'), 'Elekid')).toBe(true);
        expect(exclusiveItemHelps(row('Yellow Jewel'), 'Electabuzz')).toBe(false);
    });
});
