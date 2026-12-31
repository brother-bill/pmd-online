import { Injectable } from '@angular/core';

/**
 * "A door just opened in this save": a dungeon or a region was added to the
 * progress doc (`DatabaseService.saveUnlocks`, called only when one was).
 *
 * For `SyncService`, which owes the server a save from then on. A dungeon can
 * open with no run behind it: a story beat marked in town, then any dialog
 * that reads `ProgressionService.refresh()`. No code on that path asked for a
 * checkpoint, so the cloud save kept the old `highestUnlockedIndex` until
 * something unrelated pushed, and api-time refused every SOS in the new
 * dungeon meanwhile (production, 2026-12-31).
 *
 * A listener rather than a call: the database does not depend on the sync
 * service, and nothing that decides a gate may name it (`offline-gates.spec.ts`).
 * A restore does not come through here: it replaces the doc whole.
 */
@Injectable({ providedIn: 'root' })
export class UnlockEvents {
    private readonly listeners = new Set<() => void>();

    /** Returns the unsubscribe. */
    listen(listener: () => void): () => void {
        this.listeners.add(listener);
        return () => {
            this.listeners.delete(listener);
        };
    }

    emit(): void {
        for (const listener of [...this.listeners]) {
            // A listener failing must not fail the write that already landed.
            try {
                listener();
            } catch (error) {
                console.error('[UnlockEvents] listener threw', error);
            }
        }
    }
}
