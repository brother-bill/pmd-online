import { inject, type Provider } from '@angular/core';
import { dailyJobsFor } from '@singularity/pmd-contracts';
import { ServerClock } from '../app/core/services/clock/server-clock.service';
import { TownRecordsService } from '../app/core/services/town-ledger/town-records.service';
import type { PmdSeededRecord } from '../app/shared/lib/records/seeded-records';

/**
 * `TownRecordsService` with no save behind it, for the two dialogs that show
 * the day's jobs: the seeded runs' record as `seeded` answers it, and the
 * board of a team that had this reach all day. That the jobs posted stay is
 * `daily-board.spec.ts`'s, over the real service.
 */
export function fakeTownRecords(seeded: () => PmdSeededRecord = () => ({})): Provider {
    return {
        provide: TownRecordsService,
        useFactory: (): Pick<TownRecordsService, 'seeded' | 'postDailyJobs'> => {
            const clock = inject(ServerClock);
            return {
                seeded: async () => seeded(),
                postDailyJobs: async (reached, taken) => dailyJobsFor({ dateUtc: clock.gameDay(), reached, posted: taken }),
            };
        },
    };
}
