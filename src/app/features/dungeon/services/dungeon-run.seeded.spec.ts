import { TestBed } from '@angular/core/testing';
import { seededRunFor, seededWeekFor, type SeededRun } from '@singularity/pmd-contracts';
import { DungeonRunService } from './dungeon-run.service';
import { DungeonGenerator, floorHasHiddenStairs } from '../lib/dungeon-generator/dungeon-generator';
import { GENERATOR_VERSION } from '../lib/dungeon-generator/generator-version';
import { SEEDED_REFUSAL_KEYS, SEEDED_RUN_ID, seededRampFloor, seededSegmentDef } from '../lib/seeded-run';
import { isPitBossFloor, pitDungeonLevel, pitEnemyLevel } from '../../../shared/config/pit-config';

/**
 * The seeded run mode (doc 87 §4.1 and §4.3, SR-2) as `DungeonRunService`
 * plays it: the day's floors on every attempt, the contents per the run's
 * rule, solo, nothing kept, and the generator pin's refusal.
 */

/**
 * A game day on this build's generator (`SEEDED_GENERATOR_PINS`), in a week
 * that is too: a week is played on its Monday's generator, so the week of
 * generator 17's first day (2026-W51, from Monday 2026-12-14) is still 16's.
 */
// Generator 22 plays from 2026-12-23, a Wednesday, so
// its first whole week starts Monday 2026-12-28 (2026 has an ISO week 53).
const DAY = '2026-12-28';
/** A day pinned to the generator before this build's. */
const OLD_DAY = '2026-12-12';
/** The week `DAY` falls in. */
const WEEK = '2026-W53';

/**
 * A floor as the scene builds its layout (`DungeonScene.buildDungeon`): the
 * run's floor seed, DL, floor profile and skin, nothing else. Terrain, the
 * leader's spawn and the stairs, as one string.
 */
function layoutOf(run: DungeonRunService, floor: number): string {
    const seed = run.floorSeed(floor);
    const generated = DungeonGenerator.generateReachableFloor({
        storeAllSteps: false,
        seed,
        hiddenStairs: !run.stairsLeadToBoss(floor) && floorHasHiddenStairs(seed),
        dungeonLevel: run.dl(),
        floorProfileId: run.floorProfileId(),
        floorNumber: floor,
        dungeon: run.dungeon(),
    });
    const step = generated.result.generationSteps[generated.result.generationSteps.length - 1];
    const info = step.dungeon_generation_info;
    const terrain = step.dungeon_data.list_tiles
        .map(column => column.map(tile => tile.terrain_flags.terrain_type).join(''))
        .join('|');
    return `${terrain}/${info.player_spawn_x},${info.player_spawn_y}/${info.stairs_spawn_x},${info.stairs_spawn_y}`;
}

function daily(day = DAY): SeededRun {
    const run = seededRunFor(day);
    if (!run) throw new Error(`no seeded run for ${day}`);
    return run;
}

