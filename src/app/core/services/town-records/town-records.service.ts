import { Injectable, inject } from '@angular/core';
import { DatabaseService, type PmdTownRecords } from '../database/database.service';
import {
    emptyFishingRecord,
    type PmdFishingRecord,
} from '../../../shared/lib/fishing/fishing-records';

const RECORDS_ID = 'main';

/**
 * Thin persistence wrapper around the pmdTownRecords collection (doc 19 §8).
 * All the fishing-record RULES are pure functions in fishing-records.ts;
 * this service only reads and upserts the single doc. Local-only — the
 * record is not part of the pmd-contracts sync blob (see database.schema).
 */
@Injectable({ providedIn: 'root' })
export class TownRecordsService {
    private readonly db = inject(DatabaseService);

    async getFishing(): Promise<PmdFishingRecord> {
        const collections = await this.db.collections();
        const doc = await collections.pmdTownRecords.findOne(RECORDS_ID).exec();
        return (doc ? (doc.toJSON() as PmdTownRecords).fishing : undefined) ?? emptyFishingRecord();
    }

    async saveFishing(fishing: PmdFishingRecord): Promise<void> {
        const collections = await this.db.collections();
        await collections.pmdTownRecords.upsert({
            id: RECORDS_ID,
            fishing,
            updatedAt: new Date().toISOString(),
        });
    }

    /** Read-modify-write with a pure updater from fishing-records.ts. */
    async updateFishing(
        update: (rec: PmdFishingRecord) => PmdFishingRecord,
    ): Promise<PmdFishingRecord> {
        const next = update(await this.getFishing());
        await this.saveFishing(next);
        return next;
    }
}
