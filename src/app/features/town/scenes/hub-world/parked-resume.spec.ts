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

    it('carries the story guest standing at the park, keeping absent and null apart (bug #7010)', () => {
        const guest = {
            id: 'story-guest-tyranitar',
            level: 34,
            hp: 71,
            maxHp: 112,
            moves: ['crunch', 'rock-slide'],
            pp: [12, 8],
            moveLinks: [false],
        };
        expect(parkedRunResume(parked({ storyGuest: guest }), 4).storyGuest).toEqual(guest);
        expect(parkedRunResume(parked({ storyGuest: null }), 4)).toHaveProperty('storyGuest', null);
        // A row parked before v19: the scene infers the guest, so no field at all.
        expect(parkedRunResume(parked(), 4)).not.toHaveProperty('storyGuest');
    });

    it('carries the floors\' coat salt and the shinies knocked out, and nothing for a row from before (owner 2026-12-19)', () => {
        const resume = parkedRunResume(parked({ coatSalt: 0x51a7, coatsTaken: [1, 5] }), 4);
        expect(resume.coatSalt).toBe(0x51a7);
        expect(resume.coatsTaken).toEqual([1, 5]);
        expect(parkedRunResume(parked({ coatSalt: 9, coatsTaken: [] }), 4)).not.toHaveProperty('coatsTaken');
        expect(parkedRunResume(parked(), 4)).not.toHaveProperty('coatSalt');
    });

    it('carries the run\'s number, and nothing for a run that has none (doc 28 §3.1.4)', () => {
        const numberKey = '0b6f3c1e-7a51-4f0e-9d63-2f1a1d6c9e02'; // gitleaks:allow (a fixture run number, not a secret)
        expect(parkedRunResume(parked({ coatSalt: 9, numberKey }), 4)).toMatchObject({ coatSalt: 9, numberKey });
        expect(parkedRunResume(parked({ coatSalt: 9 }), 4)).not.toHaveProperty('numberKey');
    });

    it('carries the boss already taken, and nothing for a row from before (owner 2026-12-23)', () => {
        expect(parkedRunResume(parked({ bossTakenFloor: 4 }), 4).bossTakenFloor).toBe(4);
        expect(parkedRunResume(parked(), 4)).not.toHaveProperty('bossTakenFloor');
    });

    it('carries the floors its shortcuts skipped, and nothing for a run that took none (doc 105 §8)', () => {
        const shortcuts = { skipped: 10, landing: 25 };
        expect(parkedRunResume(parked({ shortcuts }), 27).shortcuts).toEqual(shortcuts);
        expect(parkedRunResume(parked(), 4)).not.toHaveProperty('shortcuts');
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
