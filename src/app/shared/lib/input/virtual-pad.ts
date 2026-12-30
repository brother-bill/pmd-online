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

/**
 * True while the on-screen stick is pushed off center. The touch deck turns
 * that push into d-pad steps of its own for menus (one step a push, its own
 * slower repeat), so a menu that ALSO steps on the left stick's analog
 * (the ground menu, the chat keyboard) skips the analog while this holds:
 * otherwise one flick was two steps (player reports 2026-12-05, #5850).
 * ngx-ui's own menus are held to it by `provideTouchMenuStick`.
 */
export function virtualStickDeflected(): boolean {
    return state.enabled && (state.stickX !== 0 || state.stickY !== 0);
}

/** Button index follows the W3C standard mapping (LibGamepadButton). */
export function setVirtualButton(index: number, pressed: boolean): void {
    if (pressed) state.buttons.add(index);
    else state.buttons.delete(index);
}

/** `Gamepad.id` of the touch deck's pad: how a reader tells a finger from a controller. */
export const VIRTUAL_PAD_ID = 'virtual-touch-pad';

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
        id: VIRTUAL_PAD_ID,
        index: -1,
        connected: true,
        mapping: 'standard',
        timestamp: performance.now(),
        axes: [state.stickX, state.stickY, 0, 0],
        buttons,
    } as unknown as Gamepad;
}

/**
 * Who owns a touch on the bare game canvas. In landscape the floating stick
 * claims canvas touches in the bottom-left of the screen (see
 * TouchControlsComponent), which is right for walking but wrong wherever the
 * canvas itself is the control: "tap to start", the home editor's cell taps,
 * the kitchen board's chop swipes. Such a place registers a predicate that
 * says "the canvas is mine right now"; while any says so, the stick leaves
 * canvas touches alone and only its resting base still steers.
 */
const canvasTouchOwners = new Set<() => boolean>();

/** Register a "the canvas taps are mine" predicate; returns its release. */
export function claimCanvasTouches(owns: () => boolean = () => true): () => void {
    canvasTouchOwners.add(owns);
    return () => canvasTouchOwners.delete(owns);
}

/** True while some scene wants its own canvas touches (the stick then stays put). */
export function canvasTouchesClaimed(): boolean {
    for (const owns of canvasTouchOwners) {
        try {
            if (owns()) return true;
        } catch {
            /* a torn-down owner that forgot to release: it owns nothing */
        }
    }
    return false;
}
