import { Injectable, signal } from '@angular/core';

/**
 * Whether the camp's 3D view draws Decorate and the song at home in its own
 * row (owner 2026-12-26: "Just move the decorate button to the top left"), so
 * the HUD dock does not draw them a second time (`HomeEntryComponent`).
 *
 * `Camp3dViewComponent` sets it, and sets it back to false on its way out. A
 * root service with no dependencies, so the dock's component reads it without
 * building the view's chunk.
 */
@Injectable({ providedIn: 'root' })
export class View3dHudPanelService {
    private readonly held = signal(false);
    /** The 3D view's row holds them now. */
    readonly holdsHud = this.held.asReadonly();

    hold(held: boolean): void {
        this.held.set(held);
    }
}
