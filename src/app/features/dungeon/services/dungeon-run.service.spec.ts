import { TestBed } from '@angular/core/testing';
import { NEVER } from 'rxjs';
import {
    captureLastRunLog,
    DungeonRunService,
    LAST_RUN_LOG_KEY,
    LAST_RUN_LOG_LINES,
    LAST_RUN_LOG_MAX_CHARS,
    writeLastRunLog,
} from './dungeon-run.service';
import { NATURAL_REGEN } from '../lib/turn-system/natural-regen';
import { TUTORIAL_DUNGEON_ID } from '../../story/config/tutorial.config';
import { RASCAL_CHASE_ID } from '../../story/config/story-runs.config';
import { firstClearLevelCap } from '../lib/progression/first-clear-cap';
import type { TurnMessage } from '../../../shared/types/turn-message';
import { bossLevel, dungeonExpLadderScale, dungeonLevel, enemyLevelForFloor, getDungeonById, getDungeonByIndex } from '../../../shared/config/dungeon-registry';
import { BALANCE } from '../../../shared/config/balance.config';
import { MAX_LEVEL } from '../../../shared/types/pokemon';
import { offlineSeeds, saltedSeeds } from '../../../shared/lib/run-seeds/run-seeds';
import { DungeonTurnStore } from '../lib/turn-system/dungeon-turn.store';
import { FeatureGateService } from '../../town/services/feature-gate.service';
import { fakeFeatureGates } from '../../../../testing/fake-feature-gates';
import { GUILD_NIGHT_REPORT } from '../../multiplayer/services/guild-night-report';
import type { joinRoom } from '../../multiplayer/lib/room-transport';
import { JOIN_ROOM, PartySessionService } from '../../multiplayer/services/party-session.service';
import { SaveService } from '../../../core/services/save/save.service';
import { DungeonSpawnTablesService } from './dungeon-spawn-tables.service';
import { parkedRunResume } from './parked-resume';
import type { PmdRunState } from '../../../core/services/database/database.service';

describe('DungeonRunService', () => {
    let service: DungeonRunService;

    beforeEach(() => {
        TestBed.configureTestingModule({});
        service = TestBed.inject(DungeonRunService);
    });

    it('is inactive (free-roam debug) until a run starts', () => {
        expect(service.isActive()).toBe(false);
        expect(service.dl()).toBe(1);
    });

    it('derives DL, floor levels, and boss level from the registry entry', () => {
        service.startRun(getDungeonByIndex(1)!); // Tiny Woods, DL 3
        expect(service.dl()).toBe(3);
        // Regen rebalance 2026-07-15: floors span DL..DL+4 (was DL−2..DL+2)
        // Tiny Woods is three regular floors (PMD's 3F, 2026-10-26), and the
        // ramp is proportional, so floor 3 is the top of the band. The opening
        // ease (`BALANCE.openingFloorLevelEase`, Explorers of Sky's Beach Cave
        // since 2026-12-06) spawns the ramp's 3 / 5 / 7 at 1 / 2 / 2, and the
        // Bidoof pair stands at Team Skull's Koffing, Lv 6, not the ramp's 8.
        expect(service.enemyLevelFor(1)).toBe(1);
        expect(service.enemyLevelFor(2)).toBe(2);
        expect(service.enemyLevelFor(3)).toBe(2);
        expect(service.bossLevel()).toBe(6);
    });

    it('keeps the plain ramp and boss on every dungeon the opening ease does not name', () => {
        const thunder = getDungeonByIndex(3)!;
        service.startRun(thunder);
        for (let floor = 1; floor <= thunder.floors; floor++) {
            expect(service.enemyLevelFor(floor)).toBe(enemyLevelForFloor(dungeonLevel(thunder.index), floor, thunder.floors));
        }
        expect(service.bossLevel()).toBe(bossLevel(dungeonLevel(thunder.index)));
    });

    it('never puts a Pit trial boss above MAX_LEVEL, however deep (Discord 2026-12-12)', () => {
        service.startPitRun(7);
        service.pitAdvanceTo(50);
        expect(service.bossLevel()).toBe(service.enemyLevelFor(50) + BALANCE.pitBossLevelBonus);
        // Floor 125's enemies are level 100: its trial boss stood at 105,
        // and the trial prize is that boss.
        for (const floor of [125, 150, 250, 1000]) {
            service.pitAdvanceTo(floor);
            expect(service.bossLevel()).toBe(MAX_LEVEL);
        }
    });

    it("pays a share of EoS's EXP in the opening, the tutorial and the Pit, and the main games' formula everywhere else (owner 2026-12-09, 2026-12-19, 2026-12-26)", () => {
        expect(service.expLadderScale()).toBeUndefined();
        for (const index of [1, 5, 9, 12, 40, 55, 104]) {
            const def = getDungeonByIndex(index)!;
            service.startRun(def);
            expect(service.expLadderScale(), def.id).toBe(dungeonExpLadderScale(def));
        }
        service.startRun(getDungeonByIndex(1)!);
        expect(service.expLadderScale()).toBe(1);
        service.startTutorialRun(42);
        expect(service.expLadderScale()).toBe(BALANCE.eosExpLadderScale);
        expect(service.expCatchUp()).toBeUndefined();
        service.startPitRun(7);
        expect(service.expLadderScale()).toBe(BALANCE.pitExp.scale);
        expect(service.expLadderScale()).toBeGreaterThanOrEqual(2 * BALANCE.eosExpLadderScale);
        expect(service.expCatchUp()).toBe(BALANCE.pitExp.catchUp);
        service.startRun(getDungeonByIndex(12)!);
        expect(service.expLadderScale()).toBeUndefined();
        expect(service.expCatchUp()).toBeUndefined();
    });

    it("pays a raid and a story descent the main games' formula, whichever dungeon they borrow (owner 2026-12-26)", async () => {
        const raid = { sourceDungeonId: 'tiny-woods', boss: 'Mew', dexNo: 151 };
        expect(service.startRaidRun({ weekKey: '2026-W38', raid } as never, 9)).toBe(true);
        expect(service.dungeon()?.index).toBe(1);
        expect(service.expLadderScale()).toBeUndefined();
        service.startRun(getDungeonById('apple-woods')!);
        await service.applyStoryDescent('act4.calyrex');
        expect(service.expLadderScale()).toBeUndefined();
    });

    it("routes the last regular floor's stairs to the boss floor", () => {
        service.startRun(getDungeonByIndex(1)!); // Tiny Woods: B1F–B3F, boss on B4F
        expect(service.stairsLeadToBoss(2)).toBe(false);
        expect(service.stairsLeadToBoss(3)).toBe(true);
        expect(service.onBossFloor()).toBe(false);
        service.enterBossFloor();
        expect(service.onBossFloor()).toBe(true);
    });

    it('says that a raid reached its boss, and nothing of an ordinary boss (doc 107 §2)', () => {
        const did = vi.fn();
        TestBed.resetTestingModule();
        TestBed.configureTestingModule({ providers: [{ provide: GUILD_NIGHT_REPORT, useValue: { did } }] });
        const run = TestBed.inject(DungeonRunService);
        run.startRun(getDungeonByIndex(1)!);
        run.enterBossFloor();
        run.startPitRun(7);
        run.enterBossFloor();
        expect(did).not.toHaveBeenCalled();
        run.startRaidRun({ weekKey: '2026-W38', raid: { sourceDungeonId: 'tiny-woods', boss: 'Mew', dexNo: 151 } } as never);
        expect(did).not.toHaveBeenCalled();
        run.enterBossFloor();
        expect(did).toHaveBeenCalledExactlyOnceWith('raid');
    });

    it('builds a weighted loader-ready pool from the generated spawn table', async () => {
        service.startRun(getDungeonByIndex(1)!);
        const pool = await service.buildEnemyPool();
        expect(pool.length).toBeGreaterThanOrEqual(8);
        for (const entry of pool) {
            expect(entry.id).toMatch(/^\d{4}$/);
            expect(entry.id).not.toBe('0000');
            expect(entry.weight).toBeGreaterThan(0);
        }
    });

    it('stands Brute Bonnet on the back half of its dungeon as the Substitute doll (doc 115 §4)', async () => {
        service.startRun(getDungeonByIndex(82)!);
        const on = async (floor: number) => (await service.buildEnemyPool(floor)).filter(entry => entry.name === 'Brute Bonnet');
        expect(await on(25)).toEqual([]);
        expect(await on(26)).toEqual([{ id: '0000', name: 'Brute Bonnet', weight: 4 }]);
    });

    it('fetches the on-demand spawn tables on every run kind, the tutorial included', async () => {
        const load = vi.fn(async () => ({ 'tiny-woods': [{ species: 'Pidgey', weight: 10 }] }));
        TestBed.resetTestingModule();
        TestBed.configureTestingModule({ providers: [{ provide: DungeonSpawnTablesService, useValue: { load } }] });
        const run = TestBed.inject(DungeonRunService);
        run.startTutorialRun(42);
        expect(await run.buildEnemyPool(1)).toEqual([]);
        expect(load).toHaveBeenCalledTimes(1);
        run.startRun(getDungeonByIndex(1)!); // Tiny Woods: the stand-in's table, not the generated one
        expect((await run.buildEnemyPool(1)).map(cfg => cfg.name)).toEqual(['Pidgey']);
        expect(load).toHaveBeenCalledTimes(2);
    });

    it('resets on endRun', () => {
        service.startRun(getDungeonByIndex(1)!);
        service.enterBossFloor();
        service.endRun();
        expect(service.isActive()).toBe(false);
        expect(service.onBossFloor()).toBe(false);
    });
});

