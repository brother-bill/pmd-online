import { TestBed } from '@angular/core/testing';
import { describe, expect, it } from 'vitest';

import { SaveService } from './save.service';
import { DatabaseService, type PmdTownRecords } from '../database/database.service';
import { fakeDatabaseService } from '../database/database.testing';

const BOSS = { dungeonId: 'mt-thunder', runSeed: 7919, coatSalt: 4242, floor: 10 };

/** The boss mark on the save (`boss-taken.ts`): on the synced town records, not on the parked run. */
describe('SaveService.noteBossTaken', () => {
    it('is remembered when the parked run is given up, and taken back when asked', async () => {
        const fake = fakeDatabaseService({
            townRecords: [{ id: 'main', tickets: { dojo: 2 } }],
            runStates: [{ id: 'mt-thunder', dungeonId: 'mt-thunder' }],
        });
        TestBed.configureTestingModule({ providers: [{ provide: DatabaseService, useValue: fake.service }] });
        const save = TestBed.inject(SaveService);
        expect(await save.wasBossTaken(BOSS)).toBe(false);

        await Promise.all([save.noteBossTaken(BOSS, true), save.noteBossTaken({ ...BOSS, floor: 5 }, true)]);
        await fake.service.clearRunState('mt-thunder');
        expect(await save.wasBossTaken(BOSS)).toBe(true);
        expect(await save.wasBossTaken({ ...BOSS, floor: 5 })).toBe(true);

        await save.noteBossTaken(BOSS, false);
        expect(await save.wasBossTaken(BOSS)).toBe(false);
        const stored = fake.collections.pmdTownRecords.rows[0] as unknown as PmdTownRecords;
        expect(stored.bossesTaken?.marks).toHaveLength(1);
        expect(stored.tickets).toEqual({ dojo: 2 });
    });
});
