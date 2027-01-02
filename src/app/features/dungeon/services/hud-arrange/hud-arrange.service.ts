import { Injectable, inject } from '@angular/core';
import { PhoneLayoutService } from '../phone-layout/phone-layout.service';

/**
 * Whether the dungeon HUD's arrange mode is up (doc 116 §7). The HUD draws it
 * (`HudArrangeModeComponent`) and shows the pieces it moves open while it is.
 * The Dev tools hub opens it, and the dungeon menu once players are offered it
 * (`BALANCE.hudPieces.offered`). The state is the phone layout's, which the log reads: the other way round is an import cycle.
 */
@Injectable({ providedIn: 'root' })
export class HudArrangeService {
    private readonly layout = inject(PhoneLayoutService);

    readonly on = this.layout.hudArranging;

    /** False off a floor, and during a scene. */
    open(): boolean {
        this.layout.askHudArranging(true);
        return this.on();
    }

    close(): void {
        this.layout.askHudArranging(false);
    }
}
