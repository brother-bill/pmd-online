import { describe, expect, it } from 'vitest';
import { DUNGEON_REGISTRY, getDungeonById } from '../../../shared/config/dungeon-registry';
import { DUNGEON_SPAWN_TABLES } from '../config/dungeon-spawn-tables.generated';
import { dungeonWildAverage, mainQuestLine, mainQuestStrength } from './main-quest-strength';
import { baseStatTotal } from './pit-strength';

/** The main quest's line (doc 01), over the shipped tables. */

const averageOf = (id: string) => dungeonWildAverage(getDungeonById(id)!, DUNGEON_SPAWN_TABLES[id]);
const strengthOf = (id: string) => mainQuestStrength(getDungeonById(id)!, DUNGEON_SPAWN_TABLES[id]);

describe("the main quest's line", () => {
    it("is the owner's five rows, with straight lines between them", () => {
        for (const [dungeon, wild] of [[1, 300], [10, 330], [20, 390], [40, 440], [104, 510]]) {
            expect(mainQuestLine(dungeon)).toBeCloseTo(wild);
        }
        expect(mainQuestLine(15)).toBeCloseTo(360);
        expect(mainQuestLine(72)).toBeCloseTo(475);
    });

    it('holds every dungeon at or under it, and leaves the ones under it alone', () => {
        for (const def of DUNGEON_REGISTRY) {
            const [average, strength, line] = [averageOf(def.id), strengthOf(def.id), mainQuestLine(def.index)];
            expect(average, def.id).toBeGreaterThan(0);
            expect(average * strength, def.id).toBeCloseTo(Math.min(average, line));
            expect(strength, def.id).toBeLessThanOrEqual(1);
        }
    });

    it('brings Surrounded Sea down to its neighbors', () => {
        expect(Math.round(averageOf('surrounded-sea'))).toBe(467);
        expect(strengthOf('surrounded-sea')).toBeCloseTo(0.706, 3);
        expect(strengthOf('northwind-field')).toBe(1);
        expect(strengthOf('mt-faraway')).toBe(1);
        // The furthest over the line of them all; `MIN_WILD_STRENGTH` (parse.ts) has to stay under it
        expect(Math.min(...DUNGEON_REGISTRY.map(def => strengthOf(def.id)))).toBe(strengthOf('surrounded-sea'));
    });
});

describe('the average of a dungeon', () => {
    const [weak, strong] = [baseStatTotal('Magikarp'), baseStatTotal('Dragonite')];

    it('counts every floor once, whoever has a longer list, and an entry as often as it spawns', () => {
        const table = [
            { species: 'Magikarp', weight: 3, floors: [1, 3] as [number, number] },
            { species: 'Dragonite', weight: 1, floors: [3, 4] as [number, number] },
        ];
        expect(dungeonWildAverage({ floors: 4 }, table)).toBeCloseTo((weak + weak + (3 * weak + strong) / 4 + strong) / 4);
    });

    it('leaves out a floor with nobody on it, and is nothing for an empty table', () => {
        expect(dungeonWildAverage({ floors: 9 }, [{ species: 'Magikarp', weight: 1, floors: [2, 2] }])).toBe(weak);
        expect(dungeonWildAverage({ floors: 9 }, [])).toBe(0);
        expect(mainQuestStrength({ index: 1, floors: 9 }, [])).toBe(1);
    });
});