describe('the seeded run mode (doc 87 §4.1, SR-2)', () => {
    let run: DungeonRunService;

    beforeEach(() => {
        TestBed.configureTestingModule({});
        run = TestBed.inject(DungeonRunService);
    });

    it('is pinned to this build\'s generator on the test day', () => {
        // The other specs lean on DAY being playable here; a bump that
        // appends a pin row moves which day that is, and says so first.
        expect(daily().generatorVersion).toBe(GENERATOR_VERSION);
        expect(seededWeekFor(WEEK)?.generatorVersion).toBe(GENERATOR_VERSION);
        expect(daily(OLD_DAY).generatorVersion).not.toBe(GENERATOR_VERSION);
    });

    it("pays the main games' EXP formula on every floor, whichever dungeon the floor copies (owner 2026-12-26)", () => {
        run.startSeededRun(daily());
        for (const floor of [1, 6, 42]) {
            run.seededAdvanceTo(floor);
            expect(run.expLadderScale(), `floor ${floor}`).toBeUndefined();
            expect(run.expCatchUp(), `floor ${floor}`).toBeUndefined();
        }
    });

    it('lays the same floors on two attempts at the daily, with a fresh contents seed each', () => {
        const day = daily();
        const floors = [1, 6, 42];

        expect(run.startSeededRun(day)).toBeNull();
        const first = {
            runSeed: run.runSeed(),
            layouts: floors.map(floor => {
                run.seededAdvanceTo(floor);
                return layoutOf(run, floor);
            }),
            skins: floors.map(floor => {
                run.seededAdvanceTo(floor);
                return run.dungeon()?.id;
            }),
            contents: floors.map(floor => run.floorContentsSeed(floor)),
            salt: run.contentsSalt(),
        };
        run.endRun();

        expect(run.startSeededRun(day)).toBeNull();
        const second = {
            runSeed: run.runSeed(),
            layouts: floors.map(floor => {
                run.seededAdvanceTo(floor);
                return layoutOf(run, floor);
            }),
            skins: floors.map(floor => {
                run.seededAdvanceTo(floor);
                return run.dungeon()?.id;
            }),
            contents: floors.map(floor => run.floorContentsSeed(floor)),
            salt: run.contentsSalt(),
        };

        // The day's seed, signed as a code's (`seed | 0`).
        expect(first.runSeed).toBe(day.seed | 0);
        expect(second.runSeed).toBe(first.runSeed);
        expect(second.layouts).toEqual(first.layouts);
        expect(second.skins).toEqual(first.skins);
        // A different skin a segment on: the run is not one dungeon's.
        expect(new Set(first.skins).size).toBeGreaterThan(1);
        // The owner's rule: every attempt rerolls items and shiny coats.
        expect(first.salt).not.toBeNull();
        expect(second.salt).not.toBeNull();
        expect(second.salt).not.toBe(first.salt);
        floors.forEach((_, i) => expect(second.contents[i]).not.toBe(first.contents[i]));
    });

    it('pins the weekly\'s contents with its layout (§7 Q6)', () => {
        const week = seededWeekFor(WEEK)!;
        expect(week.contents).toBe('pinned');

        expect(run.startSeededRun(week)).toBeNull();
        const first = { layout: layoutOf(run, 1), contents: run.floorContentsSeed(1) };
        expect(run.contentsSalt()).toBeNull();
        run.endRun();

        expect(run.startSeededRun(week)).toBeNull();
        expect(layoutOf(run, 1)).toBe(first.layout);
        expect(run.floorContentsSeed(1)).toBe(first.contents);
        expect(run.seededKit()).toEqual(week.preset.bag);
    });

    it('is the seeded kind of run: no cap, no party, no ranks, nothing kept', () => {
        expect(run.startSeededRun(daily())).toBeNull();

        expect(run.isSeeded()).toBe(true);
        expect(run.isPit()).toBe(false);
        expect(run.capRunKind()).toBe('seeded');
        expect(run.keepsNothing()).toBe(true);
        expect(run.moveRankLedger()).toBeNull();
        expect(run.floorProfileId()).toBe(SEEDED_RUN_ID);
        // Solo: a teammate in the room latches no party run, and nobody is
        // told where this run is.
        run.notePartyPresence(true);
        expect(run.partyRun()).toBe(false);
        expect(run.describeForParty(1)).toBeNull();
        // No Well rested, no café meal carried in from town.
        expect(run.restedBellyBonus()).toBe(0);
        expect(run.cafeMealOn(1)).toBeNull();
    });

    it('is a 50-floor daily in the Pit\'s shape, ended by its 50th floor\'s stairs (#6962)', () => {
        const day = daily();
        expect(day.floors).toBe(50);
        expect(run.startSeededRun(day)).toBeNull();

        expect(run.totalFloors()).toBe(50);
        expect(run.stairsLeadToBoss(5)).toBe(false);
        expect(run.stairsLeadToBoss(49)).toBe(false);
        expect(run.endsSeededRun(49)).toBe(false);
        // Floor 50 is the clear: PIT_BOSS_INTERVAL (50) puts no arena under
        // it, because the Pit's boss rule is the Pit's alone.
        expect(isPitBossFloor(50)).toBe(true);
        expect(run.stairsLeadToBoss(50)).toBe(false);
        expect(run.endsSeededRun(50)).toBe(true);
        // A stray advance past the run stops on its last floor.
        run.seededAdvanceTo(99);
        expect(run.dungeon()?.id).toBe(day.segments.at(-1)?.dungeonId);
        expect(day.segments).toHaveLength(10);
        // Each segment wears the dungeon the day drew for it.
        run.seededAdvanceTo(30);
        expect(run.dungeon()?.id).toBe(day.segments[5].dungeonId);
    });

    it('stretches the daily over the weekly\'s ramp: its floor 50 is the weekly\'s floor 99 (#6962)', () => {
        const week = seededWeekFor(WEEK)!;
        expect(run.startSeededRun(week)).toBeNull();
        run.seededAdvanceTo(99);
        const deep = { enemy: run.enemyLevelFor(99), dl: run.dl(), boss: run.bossLevel() };
        run.seededAdvanceTo(1);
        const shallow = { enemy: run.enemyLevelFor(1), dl: run.dl() };

        expect(run.startSeededRun(daily())).toBeNull();
        run.seededAdvanceTo(50);
        expect({ enemy: run.enemyLevelFor(50), dl: run.dl(), boss: run.bossLevel() }).toEqual(deep);
        expect(deep.enemy).toBe(pitEnemyLevel(99));
        expect(deep.dl).toBe(pitDungeonLevel(99));
        // The first floor is the first floor on both.
        run.seededAdvanceTo(1);
        expect({ enemy: run.enemyLevelFor(1), dl: run.dl() }).toEqual(shallow);
        // Halfway down the daily is halfway down the weekly.
        run.seededAdvanceTo(25);
        expect(run.enemyLevelFor(25)).toBe(pitEnemyLevel(49));
        expect(run.dl()).toBe(pitDungeonLevel(49));
    });

    it('keeps the weekly at 99 floors on the Pit\'s own ramp, ended by its 99th floor\'s stairs', () => {
        const week = seededWeekFor(WEEK)!;
        expect(week.floors).toBe(99);
        expect(week.segments).toHaveLength(20);
        expect(run.startSeededRun(week)).toBeNull();

        expect(run.totalFloors()).toBe(99);
        expect(run.stairsLeadToBoss(50)).toBe(false);
        expect(run.endsSeededRun(50)).toBe(false);
        expect(run.endsSeededRun(98)).toBe(false);
        expect(run.endsSeededRun(99)).toBe(true);
        run.seededAdvanceTo(30);
        expect(run.enemyLevelFor(30)).toBe(pitEnemyLevel(30));
        expect(run.dl()).toBe(pitDungeonLevel(30));
        expect(run.dungeon()?.id).toBe(week.segments[5].dungeonId);
    });

    it('starts with the daily\'s fixed kit, never the bag', () => {
        expect(run.startSeededRun(daily())).toBeNull();
        expect(run.seededKit().map(item => item.itemId)).toEqual(['oran_berry', 'reviver_seed', 'big_apple']);
    });

    it('refuses a day pinned to another generator, and starts nothing', () => {
        run.startPitRun(1);
        const old = daily(OLD_DAY);
        const refusal = run.startSeededRun(old);

        // This build is newer than the day's pin, so it names the day its
        // own floors start (#7345), not "reload for the update".
        expect(refusal).toEqual({
            key: SEEDED_REFUSAL_KEYS.dailyGeneratorNewer,
            params: { build: GENERATOR_VERSION, run: old.generatorVersion, date: expect.any(String) },
        });
        // The run that was going on is untouched.
        expect(run.isSeeded()).toBe(false);
        expect(run.isPit()).toBe(true);
    });

    it('says which mode it refuses', () => {
        const week = seededWeekFor(WEEK)!;
        // A build older than the run's pin (the "reload for the update" case).
        expect(run.startSeededRun(week, week.generatorVersion - 1)?.key).toBe(SEEDED_REFUSAL_KEYS.weeklyGenerator);
        expect(run.startSeededRun(daily(), daily().generatorVersion - 1)?.key).toBe(SEEDED_REFUSAL_KEYS.dailyGenerator);
        expect(run.isActive()).toBe(false);
    });

    it('hands the week\'s omen on as one value, and none outside a Weekly Trial (doc 95 §1.3, RM-2)', () => {
        expect(run.seededModifier()).toBeNull();
        // 2027-W02 is the first omen week: Trawl. Played on its own generator.
        const omenWeek = seededWeekFor('2027-W02')!;
        expect(run.startSeededRun(omenWeek, omenWeek.generatorVersion)).toBeNull();
        expect(run.seededModifier()).toBe('trawl');
        run.endRun();
        expect(run.seededModifier()).toBeNull();
        // A week before the first omen week, and the daily, carry none.
        expect(run.startSeededRun(seededWeekFor(WEEK)!)).toBeNull();
        expect(run.seededModifier()).toBeNull();
        run.endRun();
        expect(run.startSeededRun(daily())).toBeNull();
        expect(run.seededModifier()).toBeNull();
    });

    it('leaves the mode with the run', () => {
        expect(run.startSeededRun(daily())).toBeNull();
        run.endRun();
        expect(run.isSeeded()).toBe(false);
        expect(run.seededRun()).toBeNull();
        expect(run.seededKit()).toEqual([]);

        expect(run.startSeededRun(daily())).toBeNull();
        run.startPitRun(1);
        expect(run.isSeeded()).toBe(false);
        expect(run.capRunKind()).toBe('pit');
    });
});

