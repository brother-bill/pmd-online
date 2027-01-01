import { signal } from '@angular/core';
import type { LibGamepadDeviceFamily } from '@singularity/ngx-ui';
import { Subject } from 'rxjs';

/**
 * A pad we can press: the same `buttonEvents()` stream the real one emits,
 * and — importantly — the same dispatch rule, so a button registered by TWO
 * actions fires both of them here exactly as it does in the browser.
 */
export class FakeEditorPad {
    readonly events = new Subject<{ type: string; action: string; button: number }>();
    readonly registered = new Map<string, number[]>();
    /** The pad family a `lib-game-glyph` (the tab strip's cue) prints for. */
    readonly deviceFamily = signal<LibGamepadDeviceFamily>('xbox');

    registerAction(action: string, mapping: { gamepad?: { buttons?: number[] } }): void {
        this.registered.set(action, mapping.gamepad?.buttons ?? []);
    }

    unregisterAction(action: string): void {
        this.registered.delete(action);
    }

    buttonEvents() {
        return this.events.asObservable();
    }

    /** Press the button that is bound to `button`, as hardware would: down, then up. */
    press(button: number): void {
        this.hold(button);
        this.release(button);
    }

    /** Down only — and again, for the service's auto-repeat of a held button. */
    hold(button: number): void {
        for (const [action, buttons] of [...this.registered]) {
            if (buttons.includes(button)) this.events.next({ type: 'down', action, button });
        }
    }

    release(button: number): void {
        for (const [action, buttons] of [...this.registered]) {
            if (buttons.includes(button)) this.events.next({ type: 'up', action, button });
        }
    }
}
