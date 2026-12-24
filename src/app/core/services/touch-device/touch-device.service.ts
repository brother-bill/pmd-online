import { inject, Injectable } from '@angular/core';
import { toSignal } from '@angular/core/rxjs-interop';
import { BreakpointObserver } from '@angular/cdk/layout';
import { map } from 'rxjs/operators';

import { UI_PHONE_MAX_SHORT_SIDE_PX } from '../../../shared/config/ui-scale.config';

/**
 * "Primary pointer is a touchscreen and can't hover" — true on phones and
 * tablets, false on desktops INCLUDING touch-screen laptops (their primary
 * pointer is a fine mouse/trackpad). Chrome DevTools device emulation
 * flips it, so the touch UI is testable on desktop.
 *
 * Keep in sync with the same query in phaser-game.component.scss and
 * touch-controls.component.ts styles.
 */
export const TOUCH_DEVICE_QUERY = '(hover: none) and (pointer: coarse)';

/**
 * A touch device held upright: the layout where the canvas is a 16:9 strip
 * pinned to the top and the control deck fills the band under it
 * (phaser-game.component.scss). The same query as that file's portrait
 * block, so a surface that docks into the band agrees with the layout about
 * when there is one.
 */
export const TOUCH_PORTRAIT_QUERY = `${TOUCH_DEVICE_QUERY} and (orientation: portrait)`;

/**
 * A phone held on its side: the deck floats over the game, and the screen is
 * short enough that its buttons land on whatever panel is up. A tablet on
 * its side is taller and is not one. The deck's own `max-height` block for
 * this shape (touch-controls.component.ts) uses the same height.
 */
export const TOUCH_PHONE_SIDEWAYS_QUERY =
    `${TOUCH_DEVICE_QUERY} and (orientation: landscape) and (max-height: ${UI_PHONE_MAX_SHORT_SIDE_PX}px)`;

@Injectable({ providedIn: 'root' })
export class TouchDeviceService {
    private readonly breakpoints = inject(BreakpointObserver);

    /** Live signal — reacts if the environment changes (e.g. emulation toggled). */
    readonly isTouchDevice = toSignal(
        this.breakpoints.observe(TOUCH_DEVICE_QUERY).pipe(map(state => state.matches)),
        { initialValue: false },
    );

    /** Live signal for {@link TOUCH_PORTRAIT_QUERY}: there is a band under the canvas. */
    readonly isPortraitTouch = toSignal(
        this.breakpoints.observe(TOUCH_PORTRAIT_QUERY).pipe(map(state => state.matches)),
        { initialValue: false },
    );

    /** Live signal for {@link TOUCH_PHONE_SIDEWAYS_QUERY}. */
    readonly isPhoneSideways = toSignal(
        this.breakpoints.observe(TOUCH_PHONE_SIDEWAYS_QUERY).pipe(map(state => state.matches)),
        { initialValue: false },
    );
}
