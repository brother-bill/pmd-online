import { Injectable } from '@angular/core';

/**
 * "A `PUT /pmd/save` just landed" (`listen`), for what waits on the save being
 * on the server; and "the register's mirror may have moved" (`listenMirror`),
 * for the reader whose SERVER copy is derived from the synced roster — the
 * attestation's signed mirror (doc 62 §10.6 lane 3) — and so goes stale the
 * moment a push replaces it. A save PUT is both. A row push that changed a
 * sealed Pokémon is only the second (doc 96 §14): it stored no save.
 *
 * A listener rather than a direct call so `SyncService`, which half the app
 * injects, does not construct the Guild Register (and its network reads) in
 * every one of those places. Nothing listens until a listener is built.
 */
@Injectable({ providedIn: 'root' })
export class SavePushedEvents {
    private readonly listeners = new Set<() => void>();
    private readonly mirrorListeners = new Set<() => void>();

    /** Returns the unsubscribe. */
    listen(listener: () => void): () => void {
        this.listeners.add(listener);
        return () => { this.listeners.delete(listener); };
    }

    /** As `listen`, for the register's mirror: every landed PUT, and every row push of a sealed Pokémon. */
    listenMirror(listener: () => void): () => void {
        this.mirrorListeners.add(listener);
        return () => { this.mirrorListeners.delete(listener); };
    }

    /** A save PUT landed. */
    emit(): void {
        this.tell(this.listeners);
        this.emitMirror();
    }

    /** A row push changed a sealed Pokémon. */
    emitMirror(): void {
        this.tell(this.mirrorListeners);
    }

    private tell(listeners: ReadonlySet<() => void>): void {
        for (const listener of [...listeners]) {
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
