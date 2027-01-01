import { Injectable, computed, signal } from '@angular/core';

import { BALANCE } from '../../../shared/config/balance.config';

/**
 * The switch of the home's 3D camp view: `BALANCE.home3dEnabled`, or a page
 * the e2e suite has turned it on for (`__pmdTestApi.home3dOverlay.enable`).
 * Off, no 3D view of the camp exists anywhere.
 */
@Injectable({ providedIn: 'root' })
export class View3dSwitchService {
    private readonly forced = signal(false);
    readonly enabled = computed(() => BALANCE.home3dEnabled || this.forced());

    /** Test hook only (`__pmdTestApi`). Never set from game code. */
    setForced(on: boolean): void {
        this.forced.set(on);
    }
}