describe('floor contents salt (owner 2026-12-06 for rescues, 2026-12-10 for every run)', () => {
    let service: DungeonRunService;
    const def = () => getDungeonById('tiny-woods')!;
    const floors = [1, 2, 3, 5];

    beforeEach(() => {
        TestBed.configureTestingModule({});
        service = TestBed.inject(DungeonRunService);
    });

    it('two runs on one shared seed keep every floor seed and roll their own contents seeds', () => {
        // An expedition code pins the seed through the same path e2e does.
        service.pinNextRunSeed(4242);
        service.startRun(def());
        const layout = floors.map(floor => service.floorSeed(floor));
        const first = floors.map(floor => service.floorContentsSeed(floor));
        expect(service.contentsSalt()).toBeGreaterThan(0);
        first.forEach((seed, i) => expect(seed).not.toBe(layout[i]));

        // The friend's run from the same code: same layout, other contents.
        service.startRun(def(), 4242);
        expect(floors.map(floor => service.floorSeed(floor))).toEqual(layout);
        expect(floors.map(floor => service.floorContentsSeed(floor))).not.toEqual(first);
    });

    it('nothing holding only the run seed can derive the contents: they follow the salt alone', () => {
        const salts = [0x1234, 0x7654321];
        let i = 0;
        const random = vi.spyOn(Math, 'random').mockImplementation(() => salts[i++ % salts.length] / 0x7fffffff);
        try {
            service.startRun(def(), 4242);
            const a = service.floorContentsSeed(1);
            const aRun = service.contentsRunSeed(1);
            service.startRun(def(), 4242);
            expect(service.floorContentsSeed(1)).not.toBe(a);
            expect(service.contentsRunSeed(1)).not.toBe(aRun);
            expect(service.contentsRunSeed(1)).not.toBe(service.runSeed());
        } finally {
            random.mockRestore();
        }
    });

    describe('a number that comes on the way (doc 28 §3.1.4)', () => {
        const lateNumber = { numberKey: '0b6f3c1e-7a51-4f0e-9d63-2f1a1d6c9e02', coatSalt: 1000, fromFloor: 3 }; // gitleaks:allow (a fixture run number, not a secret)
        /** A run that got no answer at its start, then its number. */
        const given = () => {
            service.startRun(def(), 4242);
            service.setCoatSalt(null, null, 'no-answer');
            const coats = [1, 2, 3, 4].map(floor => service.floorCoatSeed(floor));
            service.setLateNumber(lateNumber);
            return coats;
        };

        it('changes the coats of the floors from its first on, and nothing else', () => {
            const before = given();
            const items = [2, 3].map(floor => service.floorContentsSeed(floor));
            expect([1, 2].map(floor => service.floorCoatSeed(floor))).toEqual(before.slice(0, 2));
            expect([3, 4].map(floor => service.floorCoatSeed(floor))).not.toEqual(before.slice(2));
            expect(service.contentsRunSeed(2)).not.toBe(service.contentsRunSeed(3));
            expect(items).toEqual([2, 3].map(floor => service.floorContentsSeed(floor)));
            expect(service.numberAskDay()).toBeNull();
            // The first one it is given stands
            service.setLateNumber({ ...lateNumber, coatSalt: 5 });
            expect(service.coatSalt(3)).toBe(1000);
        });

        it('is parked beside the salt it had, and the resume rolls the same floors, before its first and after', () => {
            given();
            const salt = service.coatSalt(1)!;
            const coats = [2, 3].map(floor => service.floorCoatSeed(floor));
            const row = { ...service.coatRecord(2) };
            expect(row).toMatchObject({ coatSalt: salt, lateNumber });
            expect(row).not.toHaveProperty('numberKey');
            for (const floor of [2, 5]) {
                service.startRun(def(), 4242);
                service.setResume(parkedRunResume({ ...row, floorNumber: floor, runSeed: 4242, inventory: [] } as unknown as PmdRunState, floor));
                expect([2, 3].map(each => service.floorCoatSeed(each))).toEqual(coats);
                expect([2, 3].map(each => service.numberKey(each))).toEqual([null, lateNumber.numberKey]);
            }
        });

        it('a run parked with none keeps from when it may ask; a new run forgets both', () => {
            service.startRun(def(), 4242);
            service.setCoatSalt(null, null, 'no-answer');
            const day = service.numberAskDay();
            expect(day).toMatch(/^\d{4}-\d{2}-\d{2}$/);
            const row = service.coatRecord(2);
            expect(row).toMatchObject({ numberAskDay: day });
            service.startRun(def(), 7);
            expect(service.numberAskDay()).toBeNull();
            service.setResume(parkedRunResume({ ...row, floorNumber: 2, runSeed: 7, inventory: [] } as unknown as PmdRunState, 2));
            expect(service.numberAskDay()).toBe(day);
            given();
            service.endRun();
            expect(service.lateNumber()).toBeNull();
            // One parked before the field, or whose starter had no account, never asks
            service.startRun(def(), 7);
            service.setCoatSalt(null, null, 'signed-out');
            expect(service.coatRecord(2)).not.toHaveProperty('numberAskDay');
        });

        it('a rejoiner is told it on either side of its first floor, in words an older build rolls the same floor by', () => {
            given();
            const before = service.describeForParty(2)!;
            expect(before).toMatchObject({ lateNumber });
            for (const field of ['coatSalt', 'numberKey']) expect(before).not.toHaveProperty(field);
            expect(service.describeForParty(3)).toMatchObject({ coatSalt: 1000, numberKey: lateNumber.numberKey, lateNumber });
        });
    });

    it('every mode a player can share a seed of is salted: expedition, Pit, raid, story run', () => {
        service.startRun(def(), 7);
        expect(service.contentsSalt()).not.toBeNull();
        service.startPitRun(7);
        expect(service.contentsSalt()).not.toBeNull();
        expect(service.startStoryRun(RASCAL_CHASE_ID, 7)).toBe(true);
        expect(service.contentsSalt()).not.toBeNull();
    });

    it('the authored modes replay whole: the tutorial and a dojo bout carry no salt', () => {
        service.startTutorialRun(42);
        expect(service.contentsSalt()).toBeNull();
        for (const floor of [1, 2]) expect(service.floorContentsSeed(floor)).toBe(service.floorSeed(floor));
        expect(service.contentsRunSeed(1)).toBe(service.runSeed());
        expect(service.startDojoBout('marowak-first', 42)).toBe(true);
        expect(service.contentsSalt()).toBeNull();
        expect(service.floorContentsSeed(1)).toBe(service.floorSeed(1));
    });

    it('a rescue visit or a resume that asks again gets fresh contents on the same layout', () => {
        service.startRun(def(), 4242);
        const layout = floors.map(floor => service.floorSeed(floor));
        const before = floors.map(floor => service.floorContentsSeed(floor));
        service.rerollFloorContents();
        expect(floors.map(floor => service.floorSeed(floor))).toEqual(layout);
        expect(floors.map(floor => service.floorContentsSeed(floor))).not.toEqual(before);
    });

    it('a follower given the starter\'s salt rolls the same contents, and a rejoiner is told it', () => {
        service.startRun(def(), 4242);
        const salt = service.contentsSalt();
        expect(salt).not.toBeNull();
        expect(service.describeForParty(3)?.contentsSalt).toBe(salt);

        // A second client: its own injector, its own service, its own salt
        // until it takes the starter's.
        const follower = TestBed.runInInjectionContext(() => new DungeonRunService());
        follower.startRun(def(), 4242);
        follower.setContentsSalt(salt);
        for (const floor of [1, 3, 7]) expect(follower.floorContentsSeed(floor)).toBe(service.floorContentsSeed(floor));
        expect(follower.contentsRunSeed(1)).toBe(service.contentsRunSeed(1));
    });

    describe('a resume keeps the coats (owner 2026-12-19, epic #85)', () => {
        const parkedRow = (overrides: Partial<PmdRunState> = {}): PmdRunState => ({
            id: 'tiny-woods',
            dungeonId: 'tiny-woods',
            runSeed: 4242,
            floorNumber: 3,
            belly: 80,
            inventory: [],
            status: 'active',
            updatedAt: '2026-12-19T00:00:00.000Z',
            ...overrides,
        });

        it('a fresh run rolls its coats on its contents salt, and parks that salt', () => {
            service.startRun(def(), 4242);
            expect(service.coatSalt(1)).toBe(service.contentsSalt());
            for (const floor of floors) expect(service.floorCoatSeed(floor)).toBe(service.floorContentsSeed(floor));
            expect(service.coatRecord(3)).toEqual({ coatSalt: service.contentsSalt(), coatsTaken: [] });
            expect(service.describeForParty(3)?.coatSalt).toBeUndefined();
        });

        it('floor boosts are the run\'s: told to a rejoiner, gone at the next start (doc 88 §8, EX-6d)', () => {
            service.startRun(def(), 4242);
            expect(service.floorBoosts()).toEqual({});
            expect(service.describeForParty(2)).not.toHaveProperty('floorBoosts');
            service.setFloorBoosts({ kecleonShop: true });
            expect(service.describeForParty(2)?.floorBoosts).toEqual({ kecleonShop: true });
            service.startRun(def(), 4242);
            expect(service.floorBoosts()).toEqual({});
            service.setFloorBoosts({ hiddenStairs: true });
            service.endRun();
            expect(service.floorBoosts()).toEqual({});
        });

        it('the resume rolls the items again and the coats on the parked salt', () => {
            service.startRun(def(), 4242);
            const parkedSalt = service.coatSalt(1)!;
            const coats = floors.map(floor => service.floorCoatSeed(floor));
            const boss = service.contentsRunSeed(1);
            const items = floors.map(floor => service.floorContentsSeed(floor));
            service.noteCoatTaken(3, 5);
            const row = parkedRow({ ...service.coatRecord(3) });
            expect(row.coatsTaken).toEqual([5]);

            // The resume, as `launchFrozenRun` does it
            service.startRun(def(), 4242);
            service.rerollFloorContents();
            service.setResume(parkedRunResume(row, 3));
            expect(floors.map(floor => service.floorCoatSeed(floor))).toEqual(coats);
            expect(service.contentsRunSeed(1)).toBe(boss);
            expect(floors.map(floor => service.floorContentsSeed(floor))).not.toEqual(items);
            expect(service.coatSalt(1)).toBe(parkedSalt);
            expect(service.coatsTakenOn(3)).toEqual([5]);
            expect(service.coatsTakenOn(4)).toEqual([]);
            // The party is told both, so every member rolls the same coats
            const said = service.describeForParty(3)!;
            expect(said.coatSalt).toBe(parkedSalt);
            expect(said.contentsSalt).toBe(service.contentsSalt());
            // …and the next park writes the same coats back
            expect(service.coatRecord(3)).toEqual({ coatSalt: parkedSalt, coatsTaken: [5] });
        });

        describe('the run\'s number (doc 28 §3.1.4)', () => {
            const NUMBER = '0b6f3c1e-7a51-4f0e-9d63-2f1a1d6c9e02'; // gitleaks:allow (a fixture run number, not a secret)

            it('its coats roll from the number, and the party and the park hear of both', () => {
                service.startRun(def(), 4242);
                expect(service.numberKey(1)).toBeNull();
                expect(service.describeForParty(3)).not.toHaveProperty('numberKey');
                service.setCoatSalt(987654, NUMBER);
                expect(service.coatSalt(1)).toBe(987654);
                expect(service.contentsSalt()).not.toBe(987654);
                expect(service.describeForParty(3)).toMatchObject({ coatSalt: 987654, numberKey: NUMBER });
                expect(service.coatRecord(3)).toEqual({ coatSalt: 987654, numberKey: NUMBER, coatsTaken: [] });
            });

            it('a parked run resumes under it, park after park, and the next run has none', () => {
                service.startRun(def(), 4242);
                service.setCoatSalt(987654, NUMBER);
                const coats = floors.map(floor => service.floorCoatSeed(floor));
                let row = parkedRow({ ...service.coatRecord(3) });
                for (let park = 0; park < 2; park++) {
                    service.startRun(def(), 4242);
                    expect(service.numberKey(1)).toBeNull();
                    service.rerollFloorContents();
                    service.setResume(parkedRunResume(row, 3));
                    expect(service.numberKey(1)).toBe(NUMBER);
                    expect(floors.map(floor => service.floorCoatSeed(floor))).toEqual(coats);
                    row = parkedRow({ ...service.coatRecord(3) });
                }
                service.endRun();
                expect(service.numberKey(1)).toBeNull();
            });

            it('a Pit run keeps its number too', () => {
                service.startPitRun(77);
                service.setCoatSalt(5, NUMBER);
                const row = parkedRow({ id: 'the-pit', dungeonId: 'the-pit', runSeed: 77, floorNumber: 130, ...service.coatRecord(130) });
                service.startPitRun(77);
                service.setResume(parkedRunResume(row, 130));
                expect(service.numberKey(1)).toBe(NUMBER);
            });

            it('a run parked without one has none to its end', () => {
                service.startRun(def(), 4242);
                service.setResume(parkedRunResume(parkedRow({ coatSalt: 0x51a7 }), 3));
                expect(service.coatSalt(1)).toBe(0x51a7);
                expect(service.numberKey(1)).toBeNull();
            });
        });

        it('a row parked before the field resumes on the visit\'s own coats, as it always did', () => {
            service.startRun(def(), 4242);
            const before = service.floorCoatSeed(3);
            service.startRun(def(), 4242);
            service.rerollFloorContents();
            service.setResume(parkedRunResume(parkedRow(), 3));
            expect(service.coatSalt(1)).toBe(service.contentsSalt());
            expect(service.floorCoatSeed(3)).not.toBe(before);
            expect(service.coatsTakenOn(3)).toEqual([]);
        });

        it('a knocked-out shiny is the latest floor\'s alone, and a new run forgets it', () => {
            service.startRun(def(), 4242);
            service.noteCoatTaken(2, 4);
            service.noteCoatTaken(2, 1);
            service.noteCoatTaken(2, 4);
            expect(service.coatsTakenOn(2)).toEqual([1, 4]);
            service.noteCoatTaken(3, 0);
            expect(service.coatsTakenOn(2)).toEqual([]);
            expect(service.coatsTakenOn(3)).toEqual([0]);
            service.startRun(def(), 4242);
            expect(service.coatsTakenOn(3)).toEqual([]);
            service.noteCoatTaken(3, 0);
            service.endRun();
            expect(service.coatsTakenOn(3)).toEqual([]);
            expect(service.coatSalt(1)).toBeNull();
        });

        it('a boss already taken is parked and resumed, until the run is past its floor (owner 2026-12-23)', () => {
            service.startRun(def(), 4242);
            expect(service.bossTakenOn(3)).toBe(false);
            expect(service.coatRecord(3)).not.toHaveProperty('bossTakenFloor');
            service.noteBossTaken(3);
            expect(service.bossTakenOn(3)).toBe(true);
            const row = parkedRow({ ...service.coatRecord(3) });
            expect(row.bossTakenFloor).toBe(3);
            // The Pit goes on below its trial: the next floor's park drops it
            expect(service.coatRecord(4)).not.toHaveProperty('bossTakenFloor');

            service.startRun(def(), 4242);
            expect(service.bossTakenOn(3)).toBe(false);
            service.setResume(parkedRunResume(row, 3));
            expect(service.bossTakenOn(3)).toBe(true);
            // A resume that parks again before the boss keeps it
            expect(service.coatRecord(3).bossTakenFloor).toBe(3);
            service.noteBossTaken(3, false);
            expect(service.bossTakenOn(3)).toBe(false);

            service.noteBossTaken(3);
            service.endRun();
            expect(service.bossTakenOn(3)).toBe(false);
        });

        it('a run whose contents replay (no salt) still parks the boss it took', () => {
            service.startRun(def(), 4242);
            service.setContentsSalt(null);
            service.noteBossTaken(3);
            expect(service.coatRecord(3)).toEqual({ bossTakenFloor: 3 });
        });

        it('a follower takes the starter\'s coat salt, and an authored run parks none', () => {
            service.startRun(def(), 4242);
            service.setResume(parkedRunResume(parkedRow({ coatSalt: 0x51a7 }), 3));
            const follower = TestBed.runInInjectionContext(() => new DungeonRunService());
            follower.startRun(def(), 4242);
            follower.setContentsSalt(service.contentsSalt());
            follower.setCoatSalt(0x51a7);
            for (const floor of floors) expect(follower.floorCoatSeed(floor)).toBe(service.floorCoatSeed(floor));
            expect(follower.contentsRunSeed(1)).toBe(service.contentsRunSeed(1));
            service.startTutorialRun(42);
            expect(service.coatRecord(1)).toEqual({});
        });
    });

    it('a starter on an older build sends no salt, and its follower replays the seed as it does', () => {
        const follower = TestBed.runInInjectionContext(() => new DungeonRunService());
        follower.startRun(def(), 4242);
        follower.setContentsSalt(null);
        for (const floor of [1, 3]) expect(follower.floorContentsSeed(floor)).toBe(follower.floorSeed(floor));
        expect(follower.describeForParty(1)?.contentsSalt).toBeUndefined();
    });

    it('no run carries its salt over to the next, and a run end clears it', () => {
        service.startRun(def(), 4242);
        const first = service.contentsSalt();
        service.endRun();
        expect(service.contentsSalt()).toBeNull();
        service.startPitRun(7);
        expect(service.contentsSalt()).not.toBe(first);
    });
});