describe('a seeded attempt the save already holds (doc 87 §4.1, SR-3)', () => {
    let run: DungeonRunService;

    beforeEach(() => {
        TestBed.configureTestingModule({});
        run = TestBed.inject(DungeonRunService);
    });

    it('rolls its items from the attempt\'s own salt, so a reload rolls what it rolled before', () => {
        expect(run.startSeededRun(daily(), GENERATOR_VERSION, { salt: 424242 })).toBeNull();
        expect(run.contentsSalt()).toBe(424242);
        const contents = run.floorContentsSeed(3);
        expect(run.startSeededRun(daily(), GENERATOR_VERSION, { salt: 424242 })).toBeNull();
        expect(run.floorContentsSeed(3)).toBe(contents);
    });

    it('keeps the weekly\'s contents pinned whatever salt is handed over', () => {
        expect(run.startSeededRun(seededWeekFor(WEEK)!, GENERATOR_VERSION, { salt: 424242 })).toBeNull();
        expect(run.contentsSalt()).toBeNull();
    });

    it('arms its checkpoint as the resume, on the floor it reached, its copies in the Pit\'s slot', () => {
        const team = [{ rosterId: 'a', species: 'Piplup', dexNo: 393, level: 9, xp: 120, moves: ['Bubble'] }];
        const refusal = run.startSeededRun(daily(), GENERATOR_VERSION, {
            salt: 1,
            resume: { floor: 12, belly: 70, inventory: [{ itemKey: 'oran_berry', count: 2 }], turnCount: 400, pitParty: team },
            elapsedMs: 0,
        });
        expect(refusal).toBeNull();
        expect(run.hasResume()).toBe(true);
        expect(run.peekResumeFloor()).toBe(12);
        expect(run.peekPitParty()).toEqual(team);
        // The skin and the ramp are the reached floor's, not the first's.
        expect(run.dungeon()?.id).toBe(seededSegmentDef(daily(), 12)?.id);
        // The daily's floor 12 climbs the ramp at the weekly's floor 23.
        expect(run.enemyLevelFor(12)).toBe(pitEnemyLevel(seededRampFloor(daily(), 12)));
        expect(run.dl()).toBe(pitDungeonLevel(23));
        expect(run.capRunKind()).toBe('seeded');
    });

    it('counts its time from the first floor, on top of the time the attempt had banked', () => {
        expect(run.startSeededRun(daily(), GENERATOR_VERSION, { salt: 1, elapsedMs: 60_000 })).toBeNull();
        // Before the first floor is up, only the banked time.
        expect(run.seededElapsedMs(5_000)).toBe(60_000);
        run.startSeededClock(10_000);
        // A second start (a floor rebuild) does not restart it.
        run.startSeededClock(20_000);
        expect(run.seededElapsedMs(40_000)).toBe(90_000);
        run.endRun();
        expect(run.seededElapsedMs(50_000)).toBe(0);
    });

    it('knows the week\'s rewarded attempt while it lasts, and never one the server did not open (doc 87 §10)', () => {
        const week = seededWeekFor(WEEK)!;
        expect(run.startSeededRun(week, GENERATOR_VERSION, { salt: null, attemptKey: 'k', rewarded: true })).toBeNull();
        expect(run.seededRewarded()).toBe(true);
        run.endRun();
        expect(run.seededRewarded()).toBe(false);
        expect(run.startSeededRun(week, GENERATOR_VERSION, { salt: null, attemptKey: 'k' })).toBeNull();
        expect(run.seededRewarded()).toBe(false);
        expect(run.startSeededRun(week, GENERATOR_VERSION, { salt: null, rewarded: true })).toBeNull();
        expect(run.seededRewarded()).toBe(false);
    });

    it('a fresh attempt starts its clock at zero', () => {
        expect(run.startSeededRun(daily())).toBeNull();
        run.startSeededClock(1_000);
        expect(run.seededElapsedMs(3_500)).toBe(2_500);
    });
});
