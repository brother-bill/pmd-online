/**
 * Virtual (touch) gamepad state. The DOM touch controls write here and
 * gameplay reads it back as a synthetic W3C-standard-mapping Gamepad via
 * activeGamepad() in gamepad-poll.ts. Impersonating a real pad means every
 * existing call site — button edge detection, the isUiCaptured state
 * refresh, d-pad fallbacks — works unchanged.
 *
 * Phaser-free and DI-free on purpose: gameplay classes poll it inside the
 * scene update loop, exactly like navigator.getGamepads().
 */

const STANDARD_BUTTON_COUNT = 17;

const state = {
    enabled: false,
    stickX: 0,
    stickY: 0,
    buttons: new Set<number>(),
};

/** Mounted touch controls "connect" the pad; unmounting disconnects it. */
export function setVirtualPadEnabled(enabled: boolean): void {
    state.enabled = enabled;
    if (!enabled) {
        state.stickX = 0;
        state.stickY = 0;
        state.buttons.clear();
    }
}

/** Analog left-stick vector, each axis in [-1, 1]. */
export function setVirtualStick(x: number, y: number): void {
    state.stickX = x;
    state.stickY = y;
}

/** Button index follows the W3C standard mapping (LibGamepadButton). */
export function setVirtualButton(index: number, pressed: boolean): void {
    if (pressed) state.buttons.add(index);
    else state.buttons.delete(index);
}

/**
 * Snapshot as a browser Gamepad, or null while the touch UI is unmounted.
 * Active touch input takes priority over physical pads (see activeGamepad()).
 */
export function virtualGamepad(): Gamepad | null {
    if (!state.enabled) return null;
    const buttons = Array.from({ length: STANDARD_BUTTON_COUNT }, (_, i) => {
        const pressed = state.buttons.has(i);
        return { pressed, touched: pressed, value: pressed ? 1 : 0 };
    });
    return {
        id: 'virtual-touch-pad',
        index: -1,
        connected: true,
        mapping: 'standard',
        timestamp: performance.now(),
        axes: [state.stickX, state.stickY, 0, 0],
        buttons,
    } as unknown as Gamepad;
}
