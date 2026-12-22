import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { LibGamepadButton } from '@singularity/ngx-ui';
import { activeGamepad, padButtonPressed, padDirection, padStick, padVector } from './gamepad-poll';
import { setVirtualButton, setVirtualPadEnabled, setVirtualStick } from './virtual-pad';

function hardwarePad(overrides: Partial<Gamepad> = {}): Gamepad {
    return {
        id: 'hardware',
        index: 0,
        connected: true,
        mapping: 'standard',
        timestamp: 0,
        axes: [0, 0, 0, 0],
        buttons: Array.from({ length: 17 }, () => ({ pressed: false, touched: false, value: 0 })),
        ...overrides,
    } as Gamepad;
}

describe('activeGamepad', () => {
    beforeEach(() => {
        setVirtualPadEnabled(false);
        vi.stubGlobal('navigator', { getGamepads: () => [] });
    });

    afterEach(() => {
        setVirtualPadEnabled(false);
        vi.unstubAllGlobals();
    });

    it('reads touch movement with an idle controller connected', () => {
        vi.stubGlobal('navigator', { getGamepads: () => [hardwarePad()] });
        setVirtualPadEnabled(true);
        setVirtualStick(0.6, -0.8);

        expect(padDirection(activeGamepad())).toEqual({ dx: 1, dy: -1 });
        expect(padVector(activeGamepad())).toEqual({ x: 0.6, y: -0.8 });
    });

    it('reads touch buttons and their release with an idle controller connected', () => {
        const hardware = hardwarePad();
        vi.stubGlobal('navigator', { getGamepads: () => [hardware] });
        setVirtualPadEnabled(true);
        setVirtualButton(LibGamepadButton.A, true);

        expect(padButtonPressed(activeGamepad(), LibGamepadButton.A)).toBe(true);

        setVirtualButton(LibGamepadButton.A, false);
        expect(padButtonPressed(activeGamepad(), LibGamepadButton.A)).toBe(false);
        expect(activeGamepad()).toBe(hardware);
    });

    it('gives touch priority during simultaneous input and restores hardware on release', () => {
        const hardware = hardwarePad({ axes: [-1, 0, 0, 0] });
        vi.stubGlobal('navigator', { getGamepads: () => [hardware] });
        setVirtualPadEnabled(true);
        expect(activeGamepad()).toBe(hardware);

        setVirtualStick(1, 0);
        expect(padDirection(activeGamepad())).toEqual({ dx: 1, dy: 0 });

        setVirtualStick(0, 0);
        expect(activeGamepad()).toBe(hardware);
        expect(padDirection(activeGamepad())).toEqual({ dx: -1, dy: 0 });
    });

    it('ignores touch state after the controls unmount', () => {
        const hardware = hardwarePad();
        vi.stubGlobal('navigator', { getGamepads: () => [hardware] });
        setVirtualPadEnabled(true);
        setVirtualStick(1, 0);
        setVirtualButton(LibGamepadButton.A, true);

        setVirtualPadEnabled(false);
        expect(activeGamepad()).toBe(hardware);
        setVirtualPadEnabled(true);
        expect(activeGamepad()).toBe(hardware);
    });

    it('skips empty slots and disconnected controllers', () => {
        const hardware = hardwarePad();
        vi.stubGlobal('navigator', {
            getGamepads: () => [null, hardwarePad({ connected: false }), hardware],
        });
        expect(activeGamepad()).toBe(hardware);
    });

    it('falls back to the touch pad when no hardware is connected', () => {
        expect(activeGamepad()).toBeNull();
        setVirtualPadEnabled(true);
        expect(activeGamepad()?.id).toBe('virtual-touch-pad');
    });

    it.each([undefined, {}])('supports touch without the browser Gamepad API (%s)', navigatorValue => {
        vi.stubGlobal('navigator', navigatorValue);
        expect(activeGamepad()).toBeNull();
        setVirtualPadEnabled(true);
        expect(activeGamepad()?.id).toBe('virtual-touch-pad');
        setVirtualButton(LibGamepadButton.B, true);
        expect(padButtonPressed(activeGamepad(), LibGamepadButton.B)).toBe(true);
    });
});

