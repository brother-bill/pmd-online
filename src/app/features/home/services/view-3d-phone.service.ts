import { BreakpointObserver } from '@angular/cdk/layout';
import { Injectable, computed, inject } from '@angular/core';
import { toSignal } from '@angular/core/rxjs-interop';
import { map } from 'rxjs/operators';

import { TouchDeviceService } from '../../../core/services/touch-device/touch-device.service';

/**
 * A window as narrow as a phone held upright: the width below which the
 * docked decorate browser is a bottom sheet under the 3D room instead of a
 * column beside it (`Home3dOverlayComponent`). The same number as that
 * file's media query, which `view-3d-phone.spec.ts` holds equal.
 */
export const VIEW_3D_PHONE_MAX_WIDTH_PX = 600;
export const VIEW_3D_PHONE_WIDTH_QUERY = `(max-width: ${VIEW_3D_PHONE_MAX_WIDTH_PX}px)`;

/**
 * Whether the 3D camp and house draw their PHONE HUD (owner 2026-11-30, an
 * iPhone 13 Pro held upright): their camera, Residents, Decorate and "2D
 * view" buttons as icons alone, in one row that scrolls sideways
 * (`View3dCameraToolsComponent.panel`), with no key hints. That is a touch
 * screen, phone or tablet (the camp's icon panel was already theirs since
 * 2026-11-23), or a window as narrow as a phone. A desktop window keeps the
 * strip with Recenter's words and the HUD dock's buttons.
 *
 * The dungeon has its own HUD and never reads this.
 */
@Injectable({ providedIn: 'root' })
export class View3dPhoneService {
    private readonly touch = inject(TouchDeviceService).isTouchDevice;
    private readonly narrow = toSignal(
        inject(BreakpointObserver).observe(VIEW_3D_PHONE_WIDTH_QUERY).pipe(map(state => state.matches)),
        { initialValue: false },
    );

    /** Live: a rotated phone, a resized window or a toggled emulation change it. */
    readonly isPhone = computed(() => this.touch() || this.narrow());
}
