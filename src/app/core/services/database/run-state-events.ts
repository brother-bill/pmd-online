import { Injectable } from '@angular/core';

/**
 * "The parked run of this activity was just written or removed"
 * (`DatabaseService.saveRunState`, `clearRunState`), with its activity id.
 *
 * For `SyncService`'s record of the server's copy of a Rest and leave
 * (#6247, `suspended-run-ledger.ts`): once the row the server holds a copy of
 * is rewritten (the run resumed, frozen or rested again) or removed (it
 * ended, or the board returned its bag), that copy describes a run that no
 * longer exists, and must neither be uploaded nor rebuilt on the next load.
 * A wipe of the whole save (a restore, the recovery screen) is NOT one of
 * these: the run did not end, and the server's copy is how it comes back.
 *
 * A listener rather than a call from the database into the sync service,
 * which depends on the database and not the other way round.
 */
@Injectable({ providedIn: 'root' })
export class RunStateEvents {
    private readonly listeners = new Set<(dungeonId: string) => void>();

    /** Returns the unsubscribe. */
    listen(listener: (dungeonId: string) => void): () => void {
        this.listeners.add(listener);
        return () => {
            this.listeners.delete(listener);
        };
    }

    emit(dungeonId: string): void {
        for (const listener of [...this.listeners]) {
            // A listener failing must not fail the write that already landed.
            try {
                listener(dungeonId);
            } catch (error) {
                console.error('[RunStateEvents] listener threw', error);
            }
        }
    }
}
