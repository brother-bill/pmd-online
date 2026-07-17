import { inject, Injectable } from '@angular/core';
import { toSignal } from '@angular/core/rxjs-interop';
import { BreakpointObserver } from '@angular/cdk/layout';
import { map } from 'rxjs/operators';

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

@Injectable({ providedIn: 'root' })
export class TouchDeviceService {
    private readonly breakpoints = inject(BreakpointObserver);

    /** Live signal — reacts if the environment changes (e.g. emulation toggled). */
    readonly isTouchDevice = toSignal(
        this.breakpoints.observe(TOUCH_DEVICE_QUERY).pipe(map(state => state.matches)),
        { initialValue: false },
    );
}
