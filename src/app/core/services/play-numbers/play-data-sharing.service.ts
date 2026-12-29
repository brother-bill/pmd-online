import { DOCUMENT } from '@angular/common';
import { DestroyRef, Injectable, inject, signal } from '@angular/core';
import { clearPlayNumbers } from './play-numbers-state';

/** Settings → Account, "Share play data": `on` or `off`, absent until the player chooses. */
export const SHARE_PLAY_DATA_KEY = 'pmd.playNumbers.share';

function storedChoice(): boolean | null {
    try {
        const stored = localStorage.getItem(SHARE_PLAY_DATA_KEY);
        return stored === 'on' ? true : stored === 'off' ? false : null;
    } catch {
        return null;
    }
}

/**
 * Whether this device sends player numbers (`PlayNumbersService`). On until
 * the player turns it off, except where the browser asks sites not to track
 * (Global Privacy Control), which starts it off. Per device, never in the
 * save.
 *
 * Off means off: nothing is noted or sent, and what was waiting is deleted
 * at once, in every open tab.
 */
@Injectable({ providedIn: 'root' })
export class PlayDataSharingService {
    private readonly view = inject(DOCUMENT).defaultView;
    private readonly choice = signal(storedChoice() ?? !this.asksNotToBeTracked());
    readonly sharing = this.choice.asReadonly();

    constructor() {
        // Another tab's switch is this one's too. A null key is a cleared storage.
        const onStorage = (event: StorageEvent) => {
            if (event.key === SHARE_PLAY_DATA_KEY || event.key === null) {
                this.choice.set(storedChoice() ?? !this.asksNotToBeTracked());
            }
        };
        this.view?.addEventListener('storage', onStorage);
        inject(DestroyRef).onDestroy(() => this.view?.removeEventListener('storage', onStorage));
    }

    setSharing(on: boolean): void {
        this.choice.set(on);
        try {
            localStorage.setItem(SHARE_PLAY_DATA_KEY, on ? 'on' : 'off');
        } catch {
            /* storage refused: the choice lasts this page */
        }
        if (!on) clearPlayNumbers();
    }

    private asksNotToBeTracked(): boolean {
        const navigator = this.view?.navigator as (Navigator & { globalPrivacyControl?: boolean }) | undefined;
        return navigator?.globalPrivacyControl === true;
    }
}
