import {
    DUNGEON_REGISTRY,
    bossLevel,
    dungeonLevel,
    enemyLevelForFloor,
    floorsForDungeon,
    getDungeonById,
    getDungeonByIndex,
    rankBand,
    weatherPoolFor,
} from './dungeon-registry';
import { DUNGEON_SPAWN_TABLES } from './dungeon-spawn-tables.generated';

describe('dungeon registry', () => {
    it('has 104 contiguous entries in unlock order', () => {
        expect(DUNGEON_REGISTRY).toHaveLength(104);
        DUNGEON_REGISTRY.forEach((d, i) => expect(d.index).toBe(i + 1));
    });

    it('never reuses a tileset or id', () => {
        expect(new Set(DUNGEON_REGISTRY.map(d => d.tileset)).size).toBe(104);
        expect(new Set(DUNGEON_REGISTRY.map(d => d.id)).size).toBe(104);
    });

    it('opens with the Bidoof ×2 fight and ends on Pecharunt', () => {
        const first = getDungeonByIndex(1)!;
        expect(first.id).toBe('tiny-woods');
        expect(first.boss).toEqual({ species: 'Bidoof', dexNo: 399, count: 2 });

        const last = getDungeonByIndex(104)!;
        expect(last.boss.species).toBe('Pecharunt');
        expect(last.boss.dexNo).toBe(1025);
    });

    it('keeps bosses in strict National Dex order after the Bidoof opener', () => {
        for (let i = 2; i < DUNGEON_REGISTRY.length; i++) {
            expect(DUNGEON_REGISTRY[i].boss.dexNo).toBeGreaterThan(
                DUNGEON_REGISTRY[i - 1].boss.dexNo,
            );
        }
    });

    it('pins the doc 02 §3 sample points of the level ramp', () => {
        expect(dungeonLevel(1)).toBe(3);
        expect(dungeonLevel(2)).toBe(4);
        expect(dungeonLevel(27)).toBe(28);
        expect(dungeonLevel(54)).toBe(53);
        expect(dungeonLevel(80)).toBe(78);
        expect(dungeonLevel(104)).toBe(100);
    });

    it('spans floors DL..DL+4 (regen rebalance 2026-07-15) and caps the boss at 100', () => {
        expect(enemyLevelForFloor(10, 1)).toBe(10);
        expect(enemyLevelForFloor(10, 5)).toBe(14); // ramps into the DL+5 boss
        expect(enemyLevelForFloor(1, 1)).toBe(1); // floor of 1
        expect(enemyLevelForFloor(99, 5)).toBe(100); // ceiling of 100
        expect(bossLevel(10)).toBe(15);
        expect(bossLevel(100)).toBe(100);
    });

    it('grows the floor count every 5 dungeons, from 5 up to a 100 cap', () => {
        expect(floorsForDungeon(1)).toBe(5);
        expect(floorsForDungeon(5)).toBe(5);
        expect(floorsForDungeon(6)).toBe(10);
        expect(floorsForDungeon(11)).toBe(15);
        expect(floorsForDungeon(50)).toBe(50);
        expect(floorsForDungeon(96)).toBe(100);
        expect(floorsForDungeon(104)).toBe(100); // capped, not 105
        // The registry entries carry it.
        expect(getDungeonByIndex(1)?.floors).toBe(5);
        expect(getDungeonByIndex(104)?.floors).toBe(100);
    });

    it('leaves no floor without a spawn pool at the longer lengths', () => {
        // 39 dungeons carry EoS floor bands like [1,5]. Those were written when
        // every dungeon was 5 floors; now that a late dungeon runs to 100, a
        // fully-banded table would leave its deep floors with nothing to spawn.
        // Every table keeps some floorless entries, and this holds it that way.
        const thin: string[] = [];
        for (const d of DUNGEON_REGISTRY) {
            const entries = DUNGEON_SPAWN_TABLES[d.id];
            if (!entries) continue;
            for (let floor = 1; floor <= d.floors; floor++) {
                const eligible = entries.filter(
                    e => !e.floors || (floor >= e.floors[0] && floor <= e.floors[1]),
                );
                if (eligible.length === 0) thin.push(`${d.id} F${floor}`);
            }
        }
        expect(thin).toEqual([]);
    });

    it('keeps the DL..DL+4 band whatever the dungeon length', () => {
        // The ramp is proportional, so a 100-floor dungeon still ends one
        // level under its boss rather than 99 levels over it.
        for (const floors of [5, 20, 50, 100]) {
            expect(enemyLevelForFloor(10, 1, floors)).toBe(10);
            expect(enemyLevelForFloor(10, floors, floors)).toBe(14);
            for (let floor = 1; floor <= floors; floor++) {
                expect(enemyLevelForFloor(10, floor, floors)).toBeLessThan(bossLevel(10));
            }
        }
    });

    it('bands dungeons by team rank', () => {
        expect(rankBand(1)).toBe('Normal');
        expect(rankBand(11)).toBe('Bronze');
        expect(rankBand(55)).toBe('Gold');
        expect(rankBand(104)).toBe('Master');
    });

    it('has a generated spawn table of 8+ species for every dungeon', () => {
        for (const d of DUNGEON_REGISTRY) {
            const table = DUNGEON_SPAWN_TABLES[d.id];
            expect(table, `missing table for ${d.id}`).toBeDefined();
            expect(table.length, `pool too small for ${d.id}`).toBeGreaterThanOrEqual(8);
        }
    });

    it('looks up by id', () => {
        expect(getDungeonById('frosty-forest')?.boss.species).toBe('Articuno');
    });

    it('assigns bossScripts to the gimmick mythicals (doc 03 §1)', () => {
        expect(getDungeonById('miracle-sea')?.boss.script).toBe('add-waves');
        expect(getDungeonById('sky-peak-7th-pass')?.boss.script).toBe('flee-and-chase');
        // Swarms use count, not script
        expect(getDungeonById('tiny-woods')?.boss.count).toBe(2);
        expect(getDungeonById('tiny-woods')?.boss.script).toBeUndefined();
    });

    it('derives floor weather pools from theme tags (doc 02 §2)', () => {
        const frosty = getDungeonById('frosty-forest')!;
        expect(weatherPoolFor(frosty)).toContain('hail');

        // Hand-tuned override wins over derivation
        expect(weatherPoolFor({ ...frosty, weatherPool: ['fog'] })).toEqual(['fog']);

        // Untagged themes stay clear-skied — weather is a themed flourish, not universal
        expect(DUNGEON_REGISTRY.some(d => weatherPoolFor(d).length === 0)).toBe(true);
    });
});
