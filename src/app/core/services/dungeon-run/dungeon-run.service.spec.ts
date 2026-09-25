import { TestBed } from '@angular/core/testing';
import { DungeonRunService } from './dungeon-run.service';
import { getDungeonByIndex } from '../../../shared/config/dungeon-registry';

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
        expect(service.enemyLevelFor(1)).toBe(3);
        expect(service.enemyLevelFor(5)).toBe(7);
        expect(service.bossLevel()).toBe(8);
    });

    it('routes floor 5 stairs to the boss floor', () => {
        service.startRun(getDungeonByIndex(1)!);
        expect(service.stairsLeadToBoss(4)).toBe(false);
        expect(service.stairsLeadToBoss(5)).toBe(true);
        expect(service.onBossFloor()).toBe(false);
        service.enterBossFloor();
        expect(service.onBossFloor()).toBe(true);
    });

    it('builds a weighted loader-ready pool from the generated spawn table', () => {
        service.startRun(getDungeonByIndex(1)!);
        const pool = service.buildEnemyPool();
        expect(pool.length).toBeGreaterThanOrEqual(8);
        for (const entry of pool) {
            expect(entry.id).toMatch(/^\d{4}$/);
            expect(entry.id).not.toBe('0000');
            expect(entry.weight).toBeGreaterThan(0);
        }
    });

    it('resets on endRun', () => {
        service.startRun(getDungeonByIndex(1)!);
        service.enterBossFloor();
        service.endRun();
        expect(service.isActive()).toBe(false);
        expect(service.onBossFloor()).toBe(false);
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
            floor: 3,
        });
    });

    it('omits floor 1, which is where a follower lands anyway', () => {
        service.startRun(getDungeonByIndex(1)!, 4242);
        expect(service.describeForParty(1)).toEqual({ dungeonId: 'tiny-woods', runSeed: 4242 });
    });

    it('names the pit and the raid by their own ids, not the skin they wear', () => {
        service.startPitRun(11);
        service.pitAdvanceTo(12);
        expect(service.describeForParty(12)).toEqual({
            dungeonId: 'the-pit',
            runSeed: 11,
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
});
