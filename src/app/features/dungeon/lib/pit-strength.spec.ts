import { describe, expect, it } from 'vitest';
import { PIT_ORDER_DAILY, PIT_PACK_DUNGEONS, pitDungeonOn } from '@singularity/pmd-contracts';
import { DUNGEON_REGISTRY, getDungeonById } from '../../../shared/config/dungeon-registry';
import { PIT_SEGMENT_FLOORS, isPitBossFloor, pitEnemyLevel, pitFloorInBand } from '../../../shared/config/pit-config';
import { PIT_STRENGTH, pitFloorStrengths } from '../../../shared/lib/pit-order/pit-order';
import { baseExpOf } from '../../../shared/lib/xp-engine/xp-engine';
import { DUNGEON_SPAWN_TABLES } from '../config/dungeon-spawn-tables.generated';
import { PIT_GUARDIAN_STRENGTH } from '../config/pit-guardian-strength.config';
import { baseStatTotal, pitFloorStrength, pitGuardianStrength, pitWildStrength, poolMean } from './pit-strength';
import { createEntityStats, createFoeStats } from './turn-system/entity-stats-factory';

/** The strength of a Pit floor and of its guardians (doc 106 §3), over the shipped tables. */

/** The pool of a dungeon standing on `floor`. */
const poolOn = (dungeonId: string, floor: number) => {
    const def = getDungeonById(dungeonId)!;
    return DUNGEON_SPAWN_TABLES[dungeonId].filter(entry => pitFloorInBand(floor, entry.floors, def.floors));
};

/** What a run that sets out now has, and one from before 2026-12-30. */
const NOW = { pitStrength: PIT_STRENGTH };
const FIRST = {};

describe('the strength of a floor', () => {
    it('is the table of doc 106 §3.1, with straight lines between its rows', () => {
        const table = [[1, 295], [15, 316], [40, 318], [50, 322], [75, 322], [100, 342], [130, 400], [175, 520], [300, 680], [520, 900]];
        for (const [floor, wild] of table) expect(pitFloorStrength(floor, NOW).wild).toBeCloseTo(wild);
        expect(pitFloorStrength(115, NOW).wild).toBeCloseTo(371);
        expect(pitFloorStrength(115, NOW).exp).toBeCloseTo(69.5);
        // Flat above the first row and below the last
        expect(pitFloorStrength(0, NOW)).toEqual(pitFloorStrength(1, NOW));
        expect(pitFloorStrength(5000, NOW)).toEqual(pitFloorStrength(520, NOW));
    });

    it('is what it was for a run that set out before 2026-12-30: the same to floor 130, weaker below, for the same EXP', () => {
        for (const [floor, wild] of [[175, 440], [300, 460], [520, 490], [5000, 490]]) expect(pitFloorStrength(floor, FIRST).wild).toBeCloseTo(wild);
        for (let floor = 1; floor <= 600; floor++) {
            const [first, now] = [pitFloorStrength(floor, FIRST), pitFloorStrength(floor, NOW)];
            if (floor <= 130) expect(now, `floor ${floor}`).toEqual(first);
            else expect(now.wild, `floor ${floor}`).toBeGreaterThan(first.wild);
            expect(now.exp, `floor ${floor}`).toBe(first.exp);
        }
    });

    it('never gets weaker on the way down', () => {
        for (const rules of [FIRST, NOW]) {
            const rows = pitFloorStrengths(rules);
            for (let i = 1; i < rows.length; i++) {
                expect(rows[i].floor).toBeGreaterThan(rows[i - 1].floor);
                expect(rows[i].wild).toBeGreaterThanOrEqual(rows[i - 1].wild);
                expect(rows[i].exp).toBeGreaterThanOrEqual(rows[i - 1].exp);
            }
        }
    });
});

