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
 * What a docked decorate sheet needs to be of any use (owner 2026-12-01, an
 * iPhone 13 Pro: "at a certain size (since we have minimum sizes for buttons
 * for accessibility purposes), we just need this dialog to appear full
 * screen instead"), in CSS px at the sheets' finger sizes: its header row of
 * 44 px buttons (Done in it), the room's line, the 44 px tabs, TWO 64 px
 * tiles with the page rail under them, and the live line, with the frame's
 * padding and gaps. Measured on 2026-12-01 in Chromium and WebKit: a 362 px
 * sheet (390x724 upright) shows two whole tiles, a 422 px one (390x844)
 * three.
 */
export const VIEW_3D_SHEET_NEED_PX = 362;

/**
 * Where the docked sheet is shorter than `VIEW_3D_SHEET_NEED_PX`, or a phone
 * is on its side, the open Bag is FULL SCREEN: the whole 3D surface inside
 * the safe area, with no gutters. A piece taken (or a lift, or anything else
 * that wants the room) folds it to its header row over the room, and it
 * comes back on the same tab and row once the hands are empty again
 * (`HomeEditorComponent`).
 *
 * - Upright, the sheet is half the height, so under 2 x 362 = 724 px:
 *   Safari's 390x664 on an iPhone 13 Pro with its bars showing, but not a
 *   page with no bars (390x844), which keeps the bottom half.
 * - On its side, 430 px tall or less: every phone (a Pro Max is 932x430 with
 *   its bars hidden). There the HEIGHT is the screen's either way, so a 40%
 *   side sheet held no more tiles than the whole width (two at 844x390, two
 *   44 px rows at 844x300); what full screen adds is the width: the tabs, the
 *   names and the set lines unclipped. The side sheet stays for the taller
 *   short screens, 431 to 500 px (a small tablet on its side, a foldable).
 *
 * The same text as the overlay's and the editor's media queries, which
 * `view-3d-phone.spec.ts` holds equal.
 */
export const VIEW_3D_SHEET_FULL_QUERY =
    `(max-width: ${VIEW_3D_PHONE_MAX_WIDTH_PX}px) and (max-height: ${2 * VIEW_3D_SHEET_NEED_PX - 1}px), ` +
    `(orientation: landscape) and (max-height: 430px) and (min-width: ${VIEW_3D_PHONE_MAX_WIDTH_PX + 1}px)`;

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

    /**
     * Either phone sheet (upright or on its side): the docked editor is a
     * sheet with finger-sized targets, and the 3D surface has no bar of its
     * own (owner 2026-12-01: "completely remove the header in 3d view"), so
     * Done is the sheet's, in its header row. Live.
     */
    readonly sheet = computed(() => this.narrow() || this.sideSheet());
}