describe('how the team heals by itself (owner 2026-12-29)', () => {
    it('one rule: on an expedition, in the Pit and in a dojo bout', () => {
        TestBed.configureTestingModule({});
        const service = TestBed.inject(DungeonRunService);
        service.startRun(getDungeonByIndex(1)!);
        expect(service.naturalRegenRule()).toBe(NATURAL_REGEN);
        service.startPitRun(7);
        expect(service.naturalRegenRule()).toBe(NATURAL_REGEN);
        expect(service.startDojoBout('marowak-first', 42)).toBe(true);
        expect(service.naturalRegenRule()).toBe(NATURAL_REGEN);
    });
});

describe('pinned run seed (e2e determinism)', () => {
    let service: DungeonRunService;

    beforeEach(() => {
        TestBed.configureTestingModule({});
        service = TestBed.inject(DungeonRunService);
    });

    it('survives the run start the HUB makes, which carries no seed', () => {
        // The point of the hook: a probe pins, then the party panel's
        // "Enter!" calls startRun with nothing of its own (launchRun), and
        // the floor is still the one the probe asked for.
        service.pinNextRunSeed(20260905);
        const pinnedFloor1 = (() => {
            service.startRun(getDungeonByIndex(1)!);
            return service.floorSeed(1);
        })();
        expect(service.runSeed()).toBe(20260905);
        // The floors are the seed's floors, not merely the number's: this is
        // what the e2e's known-wet floor 1 hangs off.
        service.startRun(getDungeonByIndex(1)!, 20260905);
        expect(pinnedFloor1).toBe(service.floorSeed(1));
    });

    it('is one-shot: the run after it rolls fresh again', () => {
        service.pinNextRunSeed(20260905);
        service.startRun(getDungeonByIndex(1)!);
        service.endRun();
        service.startRun(getDungeonByIndex(1)!);
        expect(service.runSeed()).not.toBe(20260905);
    });

    it('never outranks a real seed — a rescue replay or a teammate wins', () => {
        // Same-floor MP and rescue replays hand startRun an explicit seed;
        // a stale pin must not quietly desync the party from the host.
        service.pinNextRunSeed(20260905);
        service.startRun(getDungeonByIndex(1)!, 4242);
        expect(service.runSeed()).toBe(4242);
        // …and it was consumed rather than left armed for the next run.
        service.endRun();
        service.startRun(getDungeonByIndex(1)!);
        expect(service.runSeed()).not.toBe(20260905);
    });
});

