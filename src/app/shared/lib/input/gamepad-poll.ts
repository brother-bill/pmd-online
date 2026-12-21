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
 * Which pad (#7314). `navigator.getGamepads()` lists every controller the
 * browser can see, and an idle one can sit at a lower index than the
 * player's (a virtual pad driver, a wheel, a headset that enumerates as a
 * HID gamepad). Reading the FIRST connected pad gave gameplay that idle
 * device while the menus (ngx-ui's `LibGamepadService`, which reads every
 * pad) still answered: "I can only use RB, Select and Start". So gameplay
 * reads the pad the player last TOUCHED, by `pad-touch.ts`'s rule (a fresh
 * press, or a stick push out of `BALANCE.inputDeviceDeadzone`; never a held
 * stick, drift or a release). Until any pad is touched it is the first
 * connected one, and when the remembered pad disconnects, or its slot now
 * holds a pad with another `Gamepad.id`, it falls back to the first
 * connected one again: the same fallback as `LibGamepadService.observePads`.
 * The touch deck sits above all of it, as before: an active virtual pad
 * wins, an idle one is the fallback when no hardware is connected.
 *
 * A switch never invents a press. Callers keep their own edge state (last
 * frame's `pressed`, read off whichever pad they were handed), so a button
 * already held on the pad switched TO would read as one going down. Such a
 * button reads as up until it is let go; the press that made the switch is
 * a real one and reads at once.
 *
 * The touch state hangs off the `navigator.getGamepads` FUNCTION, never the
 * module: in a browser that is one prototype method for the page's life,
 * and a spec that stubs it hands in a new function, so it starts clean
 * (CLAUDE.md, "Specs share module singletons"). A spec that wants the state
 * kept between reads stubs ONE function over a pad list it changes.
 *
 * Button indices follow the W3C "standard" mapping (LibGamepadButton).
 */

import { LibGamepadButton } from '@singularity/ngx-ui';
import { BALANCE } from '../../config/balance.config';
import { NO_PAD_FRAMES, stepPadTouch } from './pad-touch';
import type { PadFrames } from './pad-touch';
import { virtualGamepad } from './virtual-pad';

interface ChosenPad {
    readonly index: number;
    readonly id: string;
}

interface PadPollState {
    frames: PadFrames;
    /** The pad last touched, or the fallback once it went away. */
    remembered: ChosenPad | null;
    /** The hardware pad the last read handed out, to see a switch. */
    handedOut: ChosenPad | null;
    /** Buttons held on `handedOut` since before the switch to it: they read as up until let go. */
    masked: Set<number>;
}

const pollStates = new WeakMap<object, PadPollState>();

/**
 * Active touch input takes priority over connected hardware. Otherwise use
 * the browser pad the player last touched (see the header), falling back to
 * the idle touch pad so mobile players flow through the same code paths as
 * controller players.
 */
export function activeGamepad(): Gamepad | null {
    // Read the hardware first, every call: a press during touch play still
    // decides which pad gameplay reads once the touch deck lets go.
    const hardware = hardwarePad();
    const touchPad = virtualGamepad();
    // Touch axes reset exactly to zero on release; they have no hardware drift.
    // Leave movement deadzones to the consumers, just as for a physical pad.
    if (touchPad && (touchPad.buttons.some(button => button.pressed) || touchPad.axes.some(axis => axis !== 0))) {
        return touchPad;
    }
    return hardware ?? touchPad;
}

function hardwarePad(): Gamepad | null {
    if (typeof navigator === 'undefined' || typeof navigator.getGamepads !== 'function') return null;
    const getGamepads = navigator.getGamepads;
    const pads = Array.from(getGamepads.call(navigator)).filter((pad): pad is Gamepad => !!pad?.connected);

    let state = pollStates.get(getGamepads);
    if (!state) {
        state = { frames: NO_PAD_FRAMES, remembered: null, handedOut: null, masked: new Set() };
        pollStates.set(getGamepads, state);
    }
    const step = stepPadTouch(state.frames, pads, BALANCE.inputDeviceDeadzone);
    state.frames = step.frames;
    if (step.touched) state.remembered = { index: step.touched.pad.index, id: step.touched.pad.id };

    const remembered = state.remembered;
    let pad = remembered ? pads.find(p => p.index === remembered.index && p.id === remembered.id) : undefined;
    pad ??= pads[0];
    if (!pad) {
        state.remembered = null;
        state.handedOut = null;
        state.masked.clear();
        return null;
    }
    state.remembered = { index: pad.index, id: pad.id };

    const before = state.handedOut;
    if (before && (before.index !== pad.index || before.id !== pad.id)) {
        // A switch: what the new pad already holds is not a press.
        const fresh = step.touched?.pad === pad ? step.touched.pressed : [];
        state.masked = new Set(heldButtons(pad).filter(i => !fresh.includes(i)));
    } else {
        for (const i of state.masked) if (!pad.buttons[i]?.pressed) state.masked.delete(i);
    }
    state.handedOut = { index: pad.index, id: pad.id };
    return state.masked.size > 0 ? withButtonsUp(pad, state.masked) : pad;
}

function heldButtons(pad: Gamepad): number[] {
    const held: number[] = [];
    pad.buttons.forEach((button, i) => {
        if (button.pressed) held.push(i);
    });
    return held;
}

/**
 * `pad` with `up` reading as released. A copy, field by field: a browser's
 * Gamepad keeps its fields as getters on its prototype, so neither a spread
 * nor `Object.create(pad)` would carry them.
 */
function withButtonsUp(pad: Gamepad, up: ReadonlySet<number>): Gamepad {
    const released: GamepadButton = { pressed: false, touched: false, value: 0 };
    return {
        id: pad.id,
        index: pad.index,
        connected: pad.connected,
        mapping: pad.mapping,
        timestamp: pad.timestamp,
        axes: pad.axes,
        buttons: pad.buttons.map((button, i) => (up.has(i) ? released : button)),
        vibrationActuator: pad.vibrationActuator,
        hapticActuators: pad.hapticActuators,
    } satisfies Gamepad;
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
