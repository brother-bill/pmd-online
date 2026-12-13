import { Injectable } from '@angular/core';
import { Subject, type Observable } from 'rxjs';

/**
 * A parked run's row was cleared by its activity (`DatabaseService.clearRunState(id)`):
 * the run ended (cleared, failed or walked out of), was abandoned from the
 * expedition board, or was retired as unresumable. `SyncService` hears it to
 * forget the copy of that run api-time keeps (#6247, `DELETE
 * /pmd/save/suspended-run`), so another device cannot offer a run that is
 * over.
 *
 * Only a clear that names its activity is announced. A restore's wipe of
 * every row (`importBlob`) is not a run ending: the rows it drops belong to
 * the save being replaced.
 */
@Injectable({ providedIn: 'root' })
export class RunStateCleared {
    private readonly cleared = new Subject<string>();
    /** The activity id (`PmdRunState.dungeonId`) of each run cleared. */
    readonly cleared$: Observable<string> = this.cleared.asObservable();

    emit(dungeonId: string): void {
        this.cleared.next(dungeonId);
    }
}
