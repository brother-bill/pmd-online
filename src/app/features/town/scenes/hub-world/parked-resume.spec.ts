import { TestBed } from '@angular/core/testing';
import { parkedRunResume } from '../../../dungeon/services/parked-resume';
import { resumeFrozenRaid } from './frozen-raid';
import { DungeonRunService } from '../../../dungeon/services/dungeon-run.service';
import { RAID_ID } from '../../../../shared/config/raid-config';
import { DUNGEON_REGISTRY } from '../../../../shared/config/dungeon-registry';
import type { PmdRunState } from '../../../../core/services/database/database.service';
import type { ResolvedRaidWeek } from '../../../dungeon/services/raid-schedule.service';

const parked = (overrides: Partial<PmdRunState> = {}): PmdRunState => ({
    id: 'tiny-woods',
    dungeonId: 'tiny-woods',
    runSeed: 99,
    floorNumber: 4,
    belly: 61,
    inventory: [{ itemKey: 'oran-berry', count: 1 }],
    party: [],
    turnCount: 140,
    turnsOnFloor: 22,
    shopHostile: false,
    shopTheftValue: 0,
    lootedTiles: ['3,4'],
    trapUses: { '5,5': 1 },
    maxBellyRaise: 10,
    money: 740,
    status: 'active',
    updatedAt: '2026-12-08T18:00:00.000Z',
    ...overrides,
});

/**
 * Discord #bugs, 2026-12-08: after a reload mid-run the Kecleon shop counted
 * none of the Poké picked up before it. The park saved the run money, and
 * only the party rejoin handed it back; every solo resume now goes through
 * one builder that carries it.
 */
describe('parkedRunResume', () => {
    it('carries the run-locked Poké back into the dungeon', () => {
        expect(parkedRunResume(parked(), 4).money).toBe(740);
    });

    it('carries every field the park wrote, on the floor it is given', () => {
        expect(parkedRunResume(parked(), 3)).toEqual({
            floor: 3,
            belly: 61,
            inventory: [{ itemKey: 'oran-berry', count: 1 }],
            party: [],
            turnCount: 140,
            turnsOnFloor: 22,
            shopHostile: false,
            shopTheftValue: 0,
            lootedTiles: ['3,4'],
            trapUses: { '5,5': 1 },
            maxBellyRaise: 10,
            money: 740,
        });
    });

    it('a resumed raid arms the run money too', async () => {
        TestBed.configureTestingModule({});
        const run = TestBed.inject(DungeonRunService);
        const week: ResolvedRaidWeek = {
            weekKey: '2026-W50',
            raid: { boss: 'Rayquaza', dexNo: 384, sourceDungeonId: DUNGEON_REGISTRY[0].id },
            source: 'local',
        };
        const outcome = await resumeFrozenRaid(
            run,
            week,
            parked({ id: RAID_ID, dungeonId: RAID_ID, raidWeekKey: '2026-W50', floorNumber: 7 }),
            () => Promise.resolve(),
        );
        expect(outcome).toBe('resumed');
        expect(run.consumeResume()?.money).toBe(740);
    });
});