describe("a floor's wild Pokémon", () => {
    it('are on average the floor\'s, in stats and in EXP, whichever dungeon stands on it', () => {
        for (const day of ['2027-01-04', '2027-06-30', '2027-11-11']) {
            for (let floor = 1; floor <= 2 * DUNGEON_REGISTRY.length * PIT_SEGMENT_FLOORS; floor += 3) {
                const pool = poolOn(pitDungeonOn({ pitRule: PIT_ORDER_DAILY, pitDay: day }, floor)!, floor);
                const { stats, exp } = pitWildStrength(floor, pool, NOW)!;
                const { wild, exp: worth } = pitFloorStrength(floor, NOW);
                expect(poolMean(pool, baseStatTotal) * stats, `${day} F${floor}`).toBeCloseTo(wild);
                expect(poolMean(pool, baseExpOf) * exp, `${day} F${floor}`).toBeCloseTo(worth);
            }
        }
    });

    it('are toned down or toughened as far as doc 106 §3.1 says', () => {
        const range = (floor: number) => {
            const factors = DUNGEON_REGISTRY.map(def => pitWildStrength(floor, poolOn(def.id, floor), NOW)!.stats);
            return [Math.min(...factors), Math.max(...factors)].map(factor => Number(factor.toFixed(2)));
        };
        expect(range(3)).toEqual([0.57, 1.22]);
        expect(range(98)).toEqual([0.66, 1.39]);
    });

    it('come out as its two examples', () => {
        const on = (dungeonId: string, floor: number, species: string) => {
            const level = pitEnemyLevel(floor);
            const pool = poolOn(dungeonId, floor);
            expect(pool.map(entry => entry.species)).toContain(species);
            const [now, then] = [createEntityStats(species, level), createFoeStats(species, level, pitWildStrength(floor, pool, NOW))];
            return { level, hp: [now.maxHp, then.maxHp], atk: [now.atk, then.atk] };
        };
        expect(on('desert-region', 3, 'Tyranitar')).toEqual({ level: 4, hp: [22, 19], atk: [16, 12] });
        expect(on('stormy-sea', 98, 'Magikarp')).toEqual({ level: 80, hp: [134, 141], atk: [33, 37] });
    });

    it('counts an entry as often as the spawner draws it, a weight under 1 as 1', () => {
        const pool = [{ species: 'Magikarp', weight: 0 }, { species: 'Dragonite', weight: 3 }];
        expect(poolMean(pool, baseStatTotal)).toBe((200 + 3 * 600) / 4);
    });

    it('is nothing on a floor with nobody on it', () => {
        expect(pitWildStrength(50, [], NOW)).toBeUndefined();
    });
});

describe('the guardians', () => {
    it('are all listed, but the two that come in packs and never stand on a trial', () => {
        const alone = DUNGEON_REGISTRY.filter(def => (def.boss.count ?? 1) === 1).map(def => def.id);
        expect(Object.keys(PIT_GUARDIAN_STRENGTH).sort()).toEqual([...alone].sort());
        expect(alone).toHaveLength(102);
        const packs = DUNGEON_REGISTRY.filter(def => (def.boss.count ?? 1) > 1).map(def => def.id);
        expect(packs.sort()).toEqual([...PIT_PACK_DUNGEONS].sort());
        for (const id of packs) expect(pitGuardianStrength(id, 50)).toBeUndefined();
    });

    it('have a number for floor 50, one for 100 and one for every trial below', () => {
        const [floor50, floor100, from150] = PIT_GUARDIAN_STRENGTH['wish-cave'];
        const on = (floor: number) => pitGuardianStrength('wish-cave', floor);
        expect([50, 100, 150, 200, 1050].map(floor => on(floor)!.stats)).toEqual([floor50, floor100, from150, from150, from150]);
        // What a guardian pays is what it paid
        expect(on(50)!.exp).toBe(1);
    });

    it('stand on every trial of a day with a number of their own', () => {
        for (let floor = 50; floor <= 1040; floor += 50) {
            expect(isPitBossFloor(floor)).toBe(true);
            const id = pitDungeonOn({ pitRule: PIT_ORDER_DAILY, pitDay: '2027-01-04' }, floor)!;
            expect(pitGuardianStrength(id, floor), `${id} F${floor}`).toBeDefined();
        }
    });
});
