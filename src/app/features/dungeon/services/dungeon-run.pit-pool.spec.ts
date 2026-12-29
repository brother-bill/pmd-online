import { TestBed } from '@angular/core/testing';
import { useBagLimits } from '../../../../testing/bag-limits-switch';
import { seededRunFor, seededWeekFor } from '@singularity/pmd-contracts';
import { BALANCE } from '../../../shared/config/balance.config';
import { DungeonRunService } from './dungeon-run.service';
import { DUNGEON_SPAWN_TABLES } from '../config/dungeon-spawn-tables.generated';
import { spawnLevelFor } from '../lib/turn-system/enemy-spawner';
import { DUNGEON_REGISTRY, getDungeonById } from '../../../shared/config/dungeon-registry';
import {
    PIT_SEGMENT_FLOORS,
    isPitBossFloor,
    pitFloorInBand,
    pitEnemyLevel,
    pitSegmentDef,
    type PitRestRule,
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

describe('rest floors in a run (doc 97 §1)', () => {
    const ON: PitRestRule = { ...BALANCE.pitRest, enabled: true };
    const EVERY_TEN: PitRestRule = { enabled: true, minGapFloors: 10, maxGapFloors: 10, foesAfterRest: 2 };
    const DAY = '2026-12-28';
    const WEEK = '2026-W53';
    let run: DungeonRunService;

    beforeEach(() => {
        TestBed.configureTestingModule({});
        run = TestBed.inject(DungeonRunService);
    });

    const upTo = (floors: number) => Array.from({ length: floors }, (_, i) => i + 1);
    const names = (pool: readonly { name: string }[]) => pool.map(cfg => cfg.name).sort();

    it('a Pit run has them where its own seed puts them', () => {
        run.startPitRun(7);
        const first = upTo(130).filter(floor => run.isRestFloor(floor, ON));
        expect(first.length).toBeGreaterThanOrEqual(5);
        expect(first.some(isPitBossFloor)).toBe(false);
        // The same run again, as a reload or a teammate starts it
        run.startPitRun(7);
        expect(upTo(130).filter(floor => run.isRestFloor(floor, ON))).toEqual(first);
    });

    it('no other run has one: not an expedition, a daily or a weekly', () => {
        run.startRun(getDungeonById('treeshroud-forest')!, 7);
        expect(upTo(99).some(floor => run.isRestFloor(floor, EVERY_TEN))).toBe(false);
        for (const seeded of [seededRunFor(DAY), seededWeekFor(WEEK)]) {
            // After a Pit run, so a flag left standing would show
            run.startPitRun(7);
            expect(run.startSeededRun(seeded!, seeded!.generatorVersion)).toBeNull();
            expect(upTo(99).some(floor => run.isRestFloor(floor, EVERY_TEN))).toBe(false);
            expect(upTo(99).every(floor => run.foeScaleOn(floor, EVERY_TEN) === 1)).toBe(true);
        }
    });

    describe('with the bag limits on', () => {
        useBagLimits(true);

        it('a Pit run has a restock floor, and the Daily Descent and the Weekly Trial never do (doc 104 §6)', () => {
            const any = () => upTo(330).some(floor => run.isRestockFloor(floor) || run.restockOpen(floor));
            for (const seeded of [seededRunFor(DAY), seededWeekFor(WEEK)]) {
                run.startPitRun(7);
                expect(any()).toBe(true);
                expect(run.startSeededRun(seeded!, seeded!.generatorVersion)).toBeNull();
                expect(any()).toBe(false);
            }
        });
    });

    it('a seeded run reads the same pools with the rule on or off', async () => {
        const day = seededRunFor(DAY)!;
        expect(run.startSeededRun(day, day.generatorVersion)).toBeNull();
        for (const floor of upTo(50)) {
            run.seededAdvanceTo(floor);
            expect(await run.buildEnemyPool(floor, EVERY_TEN)).toEqual(await run.buildEnemyPool(floor, { ...ON, enabled: false }));
        }
    });

    it('every species of a segment with a rest floor still turns up on a floor with fights', async () => {
        const gaps: string[] = [];
        for (const rule of [ON, EVERY_TEN]) {
            run.startPitRun(7);
            for (const [slot, def] of DUNGEON_REGISTRY.entries()) {
                const segment = upTo(PIT_SEGMENT_FLOORS).map(floor => slot * PIT_SEGMENT_FLOORS + floor);
                if (!segment.some(floor => run.isRestFloor(floor, rule))) continue;
                const seen = new Set<string>();
                for (const floor of segment) {
                    if (run.isRestFloor(floor, rule) || isPitBossFloor(floor)) continue;
                    run.pitAdvanceTo(floor);
                    for (const cfg of await run.buildEnemyPool(floor, rule)) seen.add(cfg.name);
                }
                for (const entry of DUNGEON_SPAWN_TABLES[def.id] ?? []) {
                    if (getPMDSpriteInfo(entry.species).spriteId !== '0000' && !seen.has(entry.species)) {
                        gaps.push(`${def.id}: ${entry.species}`);
                    }
                }
            }
        }
        expect(gaps).toEqual([]);
    });

    it('a segment without one keeps its pools, and so does every segment with the switch off', async () => {
        run.startPitRun(7);
        for (const floor of upTo(60)) {
            run.pitAdvanceTo(floor);
            const start = floor - ((floor - 1) % PIT_SEGMENT_FLOORS);
            const rests = upTo(PIT_SEGMENT_FLOORS).some(n => run.isRestFloor(start + n - 1, ON));
            const def = pitSegmentDef(floor);
            const today = DUNGEON_SPAWN_TABLES[def.id]
                .filter(entry => pitFloorInBand(floor, entry.floors, def.floors) && getPMDSpriteInfo(entry.species).spriteId !== '0000')
                .map(entry => entry.species)
                .sort();
            expect(names(await run.buildEnemyPool(floor, { ...ON, enabled: false }))).toEqual(today);
            if (!rests) expect(names(await run.buildEnemyPool(floor, ON))).toEqual(today);
        }
    });
});