describe('the party-run latch (doc 51 §3 E)', () => {
    let service: DungeonRunService;
    const raid = { sourceDungeonId: 'tiny-woods', boss: 'Mew', dexNo: 151 };

    beforeEach(() => {
        TestBed.configureTestingModule({});
        service = TestBed.inject(DungeonRunService);
    });

    it('is off for a solo run', () => {
        service.startRun(getDungeonByIndex(1)!);
        expect(service.partyRun()).toBe(false);
    });

    it('latches at startRun and startRaidRun when a party with peers is present', () => {
        service.notePartyPresence(true);
        service.startRun(getDungeonByIndex(1)!);
        expect(service.partyRun()).toBe(true);
        service.endRun();
        expect(service.startRaidRun({ weekKey: '2026-W38', raid } as never, 9)).toBe(true);
        expect(service.partyRun()).toBe(true);
    });

    it('survives a later empty peer list — the link blip a floor build can land in', () => {
        service.notePartyPresence(true);
        service.startRun(getDungeonByIndex(1)!);
        service.notePartyPresence(false);
        expect(service.partyRun()).toBe(true);
    });

    it('latches when a party forms mid-run, and holds after it empties', () => {
        service.startRun(getDungeonByIndex(1)!);
        service.notePartyPresence(true);
        expect(service.partyRun()).toBe(true);
        service.notePartyPresence(false);
        expect(service.partyRun()).toBe(true);
    });

    it('resets on run end, and a solo run after it starts clear', () => {
        service.notePartyPresence(true);
        service.startRun(getDungeonByIndex(1)!);
        service.notePartyPresence(false);
        service.endRun();
        expect(service.partyRun()).toBe(false);
        service.startRun(getDungeonByIndex(1)!);
        expect(service.partyRun()).toBe(false);
    });

    it('is not set by presence heard in town, once that party has gone', () => {
        service.notePartyPresence(true);
        expect(service.partyRun()).toBe(false);
        service.notePartyPresence(false);
        service.startRun(getDungeonByIndex(1)!);
        expect(service.partyRun()).toBe(false);
    });

    it('hears the real party session: a staged peer latches it, leaving the party does not clear it', () => {
        TestBed.resetTestingModule();
        TestBed.configureTestingModule({
            providers: [
                { provide: JOIN_ROOM, useValue: vi.fn() as unknown as typeof joinRoom },
                {
                    provide: SaveService,
                    useValue: {
                        profileChanges: () => NEVER,
                        getProfile: async () => ({ teamName: 'Team', rankPoints: 0 }),
                        getLeader: async () => ({ species: 'Pikachu' }),
                    },
                },
            ],
        });
        const run = TestBed.inject(DungeonRunService);
        const session = TestBed.inject(PartySessionService);
        session.stagePeer({
            peerId: 'staged-Eevee', name: 'Eevee', species: 'Eevee', badge: '',
            location: 'dungeon', floor: 1, hp: 1, maxHp: 1, x: 0, y: 0, lastSeen: 0,
        });
        TestBed.tick();
        run.startRun(getDungeonByIndex(1)!);
        expect(run.partyRun()).toBe(true);

        session.leaveParty();
        TestBed.tick();
        expect(session.peers()).toEqual([]);
        expect(run.partyRun()).toBe(true);

        run.endRun();
        expect(run.partyRun()).toBe(false);
    });
});

