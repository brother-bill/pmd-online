import { Injectable, signal } from '@angular/core';

/**
 * Hub Tab-menu state bridge (doc 08): the Angular overlay owns the menu;
 * the Phaser hub scene reads `open` to gate walking/interaction input and
 * registers the hooks so menu picks act inside the scene.
 */
@Injectable({ providedIn: 'root' })
export class HubMenuService {
    private readonly _open = signal(false);
    readonly open = this._open.asReadonly();

    setOpen(open: boolean): void {
        this._open.set(open);
    }

    /** Scene gate: cutscenes/busy dialogs veto opening the menu. */
    canOpen?: () => boolean;
    /** Scene hook: flourish the leader's move animation (replicated to the party). */
    onUseMove?: (moveName: string) => void;
}
