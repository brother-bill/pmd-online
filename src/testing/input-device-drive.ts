import { computed, type Signal } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { vi } from 'vitest';
import { LibGamepadButton } from '@singularity/ngx-ui';
import { InputDeviceService, type InputDevice } from '../app/core/services/input/input-device.service';

/**
 * Drives the REAL `InputDeviceService` in a component spec the way hardware
 * does, so a prompt surface is proved to follow the device the player last
 * USED rather than the pad that happens to be plugged in (owner, 2026-11-01:
 * "I'm seeing gamepad controls even though my last input wasn't gamepad").
 *
 * `start()` is run once with its animation-frame loop stubbed for that one
 * call, which hands back the capture-phase listeners it installed; the spec
 * then feeds those listeners trusted events and `observeGamepads` pad frames.
 * jsdom cannot mint a trusted event, so the events are plain objects with
 * `isTrusted: true`, exactly as `input-device.service.spec.ts` does.
 *
 * The three moves a surface's spec makes, in this order:
 * 1. `idlePad()` + `mouseMove()` → keyboard hints (a connected pad is not input);
 * 2. `padEdge()` → pad hints (a button EDGE is);
 * 3. `keyDown()` → keyboard hints again (the flip back reaches a live view).
 */
export function driveInputDevice(): InputDeviceDrive {
    const service = TestBed.inject(InputDeviceService);
    const add = vi.spyOn(window, 'addEventListener');
    const raf = vi.spyOn(window, 'requestAnimationFrame').mockReturnValue(1);
    service.start();
    const listener = (name: string): EventListener => {
        const call = add.mock.calls.find(entry => entry[0] === name);
        if (!call) throw new Error(`InputDeviceService.start() installed no '${name}' listener`);
        return call[1] as EventListener;
    };
    const pointermove = listener('pointermove');
    const keydown = listener('keydown');
    // Restored at once (a restore also clears the recorded calls, so the
    // listeners are read first): the component under test keeps its own
    // frames and listeners.
    raf.mockRestore();
    add.mockRestore();
    return {
        service,
        idlePad: () => service.observeGamepads([padFrame()]),
        padEdge: (button = LibGamepadButton.A) => {
            service.observeGamepads([padFrame([button])]);
            service.observeGamepads([padFrame()]);
        },
        mouseMove: () => pointermove({ isTrusted: true, pointerType: 'mouse' } as unknown as Event),
        keyDown: (key = 'ArrowDown') => keydown({ isTrusted: true, key } as unknown as Event),
        touch: () => service.use('touch'),
    };
}

export interface InputDeviceDrive {
    readonly service: InputDeviceService;
    /** One frame of a connected pad with nothing pressed and centred sticks. */
    idlePad(): void;
    /** A press and release of one pad button: the edge the service counts. */
    padEdge(button?: number): void;
    /** A trusted mouse move, the smallest keyboard-world input there is. */
    mouseMove(): void;
    /** A trusted key press. */
    keyDown(key?: string): void;
    /** The touch device, as a finger on the page would set it. */
    touch(): void;
}

/** A synthetic connected `Gamepad` frame, the shape `observeGamepads` reads. */
export function padFrame(buttons: readonly number[] = [], axes: readonly number[] = [0, 0], index = 0): Gamepad {
    return {
        id: `controller-${index}`,
        index,
        connected: true,
        axes,
        buttons: Array.from({ length: 17 }, (_, i) => ({ pressed: buttons.includes(i), value: buttons.includes(i) ? 1 : 0 })),
    } as unknown as Gamepad;
}

/**
 * A stand-in for a spec that sets the device ITSELF (`opts.device`) rather
 * than driving it: the real `choose` rule over that signal, so a surface
 * that reads `choose()` renders under the mock exactly as it does live.
 */
export function fakeInputDevice(device: Signal<InputDevice>): Pick<InputDeviceService, 'device' | 'isTouch' | 'choose'> {
    return {
        device,
        isTouch: computed(() => device() === 'touch'),
        choose: (keyboard: string, gamepad: string, touch = '') =>
            device() === 'touch' ? touch : device() === 'gamepad' ? gamepad : keyboard,
    };
}