describe('party follow sync (doc 10 §2)', () => {
    let service: DungeonRunService;

    beforeEach(() => {
        TestBed.configureTestingModule({});
        service = TestBed.inject(DungeonRunService);
    });

    it('join floor feeds peekResumeFloor and consumes once', () => {
        service.startRun(getDungeonByIndex(1)!, 123);
        service.setJoinFloor(4);
        expect(service.peekResumeFloor()).toBe(4);
        expect(service.consumeJoinFloor()).toBe(4);
        expect(service.consumeJoinFloor()).toBeNull();
        expect(service.peekResumeFloor()).toBe(1);
    });

    it('an armed resume outranks the join floor', () => {
        service.startRun(getDungeonByIndex(1)!, 123);
        service.setJoinFloor(4);
        service.setResume({ floor: 6, belly: 80, inventory: [] });
        expect(service.peekResumeFloor()).toBe(6);
    });

    it('shared missions consume once', () => {
        const missions = [{ id: 'm1', dungeonId: 'tiny-woods' }] as never[];
        service.setSharedMissions(missions);
        expect(service.consumeSharedMissions()).toEqual(missions);
        expect(service.consumeSharedMissions()).toBeNull();
    });

    it('retains the owner-aware mission plan in a late-join whereabouts answer', () => {
        service.startRun(getDungeonByIndex(1)!, 123);
        const plan = {
            dungeonId: 'tiny-woods',
            entries: [{ mission: { id: 'guest-job' } as never, ownerPeerIds: ['old-peer-id'] }],
        };
        service.setMissionPlan(plan);

        expect(service.describeForParty(3)).toMatchObject({
            floor: 3,
            missionPlan: plan,
        });
        expect(service.missionPlan()).toBe(plan);
    });

    it('joining in progress consumes once — it describes the arrival, not the run', () => {
        service.setJoiningInProgress();
        expect(service.consumeJoiningInProgress()).toBe(true);
        // Every floor after the first is entered WITH the party, so there is
        // nothing to cold-join into.
        expect(service.consumeJoiningInProgress()).toBe(false);
    });
});

/**
 * "Where are you?" (owner, 2026-09-21). A rejoining teammate gets the run
 * described back as a `RunStartPayload` because that is the shape
 * `followPartyRun` already obeys — a second wire shape for one fact is how
 * two copies drift apart.
 */
