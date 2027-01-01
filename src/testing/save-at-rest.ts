import type { SaveService } from '../app/core/services/save/save.service';

/**
 * What `SyncService.buildSaveBlob` asks a stand-in `SaveService` beside its
 * lists, for a save with nothing on its way home and nothing owed. Spread it
 * into the stand-in.
 */
export const NOTHING_ON_THE_MOVE: Pick<SaveService, 'finishBagReturns' | 'nameRunsFromNow' | 'atRest' | 'owedForCopy'> = {
    finishBagReturns: () => Promise.resolve(false),
    nameRunsFromNow: () => Promise.resolve(),
    atRest: read => read(),
    owedForCopy: () => Promise.resolve({ counted: [], paid: [], ledger: [] }),
};
