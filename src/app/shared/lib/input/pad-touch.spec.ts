import { describe, expect, it } from 'vitest';
import { LibGamepadButton } from '@singularity/ngx-ui';
import { NO_PAD_FRAMES, stepPadTouch } from './pad-touch';
import type { PadFrames } from './pad-touch';

const DEADZONE = 0.15;

function pad(index: number, opts: { id?: string; pressed?: readonly number[]; axes?: readonly number[]; connected?: boolean } = {}): Gamepad {
    return {
        id: opts.id ?? `pad-${index}`,
        index,
        connected: opts.connected ?? true,
        mapping: 'standard',
        timestamp: 0,
        axes: opts.axes ?? [0, 0, 0, 0],
        buttons: Array.from({ length: 17 }, (_, i) => {
            const down = opts.pressed?.includes(i) ?? false;
            return { pressed: down, touched: down, value: down ? 1 : 0 };
        }),
    } as unknown as Gamepad;
}

/** Steps `frames` in order and returns each step's touched slot. */
function touches(frames: readonly (readonly (Gamepad | null)[])[], start: PadFrames = NO_PAD_FRAMES): (number | null)[] {
    let previous = start;
    return frames.map(pads => {
        const step = stepPadTouch(previous, pads, DEADZONE);
        previous = step.frames;
        return step.touched?.pad.index ?? null;
    });
}

describe('stepPadTouch', () => {
    it('a fresh press touches the pad and names the button; holding it does not touch again; the release does not', () => {
        const idle = pad(0);
        const first = stepPadTouch(NO_PAD_FRAMES, [idle, pad(1)], DEADZONE);
        expect(first.touched).toBeNull();

        const pressing = pad(1, { pressed: [LibGamepadButton.A] });
        const press = stepPadTouch(first.frames, [idle, pressing], DEADZONE);
        expect(press.touched?.pad).toBe(pressing);
        expect(press.touched?.pressed).toEqual([LibGamepadButton.A]);

        const hold = stepPadTouch(press.frames, [idle, pad(1, { pressed: [LibGamepadButton.A] })], DEADZONE);
        expect(hold.touched).toBeNull();
        expect(hold.held).toBe(true);

        const release = stepPadTouch(hold.frames, [idle, pad(1)], DEADZONE);
        expect(release.touched).toBeNull();
        expect(release.held).toBe(false);
    });

    it('a stick leaving the deadzone touches; holding it there or jittering does not; a deadzone\'s length more does', () => {
        expect(touches([
            [pad(0), pad(1)],
            [pad(0), pad(1, { axes: [0.5, 0, 0, 0] })],
            [pad(0), pad(1, { axes: [0.5, 0, 0, 0] })],
            [pad(0), pad(1, { axes: [0.55, 0.05, 0, 0] })],
            [pad(0), pad(1, { axes: [0.7, 0, 0, 0] })],
        ])).toEqual([null, 1, null, null, 1]);
    });

    it('a slow push adds up from the last meaningful position, not the last frame', () => {
        expect(touches([
            [pad(0, { axes: [0.2, 0, 0, 0] })],
            [pad(0, { axes: [0.3, 0, 0, 0] })],
            [pad(0, { axes: [0.32, 0, 0, 0] })],
            [pad(0, { axes: [0.36, 0, 0, 0] })],
        ])).toEqual([0, null, null, 0]);
    });

    it('drift under the deadzone never touches, and is not held', () => {
        const step = stepPadTouch(NO_PAD_FRAMES, [pad(0, { axes: [0.1, -0.08, 0.05, 0.1] })], DEADZONE);
        expect(step.touched).toBeNull();
        expect(step.held).toBe(false);
        expect(step.frames.get(0)?.axes).toEqual([0, 0, 0, 0]);
    });

    it('the right stick counts like the left', () => {
        expect(touches([[pad(0)], [pad(0, { axes: [0, 0, 0, -0.9] })]])).toEqual([null, 0]);
    });

    it('when two pads are touched in one frame, the last in slot order wins (LibGamepadService\'s order)', () => {
        const step = stepPadTouch(NO_PAD_FRAMES, [pad(0, { pressed: [0] }), pad(1, { axes: [1, 0, 0, 0] })], DEADZONE);
        expect(step.touched?.pad.index).toBe(1);
    });

    it('a pad first seen holding a button is touched by it (the press that revealed it)', () => {
        const step = stepPadTouch(NO_PAD_FRAMES, [pad(0, { pressed: [LibGamepadButton.START] })], DEADZONE);
        expect(step.touched?.pressed).toEqual([LibGamepadButton.START]);
    });

    it('a different pad in the same slot starts from nothing', () => {
        const before = stepPadTouch(NO_PAD_FRAMES, [pad(0, { pressed: [0] })], DEADZONE);
        const same = stepPadTouch(before.frames, [pad(0, { pressed: [0] })], DEADZONE);
        expect(same.touched).toBeNull();
        const replaced = stepPadTouch(before.frames, [pad(0, { id: 'other', pressed: [0] })], DEADZONE);
        expect(replaced.touched?.pressed).toEqual([0]);
        expect(replaced.frames.get(0)?.id).toBe('other');
    });

    it('skips empty slots and disconnected pads, and drops their frames', () => {
        const before = stepPadTouch(NO_PAD_FRAMES, [pad(0), pad(1)], DEADZONE);
        const step = stepPadTouch(before.frames, [null, pad(1), pad(2, { connected: false, pressed: [0] })], DEADZONE);
        expect([...step.frames.keys()]).toEqual([1]);
        expect(step.touched).toBeNull();
    });

    it('reports held for a button or a stick past the deadzone on any pad, every frame', () => {
        expect(stepPadTouch(NO_PAD_FRAMES, [pad(0), pad(1, { pressed: [3] })], DEADZONE).held).toBe(true);
        const pushed = stepPadTouch(NO_PAD_FRAMES, [pad(0, { axes: [0.5, 0, 0, 0] })], DEADZONE);
        expect(stepPadTouch(pushed.frames, [pad(0, { axes: [0.5, 0, 0, 0] })], DEADZONE).held).toBe(true);
    });

    it('leaves the frames it was given alone', () => {
        const before = stepPadTouch(NO_PAD_FRAMES, [pad(0)], DEADZONE);
        const kept = before.frames.get(0);
        stepPadTouch(before.frames, [pad(0, { pressed: [1], axes: [1, 0, 0, 0] })], DEADZONE);
        expect(before.frames.get(0)).toBe(kept);
        expect(kept).toEqual({ id: 'pad-0', buttons: Array.from({ length: 17 }, () => false), axes: [0, 0, 0, 0] });
    });
});