describe('describing a run for a rejoining teammate (doc 10 §2)', () => {
    let service: DungeonRunService;

    beforeEach(() => {
        TestBed.configureTestingModule({});
        service = TestBed.inject(DungeonRunService);
    });

    it('answers nothing at all when we are not in a run', () => {
        expect(service.describeForParty(0)).toBeNull();
    });

    it('carries the dungeon, the seed and the floor we are actually on', () => {
        service.startRun(getDungeonByIndex(1)!, 4242);
        expect(service.describeForParty(3)).toEqual({
            dungeonId: 'tiny-woods',
            runSeed: 4242,
            runId: service.runInstanceId(),
            contentsSalt: service.contentsSalt(),
            publicSeed: 4242,
            layoutSource: 'offline',
            floor: 3,
        });
    });

    it('omits floor 1, which is where a follower lands anyway', () => {
        service.startRun(getDungeonByIndex(1)!, 4242);
        expect(service.describeForParty(1)).toEqual({
            dungeonId: 'tiny-woods',
            runSeed: 4242,
            runId: service.runInstanceId(),
            contentsSalt: service.contentsSalt(),
            publicSeed: 4242,
            layoutSource: 'offline',
        });
    });

    it('names the pit and the raid by their own ids, not the skin they wear', () => {
        service.startPitRun(11);
        service.pitAdvanceTo(12);
        expect(service.describeForParty(12)).toEqual({
            dungeonId: 'the-pit',
            runSeed: 11,
            runId: service.runInstanceId(),
            contentsSalt: service.contentsSalt(),
            floor: 12,
        });
    });

    it('stamps the raid week, so a follower whose clock disagrees can sit out', () => {
        const raid = { sourceDungeonId: 'tiny-woods', boss: 'Mew', dexNo: 151 };
        expect(service.startRaidRun({ weekKey: '2026-W38', raid } as never, 9)).toBe(true);
        expect(service.describeForParty(2)).toMatchObject({
            dungeonId: 'weekly-raid',
            runSeed: 9,
            floor: 2,
            raidWeekKey: '2026-W38',
        });
    });

    it('never invites a stranger into a dojo bout or a spar', () => {
        // Both are authored, SEATED matches: a bout is a solo ladder fight
        // and a spar's seats were agreed in the lobby, so neither has a seat
        // for someone who just walked in.
        service.startSparring({ seed: 7, ruleset: { mode: '1v1' } as never, seats: ['aaa'] });
        expect(service.describeForParty(1)).toBeNull();
    });

    it('carries the host\'s first clear, so a rejoiner enters under the party\'s cap', () => {
        service.startRun(getDungeonByIndex(1)!, 4242);
        service.setHostFirstClear(true);
        expect(service.hostFirstClear()).toBe(true);
        expect(service.describeForParty(3)).toEqual({
            dungeonId: 'tiny-woods',
            runSeed: 4242,
            runId: service.runInstanceId(),
            contentsSalt: service.contentsSalt(),
            publicSeed: 4242,
            layoutSource: 'offline',
            floor: 3,
            hostFirstClear: true,
        });
    });

    it('a host who has cleared it says nothing, the same as an older host', () => {
        service.startRun(getDungeonByIndex(1)!, 4242);
        service.setHostFirstClear(false);
        expect(service.describeForParty(1)).toEqual({
            dungeonId: 'tiny-woods',
            runSeed: 4242,
            runId: service.runInstanceId(),
            contentsSalt: service.contentsSalt(),
            publicSeed: 4242,
            layoutSource: 'offline',
        });
    });

    it('describes only the run it was set for: every run start clears it', () => {
        service.startRun(getDungeonByIndex(1)!, 1);
        service.setHostFirstClear(true);
        service.startRun(getDungeonByIndex(2)!, 2);
        expect(service.hostFirstClear()).toBe(false);

        service.setHostFirstClear(true);
        service.endRun();
        expect(service.hostFirstClear()).toBe(false);
    });

    it('never reaches the pit, whose entry rule is its own', () => {
        service.startPitRun(11);
        service.setHostFirstClear(true);
        expect(service.hostFirstClear()).toBe(false);
        expect(service.describeForParty(1)).not.toHaveProperty('hostFirstClear');
    });
});

describe('the previous expedition\'s log (hub "Last Expedition")', () => {
    const run = { dungeonName: 'Tiny Woods', outcome: 'escape' as const, floor: 3 };
    const lines = (count: number): TurnMessage[] =>
        Array.from({ length: count }, (_, i) => ({
            key: 'dungeon.log.combat.fainted',
            params: { name: `Mon ${i}` },
            turn: i,
        }));

    let service: DungeonRunService;

    beforeEach(() => {
        TestBed.configureTestingModule({});
        service = TestBed.inject(DungeonRunService);
    });

    /** A fresh root injector — what a page reload gives the game. */
    function reload(): DungeonRunService {
        TestBed.resetTestingModule();
        TestBed.configureTestingModule({});
        return TestBed.inject(DungeonRunService);
    }

    it('keeps the newest lines within the line cap, and says it dropped some', () => {
        const log = captureLastRunLog(run, lines(LAST_RUN_LOG_LINES + 30));
        expect(log.lines).toHaveLength(LAST_RUN_LOG_LINES);
        expect(log.lines[0].turn).toBe(30);
        expect(log.lines.at(-1)!.turn).toBe(LAST_RUN_LOG_LINES + 29);
        expect(log.truncated).toBe(true);
        expect(captureLastRunLog(run, lines(4)).truncated).toBe(false);
    });

    it('bounds the stored size, however long the names in the params are', () => {
        // A line cap alone would not bound the bytes: params carry names.
        const long = lines(LAST_RUN_LOG_LINES).map(line => ({
            ...line,
            params: { name: 'x'.repeat(2_000) },
        }));
        const log = captureLastRunLog(run, long);
        const storage = new Map<string, string>();
        writeLastRunLog(
            {
                getItem: key => storage.get(key) ?? null,
                setItem: (key, value) => void storage.set(key, value),
                removeItem: key => void storage.delete(key),
            },
            log,
        );
        expect(storage.get(LAST_RUN_LOG_KEY)!.length).toBeLessThanOrEqual(LAST_RUN_LOG_MAX_CHARS);
        expect(log.truncated).toBe(true);
        // Trimmed from the OLD end: the run's last line always survives.
        expect(log.lines.at(-1)!.turn).toBe(LAST_RUN_LOG_LINES - 1);
    });

    it('copies the lines, so the live store array is never shared', () => {
        const source = lines(2);
        const log = captureLastRunLog(run, source);
        expect(log.lines).toEqual(source);
        expect(log.lines[0]).not.toBe(source[0]);
    });

    it('survives a reload as keys and params — nested translated params included', () => {
        const nested: TurnMessage = {
            key: 'dungeon.log.stat.rose',
            params: { name: 'Bulbasaur', stat: { key: 'dungeon.log.stat.name.atk' } },
            turn: 7,
        };
        service.recordLastRun(run, [nested]);
        expect(localStorage.getItem(LAST_RUN_LOG_KEY)).toContain('dungeon.log.stat.name.atk');
        const reloaded = reload();
        expect(reloaded.lastRunLog()).toEqual({ ...run, lines: [nested], truncated: false });
    });

    it('folds a foe’s repeated ticks before the line cap, and the count survives a reload (doc 69 §5.3)', () => {
        const tick = (turn: number): TurnMessage => ({
            key: 'dungeon.log.status.burn.hurt',
            params: { name: 'Zubat', amount: 3 },
            tickOf: '1/enemy-0',
            turn,
        });
        const first: TurnMessage = { key: 'dungeon.log.combat.critical', turn: 0 };
        const ticks = Array.from({ length: LAST_RUN_LOG_LINES + 5 }, (_, i) => tick(i + 1));
        service.recordLastRun(run, [first, ...ticks]);
        const kept = { ...run, lines: [first, { ...ticks[0], times: ticks.length }], truncated: false };
        expect(service.lastRunLog()).toEqual(kept);
        expect(reload().lastRunLog()).toEqual(kept);
    });

    it('holds ONE run: the next record overwrites the slot', () => {
        service.recordLastRun(run, lines(3));
        service.recordLastRun({ dungeonName: 'Mt. Steel', outcome: 'defeat', floor: 5 }, lines(1));
        expect(service.lastRunLog()).toMatchObject({ dungeonName: 'Mt. Steel', outcome: 'defeat' });
        expect(reload().lastRunLog()!.lines).toHaveLength(1);
    });

    it('is not cleared by starting or ending a run — only replaced', () => {
        service.recordLastRun(run, lines(3));
        service.startRun(getDungeonByIndex(1)!);
        service.endRun();
        expect(service.lastRunLog()!.lines).toHaveLength(3);
    });

    it('reads a damaged or foreign slot as no slot', () => {
        const valid = JSON.parse(
            JSON.stringify({ v: 1, ...run, lines: lines(1), truncated: false }),
        ) as Record<string, unknown>;
        const cases: unknown[] = [
            '{not json',
            { ...valid, v: 2 },
            { ...valid, outcome: 'won' },
            { ...valid, floor: -1 },
            { ...valid, lines: [{ key: 7, turn: 1 }] },
            { ...valid, lines: [{ key: 'k', turn: 1, params: { name: null } }] },
            { ...valid, lines: lines(LAST_RUN_LOG_LINES + 1) },
            {
                ...valid,
                lines: [{
                    key: 'dungeon.log.combat.fainted',
                    params: { name: 'x'.repeat(LAST_RUN_LOG_MAX_CHARS) },
                    turn: 1,
                }],
            },
        ];
        for (const stored of cases) {
            localStorage.setItem(
                LAST_RUN_LOG_KEY,
                typeof stored === 'string' ? stored : JSON.stringify(stored),
            );
            expect(reload().lastRunLog()).toBeNull();
        }
        localStorage.setItem(LAST_RUN_LOG_KEY, JSON.stringify(valid));
        expect(reload().lastRunLog()).not.toBeNull();
    });

    it('clears both the page and the device copy', () => {
        service.recordLastRun(run, lines(1));
        service.clearLastRunLog();
        expect(service.lastRunLog()).toBeNull();
        expect(localStorage.getItem(LAST_RUN_LOG_KEY)).toBeNull();
        expect(reload().lastRunLog()).toBeNull();
    });
});


