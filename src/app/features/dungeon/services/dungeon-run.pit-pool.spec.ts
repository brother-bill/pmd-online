import { TestBed } from '@angular/core/testing';
import { DungeonRunService } from './dungeon-run.service';
import { DUNGEON_SPAWN_TABLES } from '../config/dungeon-spawn-tables.generated';
import { spawnLevelFor } from '../lib/turn-system/enemy-spawner';
import { DUNGEON_REGISTRY, getDungeonById } from '../../../shared/config/dungeon-registry';
import {
    PIT_SEGMENT_FLOORS,
    pitEnemyLevel,
    pitSegmentDef,
} from '../../../shared/config/pit-config';
import { getPMDSpriteInfo } from '../../../shared/lib/pokemon-data';

/**
 * The Pit's pools (owner 2026-12-03): a segment borrows a registry dungeon,
 * and its five floors walk that dungeon's spawn bands from the opening roster
 * to the deep one (`pitFloorInBand`). Before, the bands were read against the
 * Pit's own floor number (246 and up), so only floorless entries spawned.
 */
describe('the Pit reads each segment dungeon\'s whole spawn table', () => {
    let run: DungeonRunService;

    beforeEach(() => {
        TestBed.configureTestingModule({});
        run = TestBed.inject(DungeonRunService);
    });

    /** The first Pit floor wearing `dungeonId` on the first lap. */
    function segmentStart(dungeonId: string): number {
        const slot = DUNGEON_REGISTRY.findIndex(def => def.id === dungeonId);
        expect(slot).toBeGreaterThanOrEqual(0);
        return slot * PIT_SEGMENT_FLOORS + 1;
    }

    /** The pool of every floor of the segment starting at `start`, in order. */
    async function segmentPools(start: number) {
        run.startPitRun(7);
        const pools = [];
        for (let floor = start; floor < start + PIT_SEGMENT_FLOORS; floor++) {
            run.pitAdvanceTo(floor);
            pools.push({ floor, pool: await run.buildEnemyPool(floor) });
        }
        return pools;
    }

    /** What a segment could ever spawn: the table, less species with no sprite. */
    function spawnable(dungeonId: string): Set<string> {
        return new Set(
            (DUNGEON_SPAWN_TABLES[dungeonId] ?? [])
                .filter(entry => getPMDSpriteInfo(entry.species).spriteId !== '0000')
                .map(entry => entry.species),
        );
    }

    it('puts Ralts, banded to Treeshroud Forest\'s opening floors, in its segment\'s pool', async () => {
        const start = segmentStart('treeshroud-forest');
        expect(start).toBe(246);
        const ralts = DUNGEON_SPAWN_TABLES['treeshroud-forest'].find(entry => entry.species === 'Ralts');
        expect(ralts?.floors).toBeDefined();

        const pools = await segmentPools(start);
        const withRalts = pools.filter(({ pool }) => pool.some(cfg => cfg.name === 'Ralts')).map(p => p.floor);
        // An opening-roster species: the segment's first floor holds it.
        expect(withRalts).toContain(246);
        // ...and the deep end does not: the five floors walk the bands.
        expect(withRalts).not.toContain(250);
        // The same on every later lap (520 floors on).
        const lap = DUNGEON_REGISTRY.length * PIT_SEGMENT_FLOORS;
        run.pitAdvanceTo(246 + lap);
        expect((await run.buildEnemyPool(246 + lap)).map(cfg => cfg.name)).toContain('Ralts');
    });

    it('covers Treeshroud Forest\'s whole roster across its five floors, far beyond the floorless four', async () => {
        const pools = await segmentPools(segmentStart('treeshroud-forest'));
        const seen = new Set(pools.flatMap(({ pool }) => pool.map(cfg => cfg.name)));
        const roster = spawnable('treeshroud-forest');
        expect(seen).toEqual(roster);
        const floorless = DUNGEON_SPAWN_TABLES['treeshroud-forest'].filter(entry => !entry.floors);
        expect(roster.size).toBeGreaterThan(floorless.length);
    });

    it('covers every registry dungeon\'s whole roster in its segment, and leaves no floor empty', async () => {
        const gaps: string[] = [];
        const empty: string[] = [];
        for (const def of DUNGEON_REGISTRY) {
            const start = segmentStart(def.id);
            expect(pitSegmentDef(start)).toBe(def);
            const pools = await segmentPools(start);
            const seen = new Set(pools.flatMap(({ pool }) => pool.map(cfg => cfg.name)));
            for (const species of spawnable(def.id)) {
                if (!seen.has(species)) gaps.push(`${def.id}: ${species}`);
            }
            for (const { floor, pool } of pools) {
                if (pool.length === 0) empty.push(`${def.id} pit F${floor}`);
            }
        }
        expect(gaps).toEqual([]);
        expect(empty).toEqual([]);
    });

    it('keeps the Pit\'s depth ramp: an entry\'s EoS level never reaches the spawner', async () => {
        // The first ten segments (shallow floors, where a table level is far
        // from the ramp) and Treeshroud Forest's, deep.
        const starts = [
            ...DUNGEON_REGISTRY.slice(0, 10).map(def => segmentStart(def.id)),
            segmentStart('treeshroud-forest'),
        ];
        let overridden = 0;
        for (const start of starts) {
            for (const { floor, pool } of await segmentPools(start)) {
                expect(run.enemyLevelFor(floor)).toBe(pitEnemyLevel(floor));
                // The options the dungeon scene hands the spawner for a run floor.
                const options = {
                    levelMin: run.enemyLevelFor(floor),
                    levelMax: run.enemyLevelFor(floor),
                    dungeonLevel: run.dl(),
                    floorNumber: floor,
                    totalFloors: run.totalFloors(),
                };
                const table = DUNGEON_SPAWN_TABLES[pitSegmentDef(floor).id] ?? [];
                for (const cfg of pool) {
                    expect(cfg).not.toHaveProperty('level');
                    expect(spawnLevelFor(cfg, options)).toBe(pitEnemyLevel(floor));
                    // What the entry's own level would have spawned it at.
                    const level = table.find(entry => entry.species === cfg.name)?.level;
                    const asTabled = { ...cfg, level };
                    if (level !== undefined && spawnLevelFor(asTabled, options) !== pitEnemyLevel(floor)) {
                        overridden++;
                    }
                }
            }
        }
        // The walk does meet entries whose table level would have won.
        expect(overridden).toBeGreaterThan(0);
    });

    it('leaves a plain run of the same dungeon on its own floors and EoS levels', async () => {
        run.startRun(getDungeonById('treeshroud-forest')!);
        const pool = await run.buildEnemyPool(1);
        const ralts = pool.find(cfg => cfg.name === 'Ralts');
        expect(ralts?.level).toBe(31);
        const last = await run.buildEnemyPool(run.totalFloors());
        expect(last.some(cfg => cfg.name === 'Ralts')).toBe(false);
    });
});
