import { Injectable, signal } from '@angular/core';

/**
 * Whether the mounted 3D camp's compact touch panel draws Decorate and
 * "2D view" itself (owner 2026-11-23: on a phone they "should also just be
 * icon buttons in the same panel" as the camera's), so the HUD dock does not
 * draw them a second time: the camp's walk host leaves its "2D view" out, and
 * the house editor its Decorate.
 *
 * Only the walking camp view sets it (`Camp3dViewComponent`), and it sets it
 * back to false on its way out. A root service with no dependencies, so the
 * house editor reads it without building the camp's walk service.
 */
@Injectable({ providedIn: 'root' })
export class View3dHudPanelService {
    private readonly held = signal(false);
    /** The camp's touch panel holds Decorate and "2D view" now. */
    readonly holdsHud = this.held.asReadonly();

    /** The walking camp view took (true) or gave back (false) the two buttons. */
    hold(held: boolean): void {
        this.held.set(held);
    }
}
