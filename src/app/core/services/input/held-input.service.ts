import { DOCUMENT } from '@angular/common';
import { DestroyRef, Injectable, inject } from '@angular/core';
import { InputBindingsService } from './input-bindings.service';
import type { InputAction } from '../../../shared/config/input-bindings.config';
import { HeldKeys } from '../../../shared/lib/input/held-keys';
import { padButtonPressed } from '../../../shared/lib/input/gamepad-poll';

/**
 * "Is this HELD action held right now?" for Phaser code that polls every
 * frame — the walkers' sprint (`INPUT_ACTIONS.SPRINT`). Keys come from one
 * window-wide `HeldKeys`, buttons from the pad the caller already polled
 * (`activeGamepad()`), and both from the player's CURRENT bindings, so a
 * remap in Controls takes effect on the next frame with nothing rebuilt.
 *
 * It answers about input only. Whether the walker may act on it (a dialog,
 * the chat field or a cutscene owning input) stays the walker's own
 * `isUiCaptured` gate, which already stops it walking at all.
 */
@Injectable({ providedIn: 'root' })
export class HeldInputService {
    private readonly bindings = inject(InputBindingsService);
    private readonly keys: HeldKeys | null;

    constructor() {
        const view = inject(DOCUMENT).defaultView;
        this.keys = view ? new HeldKeys(view) : null;
        inject(DestroyRef).onDestroy(() => this.keys?.dispose());
    }

    /** How often the action's keys have gone down so far (`HeldKeys.pressCount`). */
    keyPresses(action: InputAction): number {
        return this.bindings.keysFor(action).reduce((sum, token) => sum + (this.keys?.pressCount(token) ?? 0), 0);
    }

    isHeld(action: InputAction, pad: Gamepad | null): boolean {
        const { keys, buttons } = this.bindings.binding(action);
        return (
            keys.some(token => this.keys?.isDown(token) ?? false) ||
            buttons.some(button => padButtonPressed(pad, button))
        );
    }
}
