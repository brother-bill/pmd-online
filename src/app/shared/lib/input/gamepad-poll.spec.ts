import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { LibGamepadButton } from '@singularity/ngx-ui';
import { activeGamepad, padButtonPressed, padDirection, padVector } from './gamepad-poll';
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
