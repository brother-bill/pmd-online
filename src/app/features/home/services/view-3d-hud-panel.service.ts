import { Injectable, signal } from '@angular/core';
import { Subject, type Observable } from 'rxjs';

/**
 * Whether the mounted walking 3D view's phone row draws the house's HUD
 * buttons itself (owner 2026-11-23 for the camp: on a phone they "should
 * also just be icon buttons in the same panel" as the camera's; 2026-11-30
 * for the house: Residents, Decorate and "2D view" consolidated with the
 * camera's buttons), so the HUD dock does not draw them a second time: the
 * walk hosts leave their "2D view" out, and the house editor its Decorate
 * and Residents.
 *
 * Only a WALKING view sets it (`Camp3dViewComponent`, `Home3dViewComponent`
 * in walk mode; the two are never up at once), and it sets it back to false
 * on its way out. A root service with no dependencies, so the house editor
 * reads it without building either view's chunk.
 */
@Injectable({ providedIn: 'root' })
export class View3dHudPanelService {
    private readonly held = signal(false);
    private readonly residents = new Subject<void>();
    /** A walking view's phone row holds the HUD's buttons now. */
    readonly holdsHud = this.held.asReadonly();
    /**
     * The row's Residents was pressed. The house editor owns that dialog
     * (`HomeEditorComponent.openResidents`), so the 3D chunk never imports it.
     */
    readonly residentsRequests: Observable<void> = this.residents.asObservable();

    /** The walking view took (true) or gave back (false) the HUD's buttons. */
    hold(held: boolean): void {
        this.held.set(held);
    }

    /** The row's Residents: the house editor opens the dialog, as the dock's button does. */
    requestResidents(): void {
        this.residents.next();
    }
}
