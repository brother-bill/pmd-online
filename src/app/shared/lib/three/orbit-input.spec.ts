import { afterEach, describe, expect, it, vi, type Mock } from 'vitest';

import { bindOrbitInput, type OrbitInputTarget } from './orbit-input';

type FakeCamera = { [K in keyof OrbitInputTarget]: Mock<OrbitInputTarget[K]> };

function fakeCamera(): FakeCamera {
    return {
        pointerDown: vi.fn<OrbitInputTarget['pointerDown']>(),
        pointerMove: vi.fn<OrbitInputTarget['pointerMove']>(),
        pointerUp: vi.fn<OrbitInputTarget['pointerUp']>(),
        wheel: vi.fn<OrbitInputTarget['wheel']>(),
        keyDown: vi.fn<OrbitInputTarget['keyDown']>((key: string) => key === 'a'),
        keyUp: vi.fn<OrbitInputTarget['keyUp']>(),
        releaseKeys: vi.fn<OrbitInputTarget['releaseKeys']>(),
    };
}

function mount(): HTMLCanvasElement {
    const canvas = document.createElement('canvas');
    canvas.tabIndex = 0;
    document.body.appendChild(canvas);
    return canvas;
}

function key(target: EventTarget, type: 'keydown' | 'keyup', k: string): KeyboardEvent {
    const event = new KeyboardEvent(type, { key: k, bubbles: true, cancelable: true });
    target.dispatchEvent(event);
    return event;
}

function wheel(target: EventTarget, deltaY: number, deltaMode: number): void {
    target.dispatchEvent(new WheelEvent('wheel', { deltaY, deltaMode, cancelable: true }));
}

describe('bindOrbitInput', () => {
    let unbind = (): void => undefined;
    afterEach(() => {
        unbind();
        document.body.innerHTML = '';
    });

    it('offers keys on the canvas to the camera, and stops only the camera\'s', () => {
        const canvas = mount();
        const camera = fakeCamera();
        unbind = bindOrbitInput(canvas, camera);
        expect(key(canvas, 'keydown', 'a').defaultPrevented).toBe(true);
        expect(key(canvas, 'keydown', 'x').defaultPrevented).toBe(false);
        // Not on the canvas: not the scene's.
        key(document.body, 'keydown', 'a');
        expect(camera.keyDown).toHaveBeenCalledTimes(2);
    });

    it('lets the view take a key first, and hears key-ups and focus loss after the camera', () => {
        const canvas = mount();
        const camera = fakeCamera();
        const order: string[] = [];
        camera.keyUp.mockImplementation(() => void order.push('camera-up'));
        camera.releaseKeys.mockImplementation(() => void order.push('camera-release'));
        unbind = bindOrbitInput(canvas, camera, {
            keydown: event => (event.key === 'a' ? 'done' : 'camera'),
            keyup: () => order.push('view-up'),
            release: () => order.push('view-release'),
        });
        key(canvas, 'keydown', 'a');
        expect(camera.keyDown).not.toHaveBeenCalled();
        key(document.body, 'keyup', 'a');
        canvas.dispatchEvent(new FocusEvent('blur'));
        expect(order).toEqual(['camera-up', 'view-up', 'camera-release', 'view-release']);
    });

    it('scales line-mode wheels to pixels unless the view zooms by the raw delta', () => {
        const canvas = mount();
        const camera = fakeCamera();
        unbind = bindOrbitInput(canvas, camera);
        wheel(canvas, 3, 1);
        wheel(canvas, 40, 0);
        expect(camera.wheel.mock.calls).toEqual([[48], [40]]);
        unbind();

        const raw = fakeCamera();
        unbind = bindOrbitInput(canvas, raw, { wheelInPixels: false });
        wheel(canvas, 3, 1);
        expect(raw.wheel).toHaveBeenCalledWith(3);
    });

    it('orbits on a primary-button or touch drag, and lets go however the pointer leaves', () => {
        const canvas = mount();
        const camera = fakeCamera();
        unbind = bindOrbitInput(canvas, camera);
        const pointer = (type: string, kind: string, button = 0): void => {
            const event = new MouseEvent(type, { button, clientX: 4, clientY: 5 });
            Object.defineProperty(event, 'pointerId', { value: 7 });
            Object.defineProperty(event, 'pointerType', { value: kind });
            canvas.dispatchEvent(event);
        };
        pointer('pointerdown', 'mouse', 2);
        expect(camera.pointerDown).not.toHaveBeenCalled();
        pointer('pointerdown', 'touch');
        expect(camera.pointerDown).toHaveBeenCalledWith(7, 4, 5);
        pointer('pointercancel', 'touch');
        pointer('lostpointercapture', 'touch');
        expect(camera.pointerUp).toHaveBeenCalledTimes(2);
    });

    it('unbinds everything', () => {
        const canvas = mount();
        const camera = fakeCamera();
        bindOrbitInput(canvas, camera)();
        key(canvas, 'keydown', 'a');
        wheel(canvas, 1, 0);
        expect(camera.keyDown).not.toHaveBeenCalled();
        expect(camera.wheel).not.toHaveBeenCalled();
    });
});
