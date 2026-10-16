import { Injectable } from '@angular/core';

/**
 * "A `PUT /pmd/save` just landed." For readers whose SERVER copy is derived
 * from the synced save — the attestation's signed mirror (doc 62 §10.6 lane
 * 3) — and so goes stale the moment a push replaces it.
 *
 * A listener rather than a direct call so `SyncService`, which half the app
 * injects, does not construct the Guild Register (and its network reads) in
 * every one of those places. Nothing listens until a listener is built.
 */
@Injectable({ providedIn: 'root' })
export class SavePushedEvents {
    private readonly listeners = new Set<() => void>();

    /** Returns the unsubscribe. */
    listen(listener: () => void): () => void {
        this.listeners.add(listener);
        return () => { this.listeners.delete(listener); };
    }

    emit(): void {
        for (const listener of [...this.listeners]) {
            // One listener failing must not cost another its notice, nor
            // turn a landed save into a reported failure.
            try {
                listener();
            } catch (error) {
                console.error('[Sync] save-pushed listener threw', error);
            }
        }
    }
}
