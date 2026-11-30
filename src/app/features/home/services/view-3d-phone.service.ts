import { BreakpointObserver } from '@angular/cdk/layout';
import { Injectable, computed, inject } from '@angular/core';
import { toSignal } from '@angular/core/rxjs-interop';
import { map } from 'rxjs/operators';

import { TouchDeviceService } from '../../../core/services/touch-device/touch-device.service';
import { UI_PHONE_MAX_SHORT_SIDE_PX } from '../../../shared/config/ui-scale.config';

/**
 * A window as narrow as a phone held upright: the width below which the
 * docked decorate browser is a bottom sheet under the 3D room instead of a
 * column beside it (`Home3dOverlayComponent`). The same number as that
 * file's media query, which `view-3d-phone.spec.ts` holds equal.
 */
export const VIEW_3D_PHONE_MAX_WIDTH_PX = 600;
export const VIEW_3D_PHONE_WIDTH_QUERY = `(max-width: ${VIEW_3D_PHONE_MAX_WIDTH_PX}px)`;

/**
 * A phone held on its side (the landscape pass, owner 2026-11-30, an iPhone
 * 13 Pro: 844x390, and about 844x300 with Safari's tab bar): a screen as
 * short as a phone (`UI_PHONE_MAX_SHORT_SIDE_PX`) and wider than the bottom
 * sheet's width. There the docked decorate browser is a SIDE sheet, the
 * right 40% of the surface at its full height, with the bottom sheet's
 * finger-sized targets (`Home3dOverlayComponent`, `HomeEditorComponent`).
 * The same text as those files' media queries, which `view-3d-phone.spec.ts`
 * holds equal.
 */
export const VIEW_3D_PHONE_SIDE_SHARE = 0.4;
export const VIEW_3D_PHONE_SIDE_QUERY =
    `(orientation: landscape) and (max-height: ${UI_PHONE_MAX_SHORT_SIDE_PX}px) and (min-width: ${VIEW_3D_PHONE_MAX_WIDTH_PX + 1}px)`;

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

    /** A phone on its side (`VIEW_3D_PHONE_SIDE_QUERY`): the decorate browser is a side sheet. Live. */
    readonly sideSheet = toSignal(
        inject(BreakpointObserver).observe(VIEW_3D_PHONE_SIDE_QUERY).pipe(map(state => state.matches)),
        { initialValue: false },
    );
}
