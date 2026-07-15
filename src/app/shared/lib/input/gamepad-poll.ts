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

/** The first connected pad, straight from the browser. */
export function activeGamepad(): Gamepad | null {
    if (typeof navigator === 'undefined' || typeof navigator.getGamepads !== 'function') {
        return null;
    }
    for (const pad of navigator.getGamepads()) {
        if (pad && pad.connected) return pad;
    }
    return null;
}

export function padButtonPressed(pad: Gamepad | null, index: number): boolean {
    return pad?.buttons[index]?.pressed ?? false;
}

/**
 * 8-way direction from the left stick (deadzoned) with d-pad fallback
 * (standard-mapping buttons 12–15). Returns {0,0} when centered.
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
    if (padButtonPressed(pad, 14)) dx = -1;
    if (padButtonPressed(pad, 15)) dx = 1;
    if (padButtonPressed(pad, 12)) dy = -1;
    if (padButtonPressed(pad, 13)) dy = 1;
    return { dx, dy };
}