describe('tutorial runs', () => {
    let service: DungeonRunService;
    const raid = { sourceDungeonId: 'tiny-woods', boss: 'Mew', dexNo: 151 };

    beforeEach(() => {
        TestBed.configureTestingModule({});
        service = TestBed.inject(DungeonRunService);
    });

    it('starts a separate authored run with two floors and no party rejoin or first-clear cap', async () => {
        service.startTutorialRun(42);
        expect(service.isActive()).toBe(true);
        expect(service.isTutorial()).toBe(true);
        expect(service.dungeon()?.id).toBe(TUTORIAL_DUNGEON_ID);
        expect(service.capRunKind()).toBe('tutorial');
        expect(firstClearLevelCap({ index: 104 }, {
            kind: service.capRunKind(), cleared: false, hostFirstClear: true,
        })).toBeNull();
        expect(service.totalFloors()).toBe(2);
        expect(service.describeForParty(1)).toBeNull();
        expect(service.describeForParty(2)).toBeNull();
        for (const floor of [1, 2, 3]) {
            expect(service.stairsLeadToBoss(floor)).toBe(false);
            expect(await service.buildEnemyPool(floor)).toEqual([]);
        }
        expect(await service.buildEnemyPool()).toEqual([]);
        expect(service.missionPlan()).toBeNull();
        expect(service.runSeed()).toBe(42);
    });

    it('starts a story run (the Back Lanes, doc 68 §2.4): its own pool, three floors, its crew', async () => {
        expect(service.startStoryRun(RASCAL_CHASE_ID, 7)).toBe(true);
        expect(service.isStoryRun()).toBe(true);
        expect(service.dungeon()?.id).toBe(RASCAL_CHASE_ID);
        expect(service.partyRun()).toBe(false);
        expect(service.capRunKind()).toBe('story');
        expect(service.totalFloors()).toBe(3);
        expect(service.storyRun()?.crew.map(member => member.species)).toEqual(['Sableye', 'Zangoose', 'Shuppet']);
        const pool = await service.buildEnemyPool(1);
        expect(pool.length).toBeGreaterThan(0);
        expect(service.stairsLeadToBoss(3)).toBe(true);
        // An unknown id starts nothing.
        expect(service.startStoryRun('no-such-run')).toBe(false);
        service.startRun(getDungeonByIndex(1)!);
        expect(service.isStoryRun()).toBe(false);
        expect(service.storyRun()).toBeUndefined();
    });

    describe('a story run in a party (doc 68 §3.2 item 5b)', () => {
        it('started with company it is a party run', () => {
            service.notePartyPresence(true);
            expect(service.startStoryRun(RASCAL_CHASE_ID, 7)).toBe(true);
            expect(service.partyRun()).toBe(true);
        });

        it('company that arrives during it latches the party run', () => {
            service.startStoryRun(RASCAL_CHASE_ID, 7);
            expect(service.partyRun()).toBe(false);
            service.notePartyPresence(true);
            expect(service.partyRun()).toBe(true);
            service.notePartyPresence(false);
            expect(service.partyRun()).toBe(true);
        });

        it('a rejoiner gets the story run from describeForParty', async () => {
            service.notePartyPresence(true);
            service.startStoryRun(RASCAL_CHASE_ID, 7);
            service.setRunInstanceId('chase-run');
            service.setContentsSalt(31);
            service.setMissionPlan({ dungeonId: RASCAL_CHASE_ID, entries: [] });
            await service.setPartyStory({ beat: 'act2.rascal-chase', starter: true, floors: [] });
            expect(service.describeForParty(2)).toEqual({
                dungeonId: RASCAL_CHASE_ID,
                runSeed: 7,
                runId: 'chase-run',
                contentsSalt: 31,
                missionPlan: { dungeonId: RASCAL_CHASE_ID, entries: [] },
                floor: 2,
                storyBeat: 'act2.rascal-chase',
                storyFloors: [],
            });
            // Everything else stays a story run's: no cap, no public seed.
            service.setHostFirstClear(true);
            expect(service.describeForParty(1)?.hostFirstClear).toBeUndefined();
            expect(service.describeForParty(1)?.publicSeed).toBeUndefined();
        });

        it('a run walked out of is not followed back into', () => {
            service.notePartyPresence(true);
            service.startStoryRun(RASCAL_CHASE_ID, 7);
            service.endRun();
            expect(service.leftThisSession(RASCAL_CHASE_ID, 7)).toBe(true);
        });
    });

    it('stays solo despite party presence before or during the tutorial', () => {
        service.notePartyPresence(true);
        service.startTutorialRun(42);
        expect(service.partyRun()).toBe(false);
        service.notePartyPresence(true);
        expect(service.partyRun()).toBe(false);
        service.notePartyPresence(false);
        expect(service.partyRun()).toBe(false);
        // Presence remains available to the next ordinary expedition.
        service.notePartyPresence(true);
        service.startRun(getDungeonByIndex(1)!);
        expect(service.partyRun()).toBe(true);
    });
    it('takes the next pinned seed, while explicit seeds win and consume the pin', () => {
        service.pinNextRunSeed(123);
        service.startTutorialRun();
        expect(service.runSeed()).toBe(123);
        service.pinNextRunSeed(456);
        service.startTutorialRun(789);
        expect(service.runSeed()).toBe(789);
        service.startTutorialRun();
        expect(service.runSeed()).not.toBe(456);
    });

    it('clears prior mode, boss, resume, join and mission state', () => {
        const starts = [
            () => service.startPitRun(),
            () => service.startRaidRun({ weekKey: '2026-W38', raid } as never),
            () => service.startDojoBout('marowak-first', undefined, true),
            () => service.startSparring({ seed: 7, ruleset: { mode: '1v1' } as never, seats: ['aaa'] }),
        ];
        for (const start of starts) {
            start();
            service.enterBossFloor();
            service.setResume({ floor: 4, belly: 80, inventory: [] });
            service.setJoinFloor(3);
            service.setJoiningInProgress();
            service.setMissionPlan({ dungeonId: 'tiny-woods', entries: [] });
            service.setSharedMissions([{ id: 'm1' } as never]);
            service.setHostFirstClear(true);
            service.startTutorialRun();
            expect(service.isPit()).toBe(false);
            expect(service.isRaid()).toBe(false);
            expect(service.isDojo()).toBe(false);
            expect(service.raidWeekKey()).toBeNull();
            expect(service.dojoBout()).toBeNull();
            expect(service.sparring()).toBeNull();
            expect(service.onBossFloor()).toBe(false);
            expect(service.peekResumeFloor()).toBe(1);
            expect(service.consumeJoinFloor()).toBeNull();
            expect(service.consumeJoiningInProgress()).toBe(false);
            expect(service.missionPlan()).toBeNull();
            expect(service.consumeSharedMissions()).toBeNull();
            expect(service.hostFirstClear()).toBe(false);
        }
    });

    it('clears tutorial state when ending or starting another run mode', () => {
        const starts = [
            () => service.endRun(),
            () => service.startRun(getDungeonByIndex(1)!),
            () => service.startPitRun(),
            () => service.startRaidRun({ weekKey: '2026-W38', raid } as never),
            () => service.startDojoBout('marowak-first'),
            () => service.startSparring({ seed: 7, ruleset: { mode: '1v1' } as never, seats: ['aaa'] }),
        ];
        for (const start of starts) {
            service.startTutorialRun();
            start();
            expect(service.isTutorial()).toBe(false);
        }
    });
});


