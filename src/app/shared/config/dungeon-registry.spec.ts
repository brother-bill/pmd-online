import {
    DUNGEON_REGISTRY,
    bossLevel,
    dungeonLevel,
    enemyLevelForFloor,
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
