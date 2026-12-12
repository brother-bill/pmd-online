import { getPMDSpecies } from '../../lib/pokemon-data/pmd-species-adapter';
import { DUNGEON_REGISTRY } from '../dungeon-registry';
import {
    chamberPlacements,
    deepestDungeonFor,
    eosChamberFloor,
    LEGEND_TYPE,
    TYPE_THEME,
} from './exclusive-chamber-placements';
import { EXCLUSIVE_ITEMS_TABLE } from './exclusive-item-additions';

/**
 * Doc 88 §5.1, owner Q1 (2026-12-12): every locked-chamber item goes to our
 * deepest dungeon whose theme matches the item's type, at the EoS floor
 * number.
 */
describe('exclusive items: locked-chamber placements', () => {
    const chamberRows = EXCLUSIVE_ITEMS_TABLE.filter(row => row.sources.some(source => source.kind === 'locked-chamber'));
    const placements = chamberPlacements();

    it('places every chamber item: the 17 Silks, the 33 legend items and the Fairy Silk', () => {
        expect(chamberRows.length).toBe(51);
        const placed = new Set(placements.map(entry => entry.item));
        expect(chamberRows.filter(row => !placed.has(row.name)).map(row => row.name)).toEqual([]);
    });

    it('keeps the EoS floor number, and it is a real floor of the dungeon', () => {
        const byId = new Map(DUNGEON_REGISTRY.map(def => [def.id, def]));
        for (const entry of placements) {
            expect(entry.floor, entry.item).toBe(eosChamberFloor(entry.eosFloor));
            expect(entry.floor, entry.item).toBeGreaterThanOrEqual(1);
            expect(entry.floor, entry.item).toBeLessThanOrEqual(byId.get(entry.dungeonId)!.floors);
        }
    });

    it('chooses the deepest dungeon of the theme, and the theme carries the item\'s type', () => {
        for (const entry of placements) {
            expect(entry.theme, entry.item).toBe(TYPE_THEME[entry.type]);
            expect(byIdTags(entry.dungeonId), entry.item).toContain(entry.theme);
            expect(entry.dungeonId, entry.item).toBe(deepestDungeonFor(entry.theme)?.id);
        }
    });

    it('reads a legend\'s type from the species data, primary type first', () => {
        const legends = EXCLUSIVE_ITEMS_TABLE.filter(row => row.group === 'legend').map(row =>
            'species' in row.appliesTo ? row.appliesTo.species[0] : '',
        );
        expect(Object.keys(LEGEND_TYPE).sort()).toEqual([...legends].sort());
        for (const species of legends) {
            expect(LEGEND_TYPE[species], species).toBe(getPMDSpecies(species)?.types[0]);
        }
    });

    it('reads the floor out of both ways EoS writes it', () => {
        expect(eosChamberFloor('19')).toBe(19);
        expect(eosChamberFloor('Deep Miracle Sea 3')).toBe(3);
        expect(eosChamberFloor('Deep Spacial Rift 9')).toBe(9);
        expect(eosChamberFloor('the summit')).toBeNull();
    });
});

function byIdTags(id: string): readonly string[] {
    return DUNGEON_REGISTRY.find(def => def.id === id)?.themeTags ?? [];
}
