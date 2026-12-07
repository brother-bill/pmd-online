import { TestBed } from '@angular/core/testing';
import { parkedRaidBoss, resumeFrozenRaid } from './frozen-raid';
import { DungeonRunService } from '../../../dungeon/services/dungeon-run.service';
import { RAID_FLOORS, RAID_ID, raidForWeekKey } from '../../../../shared/config/raid-config';
import { DUNGEON_REGISTRY } from '../../../../shared/config/dungeon-registry';
import type { PmdRunState } from '../../../../core/services/database/database.service';
import type { ResolvedRaidWeek } from '../../../dungeon/services/raid-schedule.service';

const weekOf = (weekKey: string, sourceDungeonId = DUNGEON_REGISTRY[0].id): ResolvedRaidWeek => ({
    weekKey,
    raid: { boss: 'Rayquaza', dexNo: 384, sourceDungeonId },
    source: 'local',
});

const parkedRaid = (overrides: Partial<PmdRunState> = {}): PmdRunState => ({
    id: RAID_ID,
    dungeonId: RAID_ID,
    runSeed: 1234,
    floorNumber: 7,
    belly: 80,
    inventory: [{ itemKey: 'oran-berry', count: 2 }],
    status: 'active',
    updatedAt: '2026-01-01T00:00:00.000Z',
    raidWeekKey: '2026-W01',
    ...overrides,
});

describe('resumeFrozenRaid', () => {
    let run: DungeonRunService;
    /** Each park the week gate retired, whole: the hub banks its bag from it. */
    let retired: PmdRunState[];
    const retireStale = (state: PmdRunState) => {
        retired.push(state);
        return Promise.resolve();
    };
    const cleared = () => retired.map(state => state.dungeonId);

    beforeEach(() => {
        TestBed.configureTestingModule({});
        run = TestBed.inject(DungeonRunService);
        retired = [];
    });

    it('declines a raid parked in a previous week WITHOUT starting a run', async () => {
        const outcome = await resumeFrozenRaid(
            run,
            weekOf('2026-W02'),
            parkedRaid({ raidWeekKey: '2026-W01' }),
            retireStale,
        );
        expect(outcome).toBe('stale-week');
        // The whole bug: the decline must leave DungeonRunService untouched
        expect(run.isActive()).toBe(false);
        expect(run.isRaid()).toBe(false);
        expect(run.raidWeekKey()).toBeNull();
        // ...and the stale park is retired, so it can't re-offer next hub
        // entry — handed over WHOLE, bag included, so the hub can bank it
        // (a bare clear lost the bag, dec7 2026-12-06)
        expect(cleared()).toEqual([RAID_ID]);
        expect(retired[0].inventory).toEqual([{ itemKey: 'oran-berry', count: 2 }]);
    });

    it('resumes a same-week park with the quicksave payload armed', async () => {
        const outcome = await resumeFrozenRaid(
            run,
            weekOf('2026-W01'),
            parkedRaid({ raidWeekKey: '2026-W01', floorNumber: 7 }),
            retireStale,
        );
        expect(outcome).toBe('resumed');
        expect(run.isActive()).toBe(true);
        expect(run.isRaid()).toBe(true);
        expect(run.raidWeekKey()).toBe('2026-W01');
        expect(run.runSeed()).toBe(1234);
        expect(run.peekResumeFloor()).toBe(7);
        expect(cleared()).toEqual([]);
    });

    it('clamps the resume floor to the raid depth', async () => {
        await resumeFrozenRaid(
            run,
            weekOf('2026-W01'),
            parkedRaid({ raidWeekKey: '2026-W01', floorNumber: RAID_FLOORS + 5 }),
            retireStale,
        );
        expect(run.peekResumeFloor()).toBe(RAID_FLOORS);
    });

    it('resumes a legacy park with no recorded week (pre-v5 save)', async () => {
        const outcome = await resumeFrozenRaid(
            run,
            weekOf('2026-W02'),
            parkedRaid({ raidWeekKey: undefined }),
            retireStale,
        );
        expect(outcome).toBe('resumed');
        expect(run.isRaid()).toBe(true);
    });

    it("reports 'unavailable' (and stays inactive) when the week's source dungeon is unknown", async () => {
        const outcome = await resumeFrozenRaid(
            run,
            weekOf('2026-W01', 'no-such-dungeon'),
            parkedRaid({ raidWeekKey: '2026-W01' }),
            retireStale,
        );
        expect(outcome).toBe('unavailable');
        expect(run.isActive()).toBe(false);
        expect(run.isRaid()).toBe(false);
    });
});

describe('parkedRaidBoss (the raid row on the expedition board)', () => {
    it("names this week's park, and a park with no week key, for the live week's boss", () => {
        const week = weekOf('2026-W01');
        expect(parkedRaidBoss({ raidWeekKey: '2026-W01' }, week)).toBe('Rayquaza');
        expect(parkedRaidBoss({}, week)).toBe('Rayquaza');
    });

    it("names a past week's park for that week's boss, not this one's", () => {
        expect(parkedRaidBoss({ raidWeekKey: '2026-W01' }, weekOf('2026-W02'))).toBe(raidForWeekKey('2026-W01')!.boss);
    });
});
