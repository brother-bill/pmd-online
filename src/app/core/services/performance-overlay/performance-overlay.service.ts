import { Injectable, signal } from '@angular/core';

/** `'1'` while the overlay is on; absent otherwise. */
const STORAGE_KEY = 'pmd:performance-overlay';

/**
 * Is the performance overlay on (owner 2026-12-21: "a debug menu for all
 * players... we should see the polygon count and fps")? Off until the player
 * turns it on: the shortcut (`INPUT_ACTIONS.PERFORMANCE_OVERLAY`) or
 * Settings → Video → Show performance.
 *
 * Per device and never synced, like the video settings (`pmd:graphics`): it
 * is about this machine, so it never enters the save.
 */
@Injectable({ providedIn: 'root' })
export class PerformanceOverlayService {
    private readonly _shown = signal(readStored());
    readonly shown = this._shown.asReadonly();

    setShown(shown: boolean): void {
        this._shown.set(shown);
        try {
            if (shown) localStorage.setItem(STORAGE_KEY, '1');
            else localStorage.removeItem(STORAGE_KEY);
        } catch {
            /* Storage full or blocked: the choice lasts for this session. */
        }
    }

    /** The other way round from now; what it is after. */
    toggle(): boolean {
        this.setShown(!this._shown());
        return this._shown();
    }
}

function readStored(): boolean {
    try {
        return localStorage.getItem(STORAGE_KEY) === '1';
    } catch {
        return false;
    }
}
