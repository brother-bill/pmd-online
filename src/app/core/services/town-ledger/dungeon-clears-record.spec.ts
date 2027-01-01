import { TestBed } from '@angular/core/testing';
import { describe, expect, it } from 'vitest';

import { TownRecordsService } from './town-records.service';
import { DatabaseService } from '../database/database.service';
import { fakeDatabaseService } from '../database/database.testing';

const CLEAR = { dungeonId: 'dusk-forest', runSeed: 7920, coatSalt: 4242 };

/** The count of clears on the save (`dungeon-clears.ts`): on the synced town records. */
describe('TownRecordsService.recordDungeonClear', () => {
    it('adds one for each run, and leaves the other town records alone', async () => {
        const fake = fakeDatabaseService({ townRecords: [{ id: 'main', tickets: { dojo: 2 } }] });
        TestBed.configureTestingModule({ providers: [{ provide: DatabaseService, useValue: fake.service }] });
        const records = TestBed.inject(TownRecordsService);
        expect(await records.dungeonClears('dusk-forest')).toBe(0);

        await Promise.all([
            records.recordDungeonClear(CLEAR, true),
            records.recordDungeonClear({ ...CLEAR, runSeed: 1 }, true),
            records.recordDungeonClear({ ...CLEAR, runSeed: 1 }, true),
        ]);
        expect(await records.dungeonClears('dusk-forest'), 'once before the count, then two runs').toBe(3);
        expect(await records.dungeonClears('tiny-woods')).toBe(0);
        expect(fake.collections.pmdTownRecords.rows[0]).toMatchObject({ tickets: { dojo: 2 } });
    });
});
