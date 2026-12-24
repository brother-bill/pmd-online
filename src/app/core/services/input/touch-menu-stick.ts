import type { Provider } from '@angular/core';
import { DEFAULT_LIB_GAMEPAD_CONFIG, LIB_GAMEPAD_CONFIG, type LibGamepadConfig } from '@singularity/ngx-ui';
import { virtualStickDeflected } from '../../../shared/lib/input/virtual-pad';

/**
 * One push of the on-screen stick is one step in every ngx-ui menu.
 *
 * The touch deck turns a push into a d-pad tap of its own
 * (`TouchControlsComponent.syncMenuDpad`: one step a push, on the touch
 * pace) and also hands ngx-ui the raw stick, which the move wheel and its
 * kind read. ngx-ui presses the raw stick as a d-pad too (`left-down`), so
 * `lib-game-menu` and `lib-game-action-bar`, which bind both, took two steps
 * a push. Their lists wrap: with two rows the cursor came straight back, so
 * the quiz's first screen could not be moved at all, and with four only every
 * other answer could be reached ("Bro el joystick no me quiere dejar bajar",
 * player report 2026-12-22). The menus that read the analog themselves were
 * put right one by one in #5850 (`virtualStickDeflected`); this is the same
 * rule for ngx-ui's own.
 *
 * So while the on-screen stick is off center no stick direction can press:
 * the threshold is out of reach. The service reads it on every stick
 * sample, and the deck writes `virtual-pad.ts` before it hands ngx-ui the
 * same sample. A real pad's stick keeps ngx-ui's threshold, and `analog()`
 * is untouched.
 */
export function provideTouchMenuStick(): Provider {
    const config: LibGamepadConfig = {
        ...DEFAULT_LIB_GAMEPAD_CONFIG,
        get stickPress() {
            return virtualStickDeflected() ? Infinity : DEFAULT_LIB_GAMEPAD_CONFIG.stickPress;
        },
    };
    return { provide: LIB_GAMEPAD_CONFIG, useValue: config };
}