describe('expedition vote identity', () => {
    it('changes for another run with the same seed and is carried to followers and rejoiners', () => {
        TestBed.configureTestingModule({});
        const starter = TestBed.inject(DungeonRunService);
        starter.startRun(getDungeonByIndex(1)!, 42);
        const first = starter.runInstanceId();
        expect(starter.describeForParty(1)?.runId).toBe(first);
        starter.startRun(getDungeonByIndex(1)!, 42);
        expect(starter.runInstanceId()).not.toBe(first);
        starter.setRunInstanceId(first);
        expect(starter.describeForParty(2)?.runId).toBe(first);
        TestBed.resetTestingModule();
    });
});

/**
 * The hub's "Last Expedition" page for a run before the guild induction
 * (player reports 2026-12-03/04: no dungeon log until after Tiny Woods). The
 * floor's log waited for chat; this copy never has: `endDungeon` records it
 * whatever the Charter says. Pinned with chat's row forgotten, for the two
 * runs every new player dies in first.
 */
describe('the last run log before chat unlocks', () => {
    let service: DungeonRunService;
    let store: InstanceType<typeof DungeonTurnStore>;

    beforeEach(() => {
        TestBed.configureTestingModule({
            providers: [{ provide: FeatureGateService, useValue: fakeFeatureGates([]) }],
        });
        service = TestBed.inject(DungeonRunService);
        store = TestBed.inject(DungeonTurnStore);
        service.clearLastRunLog();
    });

    afterEach(() => service.clearLastRunLog());

    function dieOnTheFloor(name: string): void {
        expect(TestBed.inject(FeatureGateService).remembered().chat).toBe(false);
        store.startDungeon(name);
        store.addMessage('dungeon.log.combat.fainted', { name: 'Pikachu' });
        store.setEndReason('defeat');
        store.endDungeon();
    }

    it('keeps a tutorial death', () => {
        service.startTutorialRun(42);
        dieOnTheFloor('Tutorial');
        expect(service.lastRunLog()).toMatchObject({ dungeonName: 'Tutorial', outcome: 'defeat' });
        expect(service.lastRunLog()!.lines.map(line => line.key)).toContain('dungeon.log.combat.fainted');
    });

    it('keeps a Tiny Woods death', () => {
        service.startRun(getDungeonById('tiny-woods')!);
        dieOnTheFloor('Tiny Woods');
        expect(service.lastRunLog()).toMatchObject({ dungeonName: 'Tiny Woods', outcome: 'defeat' });
        expect(service.lastRunLog()!.lines.map(line => line.key)).toContain('dungeon.log.combat.fainted');
    });
});

/**
 * A run's two seeds (doc 87 §9.2.1): `runSeed` stays the LAYOUT seed, and
 * the public seed and its source ride beside it.
 */
describe('the public seed beside the layout seed', () => {
    let service: DungeonRunService;
    const woods = () => getDungeonById('tiny-woods')!;

    beforeEach(() => {
        TestBed.configureTestingModule({});
        service = TestBed.inject(DungeonRunService);
    });

    it('builds a salted run from its layout seed and shares its public seed', () => {
        service.startRun(woods(), saltedSeeds(7, 4242));
        expect(service.runSeed()).toBe(4242);
        expect(service.publicSeed()).toBe(7);
        expect(service.layoutSource()).toBe('salted');
        expect(service.runSeeds()).toEqual(saltedSeeds(7, 4242));
        expect(service.seedRecord()).toEqual({ publicSeed: 7, layoutSource: 'salted' });
        // The floors are the layout seed's, exactly as an offline run on it.
        const floor = service.floorSeed(2);
        service.startRun(woods(), 4242);
        expect(service.floorSeed(2)).toBe(floor);
    });

    it('plays a bare seed (a follower, a board rescue, e2e) as offline', () => {
        service.startRun(woods(), 99);
        expect(service.runSeeds()).toEqual(offlineSeeds(99));
        service.pinNextRunSeed(5);
        expect(service.hasPinnedSeed()).toBe(true);
        service.startRun(woods());
        expect(service.hasPinnedSeed()).toBe(false);
        expect(service.runSeeds()).toEqual(offlineSeeds(5));
    });

    it('takes a pinned code’s resolved seeds whole', () => {
        service.pinNextRunSeed(saltedSeeds(11, 12));
        service.startRun(woods());
        expect(service.runSeeds()).toEqual(saltedSeeds(11, 12));
    });

    it('keeps every other run mode offline on its own seed', () => {
        service.startPitRun(21);
        expect(service.runSeeds()).toEqual(offlineSeeds(21));
        service.startTutorialRun(22);
        expect(service.runSeeds()).toEqual(offlineSeeds(22));
    });

    it('tells a rejoiner the public seed of an expedition only', () => {
        service.startRun(woods(), saltedSeeds(7, 4242));
        expect(service.describeForParty(1)).toMatchObject({ runSeed: 4242, publicSeed: 7, layoutSource: 'salted' });
        service.startPitRun(21);
        expect(service.describeForParty(1)).not.toHaveProperty('publicSeed');
    });
});
