/**
 * Direct Gamepad API polling for Phaser gameplay code.
 *
 * Phaser's GamepadPlugin populates its pad list from the browser's
 * `gamepadconnected` event — which fires ONCE, on the first button press
 * after page load. Our players reach Phaser scenes through Angular menus,
 * so that press almost always happens BEFORE the canvas boots and the
 * plugin never sees a pad: `scene.input.gamepad.getPad(0)` stays
 * undefined forever ("I can open the menu with START but can't move").
 * The Angular-side LibGamepadService never had this bug because it polls
 * `navigator.getGamepads()` directly — gameplay code now reads the same
 * source of truth.
 *
 * Button indices follow the W3C "standard" mapping (LibGamepadButton).
 */

import { LibGamepadButton } from '@singularity/ngx-ui';
import { virtualGamepad } from './virtual-pad';

/**
 * Active touch input takes priority over connected hardware. Otherwise use
 * the first connected browser pad, falling back to the idle touch pad so
 * mobile players flow through the same code paths as controller players.
 */
export function activeGamepad(): Gamepad | null {
    const touchPad = virtualGamepad();
    // Touch axes reset exactly to zero on release; they have no hardware drift.
    // Leave movement deadzones to the consumers, just as for a physical pad.
    if (touchPad && (touchPad.buttons.some(button => button.pressed) || touchPad.axes.some(axis => axis !== 0))) {
        return touchPad;
    }
    if (typeof navigator !== 'undefined' && typeof navigator.getGamepads === 'function') {
        for (const pad of navigator.getGamepads()) {
            if (pad && pad.connected) return pad;
        }
    }
    return touchPad;
}

export function padButtonPressed(pad: Gamepad | null, index: number): boolean {
    return pad?.buttons[index]?.pressed ?? false;
}

/**
 * 8-way direction from the left stick (deadzoned) with d-pad fallback
 * (LibGamepadButton.DPAD_*). Returns {0,0} when centered.
 */
export function padDirection(pad: Gamepad | null, deadzone = 0.3): { dx: number; dy: number } {
    if (!pad) return { dx: 0, dy: 0 };

    const lx = pad.axes[0] ?? 0;
    const ly = pad.axes[1] ?? 0;
    if (Math.abs(lx) > deadzone || Math.abs(ly) > deadzone) {
        return {
            dx: lx > deadzone ? 1 : lx < -deadzone ? -1 : 0,
            dy: ly > deadzone ? 1 : ly < -deadzone ? -1 : 0,
        };
    }

    let dx = 0;
    let dy = 0;
    if (padButtonPressed(pad, LibGamepadButton.DPAD_LEFT)) dx = -1;
    if (padButtonPressed(pad, LibGamepadButton.DPAD_RIGHT)) dx = 1;
    if (padButtonPressed(pad, LibGamepadButton.DPAD_UP)) dy = -1;
    if (padButtonPressed(pad, LibGamepadButton.DPAD_DOWN)) dy = 1;
    return { dx, dy };
}

/**
 * Continuous (analog) left-stick vector with deadzone, d-pad fallback as
 * ±1 steps. Hub movement wants the full fidelity, not the 8-way snap —
 * dungeon movement stays on padDirection() because it's grid-locked.
 */
export function padVector(pad: Gamepad | null, deadzone = 0.15): { x: number; y: number } {
    if (!pad) return { x: 0, y: 0 };

    const lx = pad.axes[0] ?? 0;
    const ly = pad.axes[1] ?? 0;
    if (Math.hypot(lx, ly) > deadzone) return { x: lx, y: ly };

    let x = 0;
    let y = 0;
    if (padButtonPressed(pad, LibGamepadButton.DPAD_LEFT)) x = -1;
    if (padButtonPressed(pad, LibGamepadButton.DPAD_RIGHT)) x = 1;
    if (padButtonPressed(pad, LibGamepadButton.DPAD_UP)) y = -1;
    if (padButtonPressed(pad, LibGamepadButton.DPAD_DOWN)) y = 1;
    return { x, y };
}

/**
 * One analog stick, radially deadzoned, with NO d-pad fallback: for a
 * gameplay view that sits inside a dialog, where the d-pad already belongs
 * to the dialog's focus walk (`DialogService`) and reading it here too would
 * make one press both move focus and steer. `padVector()` is the walker's.
 * Standard mapping: axes 0/1 are the left stick, 2/3 the right.
 */
export function padStick(pad: Gamepad | null, stick: 'left' | 'right', deadzone = 0.15): { x: number; y: number } {
    if (!pad) return { x: 0, y: 0 };
    const base = stick === 'left' ? 0 : 2;
    const x = pad.axes[base] ?? 0;
    const y = pad.axes[base + 1] ?? 0;
    return Math.hypot(x, y) > deadzone ? { x, y } : { x: 0, y: 0 };
}
