/**
 * Which connected pad the player TOUCHED this frame: the one rule for
 * "the player is using this controller now" (#7314).
 *
 * A touch is a button that went down since the last frame, or a stick that
 * moved meaningfully: it left the deadzone from rest, or moved a deadzone's
 * length from the last meaningful position. A held stick, drift and jitter
 * are not touches, and neither is a release. A pad whose slot now holds a
 * different `Gamepad.id` starts from nothing, so whatever the new pad holds
 * is fresh. It is `InputDeviceService.observeGamepads`'s rule and ngx-ui's
 * `LibGamepadService.observePads`'s, here as a pure step so gameplay
 * (`gamepad-poll.ts`) and the device read can share it: a frame in, the next
 * frame out, no state of its own.
 */

/** One slot as the last step left it. */
export interface PadFrame {
    readonly id: string;
    /** `pressed` for each button, in the pad's order. */
    readonly buttons: readonly boolean[];
    /**
     * Per stick (axes in pairs), the last MEANINGFUL position, or 0,0 while
     * the stick rests inside the deadzone. Not the last frame's position: a
     * slow, deliberate push has to add up to a touch.
     */
    readonly axes: readonly number[];
}

/** Every connected slot's frame, keyed on `Gamepad.index`. */
export type PadFrames = ReadonlyMap<number, PadFrame>;

export interface PadTouch {
    readonly pad: Gamepad;
    /** Buttons that went down on this pad this frame (none for a stick-only touch). */
    readonly pressed: readonly number[];
}

export interface PadTouchStep {
    /** The next frames: one per connected pad, so a slot that emptied is gone. */
    readonly frames: Map<number, PadFrame>;
    /** The touched pad; when several were touched in one frame, the last in slot order. */
    readonly touched: PadTouch | null;
    /** Any connected pad holds a button, or a stick past the deadzone (play, every frame it lasts). */
    readonly held: boolean;
}

export const NO_PAD_FRAMES: PadFrames = new Map();

/** One frame of `pads` (as `navigator.getGamepads()` returns them) against `previous`. */
export function stepPadTouch(previous: PadFrames, pads: Iterable<Gamepad | null>, deadzone: number): PadTouchStep {
    const frames = new Map<number, PadFrame>();
    let touched: PadTouch | null = null;
    let held = false;
    for (const pad of pads) {
        if (!pad?.connected) continue;
        const before = previous.get(pad.index);
        const prev = before?.id === pad.id ? before : undefined;

        const buttons = pad.buttons.map(button => button.pressed);
        const pressed: number[] = [];
        buttons.forEach((down, i) => {
            if (down && !prev?.buttons[i]) pressed.push(i);
        });
        held ||= buttons.some(Boolean);

        const axes: number[] = [];
        let pushed = false;
        for (let i = 0; i < pad.axes.length; i += 2) {
            const x = pad.axes[i] ?? 0;
            const y = pad.axes[i + 1] ?? 0;
            const px = prev?.axes[i] ?? 0;
            const py = prev?.axes[i + 1] ?? 0;
            const active = Math.hypot(x, y) >= deadzone;
            held ||= active;
            const moved = active && ((px === 0 && py === 0) || Math.hypot(x - px, y - py) >= deadzone);
            pushed ||= moved;
            axes.push(active ? (moved ? x : px) : 0, active ? (moved ? y : py) : 0);
        }

        if (pressed.length > 0 || pushed) touched = { pad, pressed };
        frames.set(pad.index, { id: pad.id, buttons, axes });
    }
    return { frames, touched, held };
}
