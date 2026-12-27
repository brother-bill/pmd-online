import { DUNGEON_REGISTRY, getDungeonById } from './dungeon-registry';
import { EOS_MONSTER_HOUSE_CHANCES, eosMonsterHouseChance } from './eos-monster-house-chances.config';

describe("Explorers of Sky's Monster House chances", () => {
    it('are whole percentages under ids the registry has', () => {
        const ids = new Set(DUNGEON_REGISTRY.map(def => def.id));
        expect(Object.keys(EOS_MONSTER_HOUSE_CHANCES)).toHaveLength(46);
        for (const [id, row] of Object.entries(EOS_MONSTER_HOUSE_CHANCES)) {
            expect(ids, id).toContain(id);
            expect(row.length, id).toBeGreaterThan(0);
            for (const chance of row) {
                expect(Number.isInteger(chance), id).toBe(true);
                expect(chance, id).toBeGreaterThanOrEqual(0);
                expect(chance, id).toBeLessThanOrEqual(40);
            }
        }
    });

    it('map our first floor to the first and our last to the last, whichever dungeon is longer', () => {
        for (const [id, row] of Object.entries(EOS_MONSTER_HOUSE_CHANCES)) {
            const { floors } = getDungeonById(id)!;
            expect(eosMonsterHouseChance(id, 1, floors), id).toBe(row[0]);
            if (row.length > 1) expect(eosMonsterHouseChance(id, floors, floors), id).toBe(row.at(-1));
            for (let floor = 1; floor <= floors; floor++) expect(row, `${id} ${floor}`).toContain(eosMonsterHouseChance(id, floor, floors));
        }
    });

    it('read a dungeon of the same length floor for floor', () => {
        const row = EOS_MONSTER_HOUSE_CHANCES['quicksand-cave'];
        expect(row.map((_, i) => eosMonsterHouseChance('quicksand-cave', i + 1, row.length))).toEqual(row);
    });

    it('say nothing for a dungeon the table does not have', () => {
        expect(eosMonsterHouseChance('tiny-woods', 1, 3)).toBeUndefined();
        expect(eosMonsterHouseChance('the-pit', 1, 99)).toBeUndefined();
        expect(eosMonsterHouseChance('toString', 1, 5)).toBeUndefined();
    });
});