/**
 * Which hardware pad gameplay reads (#7314): the one last touched. Each
 * test stubs ONE `getGamepads` over a pad list it changes, because the
 * touch state hangs off that function (a new function starts clean).
 */
describe('activeGamepad: the pad last touched', () => {
    let pads: (Gamepad | null)[] = [];

    function pad(index: number, opts: { id?: string; pressed?: readonly number[]; axes?: readonly number[] } = {}): Gamepad {
        return hardwarePad({
            id: opts.id ?? `pad-${index}`,
            index,
            axes: opts.axes ?? [0, 0, 0, 0],
            buttons: Array.from({ length: 17 }, (_, i) => {
                const down = opts.pressed?.includes(i) ?? false;
                return { pressed: down, touched: down, value: down ? 1 : 0 };
            }),
        });
    }

    /** A caller's own edge on A: last read's `pressed`, off whichever pad it was handed. */
    function aEdge(): () => boolean {
        let was = false;
        return () => {
            const down = padButtonPressed(activeGamepad(), LibGamepadButton.A);
            const press = down && !was;
            was = down;
            return press;
        };
    }

    beforeEach(() => {
        setVirtualPadEnabled(false);
        pads = [];
        vi.stubGlobal('navigator', { getGamepads: () => pads });
    });

    afterEach(() => {
        setVirtualPadEnabled(false);
        vi.unstubAllGlobals();
    });

    it('is the first connected pad until one is touched', () => {
        pads = [null, pad(1), pad(2)];
        expect(activeGamepad()?.index).toBe(1);
        expect(activeGamepad()?.index).toBe(1);
    });

    it('follows a press on the second pad while the first sits idle, and stays on it after the release', () => {
        pads = [pad(0), pad(1)];
        expect(activeGamepad()?.index).toBe(0);

        pads = [pad(0), pad(1, { pressed: [LibGamepadButton.A] })];
        expect(activeGamepad()?.index).toBe(1);
        expect(padButtonPressed(activeGamepad(), LibGamepadButton.A)).toBe(true);

        pads = [pad(0), pad(1)];
        expect(activeGamepad()?.index).toBe(1);
        expect(padButtonPressed(activeGamepad(), LibGamepadButton.A)).toBe(false);
    });

    it('switches on a stick push past the deadzone, not on drift under it, and back on a press', () => {
        pads = [pad(0), pad(1)];
        activeGamepad();

        pads = [pad(0), pad(1, { axes: [0.8, 0, 0, 0] })];
        expect(activeGamepad()?.index).toBe(1);
        expect(padVector(activeGamepad())).toEqual({ x: 0.8, y: 0 });

        // Pad 0 drifts under the deadzone: still pad 1.
        pads = [pad(0, { axes: [0.1, -0.1, 0, 0] }), pad(1)];
        expect(activeGamepad()?.index).toBe(1);

        pads = [pad(0, { pressed: [LibGamepadButton.X] }), pad(1)];
        expect(activeGamepad()?.index).toBe(0);
    });

    it('a stick held out on the other pad does not take it back', () => {
        pads = [pad(0), pad(1, { axes: [1, 0, 0, 0] })];
        expect(activeGamepad()?.index).toBe(1);
        pads = [pad(0, { pressed: [LibGamepadButton.B] }), pad(1, { axes: [1, 0, 0, 0] })];
        expect(activeGamepad()?.index).toBe(0);
        pads = [pad(0), pad(1, { axes: [1, 0, 0, 0] })];
        expect(activeGamepad()?.index).toBe(0);
    });

    it('falls back to the first connected pad when the remembered one disconnects', () => {
        pads = [pad(0), pad(1), pad(2)];
        activeGamepad();
        pads = [pad(0), pad(1), pad(2, { pressed: [LibGamepadButton.A] })];
        expect(activeGamepad()?.index).toBe(2);

        pads = [pad(0), pad(1), null];
        expect(activeGamepad()?.index).toBe(0);
    });

    it('falls back to the first connected pad when another pad takes the remembered slot', () => {
        pads = [pad(0), pad(1)];
        activeGamepad();
        pads = [pad(0), pad(1, { pressed: [LibGamepadButton.A] })];
        expect(activeGamepad()?.index).toBe(1);
        pads = [pad(0), pad(1)];
        activeGamepad();

        pads = [pad(0), pad(1, { id: 'a wheel' })];
        expect(activeGamepad()?.id).toBe('pad-0');
    });

    it('a switch never invents a press: A held on the pad switched to reads as up until let go', () => {
        const pressA = aEdge();
        pads = [pad(0), pad(1)];
        expect(pressA()).toBe(false);

        // Pad 1 presses A (a real press), then pad 0 takes over while A stays held on pad 1.
        pads = [pad(0), pad(1, { pressed: [LibGamepadButton.A] })];
        expect(pressA()).toBe(true);
        pads = [pad(0, { pressed: [LibGamepadButton.X] }), pad(1, { pressed: [LibGamepadButton.A] })];
        expect(pressA()).toBe(false);
        expect(activeGamepad()?.index).toBe(0);
        pads = [pad(0), pad(1, { pressed: [LibGamepadButton.A] })];
        expect(pressA()).toBe(false);

        // Back to pad 1 by its stick, A still held through all of it: no press.
        pads = [pad(0), pad(1, { pressed: [LibGamepadButton.A], axes: [0, -1, 0, 0] })];
        expect(activeGamepad()?.index).toBe(1);
        expect(pressA()).toBe(false);
        expect(padButtonPressed(activeGamepad(), LibGamepadButton.A)).toBe(false);
        // The rest of the pad reads as it is.
        expect(padVector(activeGamepad())).toEqual({ x: 0, y: -1 });

        // Let go, press again: that one is a press.
        pads = [pad(0), pad(1, { axes: [0, -1, 0, 0] })];
        expect(pressA()).toBe(false);
        pads = [pad(0), pad(1, { pressed: [LibGamepadButton.A], axes: [0, -1, 0, 0] })];
        expect(pressA()).toBe(true);
    });

    it('the press that makes a switch reads at once, while what was already held on that pad stays up', () => {
        pads = [pad(0), pad(1, { pressed: [LibGamepadButton.B] })];
        expect(activeGamepad()?.index).toBe(1);
        pads = [pad(0, { pressed: [LibGamepadButton.X] }), pad(1, { pressed: [LibGamepadButton.B] })];
        expect(activeGamepad()?.index).toBe(0);

        pads = [pad(0), pad(1, { pressed: [LibGamepadButton.B, LibGamepadButton.A] })];
        const active = activeGamepad();
        expect(active?.index).toBe(1);
        expect(padButtonPressed(active, LibGamepadButton.A)).toBe(true);
        expect(padButtonPressed(active, LibGamepadButton.B)).toBe(false);
    });

    it('hands out the browser\'s own pad object when nothing is held over a switch', () => {
        const idle = pad(0);
        const player = pad(1, { pressed: [LibGamepadButton.A] });
        pads = [idle, player];
        expect(activeGamepad()).toBe(player);
    });

    it('an active touch deck still wins over the touched pad, and the touched pad is back once it lets go', () => {
        pads = [pad(0), pad(1, { pressed: [LibGamepadButton.A] })];
        activeGamepad();
        setVirtualPadEnabled(true);
        setVirtualStick(1, 0);
        expect(activeGamepad()?.id).toBe('virtual-touch-pad');
        setVirtualStick(0, 0);
        expect(activeGamepad()?.index).toBe(1);
    });
});

describe('padStick', () => {
    it('reads the left and right sticks from the standard axes', () => {
        const pad = hardwarePad({ axes: [0.5, -0.4, -0.9, 0.2] });
        expect(padStick(pad, 'left')).toEqual({ x: 0.5, y: -0.4 });
        expect(padStick(pad, 'right')).toEqual({ x: -0.9, y: 0.2 });
    });

    it('is radially deadzoned and never falls back to the d-pad (the dialog owns it)', () => {
        const buttons = Array.from({ length: 17 }, (_, i) => ({
            pressed: i === LibGamepadButton.DPAD_RIGHT,
            touched: false,
            value: i === LibGamepadButton.DPAD_RIGHT ? 1 : 0,
        }));
        const pad = hardwarePad({ axes: [0.1, 0.1, 0, 0], buttons });
        expect(padStick(pad, 'left')).toEqual({ x: 0, y: 0 });
        expect(padStick(null, 'right')).toEqual({ x: 0, y: 0 });
    });
});
