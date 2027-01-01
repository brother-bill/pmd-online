import { TestBed } from '@angular/core/testing';
import type { LibGamepadService } from '@singularity/ngx-ui';
import { vi } from 'vitest';

/**
 * Hold one button of the REAL `LibGamepadService` for three seconds, then let
 * it go. The service repeats a held button as more "down"s (every 250 ms), so
 * a toggle that hears them flips for as long as the button is down. Pressed
 * through the touch deck's own buttons, which the service reads as a pad's.
 * `eachRepeat` runs after the press and after every repeat.
 */
export function holdPadButton(pad: LibGamepadService, button: number, eachRepeat: () => void = () => undefined): void {
    vi.useFakeTimers({ toFake: ['setTimeout', 'setInterval', 'clearTimeout', 'clearInterval'] });
    try {
        pad.setVirtualButton(button, true);
        TestBed.tick();
        eachRepeat();
        for (let held = 0; held < 3000; held += 250) {
            vi.advanceTimersByTime(250);
            TestBed.tick();
            eachRepeat();
        }
        pad.setVirtualButton(button, false);
    } finally {
        vi.useRealTimers();
    }
}
